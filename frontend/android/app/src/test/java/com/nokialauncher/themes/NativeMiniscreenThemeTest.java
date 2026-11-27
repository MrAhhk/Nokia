package com.nokialauncher.themes;

import org.junit.Test;
import static org.junit.Assert.*;

public class NativeMiniscreenThemeTest {
    @Test public void enabledPaletteUsesContrastPair() {
        NativeMiniscreenTheme dark = NativeMiniscreenTheme.parse(true, "#ffffff", "#111111");
        NativeMiniscreenTheme light = NativeMiniscreenTheme.parse(true, "#000000", "#f7f7f7");
        assertEquals(0xffffffff, dark.foregroundOr(0));
        assertEquals(0xff111111, dark.backgroundOr(0));
        assertEquals(0xff000000, light.foregroundOr(0));
        assertEquals(0xfff7f7f7, light.backgroundOr(0));
    }

    @Test public void disabledPaletteUsesExistingNativeColors() {
        NativeMiniscreenTheme disabled = NativeMiniscreenTheme.parse(false, "#ffffff", "#111111");
        assertSame(NativeMiniscreenTheme.DEFAULT, disabled);
        assertEquals(11, disabled.foregroundOr(11));
        assertEquals(22, disabled.backgroundOr(22));
    }

    @Test public void unrecognizedAndLowContrastValuesAreRejected() {
        assertThrows(IllegalArgumentException.class, () -> NativeMiniscreenTheme.parse(true, "#ffffff", "#f7f7f7"));
        assertThrows(IllegalArgumentException.class, () -> NativeMiniscreenTheme.parse(true, "#000000", "#111111"));
        assertThrows(IllegalArgumentException.class, () -> NativeMiniscreenTheme.parse(false, "#abc", "#111111"));
    }
}
