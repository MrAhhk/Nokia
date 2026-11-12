-- Idempotency records only: sha256(nonce) and times. No device identifier is ever stored.
CREATE TABLE IF NOT EXISTS trial_grants (
  nonce_hash TEXT PRIMARY KEY,
  issued_at_ms INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'issued')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trial_grants_created_at ON trial_grants (created_at);

-- Single-use challenge nonces (the Play Integrity token is bound only to the challenge).
CREATE TABLE IF NOT EXISTS trial_challenges (
  nonce TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trial_challenges_created_at ON trial_challenges (created_at);
