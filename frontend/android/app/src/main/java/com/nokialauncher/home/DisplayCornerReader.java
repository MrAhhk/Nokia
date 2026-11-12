package com.nokialauncher.home;

import androidx.annotation.RequiresApi;
import android.os.Build;
import android.view.RoundedCorner;
import android.view.WindowInsets;
import android.view.View;
import android.view.Surface;
import android.graphics.Point;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/** Shared by the real native Home and its WebView feature surfaces; no engine dependency. */
public final class DisplayCornerReader {
    private DisplayCornerReader() {}
    private static final CompletableFuture<int[]> oemCorners = CompletableFuture.supplyAsync(() -> {
        if (Build.VERSION.SDK_INT < 26) return null;
        // ColorOS publishes real panel geometry separately from WindowInsets.
        // One read-only, bounded process per app process, off the main thread.
        Process process = null;
        try {
            process = new ProcessBuilder("/system/bin/getprop", "ro.oplus.display.rc.size").start();
            if (!process.waitFor(250, TimeUnit.MILLISECONDS)) return null;
            byte[] buffer = new byte[128];
            int length = process.getInputStream().read(buffer);
            return parseOem(length > 0 ? new String(buffer, 0, length, StandardCharsets.US_ASCII) : "");
        } catch (Exception unavailable) { return null; }
        finally { if (process != null) process.destroy(); }
    });

    public static void whenPrepared(Runnable callback) { oemCorners.thenRun(callback); }
    static int[] parseOem(String value) {
        if (value == null || value.length() > 127) return null;
        String[] parts = value.trim().split(",", -1);
        if (parts.length != 4) return null;
        int[] radii = new int[4];
        try {
            for (int i=0;i<4;i++) {
                if (!parts[i].matches("[0-9]{1,4}")) return null;
                radii[i] = Integer.parseInt(parts[i]);
                if (radii[i] > 1024) return null;
            }
        } catch (NumberFormatException invalid) { return null; }
        // The OEM tuple order is not public. Only uniform geometry is proven;
        // asymmetric devices must use the official per-corner API.
        for (int radius : radii) if (radius != radii[0]) return null;
        return radii;
    }
    public static DisplayCornerProfile read(View view) {
        DisplayCornerProfile nativeProfile = read(view.getRootWindowInsets());
        if (nativeProfile.topLeft+nativeProfile.topRight+nativeProfile.bottomRight+nativeProfile.bottomLeft > 0) return nativeProfile;
        int[] radii = oemCorners.getNow(null);
        android.view.Display display = view.getDisplay();
        if (radii == null || display == null || display.getDisplayId() != android.view.Display.DEFAULT_DISPLAY) return nativeProfile;
        Point size = new Point(); display.getRealSize(size);
        int[] location = new int[2]; view.getLocationOnScreen(location);
        int rotation = display.getRotation();
        int offset = rotation == Surface.ROTATION_90 ? 1 : rotation == Surface.ROTATION_180 ? 2 : rotation == Surface.ROTATION_270 ? 3 : 0;
        int naturalWidth = rotation%2 == 0 ? size.x : size.y;
        android.view.Display.Mode mode = display.getMode();
        float scale = naturalWidth/(float)Math.min(mode.getPhysicalWidth(), mode.getPhysicalHeight());
        int[] mapped = new int[4];
        for (int i=0;i<4;i++) mapped[i] = Math.round(radii[(i+offset)%4]*scale);
        // A partial window (notably IME) must not acquire the full screen's top corners.
        int left=location[0],top=location[1],right=size.x-left-view.getWidth(),bottom=size.y-top-view.getHeight();
        for(int i=0;i<4;i++) {
            int dx=i==0||i==3?left:right,dy=i<2?top:bottom;
            mapped[i] = dx>0||dy>0 ? 0 : mapped[i];
        }
        return new DisplayCornerProfile(true,mapped[0],mapped[1],mapped[2],mapped[3]);
    }
    public static DisplayCornerProfile read(WindowInsets insets) {
        return Build.VERSION.SDK_INT >= 31 && insets != null ? Api31.read(insets) : DisplayCornerProfile.square(false);
    }
    @RequiresApi(31)
    private static final class Api31 {
        private static int radius(WindowInsets insets, int position) {
            RoundedCorner corner = insets.getRoundedCorner(position);
            return corner == null ? 0 : corner.getRadius();
        }
        static DisplayCornerProfile read(WindowInsets insets) {
            return new DisplayCornerProfile(true, radius(insets, RoundedCorner.POSITION_TOP_LEFT),
                radius(insets, RoundedCorner.POSITION_TOP_RIGHT), radius(insets, RoundedCorner.POSITION_BOTTOM_RIGHT),
                radius(insets, RoundedCorner.POSITION_BOTTOM_LEFT));
        }
    }
}
