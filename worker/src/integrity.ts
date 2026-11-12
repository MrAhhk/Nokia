import { buildRequestHash, verifyChallenge } from "./challenge";
import { IntegrityValidationError } from "./errors";

export const RECALL_BIT = "bitFirst";

/**
 * Play Integrity standard tokens are compact JWE (5 segments) / nested JWS (3 segments) strings of
 * dot-separated base64url segments. Reject anything else before spending a Google decode quota unit.
 */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){2,4}$/;
const TOKEN_MIN = 100;
const TOKEN_MAX = 16_384;

export function looksLikeIntegrityToken(token: unknown): boolean {
  return typeof token === "string" && token.length >= TOKEN_MIN && token.length <= TOKEN_MAX && TOKEN_SHAPE.test(token);
}

export interface TrialVerdict {
  meetsDeviceIntegrity: boolean;
  licensed: boolean;
  recallBitSet: boolean;
  /** The signed, server-issued challenge nonce; consumed once by trial start. */
  challengeNonce: string;
}

type Obj = Record<string, any>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});

export function parseIntegrityPayload(
  payload: Obj,
  opts: { expectedPackage: string; expectedRequestHash: string; nowMs?: number; freshnessWindowMs?: number },
) {
  const details = obj(payload.requestDetails);
  if (details.requestPackageName !== opts.expectedPackage) {
    throw new IntegrityValidationError("integrity package name does not match");
  }
  if (details.requestHash !== opts.expectedRequestHash) {
    throw new IntegrityValidationError("integrity request hash does not match");
  }
  const raw = details.timestampMillis;
  let timestamp = NaN;
  if (typeof raw === "number" && Number.isFinite(raw)) timestamp = Math.trunc(raw);
  else if (typeof raw === "string" && /^\s*-?\d+\s*$/.test(raw)) timestamp = Number(raw);
  if (!Number.isFinite(timestamp)) {
    throw new IntegrityValidationError("integrity timestamp is missing or invalid");
  }
  const age = (opts.nowMs ?? Date.now()) - timestamp;
  if (age > (opts.freshnessWindowMs ?? 120_000) || age < -30_000) {
    throw new IntegrityValidationError("integrity token is outside the freshness window");
  }
  const device = obj(payload.deviceIntegrity);
  const labels: string[] = Array.isArray(device.deviceRecognitionVerdict) ? device.deviceRecognitionVerdict : [];
  return {
    requestDetails: { actionBound: true, timestampMillis: timestamp },
    deviceIntegrity: {
      labels,
      meetsBasicIntegrity: labels.includes("MEETS_BASIC_INTEGRITY"),
      meetsDeviceIntegrity: labels.includes("MEETS_DEVICE_INTEGRITY"),
      meetsStrongIntegrity: labels.includes("MEETS_STRONG_INTEGRITY"),
    },
  };
}

export async function verifyTrialToken(
  integrityToken: string,
  challenge: string,
  opts: {
    secret: string;
    packageName: string;
    expectedAction: string;
    decode: (integrityToken: string, packageName: string) => Promise<Obj>;
    nowMs?: number;
  },
): Promise<TrialVerdict> {
  const claims = await verifyChallenge(challenge, opts.secret, opts.nowMs);
  if (claims.action !== opts.expectedAction) {
    throw new IntegrityValidationError("challenge action does not match");
  }
  const challengeNonce = claims.nonce;
  if (typeof challengeNonce !== "string" || !challengeNonce) {
    throw new IntegrityValidationError("challenge format is invalid");
  }
  if (!looksLikeIntegrityToken(integrityToken)) throw new IntegrityValidationError("invalid_request");
  const payload = await opts.decode(integrityToken, opts.packageName);
  const normalized = parseIntegrityPayload(payload, {
    expectedPackage: opts.packageName,
    expectedRequestHash: await buildRequestHash(challenge),
    nowMs: opts.nowMs,
  });
  const recall = obj(obj(payload.deviceIntegrity).deviceRecall);
  const values = obj(recall.values);
  return {
    meetsDeviceIntegrity: normalized.deviceIntegrity.meetsDeviceIntegrity,
    licensed: obj(payload.accountDetails).appLicensingVerdict === "LICENSED",
    recallBitSet: values[RECALL_BIT] === true,
    challengeNonce,
  };
}
