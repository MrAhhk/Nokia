import { issueIntegrityChallenge } from "./challenge";
import { corsOrigins, packageName, trialEnabled, trialKeyId, type Env } from "./config";
import { IntegrityConfigurationError, IntegrityDecodeError, IntegrityValidationError, TrialError } from "./errors";
import { GoogleClient } from "./google";
import { importSigningKey } from "./grant";
import { verifyTrialToken } from "./integrity";
import { D1TrialStore } from "./store";
import { TrialService, type TrialServiceLike } from "./trial";

export type { Env };

const MAX_BODY_BYTES = 32 * 1024;
const CLEANUP_INTERVAL_MS = 3_600_000;
const ALLOWED_METHODS = "POST, OPTIONS";
const ROUTES = new Set(["/api/integrity/challenge", "/api/trial/eligibility", "/api/trial/start"]);

export type ServiceFactory = (env: Env) => Promise<TrialServiceLike>;

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(detail);
  }
}

// ---- default wiring (module memory survives across requests within an isolate) ----

const signingKeys = new Map<string, Promise<CryptoKey>>();
const googleClients = new Map<string, GoogleClient>();

function cachedSigningKey(pem: string): Promise<CryptoKey> {
  let key = signingKeys.get(pem);
  if (!key) {
    key = importSigningKey(pem);
    signingKeys.set(pem, key);
    key.catch(() => signingKeys.delete(pem));
    if (signingKeys.size > 2) signingKeys.delete(signingKeys.keys().next().value as string);
  }
  return key;
}

function cachedGoogleClient(json: string): GoogleClient {
  let client = googleClients.get(json);
  if (!client) {
    client = new GoogleClient({ serviceAccountJson: json });
    googleClients.set(json, client);
    if (googleClients.size > 2) googleClients.delete(googleClients.keys().next().value as string);
  }
  return client;
}

export const defaultFactory: ServiceFactory = async (env) => {
  // Fail closed BEFORE any recall write: a bad key id would make the app reject every grant after the trial was burned.
  const keyId = trialKeyId(env);
  if (!env.DB || !keyId || !env.TRIAL_SIGNING_KEY_PEM) throw new TrialError("trial_unconfigured", 503);
  const signingKey = await cachedSigningKey(env.TRIAL_SIGNING_KEY_PEM);
  const google = cachedGoogleClient(env.PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON ?? "");
  const pkg = packageName(env);
  const secret = env.PLAY_INTEGRITY_CHALLENGE_SECRET ?? "";
  return new TrialService({
    store: new D1TrialStore(env.DB),
    packageName: pkg,
    signingKey,
    keyId,
    verify: (token, challenge, action) =>
      verifyTrialToken(token, challenge, {
        secret,
        packageName: pkg,
        expectedAction: action,
        decode: (t, p) => google.decodeIntegrityToken(t, p),
      }),
    writeRecall: (token) => google.writeRecallBit(token, pkg),
  });
};

// ---- HTTP helpers ----

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin");
  const headers: Record<string, string> = { Vary: "Origin" };
  if (origin && corsOrigins(env).includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function respond(request: Request, env: Env, status: number, body: unknown, extra: Record<string, string> = {}): Response {
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store", ...corsHeaders(request, env), ...extra });
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

async function readBody(request: Request): Promise<string> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large");
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new HttpError(413, "payload_too_large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** Strict object validation: exactly these keys, each a string with a length range. */
function parseStrict(text: string, fields: Record<string, [number, number]>): Record<string, string> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new HttpError(422, "invalid_request");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(422, "invalid_request");
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== Object.keys(fields).length) throw new HttpError(422, "invalid_request");
  const out: Record<string, string> = {};
  for (const [name, [min, max]] of Object.entries(fields)) {
    const field = record[name];
    if (typeof field !== "string" || field.length < min || field.length > max) throw new HttpError(422, "invalid_request");
    out[name] = field;
  }
  return out;
}

function mapError(error: unknown): { status: number; detail: string } {
  if (error instanceof HttpError) return { status: error.status, detail: error.detail };
  if (error instanceof TrialError) return { status: error.status, detail: error.code };
  if (error instanceof IntegrityValidationError) return { status: 400, detail: error.message };
  if (error instanceof IntegrityConfigurationError) return { status: 503, detail: error.message };
  if (error instanceof IntegrityDecodeError) return { status: 502, detail: error.message };
  // Never log the message: it could carry a token or key fragment.
  console.error("unexpected error", error instanceof Error ? error.name : typeof error);
  return { status: 500, detail: "internal_error" };
}

/**
 * Per-IP limit before any body parsing or Google call, so unauthenticated traffic cannot burn the Play Integrity quota.
 * Fails open if the limiter itself errors (an outage there must not lock every user out of the trial).
 */
async function withinRateLimit(request: Request, env: Env): Promise<boolean> {
  if (!env.RATE_LIMITER) return true;
  const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
  try {
    return (await env.RATE_LIMITER.limit({ key })).success;
  } catch {
    console.error("rate limiter unavailable");
    return true;
  }
}

// ---- worker ----

export function createWorker(factory: ServiceFactory, options: { now?: () => number } = {}) {
  const now = options.now ?? Date.now;
  let lastCleanup = 0;

  const maybeCleanup = (env: Env, ctx: ExecutionContext) => {
    const t = now();
    if (!env.DB || t - lastCleanup < CLEANUP_INTERVAL_MS) return;
    lastCleanup = t;
    ctx.waitUntil(new D1TrialStore(env.DB).cleanup(t).then(
      () => undefined,
      () => undefined,
    ));
  };

  async function route(request: Request, env: Env, ctx: ExecutionContext, path: string): Promise<Response> {
    if (request.method === "OPTIONS") {
      const origin = request.headers.get("Origin");
      const allowed = origin !== null && corsOrigins(env).includes(origin);
      const extra: Record<string, string> = allowed
        ? { "Access-Control-Allow-Methods": ALLOWED_METHODS, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" }
        : {};
      return respond(request, env, 204, null, extra);
    }
    if (request.method !== "POST") {
      return respond(request, env, 405, { detail: "method_not_allowed" }, { Allow: ALLOWED_METHODS });
    }
    const text = await readBody(request);
    if (path === "/api/integrity/challenge") {
      const { action } = parseStrict(text, { action: [1, 80] });
      const issued = await issueIntegrityChallenge(action, {
        secret: env.PLAY_INTEGRITY_CHALLENGE_SECRET ?? "",
        cloudProjectNumber: env.PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER ?? "",
      });
      return respond(request, env, 200, issued);
    }
    if (path === "/api/trial/eligibility") {
      const body = parseStrict(text, { integrityToken: [1, 16_384], challenge: [1, 2_048] });
      const service = await factory(env);
      return respond(request, env, 200, await service.eligibility(body.integrityToken, body.challenge));
    }
    const body = parseStrict(text, { integrityToken: [1, 16_384], challenge: [1, 2_048], nonce: [22, 43] });
    const service = await factory(env);
    const grant = await service.start(body.integrityToken, body.challenge, body.nonce);
    maybeCleanup(env, ctx);
    return respond(request, env, 200, grant);
  }

  return {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      try {
        // The flag gates everything, before any parsing or remote work.
        if (!trialEnabled(env)) throw new HttpError(404, "trial_disabled");
        const path = new URL(request.url).pathname;
        if (!ROUTES.has(path)) throw new HttpError(404, "not_found");
        if (request.method !== "OPTIONS" && !(await withinRateLimit(request, env))) {
          return respond(request, env, 429, { detail: "rate_limited" }, { "Retry-After": "60" });
        }
        return await route(request, env, ctx, path);
      } catch (error) {
        const { status, detail } = mapError(error);
        return respond(request, env, status, { detail });
      }
    },

    async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
      if (!env.DB) return;
      await new D1TrialStore(env.DB).cleanup(now());
    },
  };
}

export default createWorker(defaultFactory);
