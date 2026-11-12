import { AlarmClock, MessageSquare, Phone } from "lucide-react";
import "./toneSetup.css";

const TONES = [[Phone, "Calls", "Ringtone"], [MessageSquare, "Messages", "Text alert"], [AlarmClock, "Alarms", "Wake-up"]];

// A single card in the same family as the one-week check-in: ink header bar, one bold line, three tone rows, one
// solid primary. Keys are unchanged (Centre/Green = Set, Back/Right softkey = Not now).
const ToneSetupPrompt = ({ busy, message, onAccept, onSkip }) => (
  <section className="lcd-screen tone-setup" data-testid="tone-setup">
    <div className="tone-setup__card">
      <header className="tone-setup__header">
        <span><span aria-hidden="true">♫ </span>NOKIA TONES</span>
        <span>OPTIONAL</span>
      </header>
      <div className="tone-setup__body">
        <h2>Sound like a Nokia again.</h2>
        <p>The tones you remember, on your calls, messages and alarms.</p>
        <ul className="tone-setup__tones" aria-label="Phone sounds to set">
          {TONES.map(([Icon, label, hint]) => <li key={label}><Icon aria-hidden="true" size={16} strokeWidth={2.4} /><b>{label}</b><small>{hint}</small></li>)}
        </ul>
        <p className="tone-setup__status" role="status">
          {message || "Android asks once to allow sound changes. You can switch back anytime."}
        </p>
      </div>
      <div className="tone-setup__choices">
        <button type="button" data-tone-choice="accept" disabled={busy} onClick={onAccept}>
          {busy ? "Setting…" : "Set Nokia tones"}
        </button>
        <button type="button" data-tone-choice="skip" disabled={busy} onClick={onSkip}>
          Not now
        </button>
      </div>
    </div>
    <footer className="tone-setup__softkeys">
      <span>Set</span>
      <span>Not now</span>
    </footer>
  </section>
);

export default ToneSetupPrompt;
