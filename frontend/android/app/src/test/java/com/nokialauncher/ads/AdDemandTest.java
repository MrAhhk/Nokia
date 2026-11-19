package com.nokialauncher.ads;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class AdDemandTest {
    @Test public void fetchesOnlyOneStepBeforeAShow() {
        for (int count = 0; count < 4; count++) assertFalse("count " + count, AdDemand.preloadNow(count, 5));
        assertTrue(AdDemand.preloadNow(4, 5));
        assertTrue(AdDemand.preloadNow(5, 5)); // due and still unshown: keep the ad
    }

    @Test public void aFreshCadenceAfterAShowFetchesNothing() {
        assertFalse(AdDemand.preloadNow(0, 5));
    }
}
