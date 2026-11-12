import { generateKeyPairSync, type KeyObject } from "node:crypto";

export const NOW = 1_787_310_000_000;
export const NONCE = "AAAAAAAAAAAAAAAAAAAAAA";
export const OTHER = "BBBBBBBBBBBBBBBBBBBBBB";
export const PACKAGE = "com.nokialauncher";
export const SECRET = "s".repeat(32);

export function p256Pem(): { pem: string; publicDer: Buffer; publicKey: KeyObject } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return {
    pem: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
    publicDer: publicKey.export({ type: "spki", format: "der" }) as Buffer,
    publicKey,
  };
}

export function payloadFor(requestHash: string, overrides: Record<string, unknown> = {}, now = NOW): Record<string, any> {
  return {
    requestDetails: {
      requestPackageName: PACKAGE,
      requestHash,
      timestampMillis: String(now),
    },
    deviceIntegrity: {
      deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"],
      deviceRecall: { values: {}, writeDates: {} },
    },
    accountDetails: { appLicensingVerdict: "LICENSED" },
    ...overrides,
  };
}

/** A well-shaped Play Integrity token (5 base64url segments, like a compact JWE); not a real token. */
export const TOKEN = ["eyJhbGciOiJBMjU2S1ciLCJlbmMiOiJBMjU2R0NNIn0", "A".repeat(40), "B".repeat(16), "C".repeat(60), "D".repeat(22)].join(".");
