package com.nokialauncher.themes;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

final class PhotoImportLimits {
    static final int MAX_SOURCE_BYTES = 12 * 1024 * 1024;
    static final int MAX_EDGE = 1024;
    static final String DATA_URL_PREFIX = "data:image/jpeg;base64,";
    private static final int MAX_ENCODED_JPEG_BYTES = (400 * 1024 - DATA_URL_PREFIX.length()) / 4 * 3;

    private PhotoImportLimits() {}

    static boolean validDimensions(int width, int height) {
        return width > 0 && height > 0 && (long) width * height <= 24_000_000;
    }

    static int sampleSize(int width, int height) {
        int longest = Math.max(width, height);
        int sample = 1;
        while (longest / (sample * 2) >= MAX_EDGE) sample *= 2;
        return sample;
    }

    static void copy(InputStream input, OutputStream output, int maxBytes) throws IOException {
        byte[] buffer = new byte[8192];
        int total = 0;
        for (int count; (count = input.read(buffer, 0, Math.min(buffer.length, maxBytes - total + 1))) != -1; ) {
            if (Thread.currentThread().isInterrupted() || count > maxBytes - total) {
                throw new IOException("photo_source_limit");
            }
            output.write(buffer, 0, count);
            total += count;
        }
    }

    static boolean fitsDataUrl(long bytes) {
        return bytes > 0 && bytes <= MAX_ENCODED_JPEG_BYTES;
    }
}
