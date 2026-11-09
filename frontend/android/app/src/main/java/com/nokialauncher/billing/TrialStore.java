package com.nokialauncher.billing;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.function.Supplier;

/** Authenticated trial file on the existing BillingStore. Anything unexpected is UNKNOWN, which the
 * controller treats as an expired trial. BillingStore never overwrites unreadable bytes.
 */
public final class TrialStore {
    public enum Status { MISSING, PRESENT, UNKNOWN }
    public static final class Loaded {
        public final Status status; public final TrialRecord record;
        private Loaded(Status status, TrialRecord record) { this.status = status; this.record = record; }
    }
    private static final Loaded MISSING = new Loaded(Status.MISSING, null), UNKNOWN = new Loaded(Status.UNKNOWN, null);
    private static final long SCHEMA = 2;

    private final Supplier<BillingStore> store;
    public TrialStore(Supplier<BillingStore> store) { this.store = java.util.Objects.requireNonNull(store); }

    public Loaded load() {
        BillingStore.ReadResult read = store.get().read(BillingStore.FileKind.TRIAL);
        if (read.status == BillingStore.Status.MISSING) return MISSING;
        if (read.status != BillingStore.Status.PRESENT) return UNKNOWN;
        try { return new Loaded(Status.PRESENT, decode(read.json)); }
        catch (RuntimeException invalid) { return UNKNOWN; }
    }

    public boolean save(TrialRecord record) { return store.get().write(BillingStore.FileKind.TRIAL, encode(record)); }

    static String encode(TrialRecord record) {
        JsonObject root = new JsonObject();
        root.addProperty("schema", SCHEMA); root.addProperty("kind", record.kind.wire);
        if (record.kind == TrialRecord.Kind.ACTIVE) {
            root.addProperty("issuedAtMs", record.issuedAtMs);
            JsonObject clock = new JsonObject();
            clock.addProperty("durationMs", record.clock.durationMs);
            clock.addProperty("consumedMs", record.clock.consumedMs); clock.addProperty("bootToken", record.clock.bootToken);
            clock.addProperty("elapsedAtCheckpointMs", record.clock.elapsedAtCheckpointMs);
            root.add("clock", clock);
        }
        return root.toString();
    }

    private TrialRecord decode(String json) {
        JsonElement parsed = JsonParser.parseString(json);
        if (!parsed.isJsonObject()) throw new IllegalArgumentException("trial_shape");
        JsonObject root = parsed.getAsJsonObject();
        if (root.get("schema") == null || root.get("schema").getAsLong() != SCHEMA) throw new IllegalArgumentException("trial_schema");
        String kind = root.get("kind").getAsString();
        if ("expired".equals(kind)) { keys(root, "schema", "kind"); return TrialRecord.expired(); }
        if (!"active".equals(kind)) throw new IllegalArgumentException("trial_kind");
        keys(root, "schema", "kind", "issuedAtMs", "clock");
        JsonObject clockJson = root.getAsJsonObject("clock");
        keys(clockJson, "durationMs", "consumedMs", "bootToken", "elapsedAtCheckpointMs");
        long durationMs = clockJson.get("durationMs").getAsLong();
        if (durationMs <= 0 || durationMs > TrialClock.DURATION_MS) throw new IllegalArgumentException("trial_duration");
        TrialClock clock = new TrialClock(durationMs, clockJson.get("consumedMs").getAsLong(),
                clockJson.get("bootToken").getAsString(), clockJson.get("elapsedAtCheckpointMs").getAsLong());
        return TrialRecord.active(root.get("issuedAtMs").getAsLong(), clock);
    }

    private static void keys(JsonObject object, String... expected) {
        Set<String> actual = new HashSet<>(); for (String key : object.keySet()) actual.add(key);
        if (!actual.equals(new HashSet<>(Arrays.asList(expected)))) throw new IllegalArgumentException("trial_keys");
    }
}
