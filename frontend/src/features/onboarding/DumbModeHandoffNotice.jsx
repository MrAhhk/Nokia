import { LockKeyhole } from "lucide-react";

// Shown once on Home right after the first-run guide. One idea, one action:
// start choosing apps to block. Opening Dumb Mode stays an explicit user press.
export default function DumbModeHandoffNotice({ onStart, onDismiss }) {
  return <section className="onboarding-handoff dumb-mode-home-notice home-card" data-home-notice
    aria-label="Set up Dumb Mode" data-testid="onboarding-handoff">
    <span className="home-card__tag"><LockKeyhole size={14} aria-hidden="true" />Next step</span>
    <strong>Block the apps that steal your time.</strong>
    <p>Pick the apps to lock. Calls stay available.</p>
    <div className="home-card__actions">
      <button autoFocus onClick={onStart}>Block apps now</button>
      <button data-notice-dismiss onClick={onDismiss}>Later</button>
    </div>
  </section>;
}
