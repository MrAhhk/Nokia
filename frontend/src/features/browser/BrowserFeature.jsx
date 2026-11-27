import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  addBrowserStateListener,
  controlBuiltInBrowser,
  startBuiltInBrowser,
  stopBuiltInBrowser,
  syncMiniscreenNativeTheme,
  updateBrowserSurfaceBounds,
} from "../../lib/launcherApps";
import { useMiniscreenTheme } from "../customization/ThemeProvider";
import { nativeThemePalette } from "../customization/nativeThemePalette";
import { BROWSER_START_URL } from "./browserAddress";
import { createBrowserKeypadController } from "./browserKeypad";
import "./browser.css";

const getNativeBounds = (element) => {
  const rect = element?.getBoundingClientRect();
  if (!rect) return null;
  const scale = window.devicePixelRatio || 1;
  return {
    x: Math.round(rect.left * scale),
    y: Math.round(rect.top * scale),
    width: Math.max(1, Math.round(rect.width * scale)),
    height: Math.max(1, Math.round(rect.height * scale)),
  };
};

const BrowserFeature = forwardRef(({ initialUrl = BROWSER_START_URL, onExit, openTabs = false }, ref) => {
  const surfaceRef = useRef(null);
  const initialUrlRef = useRef(initialUrl);
  const onExitRef = useRef(onExit);
  const keypadControllerRef = useRef(null);
  const tabsModeRef = useRef(openTabs);
  const capsLockRef = useRef(false);
  const startGenerationRef = useRef(0);
  const startedRef = useRef(false);
  const { committed } = useMiniscreenTheme();
  const committedThemeRef = useRef(committed);
  committedThemeRef.current = committed;
  const [nativeReady, setNativeReady] = useState(true);
  onExitRef.current = onExit;

  if (keypadControllerRef.current === null) {
    keypadControllerRef.current = createBrowserKeypadController({
      send: (command, options) => controlBuiltInBrowser(command, options).catch((error) =>
        console.warn(`Browser command ${command} failed:`, error)
      ),
      onExit: () => {
        tabsModeRef.current = false;
        // Route immediately; the existing unmount cleanup owns native teardown.
        // Chromium destruction must not gate Home on another bridge round trip.
        onExitRef.current();
      },
      getCapsLock: () => capsLockRef.current,
      onCapsLockToggle: () => { capsLockRef.current = !capsLockRef.current; },
    });
  }

  const startBrowser = useCallback(async (generation) => {
    const valid = () => startGenerationRef.current === generation && surfaceRef.current && document.visibilityState !== 'hidden';
    if (!valid()) return;
    try {
      const palette = nativeThemePalette(committedThemeRef.current);
      // Explicit Default also retires a previous native palette after recovery.
      await Promise.resolve().then(() => syncMiniscreenNativeTheme(palette)).catch(() => {});
      if (!valid()) return;
      const bounds = getNativeBounds(surfaceRef.current);
      if (!bounds) return;
      const result = await startBuiltInBrowser({ ...bounds, url: initialUrlRef.current });
      if (!valid()) return;
      startedRef.current = true;
      setNativeReady(result?.native !== false);
      if (openTabs) {
        tabsModeRef.current = true;
        await controlBuiltInBrowser("tabs", {});
      }
    } catch (error) {
      if (!valid()) return;
      if (error?.code === "dumb_mode_blocked" || error?.message === "dumb_mode_blocked" || error === "dumb_mode_blocked") {
        onExitRef.current?.();
        return;
      }
      console.error("Built-in browser unavailable:", error);
      setNativeReady(false);
    }
  }, [openTabs]);

  useEffect(() => {
    let frame;
    const schedule = () => {
      const generation = ++startGenerationRef.current;
      frame = requestAnimationFrame(() => startBrowser(generation));
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') { startGenerationRef.current++; cancelAnimationFrame(frame); }
      else if (!startedRef.current) schedule();
    };
    schedule(); document.addEventListener('visibilitychange', visibility);
    return () => {
      // Native completion may arrive after a replacement browser has mounted.
      // Only the generation that requested it may update state or route Home.
      startGenerationRef.current += 1;
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', visibility);
      stopBuiltInBrowser().catch(() => {});
    };
  }, [startBrowser]);

  useEffect(() => () => keypadControllerRef.current?.dispose(), []);

  useEffect(() => {
    const updateBounds = () => {
      const bounds = getNativeBounds(surfaceRef.current);
      if (bounds) updateBrowserSurfaceBounds(bounds).catch(() => {});
    };
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(updateBounds);
    if (surfaceRef.current) observer?.observe(surfaceRef.current);
    window.addEventListener("resize", updateBounds);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateBounds);
    };
  }, []);

  useEffect(() => {
    let listener;
    let disposed = false;
    addBrowserStateListener(({ event }) => {
      if (!disposed && event === "closed") onExitRef.current?.();
    }).then((handle) => {
      if (disposed) handle.remove();
      else listener = handle;
    }).catch(() => {});
    return () => {
      disposed = true;
      listener?.remove();
    };
  }, []);

  const handleKey = useCallback((key) => {
    if (key === "TAB") {
      tabsModeRef.current = true;
      keypadControllerRef.current?.handleKey("TAB");
      return;
    }
    if (tabsModeRef.current && key === "LEFT") {
      keypadControllerRef.current?.handleKey("TAB-PREVIOUS");
      return;
    }
    if (tabsModeRef.current && key === "RIGHT") {
      keypadControllerRef.current?.handleKey("TAB-NEXT");
      return;
    }
    if (key === "END") {
      tabsModeRef.current = false;
      capsLockRef.current = false;
    }
    keypadControllerRef.current?.handleKey(key);
  }, []);

  useImperativeHandle(ref, () => ({ handleKey }), [handleKey]);

  return (
    <div className="lcd-screen browser-screen" data-testid="screen-browser">
      <div
        ref={surfaceRef}
        className="browser-native-slot"
        aria-label="Built-in browser surface"
      >
        {!nativeReady && (
          <div className="browser-native-slot__fallback">
            Built-in browser is available in the Android app.
          </div>
        )}
      </div>
    </div>
  );
});

BrowserFeature.displayName = "BrowserFeature";

export default BrowserFeature;
