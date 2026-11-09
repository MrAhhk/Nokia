package com.nokialauncher.billing;

/** Immutable persisted trial state. A device with no record is eligible; ACTIVE counts powered-on time;
 * EXPIRED is final. There is no server and no grant: the trial is local and may be bypassed by clearing app data
 * (accepted owner decision, 2026-11-09).
 */
public final class TrialRecord {
    public enum Kind { ACTIVE("active"), EXPIRED("expired");
        public final String wire; Kind(String wire) { this.wire = wire; } }
    public final Kind kind;
    public final long issuedAtMs;
    public final TrialClock clock;

    private TrialRecord(Kind kind, long issuedAtMs, TrialClock clock) {
        this.kind = kind; this.issuedAtMs = issuedAtMs; this.clock = clock;
    }

    /** issuedAtMs is informational (wall clock at Start); it never drives expiry. */
    public static TrialRecord active(long issuedAtMs, TrialClock clock) {
        if (issuedAtMs <= 0 || clock == null) throw new IllegalArgumentException("Active trial needs a start time and clock");
        return new TrialRecord(Kind.ACTIVE, issuedAtMs, clock);
    }
    public static TrialRecord expired() { return new TrialRecord(Kind.EXPIRED, 0, null); }
    public TrialRecord withClock(TrialClock next) { return active(issuedAtMs, next); }
}
