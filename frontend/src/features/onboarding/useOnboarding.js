import { useCallback, useState } from "react";
import { loadOnboarding, saveOnboarding, TOUR_STEPS, loadHandoffPending, saveHandoffPending } from "./onboardingState";
import { isNativeLauncher } from "@/lib/launcherApps";

const storage = () => { try { return window.localStorage; } catch { return null; } };

export default function useOnboarding() {
  const [state, setState] = useState(() => isNativeLauncher()
    ? loadOnboarding(storage()) : { completed: true, index: 0 });
  const [choosing, setChoosing] = useState(false);
  const [keyHint, setKeyHint] = useState("");
  const [finishedThisSession, setFinishedThisSession] = useState(() => isNativeLauncher() && loadHandoffPending(storage()));
  const change = useCallback((next) => {
    saveOnboarding(storage(), next);
    setState(next);
    setKeyHint("");
    setChoosing(false);
  }, []);
  const finish = useCallback(() => { saveHandoffPending(storage(), true); setFinishedThisSession(true); change({ completed: true, index: 0 }); }, [change]);
  // Clear both the stored flag and the in-memory one, so later Home prompts are not blocked for the rest of the session.
  const acknowledgeHandoff = useCallback(() => { saveHandoffPending(storage(), false); setFinishedThisSession(false); }, []);
  const next = useCallback(() => state.index === TOUR_STEPS.length - 1
    ? finish() : change({ completed: false, index: state.index + 1 }), [state.index, change, finish]);
  const back = useCallback(() => change({ completed: false, index: Math.max(0, state.index - 1) }), [state.index, change]);
  return { active: !state.completed, index: state.index, step: TOUR_STEPS[state.index], choosing,
    setChoosing, keyHint, setKeyHint, next, back, finish, finishedThisSession, acknowledgeHandoff };
}
