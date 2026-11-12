package com.nokialauncher.dumbmode;

import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Objects;
import java.util.UUID;

/** A visible effort exercise, with native owner/session authority kept outside the UI. */
public final class DumbModeUnlockChallenge {
    private final SecureRandom random;
    private String previousReference;
    private int[] previousIndices;
    public DumbModeUnlockChallenge(SecureRandom random) { this.random = Objects.requireNonNull(random); }

    public synchronized Attempt begin(Object owner, String session, long revision) {
        Objects.requireNonNull(owner); Objects.requireNonNull(session);
        String reference;
        do {
            StringBuilder value = new StringBuilder(16);
            for (int i = 0; i < 16; i++) value.append(random.nextInt(10));
            reference = value.toString();
        } while (reference.equals(previousReference));
        int[] indices;
        do {
            int[] positions = new int[16];
            for (int i = 0; i < 16; i++) positions[i] = i;
            for (int i = 0; i < 8; i++) {
                int other = i + random.nextInt(16 - i);
                int old = positions[i]; positions[i] = positions[other]; positions[other] = old;
            }
            indices = Arrays.copyOf(positions, 8); Arrays.sort(indices);
        } while (Arrays.equals(indices, previousIndices));
        previousReference = reference; previousIndices = indices.clone();
        return new Attempt(owner, session, revision, reference, indices);
    }

    public static final class Attempt {
        public final String id = UUID.randomUUID().toString(), reference;
        private final int[] indices;
        private final Object owner;
        private final String session;
        private final long revision;
        private boolean verified, canceled, consumed;
        private Attempt(Object owner, String session, long revision, String reference, int[] indices) {
            this.owner = owner; this.session = session; this.revision = revision;
            this.reference = reference; this.indices = indices.clone();
        }
        public int[] blankIndices() { return indices.clone(); }
        public boolean ownedBy(Object value) { return owner == value; }
        public synchronized boolean valid(Object owner, String session, long revision, String id) {
            return !canceled && !consumed && this.owner == owner && this.session.equals(session)
                    && this.revision == revision && this.id.equals(id);
        }
        public synchronized boolean verify(Object owner, String session, long revision, String id, String digits) {
            if (!valid(owner, session, revision, id)) return false;
            verified = false;
            if (digits == null || !digits.matches("[0-9]{8}")) return false;
            for (int i = 0; i < 8; i++) if (digits.charAt(i) != reference.charAt(indices[i])) return false;
            verified = true; return true;
        }
        public synchronized boolean consume(Object owner, String session, long revision, String id) {
            if (!verified || !valid(owner, session, revision, id)) return false;
            consumed = true; return true;
        }
        public synchronized void cancel() { canceled = true; verified = false; }
    }
}
