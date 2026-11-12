import { b64urlDecode, b64urlEncode } from "./b64url";
import { IntegrityConfigurationError, IntegrityValidationError } from "./errors";

const enc = new TextEncoder();
const TTL_MS = 300_000;

const hmacKeys = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = hmacKeys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    hmacKeys.set(secret, key);
    if (hmacKeys.size > 4) hmacKeys.delete(hmacKeys.keys().next().value as string);
  }
  return key;
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

export async function createChallenge(action: string, secret: string, nowMs: number = Date.now()): Promise<string> {
  if (!action || action.length > 80) {
    throw new IntegrityValidationError("action must contain 1 to 80 characters");
  }
  if (secret.length < 24) {
    throw new IntegrityConfigurationError("PLAY_INTEGRITY_CHALLENGE_SECRET must contain at least 24 characters");
  }
  const nonce = b64urlEncode(crypto.getRandomValues(new Uint8Array(18)));
  // Keys in sorted order, matching the Python reference (sort_keys=True).
  const claims = { action, expiresAtMillis: nowMs + TTL_MS, issuedAtMillis: nowMs, nonce };
  const encoded = b64urlEncode(enc.encode(JSON.stringify(claims)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(encoded));
  return `${encoded}.${b64urlEncode(new Uint8Array(sig))}`;
}

export async function verifyChallenge(
  challenge: string,
  secret: string,
  nowMs: number = Date.now(),
): Promise<Record<string, unknown>> {
  if (secret.length < 24) {
    throw new IntegrityValidationError("challenge secret is not configured securely");
  }
  const dot = challenge.indexOf(".");
  if (dot < 0) throw new IntegrityValidationError("challenge format is invalid");
  const encodedClaims = challenge.slice(0, dot);
  let supplied: Uint8Array;
  try {
    supplied = b64urlDecode(challenge.slice(dot + 1));
  } catch {
    throw new IntegrityValidationError("challenge format is invalid");
  }
  const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), supplied, enc.encode(encodedClaims));
  if (!ok) throw new IntegrityValidationError("challenge signature is invalid");
  let claims: unknown;
  try {
    claims = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(b64urlDecode(encodedClaims)));
  } catch {
    throw new IntegrityValidationError("challenge format is invalid");
  }
  if (typeof claims !== "object" || claims === null || Array.isArray(claims)) {
    throw new IntegrityValidationError("challenge format is invalid");
  }
  const expires = Number((claims as Record<string, unknown>).expiresAtMillis ?? 0);
  if (!Number.isFinite(expires) || nowMs > expires) {
    throw new IntegrityValidationError("challenge has expired");
  }
  return claims as Record<string, unknown>;
}

export async function buildRequestHash(challenge: string): Promise<string> {
  return b64urlEncode(await sha256(enc.encode(challenge)));
}

export async function issueIntegrityChallenge(
  action: string,
  opts: { secret: string; cloudProjectNumber: string; nowMs?: number },
): Promise<{ cloudProjectNumber: string; challenge: string; requestHash: string }> {
  const projectNumber = String(opts.cloudProjectNumber).trim();
  if (!/^[0-9]+$/.test(projectNumber)) {
    throw new IntegrityConfigurationError("PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER must be numeric");
  }
  const challenge = await createChallenge(action, opts.secret, opts.nowMs);
  return { cloudProjectNumber: projectNumber, challenge, requestHash: await buildRequestHash(challenge) };
}
