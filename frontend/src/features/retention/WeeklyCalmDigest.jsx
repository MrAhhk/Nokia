export default function WeeklyCalmDigest({ digest, showRateCta, onRate, onDismiss }) {
  if (!digest) return null;
  return (
    <section
      className="onboarding-handoff weekly-calm-digest home-card"
      data-home-notice
      data-testid="weekly-calm-digest"
      aria-label="Weekly Calm Digest"
    >
      <span className="home-card__tag">Weekly Calm</span>
      <strong>{digest.headline}</strong>
      <div className="home-card__actions weekly-calm-digest__actions">
        {showRateCta && (
          <button
            type="button"
            autoFocus
            className="weekly-calm-digest__rate"
            data-testid="weekly-calm-rate"
            onClick={onRate}
          >
            Enjoying the calm? ★ Rate in 5s
          </button>
        )}
        <button
          type="button"
          autoFocus={!showRateCta}
          data-notice-dismiss
          onClick={onDismiss}
        >
          Done
        </button>
      </div>
    </section>
  );
}
