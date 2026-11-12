export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  DB: D1Database;
  // Per-IP rate limit (wrangler.toml [[ratelimits]]); absent in tests and local dev.
  RATE_LIMITER?: RateLimiter;
  // Non-secret vars (wrangler.toml)
  TRIAL_ENABLED?: string;
  TRIAL_KEY_ID?: string;
  PLAY_INTEGRITY_PACKAGE_NAME?: string;
  PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER?: string;
  CORS_ORIGINS?: string;
  // Secrets (`wrangler secret put`)
  TRIAL_SIGNING_KEY_PEM?: string;
  PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON?: string;
  PLAY_INTEGRITY_CHALLENGE_SECRET?: string;
}

type Flags = Pick<Env, "TRIAL_ENABLED">;

export function trialEnabled(env: Flags): boolean {
  return (env.TRIAL_ENABLED ?? "false").trim().toLowerCase() === "true";
}

/** Exact-match allow list. No wildcard is ever honoured. */
export function corsOrigins(env: Pick<Env, "CORS_ORIGINS">): string[] {
  return (env.CORS_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => o && o !== "*");
}

export function packageName(env: Pick<Env, "PLAY_INTEGRITY_PACKAGE_NAME">): string {
  return (env.PLAY_INTEGRITY_PACKAGE_NAME ?? "").trim() || "com.nokialauncher";
}

const KEY_ID = /^[A-Za-z0-9_.:-]{1,64}$/;

/** The grant key id, or null when missing/invalid (same charset the Android build and the JS facade accept). */
export function trialKeyId(env: Pick<Env, "TRIAL_KEY_ID">): string | null {
  const value = env.TRIAL_KEY_ID;
  return typeof value === "string" && KEY_ID.test(value) ? value : null;
}
