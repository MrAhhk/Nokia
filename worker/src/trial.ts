import { TrialError } from "./errors";
import { nonceHash, signGrant, TRIAL_DURATION_MS, type Grant } from "./grant";
import type { TrialVerdict } from "./integrity";
import type { TrialRecord, TrialStore } from "./store";

export type { TrialRecord };

export interface TrialDeps {
  store: TrialStore;
  packageName: string;
  signingKey: CryptoKey;
  keyId: string;
  verify: (integrityToken: string, challenge: string, expectedAction: string) => Promise<TrialVerdict>;
  writeRecall: (integrityToken: string) => Promise<void>;
  clock?: () => number;
}

export interface TrialServiceLike {
  eligibility(integrityToken: string, challenge: string): Promise<{ eligible: boolean }>;
  start(integrityToken: string, challenge: string, nonce: string): Promise<Grant>;
}

export class TrialService implements TrialServiceLike {
  constructor(private readonly deps: TrialDeps) {}

  private now(): number {
    return (this.deps.clock ?? Date.now)();
  }

  private static requireDevice(verdict: TrialVerdict): void {
    if (!verdict.meetsDeviceIntegrity || !verdict.licensed) throw new TrialError("trial_unavailable", 403);
  }

  async eligibility(integrityToken: string, challenge: string): Promise<{ eligible: boolean }> {
    const verdict = await this.deps.verify(integrityToken, challenge, "trial-eligibility");
    return { eligible: verdict.meetsDeviceIntegrity && verdict.licensed && !verdict.recallBitSet };
  }

  async start(integrityToken: string, challenge: string, nonce: string): Promise<Grant> {
    const hashed = await nonceHash(nonce);
    const verdict = await this.deps.verify(integrityToken, challenge, "trial-start");
    TrialService.requireDevice(verdict);
    const { store } = this.deps;
    let record = await store.find(hashed);
    if (!record && verdict.recallBitSet) throw new TrialError("trial_used", 409);
    // The Play Integrity token is bound only to the challenge, so make each challenge single-use:
    // otherwise one eligible device could replay a token with many nonces inside the freshness window.
    // Accepted residual: single-use challenges stop replays of ONE token, not parallel tokens. Two concurrent
    // starts from one device with different challenges/tokens/nonces, before the Device Recall write
    // propagates (about 30 s), can both receive grants.
    if (!(await store.consumeChallenge(verdict.challengeNonce, this.now()))) throw new TrialError("challenge_reused", 400);
    if (!record) {
      const candidate: TrialRecord = {
        nonceHash: hashed,
        issuedAtMs: this.now(),
        durationMs: TRIAL_DURATION_MS,
        status: "pending",
        createdAt: this.now(),
      };
      if (await store.insertPending(candidate)) {
        record = candidate;
      } else {
        record = await store.find(hashed);
        if (!record) throw new TrialError("trial_unavailable", 503);
      }
    }
    if (record.status !== "issued") {
      if (!verdict.recallBitSet) await this.deps.writeRecall(integrityToken);
      await store.markIssued(hashed);
    }
    // Sign from the STORED values so every retry yields the same grant.
    return signGrant(this.deps.signingKey, {
      packageName: this.deps.packageName,
      nonceHash: hashed,
      issuedAtMs: record.issuedAtMs,
      durationMs: record.durationMs,
      keyId: this.deps.keyId,
    });
  }
}
