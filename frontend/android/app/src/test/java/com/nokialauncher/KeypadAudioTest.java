package com.nokialauncher;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;
import static org.junit.Assert.*;

public class KeypadAudioTest {
    private static void await(CountDownLatch latch) {
        try { assertTrue("audio worker timed out", latch.await(2, TimeUnit.SECONDS)); }
        catch (InterruptedException e) { throw new AssertionError(e); }
    }

    @Test public void destroyDoesNotWaitForBlockedAudioServerAndLateTrackIsReleased() {
        CountDownLatch entered = new CountDownLatch(1), unblock = new CountDownLatch(1), released = new CountDownLatch(1);
        AtomicInteger plays = new AtomicInteger();
        KeypadAudio audio = new KeypadAudio(() -> {
            entered.countDown(); await(unblock);
            return new KeypadAudio.Tone() {
                public void play(int tone, int duration) { plays.incrementAndGet(); }
                public void release() { released.countDown(); }
            };
        }, 150, 3000);
        try {
            audio.play(1, 50); await(entered);
            // This is the production ANR interleaving: destroy while native_setup is stuck.
            CountDownLatch closed = new CountDownLatch(1);
            Thread ui = new Thread(() -> { audio.close(); closed.countDown(); });
            ui.start(); await(closed);
            audio.play(2, 50);
        } finally { unblock.countDown(); audio.close(); }
        await(released);
        assertEquals(0, plays.get());
    }

    @Test public void stalledCreationCoalescesBurstAndPauseInvalidatesFeedback() {
        CountDownLatch entered = new CountDownLatch(1), unblock = new CountDownLatch(1), released = new CountDownLatch(1);
        AtomicInteger plays = new AtomicInteger(), creates = new AtomicInteger();
        KeypadAudio audio = new KeypadAudio(() -> {
            creates.incrementAndGet(); entered.countDown(); await(unblock);
            return new KeypadAudio.Tone() {
                public void play(int tone, int duration) { plays.incrementAndGet(); }
                public void release() { released.countDown(); }
            };
        }, 10000, 3000);
        try {
            audio.play(1, 50); await(entered);
            for (int i = 0; i < 10000; i++) audio.play(i, 50);
            audio.pause();
            unblock.countDown(); await(released);
            assertEquals(0, plays.get());
            assertEquals(1, creates.get());
        } finally { unblock.countDown(); audio.close(); }
    }

    @Test public void idleReleasesHardwareAndNextKeyCanRecreateIt() {
        CountDownLatch played = new CountDownLatch(2), firstRelease = new CountDownLatch(1);
        AtomicInteger creates = new AtomicInteger();
        KeypadAudio audio = new KeypadAudio(() -> {
            creates.incrementAndGet();
            return new KeypadAudio.Tone() {
                public void play(int tone, int duration) { assertEquals(1000, duration); played.countDown(); }
                public void release() { firstRelease.countDown(); }
            };
        }, 10000, 20);
        try {
            audio.play(1, Integer.MAX_VALUE); await(firstRelease);
            audio.play(2, Integer.MAX_VALUE); await(played);
            assertEquals(2, creates.get());
        } finally { audio.close(); }
    }

    @Test public void audioFailureDoesNotRetryUntilAnotherExplicitKey() {
        CountDownLatch attempted = new CountDownLatch(1);
        AtomicInteger creates = new AtomicInteger();
        KeypadAudio audio = new KeypadAudio(() -> {
            creates.incrementAndGet(); attempted.countDown(); throw new IllegalStateException("audio server unavailable");
        }, 10000, 20);
        audio.play(1, 50); await(attempted); audio.close();
        assertEquals(1, creates.get());
    }
}
