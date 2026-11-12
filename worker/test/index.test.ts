import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { b64urlEncode } from "../src/b64url";
import { buildRequestHash } from "../src/challenge";
import { IntegrityConfigurationError, IntegrityDecodeError, IntegrityValidationError, TrialError } from "../src/errors";
import { verifyGrant } from "../src/grant";
import worker, { createWorker, type Env } from "../src/index";
import { asD1, FakeD1 } from "./d1shim";
import { NONCE, NOW, PACKAGE, SECRET, TOKEN, p256Pem, payloadFor } from "./helpers";

const ORIGIN = "https://app.example.test";
const SECRET_PEM = "SUPER-SECRET-PEM-VALUE";
const baseEnv = (over: Partial<Env> = {}): Env =>
  ({
    TRIAL_ENABLED: "true",
    TRIAL_KEY_ID: "k1",
    PLAY_INTEGRITY_PACKAGE_NAME: PACKAGE,
    PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: "123456",
    PLAY_INTEGRITY_CHALLENGE_SECRET: SECRET,
    TRIAL_SIGNING_KEY_PEM: SECRET_PEM,
    PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON: "SECRET-SA-JSON",
    CORS_ORIGINS: ORIGIN,
    ...over,
  }) as Env;

const ctx = () => {
  const waits: Promise<unknown>[] = [];
  return { waitUntil: (p: Promise<unknown>) => void waits.push(p), passThroughOnException() {}, waits } as unknown as ExecutionContext & {
    waits: Promise<unknown>[];
  };
};

const BODY = { integrityToken: "t".repeat(10), challenge: "c".repeat(10) };
const START = { ...BODY, nonce: NONCE };

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://w.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function fakeService() {
  const calls: unknown[][] = [];
  const state: { error: unknown } = { error: null };
  return {
    calls,
    state,
    service: {
      eligibility: async (t: string, c: string) => {
        calls.push(["eligibility", t, c]);
        if (state.error) throw state.error;
        return { eligible: true };
      },
      start: async (t: string, c: string, n: string) => {
        calls.push(["start", t, c, n]);
        if (state.error) throw state.error;
        return { v: 1, signature: "sig" };
      },
    },
  };
}

function setup(env: Env = baseEnv()) {
  const fake = fakeService();
  const factory = vi.fn(async () => fake.service);
  return { ...fake, factory, env, w: createWorker(factory as any) };
}

describe("feature flag", () => {
  it.each(["/api/trial/eligibility", "/api/trial/start", "/api/integrity/challenge"])("%s is 404 before any other work", async (path) => {
    for (const flag of [undefined, "false", "TRUE1", ""]) {
      const s = setup(baseEnv({ TRIAL_ENABLED: flag }));
      const res = await s.w.fetch(post(path, "{{{ not even json"), s.env, ctx());
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ detail: "trial_disabled" });
      expect(s.factory).not.toHaveBeenCalled();
    }
  });

  it("also answers preflight with 404 when disabled", async () => {
    const s = setup(baseEnv({ TRIAL_ENABLED: "false" }));
    const res = await s.w.fetch(new Request("https://w.test/api/trial/start", { method: "OPTIONS", headers: { Origin: ORIGIN } }), s.env, ctx());
    expect(res.status).toBe(404);
  });
});

describe("routes", () => {
  it("serves eligibility and start", async () => {
    const s = setup();
    const e = await s.w.fetch(post("/api/trial/eligibility", BODY), s.env, ctx());
    expect([e.status, await e.json()]).toEqual([200, { eligible: true }]);
    const st = await s.w.fetch(post("/api/trial/start", START), s.env, ctx());
    expect([st.status, await st.json()]).toEqual([200, { v: 1, signature: "sig" }]);
    expect(s.calls).toEqual([
      ["eligibility", BODY.integrityToken, BODY.challenge],
      ["start", BODY.integrityToken, BODY.challenge, NONCE],
    ]);
    expect(e.headers.get("cache-control")).toBe("no-store");
  });

  it("returns 404 for unknown paths and 405 for other methods", async () => {
    const s = setup();
    expect((await s.w.fetch(post("/api/other", BODY), s.env, ctx())).status).toBe(404);
    const get = await s.w.fetch(new Request("https://w.test/api/trial/start"), s.env, ctx());
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST, OPTIONS");
  });

  it("issues a challenge", async () => {
    const s = setup();
    const res = await s.w.fetch(post("/api/integrity/challenge", { action: "trial-start" }), s.env, ctx());
    const out: any = await res.json();
    expect(res.status).toBe(200);
    expect(Object.keys(out).sort()).toEqual(["challenge", "cloudProjectNumber", "requestHash"]);
    expect(out.cloudProjectNumber).toBe("123456");
    expect(out.requestHash).toBe(await buildRequestHash(out.challenge));
  });

  it("returns 503 for a short challenge secret or bad project number", async () => {
    const short = setup(baseEnv({ PLAY_INTEGRITY_CHALLENGE_SECRET: "short" }));
    const res = await short.w.fetch(post("/api/integrity/challenge", { action: "a" }), short.env, ctx());
    expect(res.status).toBe(503);
    expect(((await res.json()) as any).detail).toContain("at least 24 characters");
    const bad = setup(baseEnv({ PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: "x" }));
    expect((await bad.w.fetch(post("/api/integrity/challenge", { action: "a" }), bad.env, ctx())).status).toBe(503);
  });
});

describe("strict request bodies", () => {
  const cases: [string, string, unknown][] = [
    ["extra field on start", "/api/trial/start", { ...START, extra: 1 }],
    ["missing nonce", "/api/trial/start", BODY],
    ["nonce too short", "/api/trial/start", { ...BODY, nonce: "A".repeat(21) }],
    ["nonce too long", "/api/trial/start", { ...BODY, nonce: "A".repeat(44) }],
    ["nonce on eligibility", "/api/trial/eligibility", { ...BODY, nonce: NONCE }],
    ["empty token", "/api/trial/eligibility", { ...BODY, integrityToken: "" }],
    ["token too long", "/api/trial/eligibility", { ...BODY, integrityToken: "t".repeat(16_385) }],
    ["challenge too long", "/api/trial/eligibility", { ...BODY, challenge: "c".repeat(2_049) }],
    ["non-string token", "/api/trial/eligibility", { ...BODY, integrityToken: 5 }],
    ["array body", "/api/trial/eligibility", [BODY]],
    ["null body", "/api/trial/eligibility", "null"],
    ["invalid json", "/api/trial/eligibility", "{nope"],
    ["challenge extra", "/api/integrity/challenge", { action: "a", extra: 1 }],
    ["challenge empty action", "/api/integrity/challenge", { action: "" }],
    ["challenge long action", "/api/integrity/challenge", { action: "a".repeat(81) }],
    ["challenge missing action", "/api/integrity/challenge", {}],
  ];
  it.each(cases)("%s returns 422", async (_n, path, body) => {
    const s = setup();
    const res = await s.w.fetch(post(path, body), s.env, ctx());
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ detail: "invalid_request" });
    expect(s.calls).toEqual([]);
  });

  it("passes a well-formed nonce with a trailing newline through to the service for a 400", async () => {
    const s = setup();
    const res = await s.w.fetch(post("/api/trial/start", { ...BODY, nonce: "A".repeat(22) + "\n" }), s.env, ctx());
    expect(res.status).toBe(200); // fake service accepts; real service maps to trial_invalid_nonce
  });

  it("rejects bodies over 32 KiB with 413 (declared and actual)", async () => {
    const s = setup();
    const big = JSON.stringify({ ...BODY, challenge: "c".repeat(40_000) });
    const declared = await s.w.fetch(post("/api/trial/eligibility", "{}", { "content-length": "40000" }), s.env, ctx());
    expect(declared.status).toBe(413);
    const actual = await s.w.fetch(post("/api/trial/eligibility", big), s.env, ctx());
    expect(actual.status).toBe(413);
    expect(await actual.json()).toEqual({ detail: "payload_too_large" });
    const exact = await s.w.fetch(post("/api/trial/eligibility", JSON.stringify({ ...BODY }).padEnd(32 * 1024, " ")), s.env, ctx());
    expect(exact.status).toBe(200);
  });

  it("rejects a streamed body over 32 KiB (no Content-Length) with 413", async () => {
    const s = setup();
    let cancelled = false;
    const chunk = new TextEncoder().encode("x".repeat(8 * 1024));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ >= 20) return controller.close();
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request("https://w.test/api/trial/eligibility", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(request.headers.get("content-length")).toBeNull();
    const res = await s.w.fetch(request, s.env, ctx());
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ detail: "payload_too_large" });
    expect(cancelled).toBe(true);
    expect(s.calls).toEqual([]);
  });
});

describe("error mapping", () => {
  it.each([
    [new TrialError("trial_used", 409), 409, "trial_used"],
    [new TrialError("trial_unavailable", 403), 403, "trial_unavailable"],
    [new TrialError("trial_write_failed", 503), 503, "trial_write_failed"],
    [new TrialError("trial_invalid_nonce", 400), 400, "trial_invalid_nonce"],
    [new TrialError("trial_unconfigured", 503), 503, "trial_unconfigured"],
    [new IntegrityValidationError("challenge has expired"), 400, "challenge has expired"],
    [new IntegrityDecodeError("decode failed"), 502, "decode failed"],
    [new IntegrityConfigurationError("x"), 503, "x"],
  ])("%s", async (error, status, detail) => {
    const s = setup();
    s.state.error = error;
    const res = await s.w.fetch(post("/api/trial/start", START), s.env, ctx());
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ detail });
  });

  it("hides unexpected errors and never echoes secrets or tokens", async () => {
    const s = setup();
    s.state.error = new Error(`boom ${SECRET_PEM} SECRET-SA-JSON ${BODY.integrityToken}`);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await s.w.fetch(post("/api/trial/start", START), s.env, ctx());
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(text).toBe('{"detail":"internal_error"}');
    expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET_PEM);
    expect(JSON.stringify(spy.mock.calls)).not.toContain(BODY.integrityToken);
    spy.mockRestore();
  });

  it("maps a failing service factory through the same error shape", async () => {
    const w = createWorker((async () => {
      throw new TrialError("trial_unconfigured", 503);
    }) as any);
    const res = await w.fetch(post("/api/trial/start", START), baseEnv(), ctx());
    expect([res.status, await res.json()]).toEqual([503, { detail: "trial_unconfigured" }]);
  });
});

describe("CORS", () => {
  it("allows only listed origins and sends no credentials header", async () => {
    const s = setup(baseEnv({ CORS_ORIGINS: `${ORIGIN}, https://b.example.test` }));
    const ok = await s.w.fetch(post("/api/trial/eligibility", BODY, { Origin: ORIGIN }), s.env, ctx());
    expect(ok.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(ok.headers.get("vary")).toContain("Origin");
    expect(ok.headers.get("access-control-allow-credentials")).toBeNull();
    const second = await s.w.fetch(post("/api/trial/eligibility", BODY, { Origin: "https://b.example.test" }), s.env, ctx());
    expect(second.headers.get("access-control-allow-origin")).toBe("https://b.example.test");
    const denied = await s.w.fetch(post("/api/trial/eligibility", BODY, { Origin: "https://evil.test" }), s.env, ctx());
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
    const none = await s.w.fetch(post("/api/trial/eligibility", BODY), s.env, ctx());
    expect(none.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("allows nothing by default and never reflects a wildcard", async () => {
    const s = setup(baseEnv({ CORS_ORIGINS: undefined }));
    const res = await s.w.fetch(post("/api/trial/eligibility", BODY, { Origin: ORIGIN }), s.env, ctx());
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const star = setup(baseEnv({ CORS_ORIGINS: "*" }));
    const r2 = await star.w.fetch(post("/api/trial/eligibility", BODY, { Origin: ORIGIN }), star.env, ctx());
    expect(r2.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("answers allowed preflight with methods and headers, and denied preflight without them", async () => {
    const s = setup();
    const pre = (origin: string) =>
      s.w.fetch(
        new Request("https://w.test/api/trial/start", {
          method: "OPTIONS",
          headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
        }),
        s.env,
        ctx(),
      );
    const ok = await pre(ORIGIN);
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(ok.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
    expect(ok.headers.get("access-control-allow-headers")).toBe("Content-Type");
    expect(ok.headers.get("access-control-allow-credentials")).toBeNull();
    const denied = await pre("https://evil.test");
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
    expect(denied.headers.get("access-control-allow-methods")).toBeNull();
    expect(s.factory).not.toHaveBeenCalled();
  });

  it("also adds CORS headers to error responses", async () => {
    const s = setup();
    const res = await s.w.fetch(post("/api/trial/start", { bad: 1 }, { Origin: ORIGIN }), s.env, ctx());
    expect(res.status).toBe(422);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });
});

describe("cleanup", () => {
  it("scheduled handler deletes rows older than 7 days", async () => {
    const db = new FakeD1();
    const now = Date.now();
    db.rows.set("old", { nonce_hash: "old", issued_at_ms: 1, duration_ms: 1, status: "issued", created_at: now - 8 * 86_400_000 });
    db.rows.set("new", { nonce_hash: "new", issued_at_ms: 1, duration_ms: 1, status: "issued", created_at: now - 6 * 86_400_000 });
    const c = ctx();
    await worker.scheduled({ scheduledTime: now, cron: "0 3 * * *" } as ScheduledController, baseEnv({ DB: asD1(db) }), c);
    await Promise.all(c.waits);
    expect([...db.rows.keys()]).toEqual(["new"]);
  });

  it("scheduled handler deletes challenges older than 1 day", async () => {
    const db = new FakeD1();
    const now = Date.now();
    db.challenges.set("old", now - 26 * 3_600_000);
    db.challenges.set("new", now - 23 * 3_600_000);
    const c = ctx();
    await worker.scheduled({ scheduledTime: now, cron: "0 3 * * *" } as ScheduledController, baseEnv({ DB: asD1(db) }), c);
    await Promise.all(c.waits);
    expect([...db.challenges.keys()]).toEqual(["new"]);
  });

  it("opportunistic cleanup runs at most once per hour per isolate", async () => {
    const db = new FakeD1();
    let now = 10_000_000_000;
    const fake = fakeService();
    const w = createWorker((async () => fake.service) as any, { now: () => now });
    const env = baseEnv({ DB: asD1(db) });
    const deletes = () => db.statements.filter((s) => s.startsWith("DELETE")).length; // grants + challenges per run
    for (let i = 0; i < 3; i++) {
      const c = ctx();
      await w.fetch(post("/api/trial/start", START), env, c);
      await Promise.all(c.waits);
    }
    expect(deletes()).toBe(2);
    now += 3_600_001;
    const c = ctx();
    await w.fetch(post("/api/trial/start", START), env, c);
    await Promise.all(c.waits);
    expect(deletes()).toBe(4);
  });

  it("a failing cleanup never breaks the request", async () => {
    const db = new FakeD1();
    db.failWrites = true;
    const s = setup(baseEnv({ DB: asD1(db) }));
    const c = ctx();
    const res = await s.w.fetch(post("/api/trial/start", START), s.env, c);
    await Promise.all(c.waits);
    expect(res.status).toBe(200);
  });
});

describe("default wiring", () => {
  it("is 503 trial_unconfigured when the signing key, key id or database is missing", async () => {
    for (const over of [{ TRIAL_KEY_ID: "" }, { TRIAL_SIGNING_KEY_PEM: undefined }, { TRIAL_SIGNING_KEY_PEM: "garbage" }, { DB: undefined }]) {
      const res = await worker.fetch(post("/api/trial/eligibility", BODY), baseEnv({ DB: asD1(new FakeD1()), ...over } as any), ctx());
      expect([res.status, await res.json()]).toEqual([503, { detail: "trial_unconfigured" }]);
    }
  });
});

describe("flag off, exact bodies", () => {
  it.each(["/api/trial/eligibility", "/api/trial/start"])("%s answers 404 with exactly {detail: trial_disabled}", async (path) => {
    const s = setup(baseEnv({ TRIAL_ENABLED: "false" }));
    const body = path.endsWith("start") ? START : BODY;
    const res = await s.w.fetch(post(path, body), s.env, ctx());
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('{"detail":"trial_disabled"}');
    expect(s.factory).not.toHaveBeenCalled();
  });
});

describe("TRIAL_KEY_ID validation fails closed before any work", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["empty", ""],
    ["65 chars", "k".repeat(65)],
    ["space", "key 1"],
    ["pipe", "a|b"],
    ["unicode", "k\u00e9y"],
  ])("%s -> 503 trial_unconfigured, no Google call, no D1 access", async (_n, keyId) => {
    const { pem } = p256Pem();
    const db = new FakeD1();
    const fetchSpy = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchSpy);
    const env = baseEnv({ TRIAL_KEY_ID: keyId, TRIAL_SIGNING_KEY_PEM: pem, DB: asD1(db) });
    for (const [path, body] of [
      ["/api/trial/eligibility", { integrityToken: TOKEN, challenge: "c".repeat(20) }],
      ["/api/trial/start", { integrityToken: TOKEN, challenge: "c".repeat(20), nonce: NONCE }],
    ] as const) {
      const res = await worker.fetch(post(path, body), env, ctx());
      expect([res.status, await res.json()]).toEqual([503, { detail: "trial_unconfigured" }]);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(db.statements).toEqual([]);
  });
});

describe("token shape guard through the worker", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function setupReal() {
    const { pem } = p256Pem();
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const sa = JSON.stringify({
      client_email: "svc@p.iam.gserviceaccount.com",
      private_key: rsa.privateKey.export({ type: "pkcs8", format: "pem" }),
      token_uri: "https://oauth2.googleapis.com/token",
    });
    const db = new FakeD1();
    const urls: string[] = [];
    let hash = "";
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      if (url === "https://oauth2.googleapis.com/token") return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }));
      if (url.endsWith(":decodeIntegrityToken")) return new Response(JSON.stringify({ tokenPayloadExternal: payloadFor(hash, {}, Date.now()) }));
      return new Response("{}", { status: 404 });
    });
    const env = baseEnv({ TRIAL_SIGNING_KEY_PEM: pem, PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON: sa, DB: asD1(db) });
    const challenge = async (action: string) => {
      const out: any = await (await worker.fetch(post("/api/integrity/challenge", { action }), env, ctx())).json();
      hash = out.requestHash;
      return out.challenge as string;
    };
    return { env, db, urls, challenge };
  }

  const A = (n: number) => "A".repeat(n);
  const bad: [string, string][] = [
    ["no dots", "nodots".repeat(30)],
    ["space", `${A(60)} .${A(60)}.${A(60)}`],
    ["unicode", `${A(60)}.${A(60)}.\u00e9${A(60)}`],
    ["two segments", `${A(60)}.${A(60)}`],
    ["six segments", Array(6).fill(A(40)).join(".")],
  ];

  it.each(bad)("malformed token (%s) -> 400 invalid_request and zero fetches", async (_name, token) => {
    const s = await setupReal();
    const eligibilityChallenge = await s.challenge("trial-eligibility");
    const startChallenge = await s.challenge("trial-start");
    for (const [path, body] of [
      ["/api/trial/eligibility", { integrityToken: token, challenge: eligibilityChallenge }],
      ["/api/trial/start", { integrityToken: token, challenge: startChallenge, nonce: NONCE }],
    ] as const) {
      const res = await worker.fetch(post(path, body), s.env, ctx());
      expect([res.status, await res.json()]).toEqual([400, { detail: "invalid_request" }]);
    }
    expect(s.urls).toEqual([]);
    expect(s.db.rows.size).toBe(0);
    expect(s.db.challenges.size).toBe(0);
  });

  it("an oversized token is stopped by the body schema (422) with zero fetches", async () => {
    const s = await setupReal();
    const c = await s.challenge("trial-eligibility");
    const token = Array(3).fill(A(6000)).join(".");
    const res = await worker.fetch(post("/api/trial/eligibility", { integrityToken: token, challenge: c }), s.env, ctx());
    expect(res.status).toBe(422);
    expect(s.urls).toEqual([]);
  });

  it("an empty token is rejected by the body schema with zero fetches", async () => {
    const s = await setupReal();
    const c = await s.challenge("trial-eligibility");
    const res = await worker.fetch(post("/api/trial/eligibility", { integrityToken: "", challenge: c }), s.env, ctx());
    expect(res.status).toBe(422);
    expect(s.urls).toEqual([]);
  });

  it("a well-shaped token reaches the decode call", async () => {
    const s = await setupReal();
    const c = await s.challenge("trial-eligibility");
    const res = await worker.fetch(post("/api/trial/eligibility", { integrityToken: TOKEN, challenge: c }), s.env, ctx());
    expect([res.status, await res.json()]).toEqual([200, { eligible: true }]);
    expect(s.urls.some((u) => u.endsWith(":decodeIntegrityToken"))).toBe(true);
  });

  it("a bad challenge HMAC is rejected before the shape check and before any fetch", async () => {
    const s = await setupReal();
    const res = await worker.fetch(post("/api/trial/eligibility", { integrityToken: "x".repeat(30), challenge: "forged.challenge" }), s.env, ctx());
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).detail).not.toBe("invalid_request");
    expect(s.urls).toEqual([]);
  });
});

describe("end to end with stubbed Google", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("challenge -> eligibility -> start produces a grant the Android verifier accepts", async () => {
    const { pem, publicDer } = p256Pem();
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const sa = JSON.stringify({
      client_email: "svc@p.iam.gserviceaccount.com",
      private_key: rsa.privateKey.export({ type: "pkcs8", format: "pem" }),
      token_uri: "https://oauth2.googleapis.com/token",
    });
    const db = new FakeD1();
    const env = baseEnv({ TRIAL_SIGNING_KEY_PEM: pem, PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON: sa, DB: asD1(db) });
    let recallBit = false;
    let writes = 0;
    let tokenMints = 0;
    let hashFromChallenge = "";
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const body = typeof init.body === "string" ? init.body : "";
      if (url === "https://oauth2.googleapis.com/token") {
        tokenMints++;
        return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }));
      }
      if (url.endsWith(":decodeIntegrityToken")) {
        const payload = payloadFor(hashFromChallenge, {}, Date.now());
        payload.deviceIntegrity.deviceRecall = { values: recallBit ? { bitFirst: true } : {} };
        return new Response(JSON.stringify({ tokenPayloadExternal: payload }));
      }
      if (url.endsWith("/deviceRecall:write")) {
        expect(JSON.parse(body).newValues).toEqual({ bitFirst: true });
        writes++;
        recallBit = true;
        return new Response("{}");
      }
      return new Response("{}", { status: 404 });
    });
    const call = async (path: string, payload: unknown) => (await worker.fetch(post(path, payload), env, ctx())).json() as Promise<any>;

    const elig = await call("/api/integrity/challenge", { action: "trial-eligibility" });
    hashFromChallenge = elig.requestHash;
    expect(await call("/api/trial/eligibility", { integrityToken: TOKEN, challenge: elig.challenge })).toEqual({ eligible: true });

    const start = await call("/api/integrity/challenge", { action: "trial-start" });
    hashFromChallenge = start.requestHash;
    const grant = await call("/api/trial/start", { integrityToken: TOKEN, challenge: start.challenge, nonce: NONCE });
    expect(grant.v).toBe(1);
    expect(await verifyGrant(b64urlEncode(publicDer), grant)).toBe(true);
    expect(writes).toBe(1);
    expect(tokenMints).toBe(1);
    expect(db.rows.size).toBe(1);
    expect([...db.rows.values()][0].status).toBe("issued");
    expect(JSON.stringify([...db.rows.values()])).not.toContain(NONCE);

    // The device now reports the bit; eligibility is false, a new nonce is used, the old nonce is idempotent.
    const again = await call("/api/integrity/challenge", { action: "trial-eligibility" });
    hashFromChallenge = again.requestHash;
    expect(await call("/api/trial/eligibility", { integrityToken: TOKEN, challenge: again.challenge })).toEqual({ eligible: false });
    const retry = await call("/api/integrity/challenge", { action: "trial-start" });
    hashFromChallenge = retry.requestHash;
    const replay = await call("/api/trial/start", { integrityToken: TOKEN, challenge: retry.challenge, nonce: NONCE });
    // ECDSA is randomized: the signature differs but every signed field is identical and it verifies.
    expect({ ...replay, signature: "" }).toEqual({ ...grant, signature: "" });
    expect(await verifyGrant(b64urlEncode(publicDer), replay)).toBe(true);
    const other = await call("/api/integrity/challenge", { action: "trial-start" });
    hashFromChallenge = other.requestHash;
    expect(await call("/api/trial/start", { integrityToken: TOKEN, challenge: other.challenge, nonce: "B".repeat(22) })).toEqual({ detail: "trial_used" });
    expect(writes).toBe(1);
    // Only the two trial-start challenges were consumed; eligibility challenges never are.
    expect(db.challenges.size).toBe(2);
  });
});

void NOW;
void createPublicKey;

describe("per-IP rate limit", () => {
  const limiter = (results: boolean[], seen: string[] = []) => ({
    limit: async ({ key }: { key: string }) => {
      seen.push(key);
      return { success: results.shift() ?? true };
    },
  });

  it("returns 429 before reading the body or calling the service when the limiter refuses", async () => {
    const seen: string[] = [];
    const s = setup(baseEnv({ RATE_LIMITER: limiter([false], seen) }));
    const res = await s.w.fetch(post("/api/trial/start", "{{{ not json", { "CF-Connecting-IP": "203.0.113.9" }), s.env, ctx());
    expect([res.status, await res.json(), res.headers.get("retry-after")]).toEqual([429, { detail: "rate_limited" }, "60"]);
    expect(seen).toEqual(["203.0.113.9"]);
    expect(s.factory).not.toHaveBeenCalled();
  });

  it("lets requests through while within the limit", async () => {
    const s = setup(baseEnv({ RATE_LIMITER: limiter([true, true]) }));
    expect((await s.w.fetch(post("/api/trial/eligibility", BODY), s.env, ctx())).status).toBe(200);
    expect((await s.w.fetch(post("/api/trial/start", START), s.env, ctx())).status).toBe(200);
  });

  it("does not count CORS preflight and does not rate-limit unknown paths", async () => {
    const seen: string[] = [];
    const s = setup(baseEnv({ RATE_LIMITER: limiter([], seen) }));
    await s.w.fetch(new Request("https://w.test/api/trial/start", { method: "OPTIONS", headers: { Origin: ORIGIN } }), s.env, ctx());
    await s.w.fetch(post("/api/other", BODY), s.env, ctx());
    expect(seen).toEqual([]);
  });

  it("keeps the flag check first: a disabled Worker answers 404 without touching the limiter", async () => {
    const seen: string[] = [];
    const s = setup(baseEnv({ TRIAL_ENABLED: "false", RATE_LIMITER: limiter([false], seen) }));
    expect((await s.w.fetch(post("/api/trial/start", BODY), s.env, ctx())).status).toBe(404);
    expect(seen).toEqual([]);
  });

  it("fails open when the limiter itself throws", async () => {
    const s = setup(baseEnv({ RATE_LIMITER: { limit: async () => { throw new Error("down"); } } }));
    expect((await s.w.fetch(post("/api/trial/eligibility", BODY), s.env, ctx())).status).toBe(200);
  });

  it("is absent in tests and local dev, which must keep working", async () => {
    const s = setup();
    expect((await s.w.fetch(post("/api/trial/eligibility", BODY), s.env, ctx())).status).toBe(200);
  });
});
