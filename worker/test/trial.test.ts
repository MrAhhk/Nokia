import { verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { b64urlDecode } from "../src/b64url";
import { TrialError } from "../src/errors";
import { grantMessage, importSigningKey, nonceHash, type Grant } from "../src/grant";
import { TrialService, type TrialRecord } from "../src/trial";
import type { TrialVerdict } from "../src/integrity";
import { NONCE, NOW, OTHER, p256Pem } from "./helpers";

class MemoryStore {
  records = new Map<string, TrialRecord>();
  async find(h: string) {
    const r = this.records.get(h);
    return r ? { ...r } : null;
  }
  async insertPending(r: TrialRecord) {
    if (this.records.has(r.nonceHash)) return false;
    this.records.set(r.nonceHash, { ...r });
    return true;
  }
  async markIssued(h: string) {
    this.records.get(h)!.status = "issued";
  }
  challenges = new Set<string>();
  async consumeChallenge(nonce: string) {
    if (this.challenges.has(nonce)) return false;
    this.challenges.add(nonce);
    return true;
  }
}

async function harness(opts: { licensed?: boolean; integral?: boolean; bit?: boolean; writeError?: boolean; propagate?: boolean } = {}) {
  const { pem, publicKey } = p256Pem();
  const h = {
    publicKey,
    verdict: {
      meetsDeviceIntegrity: opts.integral ?? true,
      licensed: opts.licensed ?? true,
      recallBitSet: opts.bit ?? false,
    } as TrialVerdict,
    writeError: opts.writeError ?? false,
    propagate: opts.propagate ?? true,
    writes: 0,
    actions: [] as string[],
    store: new MemoryStore(),
    service: undefined as unknown as TrialService,
    async verifyGrant(grant: Grant, nonce: string) {
      const msg = grantMessage(grant.packageName, grant.nonceHash, grant.issuedAtMs, grant.durationMs, grant.keyId);
      expect(verify("sha256", msg, { key: publicKey, dsaEncoding: "der" }, Buffer.from(b64urlDecode(grant.signature)))).toBe(true);
      expect(grant.nonceHash).toBe(await nonceHash(nonce));
    },
  };
  h.service = new TrialService({
    store: h.store,
    packageName: "com.nokialauncher",
    signingKey: await importSigningKey(pem),
    keyId: "test-key-1",
    verify: async (_t, _c, action) => {
      h.actions.push(action);
      return { ...h.verdict, challengeNonce: `nonce-of-${_c}` };
    },
    writeRecall: async () => {
      h.writes++;
      if (h.writeError) throw new TrialError("trial_write_failed", 503);
      if (h.propagate) h.verdict.recallBitSet = true;
    },
    clock: () => NOW,
  });
  return h;
}

const rejection = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as TrialError;

describe("TrialService.start", () => {
  it("issues a verifiable 72 hour grant and writes the bit once", async () => {
    const h = await harness();
    const grant = await h.service.start("token", "challenge", NONCE);
    await h.verifyGrant(grant, NONCE);
    expect(grant.durationMs).toBe(72 * 3600 * 1000);
    expect(grant.issuedAtMs).toBe(NOW);
    expect(h.writes).toBe(1);
    expect(h.actions).toEqual(["trial-start"]);
    expect(h.store.records.get(await nonceHash(NONCE))!.status).toBe("issued");
  });

  it("rejects a used device without a record, with no write", async () => {
    const h = await harness({ bit: true });
    const error = await rejection(h.service.start("t", "c", NONCE));
    expect([error.code, error.status]).toEqual(["trial_used", 409]);
    expect(h.writes).toBe(0);
    expect(h.store.records.size).toBe(0);
  });

  it.each([{ licensed: false }, { integral: false }])("gives %j no trial and no record", async (opts) => {
    const h = await harness(opts);
    const error = await rejection(h.service.start("t", "c", NONCE));
    expect([error.code, error.status]).toEqual(["trial_unavailable", 403]);
    expect(h.writes).toBe(0);
    expect(h.store.records.size).toBe(0);
  });

  it("returns the same grant for a same-nonce retry even after the bit is set", async () => {
    const h = await harness();
    const first = await h.service.start("t", "c", NONCE);
    const second = await h.service.start("t2", "c2", NONCE);
    expect(second.issuedAtMs).toBe(first.issuedAtMs);
    await h.verifyGrant(second, NONCE);
    expect(h.store.records.size).toBe(1);
    expect(h.writes).toBe(1);
  });

  it("keeps the record pending on a write failure and a retry completes it", async () => {
    const h = await harness({ writeError: true });
    const error = await rejection(h.service.start("t", "c", NONCE));
    expect([error.code, error.status]).toEqual(["trial_write_failed", 503]);
    const key = await nonceHash(NONCE);
    expect(h.store.records.get(key)!.status).toBe("pending");
    h.writeError = false;
    await h.verifyGrant(await h.service.start("t", "c-retry", NONCE), NONCE);
    expect(h.store.records.get(key)!.status).toBe("issued");
  });

  it("rejects a different nonce after a successful start as used", async () => {
    const h = await harness();
    await h.service.start("t", "c", NONCE);
    expect((await rejection(h.service.start("t", "c-other", OTHER))).code).toBe("trial_used");
  });

  it("uses the winner's stored issuedAtMs when the insert race is lost", async () => {
    const h = await harness();
    const key = await nonceHash(NONCE);
    const winner: TrialRecord = { nonceHash: key, issuedAtMs: NOW - 12_345, durationMs: 1_000, status: "pending", createdAt: 1 };
    let finds = 0;
    const racing = {
      find: async () => (finds++ === 0 ? null : { ...winner }),
      insertPending: async () => false,
      markIssued: async () => {
        winner.status = "issued";
      },
      consumeChallenge: async () => true,
    };
    (h.service as any).deps.store = racing;
    const grant = await h.service.start("t", "c", NONCE);
    expect(grant.issuedAtMs).toBe(NOW - 12_345);
    expect(grant.durationMs).toBe(1_000);
    await h.verifyGrant(grant, NONCE);
    expect(winner.status).toBe("issued");
  });

  it("returns 503 trial_unavailable with no write when the winner vanished", async () => {
    const h = await harness();
    (h.service as any).deps.store = { find: async () => null, insertPending: async () => false, markIssued: async () => {}, consumeChallenge: async () => true };
    const error = await rejection(h.service.start("t", "c", NONCE));
    expect([error.code, error.status]).toEqual(["trial_unavailable", 503]);
    expect(h.writes).toBe(0);
  });

  it("completes a pending record whose bit is already set without a second write", async () => {
    const h = await harness({ bit: true });
    const key = await nonceHash(NONCE);
    h.store.records.set(key, { nonceHash: key, issuedAtMs: NOW - 5, durationMs: 1_000, status: "pending", createdAt: 1 });
    const grant = await h.service.start("t", "c", NONCE);
    expect(h.writes).toBe(0);
    expect(grant.issuedAtMs).toBe(NOW - 5);
    await h.verifyGrant(grant, NONCE);
    expect(h.store.records.get(key)!.status).toBe("issued");
  });

  it("keeps one record and matching grants for concurrent starts", async () => {
    const h = await harness({ propagate: false });
    const [a, b] = await Promise.all([h.service.start("t1", "c1", NONCE), h.service.start("t2", "c2", NONCE)]);
    expect(h.store.records.size).toBe(1);
    expect(a.issuedAtMs).toBe(b.issuedAtMs);
    await h.verifyGrant(a, NONCE);
    await h.verifyGrant(b, NONCE);
  });

  it("rejects an invalid nonce with 400 before any remote work", async () => {
    const h = await harness();
    const error = await rejection(h.service.start("t", "c", "bad"));
    expect(error.status).toBe(400);
    expect(h.actions).toEqual([]);
  });
});

describe("TrialService.start single-use challenges", () => {
  it("a same-nonce retry with a NEW challenge returns the same stored grant", async () => {
    const h = await harness();
    const first = await h.service.start("t1", "c1", NONCE);
    const retry = await h.service.start("t2", "c2", NONCE);
    expect({ ...retry, signature: "" }).toEqual({ ...first, signature: "" });
    await h.verifyGrant(retry, NONCE);
    expect(h.writes).toBe(1);
    expect(h.store.records.size).toBe(1);
  });

  it("rejects a replay of the SAME challenge with a different nonce: no record, no recall write", async () => {
    const h = await harness({ propagate: false });
    await h.service.start("t", "c-same", NONCE);
    expect(h.writes).toBe(1);
    const error = await rejection(h.service.start("t", "c-same", OTHER));
    expect([error.code, error.status]).toEqual(["challenge_reused", 400]);
    expect(h.store.records.size).toBe(1);
    expect(h.store.records.has(await nonceHash(OTHER))).toBe(false);
    expect(h.writes).toBe(1);
  });

  it("does not consume the challenge for an ineligible device or a used device", async () => {
    for (const opts of [{ licensed: false }, { bit: true }]) {
      const h = await harness(opts);
      await rejection(h.service.start("t", "c", NONCE));
      expect(h.store.challenges.size).toBe(0);
    }
  });

  it("consumes the challenge nonce before any record insert or recall write", async () => {
    const h = await harness();
    const order: string[] = [];
    const store = h.store;
    const consume = store.consumeChallenge.bind(store);
    store.consumeChallenge = async (n: string) => (order.push("consume"), consume(n));
    const insert = store.insertPending.bind(store);
    store.insertPending = async (r: TrialRecord) => (order.push("insert"), insert(r));
    const original = (h.service as any).deps.writeRecall;
    (h.service as any).deps.writeRecall = async (t: string) => (order.push("write"), original(t));
    await h.service.start("t", "c", NONCE);
    expect(order).toEqual(["consume", "insert", "write"]);
  });

  it("eligibility never consumes a challenge", async () => {
    const h = await harness();
    await h.service.eligibility("t", "c");
    await h.service.eligibility("t", "c");
    expect(h.store.challenges.size).toBe(0);
  });
});

describe("TrialService.eligibility", () => {
  it("is read-only and uses its own challenge action", async () => {
    const h = await harness();
    expect(await h.service.eligibility("t", "c")).toEqual({ eligible: true });
    expect(h.writes).toBe(0);
    expect(h.store.records.size).toBe(0);
    expect(h.actions).toEqual(["trial-eligibility"]);
    h.verdict.recallBitSet = true;
    expect(await h.service.eligibility("t", "c")).toEqual({ eligible: false });
    h.verdict = { meetsDeviceIntegrity: true, licensed: false, recallBitSet: false, challengeNonce: "n" };
    expect(await h.service.eligibility("t", "c")).toEqual({ eligible: false });
  });
});
