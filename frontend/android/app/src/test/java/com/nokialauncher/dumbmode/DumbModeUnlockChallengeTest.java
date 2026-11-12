package com.nokialauncher.dumbmode;

import org.junit.Test;
import java.security.SecureRandom;
import java.util.*;
import static org.junit.Assert.*;

public class DumbModeUnlockChallengeTest {
    private final Object owner = new Object();
    private final DumbModeUnlockChallenge generator = new DumbModeUnlockChallenge(new SecureRandom());
    private String answer(DumbModeUnlockChallenge.Attempt attempt) {
        StringBuilder value = new StringBuilder();
        for (int index : attempt.blankIndices()) value.append(attempt.reference.charAt(index));
        return value.toString();
    }
    @Test public void eachEntryHasSixteenDecimalDigitsAndEightSortedDistinctBlanksAndRejectsImmediateReuse() {
        String previous = null, previousMask = null;
        for (int i = 0; i < 500; i++) {
            DumbModeUnlockChallenge.Attempt attempt = generator.begin(owner, "session", 4);
            assertTrue(attempt.reference.matches("[0-9]{16}"));
            int[] indices = attempt.blankIndices(); assertEquals(8, indices.length);
            for (int n = 0; n < indices.length; n++) { assertTrue(indices[n] >= 0 && indices[n] < 16); if (n > 0) assertTrue(indices[n] > indices[n - 1]); }
            assertNotEquals(previous, attempt.reference); assertNotEquals(previousMask, Arrays.toString(indices));
            previous = attempt.reference; previousMask = Arrays.toString(indices);
        }
    }
    @Test public void verificationDoesNotUnlockAndOnlyFinalConsumptionCanSucceedOnce() {
        DumbModeUnlockChallenge.Attempt attempt = generator.begin(owner, "session", 4);
        assertFalse(attempt.consume(owner, "session", 4, attempt.id));
        assertTrue(attempt.verify(owner, "session", 4, attempt.id, answer(attempt)));
        assertTrue(attempt.valid(owner, "session", 4, attempt.id));
        assertTrue(attempt.consume(owner, "session", 4, attempt.id));
        assertFalse(attempt.consume(owner, "session", 4, attempt.id));
        assertFalse(attempt.verify(owner, "session", 4, attempt.id, answer(attempt)));
    }
    @Test public void generatorRerollsBothARepeatedSequenceAndARepeatedMask() {
        final ArrayDeque<Integer> draws = new ArrayDeque<>();
        for (int i = 0; i < 24; i++) draws.add(0); // First sequence and mask.
        for (int i = 0; i < 16; i++) draws.add(0); // Reject repeated sequence.
        for (int i = 0; i < 16; i++) draws.add(1); // Accept fresh sequence.
        for (int i = 0; i < 8; i++) draws.add(0); // Reject repeated mask.
        for (int i = 0; i < 8; i++) draws.add(1); // Accept fresh mask.
        DumbModeUnlockChallenge controlled = new DumbModeUnlockChallenge(new SecureRandom() {
            @Override public int nextInt(int bound) { int value = draws.remove(); assertTrue(value < bound); return value; }
        });
        DumbModeUnlockChallenge.Attempt first = controlled.begin(owner, "session", 4);
        DumbModeUnlockChallenge.Attempt next = controlled.begin(owner, "session", 4);
        assertEquals("0000000000000000", first.reference); assertEquals("1111111111111111", next.reference);
        assertArrayEquals(new int[] {0,1,2,3,4,5,6,7}, first.blankIndices());
        assertArrayEquals(new int[] {1,2,3,4,5,6,7,8}, next.blankIndices()); assertTrue(draws.isEmpty());
    }
    @Test public void failedAnswersStayEditableWithoutCooldownOrRegeneration() {
        DumbModeUnlockChallenge.Attempt attempt = generator.begin(owner, "session", 4);
        String correct = answer(attempt), wrong = (correct.charAt(0) == '0' ? "1" : "0") + correct.substring(1);
        for (int i = 0; i < 1000; i++) assertFalse(attempt.verify(owner, "session", 4, attempt.id, wrong));
        for (String invalid : new String[] {"", "123", "123456789", "abcdefgh", "１２３４５６７８", "1234 5678"})
            assertFalse(attempt.verify(owner, "session", 4, attempt.id, invalid));
        assertFalse(attempt.verify(owner, "session", 4, attempt.id, null));
        assertTrue(attempt.verify(owner, "session", 4, attempt.id, correct));
    }
    @Test public void ownerSessionRevisionIdentityAndCancellationCannotBeReused() {
        DumbModeUnlockChallenge.Attempt attempt = generator.begin(owner, "session", 4);
        String digits = answer(attempt);
        assertFalse(attempt.verify(new Object(), "session", 4, attempt.id, digits));
        assertFalse(attempt.verify(owner, "replacement", 4, attempt.id, digits));
        assertFalse(attempt.verify(owner, "session", 5, attempt.id, digits));
        assertFalse(attempt.verify(owner, "session", 4, UUID.randomUUID().toString(), digits));
        assertTrue(attempt.verify(owner, "session", 4, attempt.id, digits));
        assertFalse(attempt.consume(new Object(), "session", 4, attempt.id));
        assertFalse(attempt.consume(owner, "replacement", 4, attempt.id));
        assertFalse(attempt.consume(owner, "session", 5, attempt.id));
        attempt.cancel();
        assertFalse(attempt.verify(owner, "session", 4, attempt.id, digits));
        assertFalse(attempt.consume(owner, "session", 4, attempt.id));
        DumbModeUnlockChallenge.Attempt next = generator.begin(owner, "session", 4);
        assertNotEquals(attempt.id, next.id);
        assertFalse(next.consume(owner, "session", 4, attempt.id));
    }
    @Test public void returnedMaskCannotAlterTheNativeAnswer() {
        DumbModeUnlockChallenge.Attempt attempt = generator.begin(owner, "session", 4);
        String digits = answer(attempt); int[] mask = attempt.blankIndices(); Arrays.fill(mask, 0);
        assertTrue(attempt.verify(owner, "session", 4, attempt.id, digits));
    }
}
