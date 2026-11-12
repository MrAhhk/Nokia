/** Minimal in-memory D1 shim: prepare().bind().first()/run()/all() for the four trial statements. */
export interface Row {
  nonce_hash: string;
  issued_at_ms: number;
  duration_ms: number;
  status: string;
  created_at: number;
}

export class FakeD1 {
  rows = new Map<string, Row>();
  challenges = new Map<string, number>();
  statements: string[] = [];
  failWrites = false;

  prepare(sql: string) {
    const normalized = sql.replace(/\s+/g, " ").trim();
    this.statements.push(normalized);
    const db = this;
    return {
      bind(...args: unknown[]) {
        return {
          async first() {
            if (!/^SELECT .* FROM trial_grants WHERE nonce_hash = \?1$/.test(normalized)) throw new Error("unexpected: " + normalized);
            const row = db.rows.get(args[0] as string);
            return row ? { ...row } : null;
          },
          async run() {
            if (db.failWrites) throw new Error("D1 down");
            let changes = 0;
            if (/^INSERT INTO trial_grants .* ON CONFLICT\(nonce_hash\) DO NOTHING$/.test(normalized)) {
              const [nonce_hash, issued_at_ms, duration_ms, status, created_at] = args as [string, number, number, string, number];
              if (!["pending", "issued"].includes(status)) throw new Error("CHECK constraint failed");
              if (!db.rows.has(nonce_hash)) {
                db.rows.set(nonce_hash, { nonce_hash, issued_at_ms, duration_ms, status, created_at });
                changes = 1;
              }
            } else if (/^UPDATE trial_grants SET status = 'issued' WHERE nonce_hash = \?1$/.test(normalized)) {
              const row = db.rows.get(args[0] as string);
              if (row) {
                row.status = "issued";
                changes = 1;
              }
            } else if (/^INSERT INTO trial_challenges \(nonce, created_at\) VALUES \(\?1, \?2\) ON CONFLICT\(nonce\) DO NOTHING$/.test(normalized)) {
              if (!db.challenges.has(args[0] as string)) {
                db.challenges.set(args[0] as string, args[1] as number);
                changes = 1;
              }
            } else if (/^DELETE FROM trial_challenges WHERE created_at < \?1$/.test(normalized)) {
              for (const [key, createdAt] of [...db.challenges]) {
                if (createdAt < (args[0] as number)) {
                  db.challenges.delete(key);
                  changes++;
                }
              }
            } else if (/^DELETE FROM trial_grants WHERE created_at < \?1$/.test(normalized)) {
              for (const [key, row] of [...db.rows]) {
                if (row.created_at < (args[0] as number)) {
                  db.rows.delete(key);
                  changes++;
                }
              }
            } else {
              throw new Error("unexpected: " + normalized);
            }
            return { success: true, meta: { changes } };
          },
          async all() {
            throw new Error("not used");
          },
        };
      },
    };
  }
}

export const asD1 = (db: FakeD1) => db as unknown as D1Database;
