import { b64urlDecode, b64urlEncode } from "./b64url";
import { IntegrityConfigurationError, IntegrityDecodeError, TrialError } from "./errors";
import { RECALL_BIT } from "./integrity";

const SCOPE = "https://www.googleapis.com/auth/playintegrity";
const API = "https://playintegrity.googleapis.com/v1";
const REFRESH_MARGIN_MS = 60_000;
const FETCH_TIMEOUT_MS = 20_000;
const TOKEN_HOSTS = new Set(["oauth2.googleapis.com", "accounts.google.com"]);
const enc = new TextEncoder();

/** The JWT is only ever sent to a Google token endpoint: https, exact host, no userinfo, default port. */
function isAllowedTokenUri(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && TOKEN_HOSTS.has(url.hostname) && !url.username && !url.password && url.port === "";
  } catch {
    return false;
  }
}

/** With redirect: "manual" a 3xx (or opaqueredirect) is never followed; it is a failure like any non-OK status. */
function isRedirect(response: Response): boolean {
  return (response.status >= 300 && response.status <= 399) || (response.type as string) === "opaqueredirect";
}

function isSuccess(response: Response): boolean {
  return response.ok && !isRedirect(response);
}

async function drain(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // best effort
  }
}

interface ServiceAccount {
  clientEmail: string;
  tokenUri: string;
  key: Promise<CryptoKey>;
}

export interface GoogleClientOptions {
  serviceAccountJson: string;
  fetchFn?: typeof fetch;
  nowMs?: () => number;
}

/**
 * Google API access with the access token cached in module/instance memory, so after warm-up a
 * request does no RSA signing (the free plan allows only 10 ms CPU per request).
 */
export class GoogleClient {
  private account?: ServiceAccount;
  private cached?: { token: string; expiresAtMs: number };
  private inflight?: Promise<string>;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly opts: GoogleClientOptions) {
    this.fetchFn = opts.fetchFn ?? ((input, init) => fetch(input, init));
    this.now = opts.nowMs ?? Date.now;
  }

  private parseAccount(): ServiceAccount {
    if (this.account) return this.account;
    let info: Record<string, unknown>;
    try {
      info = JSON.parse(this.opts.serviceAccountJson);
    } catch {
      throw new IntegrityConfigurationError("PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON is not valid JSON");
    }
    const { client_email: email, private_key: pem, token_uri: tokenUri } = info as Record<string, unknown>;
    if (typeof email !== "string" || typeof pem !== "string" || typeof tokenUri !== "string" || !email || !pem) {
      throw new IntegrityConfigurationError("PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON is missing required fields");
    }
    if (!isAllowedTokenUri(tokenUri)) {
      throw new IntegrityConfigurationError("service account token_uri must be a Google https token endpoint");
    }
    const match = /-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/.exec(pem);
    if (!match) throw new IntegrityConfigurationError("service account private key must be PKCS8 PEM");
    const der = b64urlDecode(match[1].replace(/\s+/g, "").replace(/\+/g, "-").replace(/\//g, "_"));
    const key = crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    key.catch(() => {}); // surfaced when awaited
    this.account = { clientEmail: email, tokenUri: new URL(tokenUri).href, key };
    return this.account;
  }

  private async mint(): Promise<string> {
    const account = this.parseAccount();
    const nowSec = Math.floor(this.now() / 1000);
    const header = b64urlEncode(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
    const claims = b64urlEncode(
      enc.encode(JSON.stringify({ iss: account.clientEmail, scope: SCOPE, aud: account.tokenUri, iat: nowSec, exp: nowSec + 3600 })),
    );
    let key: CryptoKey;
    try {
      key = await account.key;
    } catch {
      this.account = undefined;
      throw new IntegrityConfigurationError("service account private key could not be imported");
    }
    const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(`${header}.${claims}`)));
    const assertion = `${header}.${claims}.${b64urlEncode(signature)}`;
    const response = await this.fetchFn(account.tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "manual",
    });
    if (!isSuccess(response)) {
      await drain(response);
      throw new IntegrityDecodeError(`Google token endpoint failed with HTTP ${response.status}`);
    }
    const body = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== "string" || !body.access_token) {
      throw new IntegrityDecodeError("Google token endpoint returned no access token");
    }
    const expiresIn = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 3600;
    this.cached = { token: body.access_token, expiresAtMs: this.now() + expiresIn * 1000 };
    return body.access_token;
  }

  private accessToken(force = false): Promise<string> {
    const cached = this.cached;
    if (!force && cached && this.now() < cached.expiresAtMs - REFRESH_MARGIN_MS) return Promise.resolve(cached.token);
    if (!this.inflight) {
      this.inflight = this.mint().finally(() => {
        this.inflight = undefined;
      });
    }
    return this.inflight;
  }

  private async post(url: string, body: unknown): Promise<Response> {
    const send = async (token: string) =>
      this.fetchFn(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        redirect: "manual",
      });
    let response = await send(await this.accessToken());
    if (response.status === 401) {
      await drain(response);
      this.cached = undefined;
      response = await send(await this.accessToken(true));
    }
    return response;
  }

  async decodeIntegrityToken(integrityToken: string, packageName: string): Promise<Record<string, any>> {
    let response: Response;
    try {
      response = await this.post(`${API}/${packageName}:decodeIntegrityToken`, { integrity_token: integrityToken });
    } catch (error) {
      if (error instanceof IntegrityConfigurationError || error instanceof IntegrityDecodeError) throw error;
      throw new IntegrityDecodeError("Google Play Integrity could not be reached");
    }
    if (!isSuccess(response)) {
      await drain(response);
      throw new IntegrityDecodeError(`Google Play Integrity decode failed with HTTP ${response.status}`);
    }
    let payload: unknown;
    try {
      payload = ((await response.json()) as Record<string, unknown>).tokenPayloadExternal;
    } catch {
      payload = undefined;
    }
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      throw new IntegrityDecodeError("Google response did not contain tokenPayloadExternal");
    }
    return payload as Record<string, any>;
  }

  /** Set the Device Recall bit. Any failure except bad configuration becomes trial_write_failed. */
  async writeRecallBit(integrityToken: string, packageName: string): Promise<void> {
    let response: Response;
    try {
      response = await this.post(`${API}/${packageName}/deviceRecall:write`, {
        integrityToken,
        newValues: { [RECALL_BIT]: true },
      });
    } catch (error) {
      if (error instanceof IntegrityConfigurationError) throw error;
      throw new TrialError("trial_write_failed", 503);
    }
    await drain(response);
    if (!isSuccess(response)) throw new TrialError("trial_write_failed", 503);
  }
}
