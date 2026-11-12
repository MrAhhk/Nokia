package com.nokialauncher;

import android.media.AudioManager;
import android.media.ToneGenerator;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** One audio owner per host. No audio Binder operation or wait is allowed on its callers.
 * Pending feedback is latest-only: an audio-server stall must never accumulate keystrokes.
 * Input itself stays in the existing keypad/InputConnection owners.
 */
public final class KeypadAudio implements AutoCloseable {
    interface Tone { void play(int tone, int duration); void release(); }
    interface Factory { Tone create(); }
    private final Object gate = new Object();
    private final ScheduledThreadPoolExecutor worker;
    private final Factory factory;
    private final long maxAgeNanos, idleMs;
    private volatile boolean closed;
    private volatile long generation;
    private Request pending;
    private boolean draining, releaseQueued;
    private ScheduledFuture<?> idle;
    private Tone tone; // worker only; never protected by a lifecycle/UI lock

    private static final class Request {
        final int tone, duration;
        final long created = System.nanoTime(), generation;
        Request(int tone, int duration, long generation) {
            this.tone = tone; this.duration = duration; this.generation = generation;
        }
    }

    public KeypadAudio() {
        this(() -> new Tone() {
            private final ToneGenerator generator = new ToneGenerator(AudioManager.STREAM_MUSIC, 100);
            public void play(int tone, int duration) { generator.startTone(tone, duration); }
            public void release() { generator.release(); }
        }, 150, 3000);
    }

    KeypadAudio(Factory factory, long maxAgeMs, long idleMs) {
        this.factory = factory;
        this.maxAgeNanos = TimeUnit.MILLISECONDS.toNanos(maxAgeMs);
        this.idleMs = idleMs;
        worker = new ScheduledThreadPoolExecutor(1, runnable -> {
            Thread thread = new Thread(runnable, "nokia-keypad-audio");
            thread.setDaemon(true);
            return thread;
        });
        worker.setRemoveOnCancelPolicy(true);
        worker.setExecuteExistingDelayedTasksAfterShutdownPolicy(false);
        worker.setKeepAliveTime(5, TimeUnit.SECONDS);
        worker.allowCoreThreadTimeOut(true);
    }

    public void play(int tone, int duration) {
        if (tone < 0) return;
        synchronized (gate) {
            if (closed) return;
            cancelIdle();
            pending = new Request(tone, Math.min(1000, Math.max(1, duration)), generation);
            if (!draining) {
                draining = true;
                worker.execute(this::drain);
            }
        }
    }

    private boolean current(Request request) {
        return !closed && request.generation == generation
            && System.nanoTime() - request.created <= maxAgeNanos;
    }

    private void drain() {
        Request request;
        synchronized (gate) { request = pending; pending = null; }
        try {
            if (request != null && current(request)) {
                if (tone == null) tone = factory.create();
                // Construction may have blocked in AudioFlinger across pause/destroy.
                if (current(request) && tone != null) tone.play(request.tone, request.duration);
            }
        } catch (RuntimeException unavailable) {
            release(); // No immediate retry storm against an unavailable audio server.
        } finally {
            synchronized (gate) {
                draining = false;
                if (!closed && pending != null) {
                    draining = true;
                    worker.execute(this::drain);
                } else if (!closed) {
                    cancelIdle();
                    idle = worker.schedule(this::release, idleMs, TimeUnit.MILLISECONDS);
                }
            }
        }
    }

    /** Stop obsolete feedback and release audio hardware on background/hide; reusable later. */
    public void pause() {
        synchronized (gate) {
            if (closed) return;
            generation++;
            pending = null;
            cancelIdle();
            enqueueRelease();
        }
    }

    @Override public void close() {
        synchronized (gate) {
            if (closed) return;
            closed = true;
            generation++;
            pending = null;
            cancelIdle();
            enqueueRelease();
            // Never awaitTermination/join: a stuck system audio service cannot block destroy.
            worker.shutdown();
        }
    }

    private void enqueueRelease() { // gate held; at most one pending release
        if (releaseQueued) return;
        releaseQueued = true;
        worker.execute(() -> {
            try { release(); }
            finally { synchronized (gate) { releaseQueued = false; } }
        });
    }

    private void cancelIdle() {
        if (idle != null) { idle.cancel(false); idle = null; }
    }

    private void release() {
        Tone old = tone;
        tone = null;
        if (old != null) try { old.release(); } catch (RuntimeException ignored) { }
    }
}
