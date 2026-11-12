import { b64urlDecode, b64urlEncode } from "./b64url";
import { TrialError } from "./errors";

export const TRIAL_DURATION_MS = 72 * 60 * 60 * 1000;
export const GRANT_VERSION = 1;
export const GRANT_PREFIX = "nokia-trial-v1";
const NONCE = /^[A-Za-z0-9_-]{22,43}$/;

export interface Grant {
  v: number;
  packageName: string;
  nonceHash: string;
  issuedAtMs: number;
  durationMs: number;
  keyId: string;
  signature: string;
}

export async function nonceHash(nonce: unknown): Promise<string> {
  if (typeof nonce !== "string" || !NONCE.test(nonce) || nonce.includes("\n")) {
    throw new TrialError("trial_invalid_nonce", 400);
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce));
  return b64urlEncode(new Uint8Array(digest));
}

export function grantMessage(
  packageName: string,
  nonceHashValue: string,
  issuedAtMs: number,
  durationMs: number,
  keyId: string,
): Uint8Array {
  return new TextEncoder().encode(`${GRANT_PREFIX}|${packageName}|${nonceHashValue}|${issuedAtMs}|${durationMs}|${keyId}`);
}

function derInteger(component: Uint8Array): number[] {
  let start = 0;
  while (start < component.length - 1 && component[start] === 0) start++;
  const body = Array.from(component.subarray(start));
  if (body[0] & 0x80) body.unshift(0);
  return [0x02, body.length, ...body];
}

/** Convert a WebCrypto raw r||s (64 bytes) ECDSA P-256 signature to ASN.1 DER. */
export function rawToDer(raw: Uint8Array): Uint8Array {
  if (raw.length !== 64) throw new Error("raw P-256 signature must be 64 bytes");
  const r = derInteger(raw.subarray(0, 32));
  const s = derInteger(raw.subarray(32));
  // Maximum content is 2 * (2 + 33) = 70 bytes, so the length always fits one byte.
  return Uint8Array.from([0x30, r.length + s.length, ...r, ...s]);
}

/**
 * Inverse of rawToDer: strictly parse a DER ECDSA P-256 signature into 64-byte r||s.
 * Every length is bounds-checked, the two INTEGERs must exactly fill the SEQUENCE, and
 * non-minimal or negative encodings are rejected (this is the test-side proof of Android compatibility).
 */
export function derToRaw(der: Uint8Array): Uint8Array {
  const fail = (): never => {
    throw new Error("invalid DER signature");
  };
  // SEQUENCE header: a P-256 signature body is at most 70 bytes, so only the short length form is valid.
  if (der.length < 8 || der[0] !== 0x30) return fail();
  const seqLen = der[1];
  if (seqLen & 0x80) return fail();
  if (2 + seqLen !== der.length) return fail();
  const out = new Uint8Array(64);
  let i = 2;
  for (let part = 0; part < 2; part++) {
    if (i + 2 > der.length || der[i] !== 0x02) return fail();
    const len = der[i + 1];
    i += 2;
    if (len === 0 || len & 0x80 || i + len > der.length) return fail();
    let comp = der.subarray(i, i + len);
    i += len;
    if (comp[0] & 0x80) return fail(); // negative
    if (comp.length > 1 && comp[0] === 0 && !(comp[1] & 0x80)) return fail(); // non-minimal
    if (comp[0] === 0 && comp.length > 1) comp = comp.subarray(1);
    if (comp.length > 32) return fail();
    out.set(comp, part * 32 + 32 - comp.length);
  }
  if (i !== der.length) return fail();
  return out;
}

export async function importSigningKey(pem: string): Promise<CryptoKey> {
  try {
    const text = pem.replace(/\\n/g, "\n").trim();
    const match = /^-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----$/.exec(text);
    if (!match) throw new Error("not a PKCS8 PEM");
    const der = b64urlDecode(match[1].replace(/\s+/g, "").replace(/\+/g, "-").replace(/\//g, "_"));
    return await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  } catch {
    throw new TrialError("trial_unconfigured", 503);
  }
}

export async function signGrant(
  key: CryptoKey,
  fields: { packageName: string; nonceHash: string; issuedAtMs: number; durationMs: number; keyId: string },
): Promise<Grant> {
  const message = grantMessage(fields.packageName, fields.nonceHash, fields.issuedAtMs, fields.durationMs, fields.keyId);
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, message));
  return {
    v: GRANT_VERSION,
    packageName: fields.packageName,
    nonceHash: fields.nonceHash,
    issuedAtMs: fields.issuedAtMs,
    durationMs: fields.durationMs,
    keyId: fields.keyId,
    signature: b64urlEncode(rawToDer(raw)),
  };
}

/** Verify a grant the way the Android app does, given the X.509 DER public key (base64url). */
export async function verifyGrant(publicKeyDerB64Url: string, grant: Grant): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "spki",
    b64urlDecode(publicKeyDerB64Url),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const message = grantMessage(grant.packageName, grant.nonceHash, grant.issuedAtMs, grant.durationMs, grant.keyId);
  try {
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, derToRaw(b64urlDecode(grant.signature)), message);
  } catch {
    return false;
  }
}
