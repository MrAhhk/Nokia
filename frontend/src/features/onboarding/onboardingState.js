// Stable across app updates. Completion is local to this installation's app data.
export const ONBOARDING_KEY = "nokia-launcher.onboarding";
export const TOUR_STEPS = Object.freeze([
  { id: "welcome", kind: "welcome", title: "Same phone.\nDifferent pace.", text: "", primaryLabel: "Get started" },
  { id: "dumb-mode", kind: "dumb-mode", title: "Dumb Mode", text: "Give scrolling an off switch.", primaryLabel: "Continue" },
  { id: "accessibility", kind: "accessibility", title: "Accessibility access", text: "", primaryLabel: "Decline" },
  { id: "setup", kind: "home-setup", title: "Welcome Home.", text: "Make this your everyday starting point.", primaryLabel: "Use for now" },
]);

export function loadOnboarding(storage) {
  try {
    const saved = JSON.parse(storage?.getItem(ONBOARDING_KEY) || "null");
    if (saved?.completed === true) return { completed: true, index: 0 };
    if (saved?.schema === 2) {
      const index = TOUR_STEPS.findIndex(step => step.id === (saved.stepId === 'navigation' ? 'welcome' : saved.stepId));
      return { completed: false, index: Math.max(0, index) };
    }
    const legacyIds = ["welcome", "welcome", "setup", "setup", "setup"];
    const id = Number.isInteger(saved?.index) ? legacyIds[saved.index] : null;
    return { completed: false, index: id ? TOUR_STEPS.findIndex(step => step.id === id) : 0 };
  } catch { return { completed: false, index: 0 }; }
}

export function saveOnboarding(storage, state) {
  try { storage?.setItem(ONBOARDING_KEY, JSON.stringify({ ...state, schema: 2, stepId: TOUR_STEPS[state.index]?.id || "welcome" })); return Boolean(storage); }
  catch { return false; }
}

// One-shot: set when the guide finishes, cleared when the Dumb Mode handoff card is shown and answered.
// It survives the billing screen (a separate onboarding instance) and an app restart in between.
export const HANDOFF_KEY = "nokia-launcher.handoff-pending";
export function loadHandoffPending(storage) {
  try { return storage?.getItem(HANDOFF_KEY) === "1"; } catch { return false; }
}
export function saveHandoffPending(storage, pending) {
  try { if (pending) storage?.setItem(HANDOFF_KEY, "1"); else storage?.removeItem(HANDOFF_KEY); } catch { /* best effort */ }
}
