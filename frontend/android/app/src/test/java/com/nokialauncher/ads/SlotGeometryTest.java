package com.nokialauncher.ads;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class SlotGeometryTest {
    @Test public void addsTheWebViewOffsetAndClampsNegativeOrigins() {
        SlotGeometry g = SlotGeometry.of(-4, 120, 990, 162, 0, 72, 3f);
        assertEquals(0, g.left);
        assertEquals(192, g.top);
        assertEquals(330, g.widthDp(3f));
        assertEquals(54, g.heightDp(3f));
    }

    @Test public void rejectsSlotsTooSmallForRealDemand() {
        assertNull(SlotGeometry.of(0, 0, 897, 162, 0, 0, 3f));   // 299 dp wide
        assertNull(SlotGeometry.of(0, 0, 990, 93, 0, 0, 3f));    // 31 dp high
        assertNull(SlotGeometry.of(0, 0, 990, 162, 0, 0, 0f));
    }

    @Test public void sizeEqualityIgnoresPosition() {
        assertTrue(SlotGeometry.of(0, 0, 990, 162, 0, 0, 3f).sameSize(SlotGeometry.of(9, 400, 990, 162, 0, 0, 3f)));
    }
}
