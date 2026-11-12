export interface TrialRecord {
  nonceHash: string;
  issuedAtMs: number;
  durationMs: number;
  status: "pending" | "issued";
  createdAt: number;
}

export interface TrialStore {
  find(nonceHash: string): Promise<TrialRecord | null>;
  /** Returns false on a primary-key conflict (another request already inserted this nonce). */
  insertPending(record: TrialRecord): Promise<boolean>;
  markIssued(nonceHash: string): Promise<void>;
  /** Single-use challenges: returns false when this challenge nonce was already consumed. */
  consumeChallenge(nonce: string, createdAt: number): Promise<boolean>;
}

/** Idempotency records only: sha256(nonce) and times, never a device identifier. */
export class D1TrialStore implements TrialStore {
  static readonly TTL_MS = 7 * 24 * 3600 * 1000;
  /** Challenges expire after 5 minutes; keep the used-nonce rows a day, then delete. */
  static readonly CHALLENGE_TTL_MS = 24 * 3600 * 1000;

  constructor(private readonly db: D1Database) {}

  async find(nonceHash: string): Promise<TrialRecord | null> {
    const row = await this.db
      .prepare("SELECT nonce_hash, issued_at_ms, duration_ms, status, created_at FROM trial_grants WHERE nonce_hash = ?1")
      .bind(nonceHash)
      .first<{ nonce_hash: string; issued_at_ms: number; duration_ms: number; status: "pending" | "issued"; created_at: number }>();
    if (!row) return null;
    return {
      nonceHash: row.nonce_hash,
      issuedAtMs: row.issued_at_ms,
      durationMs: row.duration_ms,
      status: row.status,
      createdAt: row.created_at,
    };
  }

  async insertPending(record: TrialRecord): Promise<boolean> {
    const result = await this.db
      .prepare(
        "INSERT INTO trial_grants (nonce_hash, issued_at_ms, duration_ms, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(nonce_hash) DO NOTHING",
      )
      .bind(record.nonceHash, record.issuedAtMs, record.durationMs, "pending", record.createdAt)
      .run();
    return (result.meta?.changes ?? 0) > 0;
  }

  async markIssued(nonceHash: string): Promise<void> {
    await this.db.prepare("UPDATE trial_grants SET status = 'issued' WHERE nonce_hash = ?1").bind(nonceHash).run();
  }

  /** Delete rows created before `cutoffMs`; returns how many were removed. */
  async deleteOlderThan(cutoffMs: number): Promise<number> {
    const result = await this.db.prepare("DELETE FROM trial_grants WHERE created_at < ?1").bind(cutoffMs).run();
    return result.meta?.changes ?? 0;
  }

  async consumeChallenge(nonce: string, createdAt: number): Promise<boolean> {
    const result = await this.db
      .prepare("INSERT INTO trial_challenges (nonce, created_at) VALUES (?1, ?2) ON CONFLICT(nonce) DO NOTHING")
      .bind(nonce, createdAt)
      .run();
    return (result.meta?.changes ?? 0) > 0;
  }

  /** Delete consumed-challenge rows created before `cutoffMs`; returns how many were removed. */
  async deleteChallengesOlderThan(cutoffMs: number): Promise<number> {
    const result = await this.db.prepare("DELETE FROM trial_challenges WHERE created_at < ?1").bind(cutoffMs).run();
    return result.meta?.changes ?? 0;
  }

  /** Both cleanups, as run by the cron and the opportunistic hourly sweep. */
  async cleanup(nowMs: number): Promise<void> {
    await Promise.all([
      this.deleteOlderThan(nowMs - D1TrialStore.TTL_MS),
      this.deleteChallengesOlderThan(nowMs - D1TrialStore.CHALLENGE_TTL_MS),
    ]);
  }
}
