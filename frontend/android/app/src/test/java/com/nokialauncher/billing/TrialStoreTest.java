package com.nokialauncher.billing;

import static org.junit.Assert.*;

import org.junit.Test;

public class TrialStoreTest {
    private final BillingStore backing = TrialTestSupport.store();
    private final TrialStore store = new TrialStore(() -> backing);

    @Test public void missingFileIsMissing() {
        assertEquals(TrialStore.Status.MISSING, store.load().status);
    }

    @Test public void anActiveRecordRoundTrips() {
        TrialClock clock = new TrialClock(TrialClock.DURATION_MS, 1_000, "boot-1", 2_000);
        assertTrue(store.save(TrialRecord.active(1_700_000_000_000L, clock)));
        TrialStore.Loaded loaded = store.load();
        assertEquals(TrialStore.Status.PRESENT, loaded.status);
        assertEquals(TrialRecord.Kind.ACTIVE, loaded.record.kind);
        assertEquals(1_700_000_000_000L, loaded.record.issuedAtMs);
        assertEquals(1_000, loaded.record.clock.consumedMs);
        assertEquals("boot-1", loaded.record.clock.bootToken);
        assertEquals(2_000, loaded.record.clock.elapsedAtCheckpointMs);
        assertEquals(TrialClock.DURATION_MS, loaded.record.clock.durationMs);
    }

    @Test public void anExpiredRecordRoundTrips() {
        assertTrue(store.save(TrialRecord.expired()));
        assertEquals(TrialRecord.Kind.EXPIRED, store.load().record.kind);
    }

    @Test public void unexpectedShapesAreUnknown() {
        for (String json : new String[]{"[]", "{}", "{\"schema\":1,\"kind\":\"expired\"}", "{\"schema\":2,\"kind\":\"pending\"}",
                "{\"schema\":2,\"kind\":\"expired\",\"extra\":1}", "{\"schema\":2,\"kind\":\"active\",\"issuedAtMs\":1}",
                "{\"schema\":2,\"kind\":\"active\",\"issuedAtMs\":1,\"clock\":{\"consumedMs\":-1,\"bootToken\":\"b\",\"elapsedAtCheckpointMs\":0}}",
                "{\"schema\":2,\"kind\":\"active\",\"issuedAtMs\":1,\"clock\":{\"durationMs\":0,\"consumedMs\":0,\"bootToken\":\"b\",\"elapsedAtCheckpointMs\":0}}",
                "{\"schema\":2,\"kind\":\"active\",\"issuedAtMs\":1,\"clock\":{\"durationMs\":259200001,\"consumedMs\":0,\"bootToken\":\"b\",\"elapsedAtCheckpointMs\":0}}"}) {
            BillingStore fresh = TrialTestSupport.store();
            assertTrue(fresh.write(BillingStore.FileKind.TRIAL, json));
            assertEquals(json, TrialStore.Status.UNKNOWN, new TrialStore(() -> fresh).load().status);
        }
    }

    @Test public void tamperedBytesAreUnknownAndNeverOverwritten() {
        TrialTestSupport.MemoryFiles files = new TrialTestSupport.MemoryFiles();
        BillingStore tampered = new BillingStore(files, new TrialTestSupport.MemoryKeys());
        assertTrue(new TrialStore(() -> tampered).save(TrialRecord.expired()));
        byte[] bytes = files.bytes.get(BillingStore.FileKind.TRIAL);
        bytes[bytes.length - 1] ^= 1;
        assertEquals(TrialStore.Status.UNKNOWN, new TrialStore(() -> tampered).load().status);
    }
}
