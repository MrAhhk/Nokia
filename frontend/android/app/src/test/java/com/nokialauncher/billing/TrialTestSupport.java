package com.nokialauncher.billing;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/** In-memory seams shared by trial tests. Nothing here touches Android. */
final class TrialTestSupport {
    private TrialTestSupport() { }

    static final class MemoryFiles implements BillingStore.Files {
        final Map<BillingStore.FileKind, byte[]> bytes = new EnumMap<>(BillingStore.FileKind.class);
        public boolean exists(BillingStore.FileKind kind) { return bytes.containsKey(kind); }
        public InputStream open(BillingStore.FileKind kind) throws IOException {
            byte[] value = bytes.get(kind);
            if (value == null) throw new java.io.FileNotFoundException(kind.name());
            return new ByteArrayInputStream(value);
        }
        volatile boolean failWrites;
        public void replace(BillingStore.FileKind kind, byte[] value) throws Exception {
            if (failWrites) throw new java.io.IOException("disk full");
            bytes.put(kind, value.clone()); }
    }

    static final class MemoryKeys implements BillingStore.Crypto {
        SecretKey value;
        public SecretKey key(boolean create) throws Exception {
            if (value == null && create) value = KeyGenerator.getInstance("AES").generateKey();
            return value;
        }
    }

    static BillingStore store() { return new BillingStore(new MemoryFiles(), new MemoryKeys()); }

    static final class FakeTime implements BillingController.Time {
        String boot = "boot-1";
        long elapsed = 1_000;
        public String bootToken() { return boot; }
        public long elapsedRealtimeMs() { return elapsed; }
        FakeTime advance(long ms) { elapsed += ms; return this; }
        FakeTime reboot(String token) { boot = token; elapsed = 500; return this; }
    }

    static final class ManualScheduler implements BillingController.Scheduler {
        static final class Task implements BillingController.Cancellation {
            final Runnable callback; final long delayMs; boolean canceled;
            Task(Runnable callback, long delayMs) { this.callback = callback; this.delayMs = delayMs; }
            public void cancel() { canceled = true; }
        }
        final List<Task> tasks = new ArrayList<>();
        public BillingController.Cancellation schedule(Runnable callback, long delayMs) {
            Task task = new Task(callback, delayMs); tasks.add(task); return task;
        }
        Task last() { return tasks.get(tasks.size() - 1); }
        int live() { int count = 0; for (Task task : tasks) if (!task.canceled) count++; return count; }
        void runLast() { Task task = last(); task.canceled = true; task.callback.run(); }
    }
}
