package com.nokialauncher.ads;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class HomeReturnCadenceTest {
    @Test public void everyFifthReturnIsDueAndStaysDueUntilShown() {
        HomeReturnCadence cadence = new HomeReturnCadence();
        for (int i = 1; i < HomeReturnCadence.EVERY; i++) assertFalse(cadence.record());
        assertTrue(cadence.record());
        assertTrue(cadence.record()); // ad was not ready: the next return shows it
        cadence.reset();
        assertFalse(cadence.record());
    }
}
