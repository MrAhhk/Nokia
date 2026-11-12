import { describe, expect, it } from "vitest";
import { b64urlDecode, b64urlEncode } from "../src/b64url";
import { buildRequestHash, createChallenge, issueIntegrityChallenge, verifyChallenge } from "../src/challenge";
import { NOW, SECRET } from "./helpers";

describe("challenge", () => {
  it("round trips claims with a 300 s expiry and sorted keys", async () => {
    const challenge = await createChallenge("trial-start", SECRET, NOW);
    const [claimsPart] = challenge.split(".");
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(claimsPart)));
    expect(Object.keys(claims)).toEqual(["action", "expiresAtMillis", "issuedAtMillis", "nonce"]);
    expect(claims.expiresAtMillis).toBe(NOW + 300_000);
    expect(claims.issuedAtMillis).toBe(NOW);
    expect(claims.nonce).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(await verifyChallenge(challenge, SECRET, NOW)).toEqual(claims);
  });

  it("is rejected after expiry but valid at the boundary", async () => {
    const challenge = await createChallenge("a", SECRET, NOW);
    await verifyChallenge(challenge, SECRET, NOW + 300_000);
    await expect(verifyChallenge(challenge, SECRET, NOW + 300_001)).rejects.toThrow("challenge has expired");
  });

  it("rejects tampering of claims or signature", async () => {
    const challenge = await createChallenge("a", SECRET, NOW);
    const [claims, sig] = challenge.split(".");
    const forged = b64urlEncode(new TextEncoder().encode(JSON.stringify({ action: "b", expiresAtMillis: NOW + 1e9 })));
    await expect(verifyChallenge(`${forged}.${sig}`, SECRET, NOW)).rejects.toThrow("challenge signature is invalid");
    await expect(verifyChallenge(`${claims}.${sig.slice(0, -2)}AA`, SECRET, NOW)).rejects.toThrow("signature is invalid");
    await expect(verifyChallenge(challenge, "t".repeat(32), NOW)).rejects.toThrow("signature is invalid");
  });

  it("rejects malformed challenges", async () => {
    await expect(verifyChallenge("nodot", SECRET, NOW)).rejects.toThrow("challenge format is invalid");
    await expect(verifyChallenge("%%%.%%%", SECRET, NOW)).rejects.toThrow("challenge format is invalid");
  });

  it("rejects a validly signed but non-JSON body", async () => {
    const body = b64urlEncode(new TextEncoder().encode("not json"));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = b64urlEncode(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))));
    await expect(verifyChallenge(`${body}.${sig}`, SECRET, NOW)).rejects.toThrow("challenge format is invalid");
  });

  it("requires a secret of at least 24 characters", async () => {
    await expect(createChallenge("a", "short", NOW)).rejects.toMatchObject({ name: "IntegrityConfigurationError" });
    await expect(verifyChallenge("x.y", "short", NOW)).rejects.toThrow("not configured securely");
  });

  it("validates the action length", async () => {
    await expect(createChallenge("", SECRET, NOW)).rejects.toThrow("action must contain 1 to 80 characters");
    await expect(createChallenge("a".repeat(81), SECRET, NOW)).rejects.toThrow("action must contain");
    await createChallenge("a".repeat(80), SECRET, NOW);
  });

  it("request hash is unpadded base64url SHA-256 of the challenge text", async () => {
    expect(await buildRequestHash("abc")).toBe("ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0");
  });

  it("issues {cloudProjectNumber, challenge, requestHash}", async () => {
    const out = await issueIntegrityChallenge("trial-start", { secret: SECRET, cloudProjectNumber: " 123456 ", nowMs: NOW });
    expect(Object.keys(out).sort()).toEqual(["challenge", "cloudProjectNumber", "requestHash"]);
    expect(out.cloudProjectNumber).toBe("123456");
    expect(out.requestHash).toBe(await buildRequestHash(out.challenge));
    await expect(
      issueIntegrityChallenge("trial-start", { secret: SECRET, cloudProjectNumber: "12ab", nowMs: NOW }),
    ).rejects.toMatchObject({ name: "IntegrityConfigurationError" });
  });
});
