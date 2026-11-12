# Nokia trial Worker (Cloudflare Workers + D1)

Production backend for the no-card 3-day trial. Wire-compatible with the Android app and with the FastAPI reference in
`app/backend/trial.py`, `trial_routes.py` and `play_integrity.py`, EXCEPT that the Worker additionally enforces
single-use challenges (`challenge_reused` 400).

Endpoints (all return 404 `{"detail":"trial_disabled"}` unless `TRIAL_ENABLED` is `"true"`):

- `POST /api/integrity/challenge` `{action}` -> `{cloudProjectNumber, challenge, requestHash}`
- `POST /api/trial/eligibility` `{integrityToken, challenge}` -> `{eligible}`
- `POST /api/trial/start` `{integrityToken, challenge, nonce}` -> signed grant

Zero runtime dependencies (WebCrypto + fetch). Stored data: `sha256(nonce)` and times only (table `trial_grants`,
7-day TTL), plus the single-use challenge nonces (table `trial_challenges`: random server-issued nonce and time, deleted
after 1 day; challenges themselves expire after 5 minutes).

Single-use challenges: the Play Integrity token is bound only to the challenge, so `POST /api/trial/start` consumes
the challenge's signed `nonce` (after the token is verified and the device is eligible, before any record insert or
Device Recall write). Replaying the same challenge+token with another app nonce is rejected with 400
`challenge_reused`. The app requests a fresh challenge and token per attempt, so a same-nonce retry still returns the
same stored grant. `/api/trial/eligibility` is read-only and does not consume challenges.

Error codes (`{"detail": ...}`): `trial_disabled` 404, `invalid_request` 422, `payload_too_large` 413,
`trial_invalid_nonce` 400, `challenge_reused` 400, `trial_unavailable` 403/503, `trial_used` 409,
`trial_write_failed` 503, `trial_unconfigured` 503, integrity validation 400, Google decode failure 502,
`internal_error` 500. The service-account `token_uri` must be `https://oauth2.googleapis.com/...` or
`https://accounts.google.com/...`, otherwise the Worker fails closed (503) without sending the JWT anywhere.
Outbound Google calls time out after 20 s.

## Develop

```
npm install
npx vitest run          # no network, throwaway keys generated in memory
npx tsc --noEmit
npx wrangler deploy --dry-run --outdir dist   # no login needed
```

Never commit `.dev.vars` (git-ignored) or any key, token or service-account JSON.

## Owner deployment runbook (done by hand; nothing here is automated)

1. Log in: `npx wrangler login`.
2. Create the database: `npx wrangler d1 create nokia-trial`. Copy the printed `database_id` into
   `database_id` under `[[d1_databases]]` in `wrangler.toml`.
3. Apply the schema (`migrations/0001_trial_grants.sql` creates both `trial_grants` and `trial_challenges`):
   `npx wrangler d1 migrations apply nokia-trial --remote`.
4. Set the three secrets (each prompts for the value; paste, do not put them in shell history or files):
   - `npx wrangler secret put TRIAL_SIGNING_KEY_PEM` - the PKCS8 PEM private key from
     `app/backend/scripts/trial_keygen.py` (P-256). Multi-line paste works; a single line with literal `\n` also works.
   - `npx wrangler secret put PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON` - the full service-account JSON
     (needs the Play Integrity API enabled and permission to decode tokens and write Device Recall).
   - `npx wrangler secret put PLAY_INTEGRITY_CHALLENGE_SECRET` - a random string of at least 24 characters
     (for example `openssl rand -base64 48`).
5. Set the vars in `wrangler.toml` `[vars]`: `TRIAL_KEY_ID` (must equal `trialKeyId` in the app's
   `billing.properties`), `PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER` (numeric), `PLAY_INTEGRITY_PACKAGE_NAME`
   (`com.nokialauncher`), and `CORS_ORIGINS` (comma-separated exact origins; must include `https://localhost`, the Capacitor
   WebView origin, see step 11). Keep `TRIAL_ENABLED = "false"` for now.
6. Deploy: `npx wrangler deploy`. The daily cleanup cron (`0 3 * * *`) is registered by the deploy.
7. Smoke test with the flag still off (expect 404 `trial_disabled`):
   `curl -i -X POST https://<worker>.workers.dev/api/trial/start -H "Content-Type: application/json" -d "{}"`
8. Measure CPU time on the deployed Worker (see below) before enabling.
9. Rate limiting (REQUIRED before step 10): `workers.dev` has no zone, so a WAF rule is not possible. The Worker uses
   the Workers Rate Limiting binding `RATE_LIMITER` (`[[ratelimits]]` in `wrangler.toml`: 30 requests per 60 s per
   `CF-Connecting-IP`, 429 `rate_limited`, checked after the flag and route match and before any body parsing or Google
   call; it fails open if the limiter itself errors). Counters are per Cloudflare location and eventually consistent, so
   it is a brake, not an exact quota. If you later attach a custom domain, add a WAF rule as well. Verify the 429 live
   after enabling the flag (about 31 rapid `/api/integrity/challenge` calls from one IP).
10. Enable the Worker (server-side kill switch): set `TRIAL_ENABLED = "true"` in `wrangler.toml`,
   `npx wrangler deploy`, then
   `curl -X POST https://<worker>.workers.dev/api/integrity/challenge -H "Content-Type: application/json" -d "{\"action\":\"trial-eligibility\"}"`
   must return `cloudProjectNumber`, `challenge`, `requestHash`. The Worker flag must be `true` for real-device
   acceptance to be possible; it is NOT the final switch. Users still get no trial until an app build with the native
   `trialEnabled=true` is installed. A full eligibility/start check needs a real Play Integrity token from a licensed,
   device-integrity device (install from a Play Internal-testing track).
11. Build the Internal-testing AAB with `trialEnabled=true` (git-ignored `android/billing.properties`) and, in the SAME
   shell session as `npm run build:android:release`, `REACT_APP_BACKEND_URL=https://<worker>.workers.dev`. That script
   rebuilds the web bundle itself, and CRA otherwise loads `app/frontend/.env`, which points at an unrelated preview
   host; `scripts/check-trial-backend-url.cjs` aborts the build when `trialEnabled=true` and the URL is not an https
   Worker origin. There is no separate trial base URL: inside the native app the base URL is the build-time
   `REACT_APP_BACKEND_URL` (read by `src/lib/playIntegrity.js`, which no longer falls back to `localhost:8000`).
   `CORS_ORIGINS` must contain the Capacitor WebView origin `https://localhost` (`capacitor.config.json` sets no custom
   `androidScheme` or hostname, so the default origin applies). The Worker serves only `/api/integrity/challenge` and
   the two `/api/trial/*` endpoints, not `/api/integrity/verify` or `/api/apps`; the app's other backend calls are
   browser-dev-only fallbacks.
12. Acceptance on a Play-licensed device (gate report section 3), recording one real decoded Play Integrity payload and
   one real `deviceRecall:write` response (secrets redacted). Only then promote the AAB to production (native flag last).
13. Rollback: set Worker `TRIAL_ENABLED = "false"` and redeploy (users then see the plain paid screen) and/or ship a
   build with `trialEnabled=false`.

Residual limits: see `docs/superpowers/specs/2026-11-08-no-card-trial-design.md`, "Known residual limits" (1-11). The Worker's
404 `trial_disabled` is mapped by the app to "unavailable"; the "Connect once" hint appears only after a failed check.

## CPU budget (free plan: 10 ms per request) - must be measured

The code keeps per-request CPU low: the Google OAuth access token is cached in isolate memory until 60 s before
expiry (RS256 signing only on a cold isolate or hourly refresh), the HMAC key and the ECDSA signing key are
imported once per isolate, and a grant costs one ECDSA P-256 signature. The cold start (service-account RSA
import and signing, signing-key import) is the heaviest request and may approach the limit. These figures are
not measured: check CPU time in the dashboard (Workers > nokia-trial-worker > Metrics) or with
`npx wrangler tail` after deployment, and if the p99 exceeds 10 ms, move to the paid plan before enabling.

## Layout

`src/index.ts` router, CORS, flag, body limit, cleanup; `config.ts`; `b64url.ts`; `challenge.ts`;
`google.ts` (OAuth + decode + Device Recall write); `integrity.ts`; `grant.ts` (nonce hash, ECDSA DER signing);
`trial.ts` (service); `store.ts` (D1: grants, single-use challenges, cleanup); `migrations/0001_trial_grants.sql`.
