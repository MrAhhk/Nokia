import { describe, expect, it } from "vitest";
import { buildRequestHash, createChallenge } from "../src/challenge";
import { parseIntegrityPayload, verifyTrialToken } from "../src/integrity";
import { NOW, PACKAGE, SECRET, TOKEN, payloadFor } from "./helpers";

const HASH = "request-hash";
const parse = (payload: any, now = NOW) =>
  parseIntegrityPayload(payload, { expectedPackage: PACKAGE, expectedRequestHash: HASH, nowMs: now });

describe("parseIntegrityPayload", () => {
  it("accepts a valid payload and normalizes labels", () => {
    const out = parse(payloadFor(HASH));
    expect(out.deviceIntegrity.meetsDeviceIntegrity).toBe(true);
    expect(out.deviceIntegrity.meetsBasicIntegrity).toBe(false);
    expect(out.requestDetails.timestampMillis).toBe(NOW);
  });

  it("rejects the wrong package and request hash", () => {
    const wrongPkg = payloadFor(HASH);
    wrongPkg.requestDetails.requestPackageName = "evil.app";
    expect(() => parse(wrongPkg)).toThrow("integrity package name does not match");
    expect(() => parse(payloadFor("other"))).toThrow("integrity request hash does not match");
  });

  it("enforces the freshness window of -30 s .. +120 s", () => {
    parse(payloadFor(HASH), NOW + 120_000);
    parse(payloadFor(HASH), NOW - 30_000);
    expect(() => parse(payloadFor(HASH), NOW + 120_001)).toThrow("outside the freshness window");
    expect(() => parse(payloadFor(HASH), NOW - 30_001)).toThrow("outside the freshness window");
  });

  it("rejects a missing or invalid timestamp", () => {
    const p = payloadFor(HASH);
    delete p.requestDetails.timestampMillis;
    expect(() => parse(p)).toThrow("timestamp is missing or invalid");
    p.requestDetails.timestampMillis = "abc";
    expect(() => parse(p)).toThrow("timestamp is missing or invalid");
  });

  it("reports missing device labels without throwing", () => {
    const out = parse(payloadFor(HASH, { deviceIntegrity: {} }));
    expect(out.deviceIntegrity.meetsDeviceIntegrity).toBe(false);
  });
});

async function verifyWith(payload: any, expectedAction = "trial-start", action = "trial-start") {
  const challenge = await createChallenge(action, SECRET, NOW);
  const body = { ...payload, requestDetails: { ...payload.requestDetails, requestHash: await buildRequestHash(challenge) } };
  return verifyTrialToken(TOKEN, challenge, {
    secret: SECRET,
    packageName: PACKAGE,
    expectedAction,
    decode: async () => body,
    nowMs: NOW,
  });
}

describe("verifyTrialToken", () => {
  it("returns the three verdict flags", async () => {
    const verdict = await verifyWith(payloadFor(HASH));
    expect(verdict).toEqual({ meetsDeviceIntegrity: true, licensed: true, recallBitSet: false, challengeNonce: expect.stringMatching(/^[A-Za-z0-9_-]{24}$/) });
  });

  it("exposes the signed challenge nonce", async () => {
    const challenge = await createChallenge("trial-start", SECRET, NOW);
    const claims = JSON.parse(Buffer.from(challenge.split(".")[0], "base64url").toString());
    const verdict = await verifyTrialToken(TOKEN, challenge, {
      secret: SECRET,
      packageName: PACKAGE,
      expectedAction: "trial-start",
      decode: async () => payloadFor(await buildRequestHash(challenge)),
      nowMs: NOW,
    });
    expect(verdict.challengeNonce).toBe(claims.nonce);
  });

  it("requires the matching challenge action", async () => {
    await expect(verifyWith(payloadFor(HASH), "trial-eligibility", "trial-start")).rejects.toThrow("challenge action does not match");
  });

  it("reads the recall bit only when exactly true", async () => {
    const set = payloadFor(HASH);
    set.deviceIntegrity.deviceRecall = { values: { bitFirst: true }, writeDates: { yyyymmFirst: 202611 } };
    expect((await verifyWith(set)).recallBitSet).toBe(true);
    const unset = payloadFor(HASH);
    unset.deviceIntegrity.deviceRecall = { values: { bitFirst: false } };
    expect((await verifyWith(unset)).recallBitSet).toBe(false);
    const empty = payloadFor(HASH);
    empty.deviceIntegrity.deviceRecall = { values: {}, writeDates: {} };
    expect((await verifyWith(empty)).recallBitSet).toBe(false);
    const truthy = payloadFor(HASH);
    truthy.deviceIntegrity.deviceRecall = { values: { bitFirst: "true" } };
    expect((await verifyWith(truthy)).recallBitSet).toBe(false);
  });

  it.each(["UNLICENSED", "UNEVALUATED"])("treats %s as not licensed", async (verdict) => {
    const p = payloadFor(HASH, { accountDetails: { appLicensingVerdict: verdict } });
    expect((await verifyWith(p)).licensed).toBe(false);
  });

  it("treats missing MEETS_DEVICE_INTEGRITY as not meeting device integrity", async () => {
    const p = payloadFor(HASH);
    p.deviceIntegrity.deviceRecognitionVerdict = ["MEETS_BASIC_INTEGRITY"];
    expect((await verifyWith(p)).meetsDeviceIntegrity).toBe(false);
  });

  it("rejects a tampered challenge before decoding", async () => {
    let decoded = false;
    await expect(
      verifyTrialToken(TOKEN, "bad.sig", {
        secret: SECRET,
        packageName: PACKAGE,
        expectedAction: "trial-start",
        decode: async () => {
          decoded = true;
          return {};
        },
        nowMs: NOW,
      }),
    ).rejects.toThrow();
    expect(decoded).toBe(false);
  });
});

describe("integrity token shape guard", () => {
  const seg = (n: number) => "A".repeat(n);
  const run = async (token: string, challengeOverride?: string) => {
    let decoded = 0;
    const challenge = challengeOverride ?? (await createChallenge("trial-start", SECRET, NOW));
    const result = verifyTrialToken(token, challenge, {
      secret: SECRET,
      packageName: PACKAGE,
      expectedAction: "trial-start",
      decode: async () => {
        decoded++;
        return payloadFor(await buildRequestHash(challenge));
      },
      nowMs: NOW,
    });
    return { result, decoded: () => decoded };
  };

  it.each([
    ["empty", ""],
    ["no dots", seg(200)],
    ["spaces", `${seg(60)}.${seg(60)} .${seg(60)}`],
    ["unicode", `${seg(60)}.${seg(60)}.\u00e9${seg(60)}`],
    ["two segments", `${seg(60)}.${seg(60)}`],
    ["six segments", Array(6).fill(seg(40)).join(".")],
    ["empty segment", `${seg(60)}..${seg(60)}`],
    ["too short", "a.b.c"],
    ["oversized", Array(3).fill(seg(6000)).join(".")],
    ["trailing newline", `${TOKEN}\n`],
    ["padding char", `${seg(60)}.${seg(60)}.${seg(60)}=`],
  ])("rejects %s with invalid_request and never decodes", async (_name, token) => {
    const { result, decoded } = await run(token);
    await expect(result).rejects.toMatchObject({ name: "IntegrityValidationError", message: "invalid_request" });
    expect(decoded()).toBe(0);
  });

  it.each([3, 4, 5])("accepts a %i segment token and decodes it", async (n) => {
    const token = Array(n).fill(seg(50)).join(".");
    const { result, decoded } = await run(token);
    await expect(result).resolves.toMatchObject({ meetsDeviceIntegrity: true });
    expect(decoded()).toBe(1);
  });

  it("accepts the fixture token and the 16384 boundary", async () => {
    const fixture = await run(TOKEN);
    await fixture.result;
    expect(fixture.decoded()).toBe(1);
    const big = Array(3).fill(seg(5460)).join(".");
    expect(big.length).toBeLessThanOrEqual(16_384);
    const { result, decoded } = await run(big);
    await result;
    expect(decoded()).toBe(1);
  });

  it("verifies the challenge HMAC before the shape check", async () => {
    const { result, decoded } = await run("not a token", "bad.sig");
    const error = await result.then(
      () => null,
      (e) => e,
    );
    expect(error).not.toBeNull();
    expect(error.message).not.toBe("invalid_request");
    expect(decoded()).toBe(0);
  });
});
