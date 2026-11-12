import { ArrowUp, Circle, Gamepad2, Phone, MessageSquare, MapPin, LockKeyhole, Check, Home } from 'lucide-react';

// Local, illustrative interaction. Never reads apps, blocks one, or starts a call.
export default function OnboardingPreview({ kind }) {
  // One static before/after picture: no toggle to discover, nothing to wait for.
  if (kind === 'welcome') return <div className="onboarding-preview onboarding-preview--welcome" role="group" aria-label="Before and after">
    <div className="onboarding-preview__scene onboarding-preview__scene--busy" aria-label="Illustrative busy Home">
      <strong>Before</strong>
      <div className="onboarding-preview__noise"><span>New post</span><span>Watch next</span><span>Keep scrolling</span></div>
      <small>A familiar kind of busy.</small>
    </div>
    <div className="onboarding-preview__scene onboarding-preview__scene--calm" aria-label="Illustrative calm Home">
      <strong>With Nokia</strong>
      <span className="onboarding-preview__clock">09:41</span>
      <div className="onboarding-preview__apps"><span><Phone />Calls</span><span><MessageSquare />Messages</span><span><MapPin />Maps</span></div>
      <small>Your apps are still here.</small>
    </div>
  </div>;
  if (kind === 'dumb-mode') return <div className="onboarding-preview onboarding-preview--dumb">
    <ul className="onboarding-preview__mode-example" aria-label="Example with Dumb Mode on">
      <li className="is-blocked"><Gamepad2 size={16} aria-hidden="true" /><span>Games</span><strong>Blocked</strong></li>
      <li className="is-blocked"><LockKeyhole size={16} aria-hidden="true" /><span>Social apps</span><strong>Blocked</strong></li>
      <li><Phone size={16} aria-hidden="true" /><span>Calls</span><strong>Available</strong></li>
    </ul>
    <ol className="onboarding-preview__steps" aria-label="How to start">
      <li><span className="onboarding-preview__tag">First time</span><span>Tap the lock on Home, pick apps, then tap <strong>Turn on</strong>.</span></li>
      <li><span className="onboarding-preview__tag">Next time</span><span>Hold <kbd>*</kbd> on Home to turn it on.</span></li>
    </ol>
  </div>;
  if (kind === 'home-setup') return <div className="onboarding-preview onboarding-preview--home" aria-hidden="true"><Home size={27} strokeWidth={1.5} /><span>Nokia Launcher</span><Check size={18} /></div>;
  if (kind === 'keys') return <div className="onboarding-preview onboarding-preview--keys">
    <div><ArrowUp /><span>Up<strong>Open Menu</strong></span></div><div><Circle /><span>Centre<strong>Select</strong></span></div><div><Home /><span>Red key<strong>Return Home</strong></span></div>
  </div>;
  return null;
}
