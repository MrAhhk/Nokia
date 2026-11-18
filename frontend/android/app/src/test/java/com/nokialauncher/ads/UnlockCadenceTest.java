package com.nokialauncher.ads;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class UnlockCadenceTest {
    @Test public void everyFifthUnlockIsDueAndStaysDueUntilShown() {
        int count = 0;
        for (int i = 1; i < UnlockCadence.EVERY; i++) { count = UnlockCadence.record(count); assertFalse(UnlockCadence.due(count)); }
        count = UnlockCadence.record(count);
        assertTrue(UnlockCadence.due(count));
        assertEquals(UnlockCadence.EVERY, UnlockCadence.record(count)); // not shown yet: still due, never overflows
        assertEquals(1, UnlockCadence.record(-3));
    }
}
