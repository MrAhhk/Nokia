package com.nokialauncher.themes;

import org.junit.Test;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

import static org.junit.Assert.*;

public class PhotoImportLimitsTest {
    @Test public void dimensionsRejectUnknownAndOversizedSourcesWithoutOverflow() {
        assertTrue(PhotoImportLimits.validDimensions(6000, 4000));
        assertFalse(PhotoImportLimits.validDimensions(6001, 4000));
        assertFalse(PhotoImportLimits.validDimensions(Integer.MAX_VALUE, Integer.MAX_VALUE));
        assertFalse(PhotoImportLimits.validDimensions(0, 12));
        assertFalse(PhotoImportLimits.validDimensions(12, -1));
    }

    @Test public void subsamplingRetainsDetailWithBoundedDecode() {
        assertEquals(1, PhotoImportLimits.sampleSize(1024, 640));
        assertEquals(4, PhotoImportLimits.sampleSize(6000, 4000));
        assertEquals(2, PhotoImportLimits.sampleSize(2048, 100));
    }

    @Test public void streamedLimitHandlesExactBoundaryAndRejectsExcess() throws IOException {
        ByteArrayOutputStream copy = new ByteArrayOutputStream();
        PhotoImportLimits.copy(new ByteArrayInputStream(new byte[7]), copy, 7);
        assertEquals(7, copy.size());
        copy.reset();
        assertThrows(IOException.class, () -> PhotoImportLimits.copy(
                new ByteArrayInputStream(new byte[8]), copy, 7));
        assertTrue(copy.size() <= 7);
    }

    @Test public void base64EnvelopeIsIncludedInLimit() {
        assertTrue(PhotoImportLimits.fitsDataUrl(307182));
        assertFalse(PhotoImportLimits.fitsDataUrl(307183));
    }
}
