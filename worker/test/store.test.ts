import { describe, expect, it } from "vitest";
import { D1TrialStore } from "../src/store";
import { asD1, FakeD1 } from "./d1shim";

const record = (nonceHash: string, createdAt = 1000) => ({
  nonceHash,
  issuedAtMs: 5,
  durationMs: 9,
  status: "pending" as const,
  createdAt,
});

describe("D1TrialStore", () => {
  it("finds nothing, inserts, and finds the stored record", async () => {
    const db = new FakeD1();
    const store = new D1TrialStore(asD1(db));
    expect(await store.find("h")).toBeNull();
    expect(await store.insertPending(record("h"))).toBe(true);
    expect(await store.find("h")).toEqual(record("h"));
  });

  it("reports a primary-key conflict as false and keeps the original row", async () => {
    const db = new FakeD1();
    const store = new D1TrialStore(asD1(db));
    await store.insertPending(record("h"));
    expect(await store.insertPending({ ...record("h"), issuedAtMs: 99 })).toBe(false);
    expect((await store.find("h"))!.issuedAtMs).toBe(5);
    expect(db.statements.some((s) => s.includes("ON CONFLICT(nonce_hash) DO NOTHING"))).toBe(true);
  });

  it("marks a record issued", async () => {
    const db = new FakeD1();
    const store = new D1TrialStore(asD1(db));
    await store.insertPending(record("h"));
    await store.markIssued("h");
    expect((await store.find("h"))!.status).toBe("issued");
  });

  it("deletes only rows older than the cutoff and returns the count", async () => {
    const db = new FakeD1();
    const store = new D1TrialStore(asD1(db));
    await store.insertPending(record("old", 100));
    await store.insertPending(record("edge", 500));
    await store.insertPending(record("new", 900));
    expect(await store.deleteOlderThan(500)).toBe(1);
    expect(await store.find("old")).toBeNull();
    expect(await store.find("edge")).not.toBeNull();
    expect(await store.find("new")).not.toBeNull();
  });

  it("uses only bound parameters, never interpolating values into SQL", async () => {
    const db = new FakeD1();
    const store = new D1TrialStore(asD1(db));
    await store.insertPending(record("x'; DROP TABLE trial_grants;--"));
    await store.find("x'; DROP TABLE trial_grants;--");
    expect(db.statements.join("\n")).not.toContain("DROP");
  });

  it("consumes a challenge nonce once and reports reuse as false", async () => {
    const db = new FakeD1();
    const store = new D1TrialStore(asD1(db));
    expect(await store.consumeChallenge("n1", 10)).toBe(true);
    expect(await store.consumeChallenge("n1", 20)).toBe(false);
    expect(await store.consumeChallenge("n2", 20)).toBe(true);
    expect(db.challenges.get("n1")).toBe(10);
    expect(db.statements.some((s) => s.includes("INSERT INTO trial_challenges") && s.includes("ON CONFLICT(nonce) DO NOTHING"))).toBe(true);
  });

  it("deletes only challenges older than the cutoff", async () => {
    const db = new FakeD1();
    const store = new D1TrialStore(asD1(db));
    await store.consumeChallenge("old", 100);
    await store.consumeChallenge("edge", 500);
    await store.consumeChallenge("new", 900);
    expect(await store.deleteChallengesOlderThan(500)).toBe(1);
    expect([...db.challenges.keys()].sort()).toEqual(["edge", "new"]);
  });
});
