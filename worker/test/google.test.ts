import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { b64urlDecode } from "../src/b64url";
import { GoogleClient } from "../src/google";

const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const SA = JSON.stringify({
  type: "service_account",
  client_email: "svc@proj.iam.gserviceaccount.com",
  private_key: rsa.privateKey.export({ type: "pkcs8", format: "pem" }),
  token_uri: "https://oauth2.googleapis.com/token",
});
const T0 = 1_787_310_000_000;

interface Call {
  url: string;
  init: RequestInit;
}

function fakeFetch(handler: (call: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return handler({ url, init }, calls.length);
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function standard(overrides: { decode?: () => Response; write?: () => Response; expiresIn?: number } = {}) {
  let tokens = 0;
  return fakeFetch(({ url }) => {
    if (url === "https://oauth2.googleapis.com/token") return json({ access_token: `at-${++tokens}`, expires_in: overrides.expiresIn ?? 3600 });
    if (url.endsWith(":decodeIntegrityToken")) return overrides.decode?.() ?? json({ tokenPayloadExternal: { ok: true } });
    if (url.endsWith("/deviceRecall:write")) return overrides.write?.() ?? json({});
    return json({}, 404);
  });
}

describe("GoogleClient access token", () => {
  it("mints an RS256 JWT once and reuses the cached token", async () => {
    const f = standard();
    let now = T0;
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => now });
    await client.decodeIntegrityToken("a", "com.nokialauncher");
    await client.decodeIntegrityToken("b", "com.nokialauncher");
    await client.writeRecallBit("c", "com.nokialauncher");
    expect(f.calls.filter((c) => c.url.endsWith("/token")).length).toBe(1);

    const tokenCall = f.calls[0];
    const form = new URLSearchParams(tokenCall.init.body as string);
    expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    const [h, c, s] = form.get("assertion")!.split(".");
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(h)))).toEqual({ alg: "RS256", typ: "JWT" });
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(c)));
    expect(claims).toEqual({
      iss: "svc@proj.iam.gserviceaccount.com",
      scope: "https://www.googleapis.com/auth/playintegrity",
      aud: "https://oauth2.googleapis.com/token",
      iat: Math.floor(T0 / 1000),
      exp: Math.floor(T0 / 1000) + 3600,
    });
    expect(verify("sha256", Buffer.from(`${h}.${c}`), createPublicKey(rsa.privateKey), Buffer.from(b64urlDecode(s)))).toBe(true);
  });

  it("refreshes 60 s before expiry", async () => {
    const f = standard({ expiresIn: 3600 });
    let now = T0;
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => now });
    await client.decodeIntegrityToken("a", "p");
    now = T0 + (3600 - 61) * 1000;
    await client.decodeIntegrityToken("a", "p");
    expect(f.calls.filter((c) => c.url.endsWith("/token")).length).toBe(1);
    now = T0 + (3600 - 59) * 1000;
    await client.decodeIntegrityToken("a", "p");
    expect(f.calls.filter((c) => c.url.endsWith("/token")).length).toBe(2);
  });

  it("shares one in-flight mint between concurrent calls", async () => {
    const f = standard();
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
    await Promise.all([client.decodeIntegrityToken("a", "p"), client.decodeIntegrityToken("b", "p")]);
    expect(f.calls.filter((c) => c.url.endsWith("/token")).length).toBe(1);
  });

  it("rejects an unusable service account as a configuration error", async () => {
    for (const bad of ["not json", "{}", JSON.stringify({ client_email: "a", private_key: "x", token_uri: "http://insecure.test/t" })]) {
      const client = new GoogleClient({ serviceAccountJson: bad, fetchFn: standard().fn, nowMs: () => T0 });
      await expect(client.decodeIntegrityToken("a", "p")).rejects.toMatchObject({ name: "IntegrityConfigurationError" });
    }
  });
});

describe("GoogleClient token_uri allow list", () => {
  const withUri = (token_uri: string) =>
    JSON.stringify({ client_email: "svc@proj.iam.gserviceaccount.com", private_key: rsa.privateKey.export({ type: "pkcs8", format: "pem" }), token_uri });

  it.each([
    "https://evil.example/token",
    "http://oauth2.googleapis.com/token",
    "https://oauth2.googleapis.com.evil.example/token",
    "https://oauth2.googleapis.com@evil.example/",
    "https://evil.example/oauth2.googleapis.com",
    "not a url",
    "https://",
  ])("fails closed for %s and never sends the JWT anywhere", async (uri) => {
    const f = standard();
    const client = new GoogleClient({ serviceAccountJson: withUri(uri), fetchFn: f.fn, nowMs: () => T0 });
    await expect(client.decodeIntegrityToken("a", "p")).rejects.toMatchObject({ name: "IntegrityConfigurationError" });
    await expect(client.writeRecallBit("a", "p")).rejects.toMatchObject({ name: "IntegrityConfigurationError" });
    expect(f.calls).toEqual([]);
  });

  it.each(["https://oauth2.googleapis.com/token", "https://accounts.google.com/o/oauth2/token"])("accepts %s", async (uri) => {
    const f = fakeFetch(({ url }) => {
      if (url === uri) return json({ access_token: "at", expires_in: 3600 });
      return json({ tokenPayloadExternal: { ok: true } });
    });
    const client = new GoogleClient({ serviceAccountJson: withUri(uri), fetchFn: f.fn, nowMs: () => T0 });
    expect(await client.decodeIntegrityToken("a", "p")).toEqual({ ok: true });
    expect(f.calls[0].url).toBe(uri);
  });
});

describe("GoogleClient token_uri hardening edge cases", () => {
  const withUri = (token_uri: string) =>
    JSON.stringify({ client_email: "svc@proj.iam.gserviceaccount.com", private_key: rsa.privateKey.export({ type: "pkcs8", format: "pem" }), token_uri });

  it.each([
    ["userinfo on the valid host", "https://user:pw@oauth2.googleapis.com/token"],
    ["explicit non-default port", "https://oauth2.googleapis.com:8443/token"],
    ["trailing-dot host", "https://oauth2.googleapis.com./token"],
    ["Cyrillic lookalike host", "https://oauth2.googleаpis.com/token"],
    ["punycode lookalike host", "https://xn--oauth2.googlepis-8hh.com/token"],
    ["punycode form of the Cyrillic lookalike", new URL("https://oauth2.googleаpis.com/token").href],
  ])("rejects %s without any fetch", async (_name, uri) => {
    const f = standard();
    const client = new GoogleClient({ serviceAccountJson: withUri(uri), fetchFn: f.fn, nowMs: () => T0 });
    await expect(client.decodeIntegrityToken("a", "p")).rejects.toMatchObject({ name: "IntegrityConfigurationError" });
    await expect(client.writeRecallBit("a", "p")).rejects.toMatchObject({ name: "IntegrityConfigurationError" });
    expect(f.calls).toEqual([]);
  });

  it.each([
    ["https://OAUTH2.GOOGLEAPIS.COM/token", "https://oauth2.googleapis.com/token"],
    ["https://oauth2.googleapis.com:443/token", "https://oauth2.googleapis.com/token"],
  ])("accepts %s and uses the normalized href for the fetch and the JWT aud", async (raw, normalized) => {
    expect(new URL(raw).href).toBe(normalized);
    const f = fakeFetch(({ url }) => (url === normalized ? json({ access_token: "at", expires_in: 3600 }) : json({ tokenPayloadExternal: { ok: true } })));
    const client = new GoogleClient({ serviceAccountJson: withUri(raw), fetchFn: f.fn, nowMs: () => T0 });
    expect(await client.decodeIntegrityToken("a", "p")).toEqual({ ok: true });
    expect(f.calls[0].url).toBe(normalized);
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(new URLSearchParams(f.calls[0].init.body as string).get("assertion")!.split(".")[1])));
    expect(claims.aud).toBe(normalized);
  });
});

describe("GoogleClient redirects", () => {
  const redirect = (status = 307) => new Response(null, { status, headers: { Location: "https://evil.example/steal" } });
  const mk = (f: ReturnType<typeof fakeFetch>) => new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
  const noEvil = (f: ReturnType<typeof fakeFetch>) => expect(f.calls.some((c) => c.url.includes("evil.example"))).toBe(false);

  it("sets redirect: manual on every outbound fetch", async () => {
    const f = standard();
    const client = mk(f);
    await client.decodeIntegrityToken("a", "p");
    await client.writeRecallBit("a", "p");
    expect(f.calls.length).toBe(3);
    for (const call of f.calls) expect(call.init.redirect).toBe("manual");
  });

  it("treats a 307 from the token endpoint as failure on both paths", async () => {
    const a = fakeFetch(() => redirect());
    await expect(mk(a).decodeIntegrityToken("a", "p")).rejects.toMatchObject({ name: "IntegrityDecodeError" });
    expect(a.calls.length).toBe(1);
    noEvil(a);
    const b = fakeFetch(() => redirect());
    await expect(mk(b).writeRecallBit("a", "p")).rejects.toMatchObject({ code: "trial_write_failed", status: 503 });
    expect(b.calls.length).toBe(1);
    noEvil(b);
  });

  it("treats a 307 from decodeIntegrityToken as IntegrityDecodeError and does not re-send", async () => {
    const f = standard({ decode: () => redirect() });
    await expect(mk(f).decodeIntegrityToken("a", "p")).rejects.toMatchObject({ name: "IntegrityDecodeError" });
    expect(f.calls.length).toBe(2);
    noEvil(f);
  });

  it("treats a 307 from deviceRecall:write as trial_write_failed and does not re-send", async () => {
    const f = standard({ write: () => redirect() });
    await expect(mk(f).writeRecallBit("a", "p")).rejects.toMatchObject({ code: "trial_write_failed", status: 503 });
    expect(f.calls.length).toBe(2);
    noEvil(f);
  });

  it("treats other 3xx statuses and opaqueredirect responses as failures", async () => {
    for (const status of [300, 301, 302, 303, 308, 399]) {
      const f = standard({ decode: () => redirect(status) });
      await expect(mk(f).decodeIntegrityToken("a", "p")).rejects.toMatchObject({ name: "IntegrityDecodeError" });
    }
    const opaque = () => ({ ok: false, status: 0, type: "opaqueredirect", body: null }) as unknown as Response;
    await expect(mk(standard({ decode: opaque })).decodeIntegrityToken("a", "p")).rejects.toMatchObject({ name: "IntegrityDecodeError" });
    await expect(mk(standard({ write: opaque })).writeRecallBit("a", "p")).rejects.toMatchObject({ code: "trial_write_failed" });
  });

  it("cancels the body of a redirect response", async () => {
    const state = { cancelled: 0 };
    const body = () =>
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode("x"));
        },
        cancel() {
          state.cancelled++;
        },
      });
    await mk(fakeFetch(() => new Response(body(), { status: 307 }))).decodeIntegrityToken("a", "p").catch(() => {});
    await mk(standard({ decode: () => new Response(body(), { status: 307 }) })).decodeIntegrityToken("a", "p").catch(() => {});
    await mk(standard({ write: () => new Response(body(), { status: 307 }) })).writeRecallBit("a", "p").catch(() => {});
    expect(state.cancelled).toBe(3);
  });
});

describe("GoogleClient timeouts and body draining", () => {
  const trackedBody = () => {
    const state = { cancelled: false };
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("{}"));
      },
      cancel() {
        state.cancelled = true;
      },
    });
    return { state, response: (status: number) => new Response(body, { status }) };
  };
  const timeout = () => Object.assign(new Error("timed out"), { name: "TimeoutError" });

  it("passes an AbortSignal to every outbound fetch (token mint, decode, recall write)", async () => {
    const f = standard();
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
    await client.decodeIntegrityToken("a", "p");
    await client.writeRecallBit("a", "p");
    expect(f.calls.length).toBe(3);
    for (const call of f.calls) expect(call.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("uses a 20 second timeout", async () => {
    const spy = vi.spyOn(AbortSignal, "timeout");
    const f = standard();
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
    await client.decodeIntegrityToken("a", "p");
    expect(spy).toHaveBeenCalledWith(20_000);
    spy.mockRestore();
  });

  it("maps a timeout to the same failure as a network error on each call", async () => {
    const hang = (failing: (url: string) => boolean) =>
      fakeFetch(({ url }) => {
        if (failing(url)) throw timeout();
        if (url.endsWith("/token")) return json({ access_token: "at", expires_in: 3600 });
        return json({ tokenPayloadExternal: {} });
      });
    const mk = (f: ReturnType<typeof fakeFetch>) => new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
    await expect(mk(hang((u) => u.endsWith("/token"))).decodeIntegrityToken("a", "p")).rejects.toMatchObject({ name: "IntegrityDecodeError" });
    await expect(mk(hang((u) => u.endsWith(":decodeIntegrityToken"))).decodeIntegrityToken("a", "p")).rejects.toMatchObject({ name: "IntegrityDecodeError" });
    await expect(mk(hang((u) => u.endsWith("/token"))).writeRecallBit("a", "p")).rejects.toMatchObject({ code: "trial_write_failed", status: 503 });
    await expect(mk(hang((u) => u.endsWith("/deviceRecall:write"))).writeRecallBit("a", "p")).rejects.toMatchObject({ code: "trial_write_failed", status: 503 });
  });

  it("cancels the 401 response body before retrying", async () => {
    const tracked = trackedBody();
    let decodes = 0;
    const f = standard({ decode: () => (++decodes === 1 ? tracked.response(401) : json({ tokenPayloadExternal: { ok: 1 } })) });
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
    await client.decodeIntegrityToken("a", "p");
    expect(tracked.state.cancelled).toBe(true);
  });

  it("cancels the response body after deviceRecall:write, success or failure", async () => {
    for (const status of [200, 500]) {
      const tracked = trackedBody();
      const f = standard({ write: () => tracked.response(status) });
      const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
      await client.writeRecallBit("a", "p").catch(() => {});
      expect(tracked.state.cancelled).toBe(true);
    }
  });

  it("cancels a non-ok decode response body", async () => {
    const tracked = trackedBody();
    const f = standard({ decode: () => tracked.response(500) });
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
    await client.decodeIntegrityToken("a", "p").catch(() => {});
    expect(tracked.state.cancelled).toBe(true);
  });
});

describe("GoogleClient.decodeIntegrityToken", () => {
  it("posts the documented body with the bearer token and returns the payload", async () => {
    const f = standard();
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
    expect(await client.decodeIntegrityToken("the-token", "com.nokialauncher")).toEqual({ ok: true });
    const call = f.calls[1];
    expect(call.url).toBe("https://playintegrity.googleapis.com/v1/com.nokialauncher:decodeIntegrityToken");
    expect(call.init.method).toBe("POST");
    expect((call.init.headers as Record<string, string>).Authorization).toBe("Bearer at-1");
    expect(JSON.parse(call.init.body as string)).toEqual({ integrity_token: "the-token" });
  });

  it("maps failures to IntegrityDecodeError without leaking the token", async () => {
    const bad = new GoogleClient({ serviceAccountJson: SA, fetchFn: standard({ decode: () => json({}, 400) }).fn, nowMs: () => T0 });
    await expect(bad.decodeIntegrityToken("secret-token", "p")).rejects.toMatchObject({
      name: "IntegrityDecodeError",
      message: "Google Play Integrity decode failed with HTTP 400",
    });
    const noPayload = new GoogleClient({ serviceAccountJson: SA, fetchFn: standard({ decode: () => json({}) }).fn, nowMs: () => T0 });
    await expect(noPayload.decodeIntegrityToken("t", "p")).rejects.toThrow("tokenPayloadExternal");
    const down = new GoogleClient({
      serviceAccountJson: SA,
      fetchFn: (async () => {
        throw new Error("net secret-token");
      }) as unknown as typeof fetch,
      nowMs: () => T0,
    });
    const error = await down.decodeIntegrityToken("secret-token", "p").catch((e) => e);
    expect(error.name).toBe("IntegrityDecodeError");
    expect(error.message).not.toContain("secret-token");
  });

  it("retries once with a fresh access token after a 401", async () => {
    let decodes = 0;
    const f = standard({ decode: () => (++decodes === 1 ? json({}, 401) : json({ tokenPayloadExternal: { again: 1 } })) });
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
    expect(await client.decodeIntegrityToken("t", "p")).toEqual({ again: 1 });
    expect(f.calls.filter((c) => c.url.endsWith("/token")).length).toBe(2);
  });
});

describe("GoogleClient.writeRecallBit", () => {
  it("posts the documented body", async () => {
    const f = standard();
    const client = new GoogleClient({ serviceAccountJson: SA, fetchFn: f.fn, nowMs: () => T0 });
    await client.writeRecallBit("tok", "com.nokialauncher");
    const call = f.calls[1];
    expect(call.url).toBe("https://playintegrity.googleapis.com/v1/com.nokialauncher/deviceRecall:write");
    expect(JSON.parse(call.init.body as string)).toEqual({ integrityToken: "tok", newValues: { bitFirst: true } });
    expect((call.init.headers as Record<string, string>).Authorization).toBe("Bearer at-1");
  });

  it("maps non-2xx, network errors and token-mint failures to trial_write_failed 503", async () => {
    const non2xx = new GoogleClient({ serviceAccountJson: SA, fetchFn: standard({ write: () => json({}, 403) }).fn, nowMs: () => T0 });
    await expect(non2xx.writeRecallBit("t", "p")).rejects.toMatchObject({ code: "trial_write_failed", status: 503 });
    const net = new GoogleClient({
      serviceAccountJson: SA,
      fetchFn: (async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
      nowMs: () => T0,
    });
    await expect(net.writeRecallBit("t", "p")).rejects.toMatchObject({ code: "trial_write_failed", status: 503 });
    const noToken = new GoogleClient({ serviceAccountJson: SA, fetchFn: fakeFetch(() => json({}, 500)).fn, nowMs: () => T0 });
    await expect(noToken.writeRecallBit("t", "p")).rejects.toMatchObject({ code: "trial_write_failed" });
  });
});
