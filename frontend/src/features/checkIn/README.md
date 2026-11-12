# One-week check-in after payment

A once-only, three-step popup (feel, screen time, then rate/share/suggest) shown one week after the user is first seen as paid.

- Storage key `nokia-launcher.paid-check-in.v1`, value `{ version: 1, shown, paidSeenAt }`. `shown: true` is persisted before the popup opens. Corrupt or blocked storage suppresses the popup. Clearing app data is a new local installation state.
- Paid means `billingView.access.full` with a source in `storeLifetime`, `subscription` or `legacyDevice`, never `trial`. When billing is disabled (no `BillingContext` value) everything is unlocked, so the user counts as paid. See `hasPaidAccess`.
- Seven days (`ONE_WEEK_MS`) are measured from `paidSeenAt`, the first time paid access is observed.
- Legacy key `nokia-launcher.week-check-in.v1` is read only, never written or deleted. A finite `startedAt` between 0 and now anchors an already-installed user after update.
- Eligibility is the existing Home gating expression in `NokiaLauncher.jsx` plus `paid`: Home view, onboarding finished, no notices, tone setup done, not dialing or searching.
- No timer, background work, network call, analytics, stored answers or new permission. Checks run on mount and on window focus/visibility events only.
- Copy follows section 3 of `docs/superpowers/specs/2026-11-12-paid-week-check-in-design.md`. Footer: "Just this once. No reminders."
- Rate is offered for every answer (no review gating). Suggest opens `https://insigh.to/b/nokia-launcher` through `openWebUrl`. A positive result leads with Rate; otherwise Suggest leads.

Files: `checkInState` (pure rules), `useWeekCheckIn` (eligibility subscriptions), `WeekCheckIn` (popup, receives semantic keypad intents via `ref.handleKey`). `launcherApps` is the only bridge owner; do not add another Activity, WebView, review SDK, key interpreter or reminder. Sharing and Play are handoffs: neither guarantees a review or a sent message. Real chooser/store availability and physical performance need device checks.


Reminder rule (owner, 2026-11-12): closed or ignored without tapping an action means one final showing 3 days after the first (`REMINDER_MS`), then never again. `markCheckInEngaged` (called by `WeekCheckIn` when any action is tapped) prevents it. Stored value: `{ version: 1, shown, paidSeenAt, shownAt, engaged, final }`.
