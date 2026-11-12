import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { b64urlDecode, b64urlEncode } from "../src/b64url";
import {
  derToRaw,
  grantMessage,
  importSigningKey,
  nonceHash,
  rawToDer,
  signGrant,
  TRIAL_DURATION_MS,
  verifyGrant,
} from "../src/grant";
import { TrialError } from "../src/errors";
import { NONCE, p256Pem } from "./helpers";

const vector = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "./fixtures/trial_vector.json"), "utf8"));

describe("nonceHash", () => {
  it("matches the cross-language vector", async () => {
    expect(await nonceHash(vector.nonce)).toBe(vector.nonceHash);
  });

  it.each(["", "short", "A".repeat(44), "has space 12345678901234", "A".repeat(22) + "\n", null, 7])(
    "rejects %j",
    async (bad) => {
      await expect(nonceHash(bad)).rejects.toMatchObject({ code: "trial_invalid_nonce", status: 400 });
    },
  );

  it("accepts the boundary lengths", async () => {
    await nonceHash("A".repeat(22));
    await nonceHash("a-_".repeat(15).slice(0, 43));
  });
});

describe("DER conversion", () => {
  const raw = (r: number[], s: number[]) => {
    const out = new Uint8Array(64);
    out.set(r, 32 - r.length);
    out.set(s, 64 - s.length);
    return out;
  };

  it("adds a leading zero when the high bit is set", () => {
    const der = rawToDer(raw([0x80, ...Array(31).fill(1)], [0xff, ...Array(31).fill(2)]));
    expect(der[0]).toBe(0x30);
    expect(der[1]).toBe(2 + 33 + 2 + 33);
    expect(der[2]).toBe(0x02);
    expect(der[3]).toBe(33);
    expect(der[4]).toBe(0);
    expect(der[5]).toBe(0x80);
  });

  it("strips leading zeros of short components", () => {
    const der = rawToDer(raw([0x01, 0x02], [0x7f]));
    expect(Array.from(der)).toEqual([0x30, 7, 0x02, 2, 0x01, 0x02, 0x02, 1, 0x7f]);
  });

  it("encodes a zero component as a single zero byte", () => {
    const der = rawToDer(raw([], [5]));
    expect(Array.from(der)).toEqual([0x30, 6, 0x02, 1, 0, 0x02, 1, 5]);
  });

  it("rejects raw signatures that are not 64 bytes", () => {
    expect(() => rawToDer(new Uint8Array(63))).toThrow();
  });

  it("round trips against Node's own DER signatures", () => {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const publicKey = createPublicKey(privateKey);
    for (let i = 0; i < 300; i++) {
      const msg = Buffer.from(`message-${i}`);
      const nodeDer = sign("sha256", msg, { key: privateKey, dsaEncoding: "der" });
      const nodeRaw = sign("sha256", msg, { key: privateKey, dsaEncoding: "ieee-p1363" });
      // Our DER encoding of a raw signature is byte-identical to a canonical DER encoding
      // of the same (r, s) and is accepted by Node's verifier.
      expect(verify("sha256", msg, { key: publicKey, dsaEncoding: "der" }, Buffer.from(rawToDer(nodeRaw)))).toBe(true);
      // Node's raw signature is a different random signature, so check decoding on its own DER.
      expect(verify("sha256", msg, { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(derToRaw(nodeDer)))).toBe(true);
      expect(Buffer.from(derToRaw(rawToDer(nodeRaw))).equals(nodeRaw)).toBe(true);
      expect(Buffer.from(rawToDer(derToRaw(nodeDer))).equals(nodeDer)).toBe(true);
    }
  });
});

describe("derToRaw strictness", () => {
  const good = () => Array.from(rawToDer(Uint8Array.from({ length: 64 }, (_, i) => (i % 31) + 1)));
  const bad = (bytes: number[]) => expect(() => derToRaw(Uint8Array.from(bytes))).toThrow();

  it("accepts the canonical encoding", () => {
    expect(() => derToRaw(Uint8Array.from(good()))).not.toThrow();
  });
  it("rejects empty, truncated and trailing-garbage input", () => {
    bad([]);
    bad([0x30]);
    bad(good().slice(0, -1));
    bad([...good(), 0]);
  });
  it("rejects a SEQUENCE length that disagrees with the buffer", () => {
    const g = good();
    bad([g[0], g[1] + 1, ...g.slice(2)]);
    bad([g[0], g[1] - 1, ...g.slice(2)]);
  });
  it("rejects long-form and non-minimal lengths", () => {
    const g = good();
    bad([0x30, 0x81, g[1], ...g.slice(2)]);
    bad([0x30, 0x82, 0, g[1], ...g.slice(2)]);
  });
  it("rejects INTEGER lengths that run past the buffer or leave no room for s", () => {
    bad([0x30, 6, 0x02, 0x7f, 1, 2, 0x02, 1, 5]);
    bad([0x30, 3, 0x02, 1, 5]);
    bad([0x30, 6, 0x02, 1, 5, 0x02, 4, 5]);
  });
  it("requires the two INTEGERs to exactly fill the SEQUENCE", () => {
    bad([0x30, 8, 0x02, 1, 5, 0x02, 1, 6, 0, 0]);
    bad([0x30, 4, 0x02, 1, 5, 0x03, 1]);
    bad([0x30, 5, 0x02, 1, 5, 0x02, 0]);
    bad([0x30, 9, 0x02, 1, 5, 0x02, 1, 6, 0x02, 1, 7]);
  });
  it("rejects wrong tags", () => {
    bad([0x31, 6, 0x02, 1, 5, 0x02, 1, 6]);
    bad([0x30, 6, 0x04, 1, 5, 0x02, 1, 6]);
    bad([0x30, 6, 0x02, 1, 5, 0x04, 1, 6]);
  });
  it("rejects negative and non-minimal INTEGERs", () => {
    bad([0x30, 6, 0x02, 1, 0x80, 0x02, 1, 6]);
    bad([0x30, 7, 0x02, 2, 0, 5, 0x02, 1, 6]);
    bad([0x30, 8, 0x02, 3, 0, 0, 0x81, 0x02, 1, 6]);
  });
  it("rejects components wider than 32 bytes", () => {
    const wide = [0x02, 34, 0x7f, ...new Array(33).fill(1)];
    bad([0x30, wide.length + 3, ...wide, 0x02, 1, 6]);
  });
  it("accepts the one required leading zero for a high-bit component", () => {
    const raw = derToRaw(Uint8Array.from([0x30, 7, 0x02, 2, 0, 0x80, 0x02, 1, 6]));
    expect(raw[31]).toBe(0x80);
    expect(raw[63]).toBe(6);
  });
});

describe("signGrant", () => {
  it("is verifiable by Node with a DER signature and binds every field", async () => {
    const { pem, publicKey } = p256Pem();
    const key = await importSigningKey(pem);
    const nh = await nonceHash(NONCE);
    const grant = await signGrant(key, {
      packageName: "com.nokialauncher",
      nonceHash: nh,
      issuedAtMs: 1_787_310_000_000,
      durationMs: TRIAL_DURATION_MS,
      keyId: "test-key-1",
    });
    expect(grant.v).toBe(1);
    expect(grant.durationMs).toBe(72 * 3600 * 1000);
    expect(Object.keys(grant)).toEqual(["v", "packageName", "nonceHash", "issuedAtMs", "durationMs", "keyId", "signature"]);
    expect(grant.signature).not.toMatch(/[=+/]/);
    const msg = grantMessage(grant.packageName, grant.nonceHash, grant.issuedAtMs, grant.durationMs, grant.keyId);
    const sig = Buffer.from(b64urlDecode(grant.signature));
    expect(verify("sha256", msg, { key: publicKey, dsaEncoding: "der" }, sig)).toBe(true);
    const tampered = grantMessage(grant.packageName, grant.nonceHash, grant.issuedAtMs + 1, grant.durationMs, grant.keyId);
    expect(verify("sha256", tampered, { key: publicKey, dsaEncoding: "der" }, sig)).toBe(false);
  });

  it("uses the exact message format", () => {
    expect(new TextDecoder().decode(grantMessage("p", "h", 5, 6, "k"))).toBe("nokia-trial-v1|p|h|5|6|k");
  });

  it("rejects a non-P-256 or garbage key as trial_unconfigured", async () => {
    const p384 = generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey.export({ type: "pkcs8", format: "pem" }) as string;
    await expect(importSigningKey(p384)).rejects.toMatchObject({ code: "trial_unconfigured", status: 503 });
    await expect(importSigningKey("not a pem")).rejects.toBeInstanceOf(TrialError);
    await expect(importSigningKey("")).rejects.toMatchObject({ code: "trial_unconfigured" });
  });

  it("accepts a PEM with literal backslash-n sequences (single-line secret form)", async () => {
    const { pem } = p256Pem();
    const escaped = pem.trim().replace(/\n/g, "\\n");
    expect(escaped).not.toContain("\n");
    await importSigningKey(escaped);
  });
});

describe("cross-language vector", () => {
  it("verifies with the Worker's own helper and with Node", async () => {
    expect(await verifyGrant(vector.publicKeyDerBase64Url, vector)).toBe(true);
    expect(await verifyGrant(vector.publicKeyDerBase64Url, { ...vector, issuedAtMs: vector.issuedAtMs + 1 })).toBe(false);
    const msg = grantMessage(vector.packageName, vector.nonceHash, vector.issuedAtMs, vector.durationMs, vector.keyId);
    const pub = createPublicKey({ key: Buffer.from(b64urlDecode(vector.publicKeyDerBase64Url)), format: "der", type: "spki" });
    expect(verify("sha256", msg, { key: pub, dsaEncoding: "der" }, Buffer.from(b64urlDecode(vector.signature)))).toBe(true);
  });

  it("a Worker-signed grant verifies with the Worker helper", async () => {
    const { pem, publicDer } = p256Pem();
    const grant = await signGrant(await importSigningKey(pem), {
      packageName: "com.nokialauncher",
      nonceHash: "x",
      issuedAtMs: 9,
      durationMs: 10,
      keyId: "k",
    });
    expect(await verifyGrant(b64urlEncode(publicDer), grant)).toBe(true);
  });
});

const workerVector = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "./fixtures/worker_vector.json"), "utf8"));

describe("Worker-signed cross-language vector", () => {
  it("is a Worker signGrant output with the expected fields and no private key material", () => {
    expect(Object.keys(workerVector).sort()).toEqual(
      ["durationMs", "issuedAtMs", "keyId", "nonce", "nonceHash", "packageName", "publicKeyDerBase64Url", "signature", "v"].sort(),
    );
    expect(workerVector.keyId).toBe("worker-key-1");
    expect(workerVector.packageName).toBe("com.nokialauncher");
    expect(workerVector.durationMs).toBe(TRIAL_DURATION_MS);
    expect(JSON.stringify(workerVector)).not.toMatch(/PRIVATE|"d"/);
  });

  it("verifies with Node's DER verifier and the nonce hashes to nonceHash", async () => {
    expect(await nonceHash(workerVector.nonce)).toBe(workerVector.nonceHash);
    const msg = grantMessage(workerVector.packageName, workerVector.nonceHash, workerVector.issuedAtMs, workerVector.durationMs, workerVector.keyId);
    const pub = createPublicKey({ key: Buffer.from(b64urlDecode(workerVector.publicKeyDerBase64Url)), format: "der", type: "spki" });
    expect(verify("sha256", msg, { key: pub, dsaEncoding: "der" }, Buffer.from(b64urlDecode(workerVector.signature)))).toBe(true);
    const tampered = grantMessage(workerVector.packageName, workerVector.nonceHash, workerVector.issuedAtMs + 1, workerVector.durationMs, workerVector.keyId);
    expect(verify("sha256", tampered, { key: pub, dsaEncoding: "der" }, Buffer.from(b64urlDecode(workerVector.signature)))).toBe(false);
    expect(await verifyGrant(workerVector.publicKeyDerBase64Url, workerVector)).toBe(true);
  });

  it("is identical to the copy shared with the backend tests", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const shared = resolve(here, "../../backend/tests/fixtures/worker_vector.json");
    expect(readFileSync(shared, "utf8")).toBe(readFileSync(resolve(here, "./fixtures/worker_vector.json"), "utf8"));
  });
});
