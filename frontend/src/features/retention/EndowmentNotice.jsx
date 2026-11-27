export default function EndowmentNotice({ onCustomize, onDismiss }) {
  return (
    <section
      className="onboarding-handoff endowment-notice home-card"
      data-home-notice
      data-testid="endowment-notice"
      aria-label="Personalize your Nokia"
    >
      <span className="home-card__tag">Make it yours</span>
      <strong>Choose your LCD look.</strong>
      <p>Pick a classic LCD theme or hold Select on Home to pin your daily essentials.</p>
      <div className="home-card__actions">
        <button type="button" autoFocus onClick={onCustomize}>Pick a theme</button>
        <button type="button" data-notice-dismiss onClick={onDismiss}>Later</button>
      </div>
    </section>
  );
}
