import { useCallback, useEffect, useState } from "react";
import { isNativeLauncher } from "@/lib/launcherApps";
import { claimPaidCheckIn, markCheckInEngaged } from "./checkInState";

export default function useWeekCheckIn(eligible, paid) {
  const [visible, setVisible] = useState(false);
  const [final, setFinal] = useState(false);
  const engage = useCallback(() => { try { markCheckInEngaged(window.localStorage); } catch { /* Storage may be disabled. */ } }, []);
  const dismiss = useCallback(() => setVisible(false), []);
  useEffect(() => {
    if (!visible) return;
    window.addEventListener("nokia-home-request", dismiss);
    return () => window.removeEventListener("nokia-home-request", dismiss);
  }, [visible, dismiss]);
  useEffect(() => {
    if (!isNativeLauncher()) return;
    const check = () => {
      try {
        const shown = claimPaidCheckIn(window.localStorage, Date.now(), { paid, eligible: eligible && !document.hidden });
        if (shown) { setFinal(shown === "final"); setVisible(true); }
      } catch { /* Storage may be disabled by the host. */ }
    };
    check();
    if (!eligible || !paid) return;
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [eligible, paid]);
  return { visible, final, dismiss, engage };
}
