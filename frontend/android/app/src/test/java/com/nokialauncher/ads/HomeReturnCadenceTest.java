package com.nokialauncher.ads;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class HomeReturnCadenceTest {
    @Test public void everyFourthReturnIsDueAndStaysDueUntilShown() {
        HomeReturnCadence cadence = new HomeReturnCadence();
        for (int i = 1; i < HomeReturnCadence.EVERY; i++) assertFalse(cadence.record());
        assertTrue(cadence.record());
        assertTrue(cadence.record()); // ad was not ready: the next return shows it
        cadence.reset();
        assertFalse(cadence.record());
    }

    @Test public void preloadsImmediatelyFromZeroAndRestoresFromPersistedCount() {
        HomeReturnCadence cadence = new HomeReturnCadence();
        assertTrue(cadence.shouldPreload());

        HomeReturnCadence restored = new HomeReturnCadence(HomeReturnCadence.EVERY - 1);
        assertEquals(HomeReturnCadence.EVERY - 1, restored.count());
        assertTrue(restored.shouldPreload());
        assertTrue(restored.record());

        HomeReturnCadence clamped = new HomeReturnCadence(-5);
        assertEquals(0, clamped.count());
        assertTrue(clamped.shouldPreload());
    }
}
