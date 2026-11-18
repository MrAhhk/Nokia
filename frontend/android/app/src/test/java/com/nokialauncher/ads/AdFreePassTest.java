package com.nokialauncher.ads;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class AdFreePassTest {
    private static final long T = 1_800_000_000_000L;

    @Test public void lastsExactlyOneDayFromTheReward() {
        long end = AdFreePass.expiryFor(T);
        assertEquals(T + 24L * 60 * 60 * 1000, end);
        assertTrue(AdFreePass.active(T, end, T));
        assertTrue(AdFreePass.active(T, end, end - 1));
        assertFalse(AdFreePass.active(T, end, end));
    }

    @Test public void clockMovedBackEndsThePassInsteadOfExtendingIt() {
        assertFalse(AdFreePass.active(T, AdFreePass.expiryFor(T), T - 1));
    }

    @Test public void missingOrTamperedRecordIsInactive() {
        assertFalse(AdFreePass.active(0, 0, T));
        assertFalse(AdFreePass.active(T, T, T));
        assertFalse(AdFreePass.active(T, T + AdFreePass.DURATION_MS + 1, T + 1));
    }
}
