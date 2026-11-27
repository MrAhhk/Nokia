package com.nokialauncher.themes;

/** Fixed, high-contrast pairs for launcher controls that draw over native surfaces. */
public final class NativeMiniscreenTheme {
    public static final NativeMiniscreenTheme DEFAULT = new NativeMiniscreenTheme(false, 0, 0);
    private static final NativeMiniscreenTheme DARK = new NativeMiniscreenTheme(true, 0xffffffff, 0xff111111);
    private static final NativeMiniscreenTheme LIGHT = new NativeMiniscreenTheme(true, 0xff000000, 0xfff7f7f7);
    public final boolean enabled;
    private final int foreground;
    private final int background;

    private NativeMiniscreenTheme(boolean enabled, int foreground, int background) {
        this.enabled = enabled;
        this.foreground = foreground;
        this.background = background;
    }

    public static NativeMiniscreenTheme parse(boolean enabled, Object foreground, Object background) {
        NativeMiniscreenTheme theme;
        if ("#ffffff".equals(foreground) && "#111111".equals(background)) theme = DARK;
        else if ("#000000".equals(foreground) && "#f7f7f7".equals(background)) theme = LIGHT;
        else throw new IllegalArgumentException("invalid_miniscreen_palette");
        return enabled ? theme : DEFAULT;
    }

    public int foregroundOr(int fallback) { return enabled ? foreground : fallback; }
    public int backgroundOr(int fallback) { return enabled ? background : fallback; }
}
