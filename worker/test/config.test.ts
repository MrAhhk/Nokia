import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { corsOrigins, trialEnabled, trialKeyId } from "../src/config";

const toml = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../wrangler.toml"), "utf8");

describe("wrangler.toml", () => {
  it("ships with the trial disabled", () => {
    expect(toml).toMatch(/^TRIAL_ENABLED = "false"$/m);
  });

  it("contains no secrets or key material", () => {
    expect(toml).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY/);
    expect(toml).not.toMatch(/private_key|service_account|client_email|"type":/);
    for (const name of ["TRIAL_SIGNING_KEY_PEM", "PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON", "PLAY_INTEGRITY_CHALLENGE_SECRET"]) {
      expect(toml).not.toMatch(new RegExp(`^${name}\\s*=`, "m"));
    }
  });

  it("declares the D1 binding and the daily cron", () => {
    expect(toml).toMatch(/binding = "DB"/);
    expect(toml).toMatch(/crons = \["0 3 \* \* \*"\]/);
  });
});

describe("config", () => {
  it("enables only on the exact string true (case and space insensitive)", () => {
    expect(trialEnabled({ TRIAL_ENABLED: "true" })).toBe(true);
    expect(trialEnabled({ TRIAL_ENABLED: " True " })).toBe(true);
    for (const v of [undefined, "", "false", "1", "yes", "truee"]) expect(trialEnabled({ TRIAL_ENABLED: v })).toBe(false);
  });

  it("parses origins, ignoring blanks and wildcards", () => {
    expect(corsOrigins({ CORS_ORIGINS: " https://a.test ,,https://b.test/ ,*" })).toEqual(["https://a.test", "https://b.test"]);
    expect(corsOrigins({})).toEqual([]);
  });

  it("accepts only key ids the app and the JS facade accept", () => {
    for (const ok of ["k1", "worker-key-1", "a.b_c:d-E", "A".repeat(64)]) expect(trialKeyId({ TRIAL_KEY_ID: ok })).toBe(ok);
    for (const bad of [undefined, "", "A".repeat(65), "has space", " k1", "k1 ", "a|b", "k\u00e9y", "k\n1", "a/b"]) {
      expect(trialKeyId({ TRIAL_KEY_ID: bad })).toBeNull();
    }
  });
});
