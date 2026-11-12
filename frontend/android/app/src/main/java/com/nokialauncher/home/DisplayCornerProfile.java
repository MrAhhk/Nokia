package com.nokialauncher.home;

/** Shared physical-window corner radii, clockwise TL/TR/BR/BL. No manufacturer guesses. */
public final class DisplayCornerProfile {
    public final boolean supported;
    public final int topLeft, topRight, bottomRight, bottomLeft;

    public DisplayCornerProfile(boolean supported, int topLeft, int topRight, int bottomRight, int bottomLeft) {
        this.supported = supported;
        this.topLeft = bounded(topLeft); this.topRight = bounded(topRight);
        this.bottomRight = bounded(bottomRight); this.bottomLeft = bounded(bottomLeft);
    }
    private static int bounded(int radius) { return Math.max(0, Math.min(8192, radius)); }
    public static DisplayCornerProfile square(boolean supported) {
        return new DisplayCornerProfile(supported, 0, 0, 0, 0);
    }
    /** Canvas uses two radii per corner, in the same clockwise order. */
    public float[] insetRadii(float insetPx) {
        float inset = Float.isNaN(insetPx) || Float.isInfinite(insetPx) ? 0 : Math.max(0, insetPx);
        return new float[]{Math.max(0, topLeft-inset), Math.max(0, topLeft-inset),
            Math.max(0, topRight-inset), Math.max(0, topRight-inset),
            Math.max(0, bottomRight-inset), Math.max(0, bottomRight-inset),
            Math.max(0, bottomLeft-inset), Math.max(0, bottomLeft-inset)};
    }
    public String json() {
        return "{\"schema\":1,\"supported\":" + supported + ",\"radiiPx\":[" + topLeft + "," + topRight + "," + bottomRight + "," + bottomLeft + "]}";
    }
    @Override public boolean equals(Object other) {
        if (!(other instanceof DisplayCornerProfile)) return false;
        DisplayCornerProfile p = (DisplayCornerProfile) other;
        return supported == p.supported && topLeft == p.topLeft && topRight == p.topRight
            && bottomRight == p.bottomRight && bottomLeft == p.bottomLeft;
    }
    @Override public int hashCode() {
        return java.util.Objects.hash(supported, topLeft, topRight, bottomRight, bottomLeft);
    }
}
