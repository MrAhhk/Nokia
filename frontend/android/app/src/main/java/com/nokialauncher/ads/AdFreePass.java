package com.nokialauncher.ads;

/**
 * A free user's temporary ad-free pass, earned by watching one rewarded video to the end (its length is set by the
 * advertiser). Pure, JVM-testable.
 *
 * <p>The pass lasts {@link #DURATION_MS} from the moment the reward is earned. It is local and wall-clock based:
 * moving the clock backwards before the grant time ends the pass (it never extends it), and a stored expiry
 * further away than one full duration is treated as invalid.
 */
public final class AdFreePass {
    public static final long DURATION_MS = 24L * 60 * 60 * 1000;

    private AdFreePass() {}

    /** Expiry for a reward earned at {@code nowMs}. */
    public static long expiryFor(long nowMs) { return nowMs + DURATION_MS; }

    /** @return whether a pass granted at {@code grantedAtMs} and ending at {@code expiresAtMs} is active now. */
    public static boolean active(long grantedAtMs, long expiresAtMs, long nowMs) {
        if (grantedAtMs <= 0 || expiresAtMs <= grantedAtMs) return false;
        if (expiresAtMs - grantedAtMs > DURATION_MS) return false; // tampered or corrupt record
        return nowMs >= grantedAtMs && nowMs < expiresAtMs;
    }
}
