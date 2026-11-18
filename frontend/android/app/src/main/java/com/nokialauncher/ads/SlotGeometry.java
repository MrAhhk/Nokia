package com.nokialauncher.ads;

/** Pure slot arithmetic, kept free of Android types so it is JVM-testable. */
final class SlotGeometry {
    /** Narrower slots cannot render most banner demand (smallest common creative is 300 dp wide). */
    static final int MIN_WIDTH_DP = 300;
    /** Google's floor for inline adaptive banner max height. */
    static final int MIN_HEIGHT_DP = 32;

    final int left, top, width, height;

    private SlotGeometry(int left, int top, int width, int height) {
        this.left = left; this.top = top; this.width = width; this.height = height;
    }

    /**
     * The web slot is reported in WebView viewport device pixels. The banner holder lives in the
     * activity content frame, so the WebView's own offset there is added. Returns null when the
     * slot is too small to show a real banner (the clock fallback then stays visible).
     */
    static SlotGeometry of(int x, int y, int width, int height, int webViewLeft, int webViewTop, float density) {
        if (!(density > 0) || width <= 0 || height <= 0) return null;
        if (toDp(width, density) < MIN_WIDTH_DP || toDp(height, density) < MIN_HEIGHT_DP) return null;
        return new SlotGeometry(Math.max(0, x) + webViewLeft, Math.max(0, y) + webViewTop, width, height);
    }

    int widthDp(float density) { return toDp(width, density); }

    int heightDp(float density) { return toDp(height, density); }

    boolean sameSize(SlotGeometry other) {
        return other != null && other.width == width && other.height == height;
    }

    private static int toDp(int px, float density) {
        return (int) Math.floor(px / density);
    }
}
