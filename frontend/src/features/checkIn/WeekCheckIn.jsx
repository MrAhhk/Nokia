import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { openAppReview, openWebUrl, shareLauncherApp } from "@/lib/launcherApps";
import { resultTone } from "./checkInState";
import "./checkIn.css";

export const SUGGEST_URL = "https://insigh.to/b/nokia-launcher";
const FEEL = [["calmer", "Calmer & focused"], ["same", "About the same"], ["notGreat", "Needs work"]];
const RESULT = {
  positive: {
    title: "Glad it feels calmer.",
    body: "A quick 5-second rating right here helps more people find a calmer phone.",
    actions: [["rate", "★ Rate in 5 seconds"], ["friend", "Share with a friend"], ["suggest", "Suggest a feature"]],
  },
  other: {
    title: "Thanks for being honest.",
    body: "Tell us what's getting in the way — we read every idea and fix fast.",
    actions: [["suggest", "Suggest a fix or feature"], ["rate", "Rate on Google Play"], ["friend", "Share with a friend"]],
  },
};
const RUN = {
  rate: () => openAppReview(),
  friend: () => shareLauncherApp("friend"),
  suggest: () => openWebUrl(SUGGEST_URL),
};

const WeekCheckIn = forwardRef(function WeekCheckIn({ onClose, onEngaged, final = false }, ref) {
  const panel = useRef(null);
  const pending = useRef(false);
  const [feel, setFeel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const stepId = feel === null ? "feel" : "result";
  const tone = stepId === "result" ? resultTone(feel) : null;

  // Focus the first option of each step so keypad users always start on a real choice.
  useEffect(() => { panel.current?.querySelector("[data-check-in-choice]")?.focus({ preventScroll: true }); }, [stepId]);

  const run = async (id) => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setStatus("");
    onEngaged?.(); // Tapping any action ends the check-in for good, even if the target app can't open.
    try {
      await RUN[id]();
      if (id === "rate") onClose?.();
    } catch (error) {
      if (error?.name !== "AbortError") setStatus("Couldn't open that right now.");
    } finally {
      pending.current = false; setBusy(false);
    }
  };

  useImperativeHandle(ref, () => ({ handleKey(key) {
    if (["BACK", "HOME", "END"].includes(key)) { onClose(); return; }
    const buttons = Array.from(panel.current?.querySelectorAll("[data-check-in-choice]:not(:disabled)") || []);
    if (!buttons.length) return;
    const current = buttons.indexOf(document.activeElement);
    if (["UP", "LEFT", "DOWN", "RIGHT"].includes(key)) {
      const direction = ["UP", "LEFT"].includes(key) ? -1 : 1;
      buttons[current < 0 ? 0 : (current + direction + buttons.length) % buttons.length].focus();
    } else if (["SELECT", "LONG_SELECT", "SEND", "GREEN", "PHONE"].includes(key)) buttons[current < 0 ? 0 : current].click();
  } }), [onClose]);

  const options = stepId === "feel" ? FEEL : RESULT[tone].actions;
  const choose = (id) => (stepId === "feel" ? setFeel(id) : run(id));

  const stepNumber = stepId === "feel" ? 1 : 2;
  // A small card over Home (Home stays visible and inert behind it), not a separate screen.
  return <div className="week-check-in-backdrop"><section ref={panel} className="week-check-in" role="dialog" aria-modal="true" aria-label="Quick check-in" data-testid="week-check-in">
    <header className="week-check-in__header">
      <span>QUICK CHECK-IN</span>
      <span className="week-check-in__dots" aria-label={`Step ${stepNumber} of 2`}>{[1, 2].map((n) => <i key={n} data-on={n <= stepNumber || undefined} />)}</span>
      <button onClick={onClose} aria-label="Close check-in">✕</button>
    </header>
    <div className="week-check-in__body" data-check-in-step={stepId} data-check-in-tone={tone || undefined}>
      {stepId === "feel" && <h2>How's Nokia Launcher feeling so far?</h2>}
      {stepId === "result" && <>{tone === "positive" && <div className="week-check-in__stars" aria-hidden="true">★★★★★</div>}<h2>{RESULT[tone].title}</h2><p>{RESULT[tone].body}</p></>}
      <div className={stepId === "result" ? "week-check-in__actions" : "week-check-in__options"}>
        {options.map(([id, label]) => <button key={id} data-check-in-choice={id} disabled={busy} onClick={() => choose(id)}>{label}</button>)}
      </div>
      {status && <p className="week-check-in__note" role="status">{status}</p>}
    </div>
    <footer>{final ? "Last time — we won't ask again." : "One reminder at most. Then never again."}</footer>
  </section></div>;
});
export default WeekCheckIn;
