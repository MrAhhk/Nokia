import { memo, useRef, useCallback, useEffect, useLayoutEffect } from "react";
import useKeyFeedback from './useKeyFeedback';
import { SidephoneHandset, SidephoneAccessory } from "@/features/customization/SidephoneHardware";
import { speedDialIntent } from "@/domain/keyGrammar";
import { 
  Phone, 
  PhoneOff, 
  ChevronUp, 
  ChevronDown, 
  ChevronLeft, 
  ChevronRight, 
  Circle,
  Delete,
  House,
  Music2
} from "lucide-react";

// Android can deliver compatibility clicks after several pointer presses have
// already been handled. Their touch origin, rather than a timestamp/key token,
// distinguishes them from keyboard and accessibility activation.
const isTouchCompatibilityClick = event => {
  const native = event?.nativeEvent || event;
  return native?.sourceCapabilities?.firesTouchEvents === true || native?.pointerType === 'touch' || native?.pointerType === 'pen';
};

const Keypad = ({ onKeypadPress, variant = "default", appearance = "nokia", callLabel = "Phone or Call", dumbModeShortcutEnabled = false, holdSelectEnabled = false, speedDialEnabled = false }) => {
  const lastPressRef = useRef({ key: null, time: 0 });

  const keys = [
    { number: "1", letters: "" },
    { number: "2", letters: "ABC", icon: ChevronUp },
    { number: "3", letters: "DEF" },
    { number: "4", letters: "GHI", icon: ChevronLeft },
    { number: "5", letters: "JKL", icon: Circle },
    { number: "6", letters: "MNO", icon: ChevronRight },
    { number: "7", letters: "PQRS" },
    { number: "8", letters: "TUV", icon: ChevronDown },
    { number: "9", letters: "WXYZ" },
    { number: "*", letters: "+", icon: Delete },
    { number: "0", letters: "_" },
    { number: "#", letters: "BACK" },
  ];

  const handleKeyPress = useCallback((keyNumber) => {
    const now = Date.now();
    if (lastPressRef.current.key === keyNumber && now - lastPressRef.current.time < 30) {
      return;
    }
    lastPressRef.current = { key: keyNumber, time: now };
    onKeypadPress(keyNumber);
  }, [onKeypadPress]);

  const recentPointerRef = useRef(new Map());

  const handlePointerDown = useCallback((key) => {
    recentPointerRef.current.set(key, Date.now());
    handleKeyPress(key);
  }, [handleKeyPress]);

  const handleClick = useCallback((key) => {
    const lastTime = recentPointerRef.current.get(key) || 0;
    if (Date.now() - lastTime < 450) {
      return;
    }
    handleKeyPress(key);
  }, [handleKeyPress]);

  if (variant === "launcher") {
    return (
      <LauncherKeypad
        onPress={onKeypadPress}
        appearance={appearance}
        callLabel={callLabel}
        dumbModeShortcutEnabled={dumbModeShortcutEnabled}
        holdSelectEnabled={holdSelectEnabled}
        speedDialEnabled={speedDialEnabled}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3 md:gap-4 h-full w-full max-w-[400px]" data-testid="keypad">
      {/* Top Row: Nokia Control Keys */}
      <div className="grid grid-cols-3 gap-3 md:gap-4">
        {/* Green Call Button */}
        <button
          data-testid="keypad-btn-send"
          onPointerDown={() => handlePointerDown("SEND")}
          onClick={() => handleClick("SEND")}
          className={`
            flex items-center justify-center h-12 md:h-14 rounded-md border 
            shadow-[0_4px_0_rgba(34,197,94,0.1)] active:translate-y-[4px] active:shadow-none 
            border-green-500/20 bg-green-950/30 text-green-500
          `}
        >
          <Phone className="h-6 w-6" />
        </button>

        {/* Center Select Button */}
        <button
          data-testid="keypad-btn-select"
          onPointerDown={() => handlePointerDown("SELECT")}
          onClick={() => handleClick("SELECT")}
          className={`
            flex items-center justify-center h-12 md:h-14 rounded-md border 
            shadow-[0_4px_0_rgba(255,255,255,0.05)] active:translate-y-[4px] active:shadow-none 
            border-white/10 bg-[#111] text-white
          `}
        >
          <span className="text-xs md:text-sm font-bold tracking-widest">SELECT</span>
        </button>

        {/* Red End Call Button */}
        <button
          data-testid="keypad-btn-end"
          onPointerDown={() => handlePointerDown("END")}
          onClick={() => handleClick("END")}
          className={`
            flex items-center justify-center h-12 md:h-14 rounded-md border 
            shadow-[0_4px_0_rgba(239,68,68,0.1)] active:translate-y-[4px] active:shadow-none 
            border-red-500/20 bg-red-950/30 text-red-500
          `}
        >
          <PhoneOff className="h-6 w-6" />
        </button>
      </div>

      {/* Numeric Key Grid */}
      <div className="grid grid-cols-3 grid-rows-4 gap-3 md:gap-4 flex-1">
        {keys.map((key) => {
          const KeyIcon = key.icon;
          return (
            <button
              key={key.number}
              data-testid={`keypad-btn-${key.number === "*" ? "star" : key.number === "#" ? "hash" : key.number}`}
              onPointerDown={() => handlePointerDown(key.number)}
              onClick={() => handleClick(key.number)}
              className={`
                relative flex flex-col items-center justify-center rounded-md border border-white/10 
                shadow-[0_4px_0_rgba(255,255,255,0.05)] active:translate-y-[4px] active:shadow-none 
                bg-[#111] text-white
              `}
            >
              {/* Number and Arrow/Icon Container */}
              <div className="flex items-center gap-1">
                {/* Arrow indicator on Left side for 4, and Right side for 6 */}
                {KeyIcon && (key.number === "4" || key.number === "*") && (
                  <KeyIcon className="h-4 w-4 opacity-70" />
                )}

                {/* Arrow indicator on Top for 2 */}
                {KeyIcon && key.number === "2" && (
                  <div className="flex flex-col items-center justify-center">
                    <KeyIcon className="h-4 w-4 opacity-70 mb-0.5" />
                    <span className="text-xl md:text-2xl font-medium">{key.number}</span>
                  </div>
                )}

                {/* Arrow indicator on Bottom for 8 */}
                {KeyIcon && key.number === "8" && (
                  <div className="flex flex-col items-center justify-center">
                    <span className="text-xl md:text-2xl font-medium">{key.number}</span>
                    <KeyIcon className="h-4 w-4 opacity-70 mt-0.5" />
                  </div>
                )}

                {/* Standard render for 2 and 8 are handled above, others here */}
                {key.number !== "2" && key.number !== "8" && (
                  <span className="text-xl md:text-2xl font-medium">{key.number}</span>
                )}

                {/* Arrow indicator on Right side for 6, and bottom/other elements */}
                {KeyIcon && (key.number === "6" || key.number === "5") && (
                  <KeyIcon className={`h-4 w-4 opacity-70 ${key.number === "5" ? "h-2 w-2" : ""}`} />
                )}
              </div>

              {/* Text letters / labels */}
              {key.letters && (
                <div className="text-[9px] md:text-xs font-bold tracking-widest mt-0.5 opacity-60">
                  {key.letters}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

// Movement beyond this turns a hold into a swipe. Touches this close to the screen's bottom edge belong to
// Android's gesture navigation (Home / Recent apps).
const HOLD_SLOP_PX = 12;
const GESTURE_EDGE_PX = 24;

const LAUNCHER_NUMBER_KEYS = [
  { number: "1", letters: "◡◡" },
  { number: "2", letters: "ABC" },
  { number: "3", letters: "DEF" },
  { number: "4", letters: "GHI" },
  { number: "5", letters: "JKL" },
  { number: "6", letters: "MNO" },
  { number: "7", letters: "PQRS" },
  { number: "8", letters: "TUV" },
  { number: "9", letters: "WXYZ" },
  { number: "*", letters: "+" },
  { number: "0", letters: "▔" },
  { number: "#", letters: "▧" },
];

const HandsetLegend = ({ end = false }) => (
  <svg viewBox="0 0 70 38" aria-hidden="true" className="physical-handset">
    <path d="M6 22v-5C6 7 17 5 25 5h20c9 0 19 3 19 12v5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    {end && <><circle cx="35" cy="25" r="9" fill="none" stroke="currentColor" strokeWidth="3"/><path d="M35 20v10" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></>}
  </svg>
);

const SPEED_DIAL_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

const LauncherKeypad = memo(({ onPress, appearance = "nokia", callLabel = "Phone or Call", dumbModeShortcutEnabled = false, holdSelectEnabled = false, speedDialEnabled = false }) => {
  const feedback = useKeyFeedback();
  const isSidephone = appearance === "sidephone";
  const longPressTimersRef = useRef(new Map());
  const longPressFiredRef = useRef(new Map());
  const recentPointerRef = useRef(new Map());
  const holdStartRef = useRef(new Map());

  const clearAllLongPress = useCallback(() => {
    longPressTimersRef.current.forEach((timer) => clearTimeout(timer));
    longPressTimersRef.current.clear();
    holdStartRef.current.clear();
  }, []);

  useEffect(() => {
    const cancelPendingPresses = () => {
      clearAllLongPress();
      longPressFiredRef.current.clear();
      recentPointerRef.current.clear();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    };
    const cancelWhenHidden = () => {
      if (document.visibilityState === "hidden") cancelPendingPresses();
    };

    document.addEventListener("visibilitychange", cancelWhenHidden);
    window.addEventListener("blur", cancelPendingPresses);
    return () => {
      document.removeEventListener("visibilitychange", cancelWhenHidden);
      window.removeEventListener("blur", cancelPendingPresses);
      cancelPendingPresses();
    };
  }, [clearAllLongPress]);

  const handlePointerDownKey = useCallback((key) => {
    recentPointerRef.current.set(key, Date.now());
    onPress(key);
  }, [onPress]);

  const handleClickKey = useCallback((key, event) => {
    if (isTouchCompatibilityClick(event)) { recentPointerRef.current.delete(key); return; }
    // Physical pointer presses already dispatch on pointerdown. Their matching
    // click must never repeat the action, even after a hold or a stalled frame.
    if (event?.detail > 0 && recentPointerRef.current.has(key)) {
      recentPointerRef.current.delete(key);
      return;
    }
    const lastTime = recentPointerRef.current.get(key) || 0;
    if (Date.now() - lastTime < 450) {
      return;
    }
    onPress(key);
  }, [onPress]);

  const startLongPress = useCallback((key, longKey, event) => {
    if (longPressTimersRef.current.has(key)) {
      clearTimeout(longPressTimersRef.current.get(key));
    }
    // A touch that starts on Android's bottom gesture strip is the start of a Home / Recent apps swipe,
    // not a key press: it never holds and never types (hold-0 used to switch the torch on).
    if (event && Number.isFinite(event.clientY) && window.innerHeight - event.clientY <= GESTURE_EDGE_PX) {
      longPressTimersRef.current.delete(key);
      longPressFiredRef.current.set(key, true);
      recentPointerRef.current.set(key, Date.now());
      return;
    }
    holdStartRef.current.set(key, event && Number.isFinite(event.clientX) ? { x: event.clientX, y: event.clientY } : null);
    longPressFiredRef.current.set(key, false);
    const timer = setTimeout(() => {
      longPressFiredRef.current.set(key, true);
      longPressTimersRef.current.delete(key);
      onPress(longKey);
    }, 360);
    longPressTimersRef.current.set(key, timer);
  }, [onPress]);

  const finishLongPress = useCallback((key, shortKey) => {
    if (longPressTimersRef.current.has(key)) {
      clearTimeout(longPressTimersRef.current.get(key));
      longPressTimersRef.current.delete(key);
      if (!longPressFiredRef.current.get(key)) {
        recentPointerRef.current.set(key, Date.now());
        onPress(shortKey);
      }
    }
  }, [onPress]);

  const cancelLongPress = useCallback((key) => {
    if (longPressTimersRef.current.has(key)) {
      clearTimeout(longPressTimersRef.current.get(key));
      longPressTimersRef.current.delete(key);
    }
    holdStartRef.current.delete(key);
  }, []);

  // A finger that slides away from a held key is a swipe (Home, Recent apps, scroll): cancel the hold and
  // its short press too, and swallow the click that follows.
  useEffect(() => {
    const onMove = (event) => {
      holdStartRef.current.forEach((start, key) => {
        if (!start || !longPressTimersRef.current.has(key)) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) <= HOLD_SLOP_PX) return;
        clearTimeout(longPressTimersRef.current.get(key));
        longPressTimersRef.current.delete(key);
        holdStartRef.current.delete(key);
        longPressFiredRef.current.set(key, true);
        recentPointerRef.current.set(key, Date.now());
      });
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => document.removeEventListener("pointermove", onMove);
  }, []);

  useEffect(() => {
    if (dumbModeShortcutEnabled) return;
    if (longPressTimersRef.current.has('*') || longPressFiredRef.current.get('*') === true) {
      cancelLongPress('*');
      longPressFiredRef.current.delete('*');
      // A route change can replace star's handlers before its finger lifts.
      // Consume that gesture's eventual click in the new context as well.
      recentPointerRef.current.set('*', Date.now());
    }
  }, [dumbModeShortcutEnabled, cancelLongPress]);

  // Layout effect: cancel before paint so no frame can finish a hold under the old handlers.
  useLayoutEffect(() => {
    if (holdSelectEnabled) return;
    if (longPressTimersRef.current.has('SELECT') || longPressFiredRef.current.get('SELECT') === true) {
      cancelLongPress('SELECT');
      longPressFiredRef.current.delete('SELECT');
      // Opening the picker swaps Centre back to its plain handlers before the finger lifts.
      // Consume that gesture's eventual click so a hold never also selects.
      recentPointerRef.current.set('SELECT', Date.now());
    }
  }, [holdSelectEnabled, cancelLongPress]);

  // Leaving Home (or entering number entry) swaps 1–9 back to instant digits.
  // A hold in flight must not finish later, and its click must not also type the digit.
  useLayoutEffect(() => {
    if (speedDialEnabled) return;
    SPEED_DIAL_DIGITS.forEach((digit) => {
      if (longPressTimersRef.current.has(digit) || longPressFiredRef.current.get(digit) === true) {
        cancelLongPress(digit);
        longPressFiredRef.current.delete(digit);
        recentPointerRef.current.set(digit, Date.now());
      }
    });
  }, [speedDialEnabled, cancelLongPress]);

  const handleClickLongPress = useCallback((key, shortKey, event) => {
    if (isTouchCompatibilityClick(event)) {
      longPressFiredRef.current.set(key, false); recentPointerRef.current.delete(key); return;
    }
    if (longPressFiredRef.current.get(key)) {
      longPressFiredRef.current.set(key, false);
      return;
    }
    if (event?.detail > 0 && recentPointerRef.current.has(key)) {
      recentPointerRef.current.delete(key);
      return;
    }
    const lastTime = recentPointerRef.current.get(key) || 0;
    if (Date.now() - lastTime < 450) {
      return;
    }
    onPress(shortKey);
  }, [onPress]);

  return (
    <div className="physical-keypad" {...feedback} data-testid="keypad" onContextMenu={(e) => e.preventDefault()}
      onPointerDownCapture={event => {
        feedback.onPointerDownCapture?.(event);
        // LCD navigation retains focus while the physical keypad dispatches.
        // Keyboard/accessibility clicks continue to use the native buttons.
        if (event.target.closest('button')) event.preventDefault();
      }}>
      <div className="physical-controls">
        <button
          type="button"
          className="physical-key physical-soft-left"
          onClick={(event) => handleClickLongPress("SOFT_LEFT", "SOFT_LEFT", event)}
          onPointerDown={(e) => startLongPress("SOFT_LEFT", "LONG_DELETE", e)}
          onPointerUp={() => finishLongPress("SOFT_LEFT", "SOFT_LEFT")}
          onPointerCancel={() => cancelLongPress("SOFT_LEFT")}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Go to or Delete"
        >
          <span className="physical-key__face">
            <span className="physical-key__surface" aria-hidden="true" />
            <svg viewBox="0 0 70 38" aria-hidden="true">
              <path d="M7 19h56" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </span>
        </button>

        <button
          type="button"
          className="physical-key physical-soft-right"
          onPointerDown={() => handlePointerDownKey("SOFT_RIGHT")}
          onClick={(event) => handleClickKey("SOFT_RIGHT", event)}
          aria-label="Settings or Back"
        >
          <span className="physical-key__face">
            <span className="physical-key__surface" aria-hidden="true" />
            <svg viewBox="0 0 70 38" aria-hidden="true">
              <path d="M7 19h56" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </span>
        </button>

        <button
          type="button"
          className="physical-key physical-call"
          data-testid="keypad-btn-tab"
          onPointerDown={() => handlePointerDownKey("GREEN")}
          onClick={(event) => handleClickKey("GREEN", event)}
          aria-label={callLabel}
        >
          <span className="physical-key__face">
            <span className="physical-key__surface" aria-hidden="true" />
            {isSidephone ? <SidephoneHandset /> : <HandsetLegend />}
          </span>
        </button>

        <div className="physical-dpad" role="group" aria-label="Directional pad">
          <div className="physical-dpad__rocker" aria-hidden="true">
            <div className="physical-dpad__rim">
              <div className="physical-dpad__well">
                <div className="physical-dpad__cap" />
              </div>
            </div>
          </div>
          <button
            type="button"
            className="physical-dpad__hit physical-dpad__hit--up"
            onPointerDown={() => handlePointerDownKey("UP")}
            onClick={(event) => handleClickKey("UP", event)}
            aria-label="Up"
          />
          <button
            type="button"
            className="physical-dpad__hit physical-dpad__hit--left"
            onPointerDown={() => handlePointerDownKey("LEFT")}
            onClick={(event) => handleClickKey("LEFT", event)}
            aria-label="Left"
          />
          <button
            type="button"
            className="physical-dpad__hit physical-dpad__hit--select"
            data-testid="keypad-btn-select"
            onPointerDown={holdSelectEnabled ? (e) => startLongPress("SELECT", "LONG_SELECT", e) : () => handlePointerDownKey("SELECT")}
            onPointerUp={holdSelectEnabled ? () => finishLongPress("SELECT", "SELECT") : undefined}
            onPointerCancel={holdSelectEnabled ? () => cancelLongPress("SELECT") : undefined}
            onClick={holdSelectEnabled ? (event) => handleClickLongPress("SELECT", "SELECT", event) : (event) => handleClickKey("SELECT", event)}
            aria-label="Select"
          />
          <button
            type="button"
            className="physical-dpad__hit physical-dpad__hit--right"
            onPointerDown={() => handlePointerDownKey("RIGHT")}
            onClick={(event) => handleClickKey("RIGHT", event)}
            aria-label="Right"
          />
          <button
            type="button"
            className="physical-dpad__hit physical-dpad__hit--down"
            onPointerDown={() => handlePointerDownKey("DOWN")}
            onClick={(event) => handleClickKey("DOWN", event)}
            aria-label="Down"
          />
        </div>

        <button
          type="button"
          className="physical-key physical-end"
          data-testid="keypad-btn-end"
          onClick={(event) => handleClickLongPress("END", "END", event)}
          onPointerDown={(e) => startLongPress("END", "LOCK_SCREEN", e)}
          onPointerUp={() => finishLongPress("END", "END")}
          onPointerCancel={() => cancelLongPress("END")}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Home"
        >
          <span className="physical-key__face">
            <span className="physical-key__surface" aria-hidden="true" />
            {isSidephone ? <SidephoneHandset end /> : <HandsetLegend end />}
          </span>
        </button>
      </div>

      <div className="physical-numbers">
        {LAUNCHER_NUMBER_KEYS.map((key) => {
          const isZero = key.number === "0";
          const isHash = key.number === "#";
          const isStarShortcut = key.number === "*" && dumbModeShortcutEnabled;
          const isSpeedDial = speedDialEnabled && SPEED_DIAL_DIGITS.includes(key.number);
          const isLongPress = isZero || isHash || isStarShortcut || isSpeedDial;
          const longKey = isSpeedDial ? speedDialIntent(key.number) : isStarShortcut ? "DUMB_MODE" : isZero ? "FLASHLIGHT" : "NOTIFICATION_MODE";
          const shortKey = isSpeedDial ? key.number : isStarShortcut ? "*" : isZero ? "0" : "HASH";

          return (
            <button
              type="button"
              key={key.number}
              data-testid={`keypad-btn-${key.number === "*" ? "star" : isHash ? "hash" : key.number}`}
              className="physical-key physical-number"
              onClick={isLongPress ? (event) => handleClickLongPress(key.number, shortKey, event) : (event) => handleClickKey(key.number, event)}
              onPointerDown={isLongPress ? (e) => startLongPress(key.number, longKey, e) : () => handlePointerDownKey(key.number)}
              onPointerUp={isLongPress ? () => finishLongPress(key.number, shortKey) : undefined}
              onPointerCancel={isLongPress ? () => cancelLongPress(key.number) : undefined}
              onContextMenu={(e) => e.preventDefault()}
              aria-label={key.number}
            >
              <span className="physical-key__face">
                <span className="physical-key__surface" aria-hidden="true" />
                <strong>
                  {key.number === "*" ? (
                    <svg className="physical-star" viewBox="0 0 40 44" aria-hidden="true">
                      <path d="M20 2v40M3 11l34 22M3 33L37 11" fill="none" stroke="currentColor" strokeWidth="4" />
                    </svg>
                  ) : (
                    key.number
                  )}
                </strong>
                {isSidephone ? <SidephoneAccessory number={key.number} letters={key.letters} /> : key.number === "0" ? (
                  <span className="physical-accessory"><svg viewBox="0 0 24 26" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="12" cy="9" r="6"/><path d="M6 9h12M12 3c-4 4-4 8 0 12 4-4 4-8 0-12M6 19v3h12v-3"/></svg></span>
                ) : isHash ? (
                  <span className="physical-accessory"><House /><Music2 /></span>
                ) : key.number === "1" ? (
                  <span className="physical-accessory"><svg viewBox="0 0 26 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="6" cy="7" r="4"/><circle cx="20" cy="7" r="4"/><path d="M6 11h14"/></svg></span>
                ) : (
                  <small>{key.letters.toLowerCase()}</small>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

export default memo(Keypad);
