package com.nokialauncher.dumbmode;

import android.content.*;
import android.os.Handler;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import org.json.*;
import org.junit.Test;
import java.io.*;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.*;
import static org.junit.Assert.*;

/** Runs only in the isolated offline app. No production data/provider/payment fixtures. */
public class DumbModeMigrationTest {
    private static final class ResultCall extends PluginCall {
        final CountDownLatch done = new CountDownLatch(1); JSObject result; String failure;
        ResultCall(JSObject args) { super(null, "LauncherApps", "test", "test", args); }
        @Override public void resolve(JSObject result) { this.result = result; done.countDown(); }
        @Override public void resolve() { resolve(new JSObject()); }
        @Override public void reject(String message, String code) { failure = code; done.countDown(); }
        JSObject awaitResult() throws Exception { assertTrue(done.await(10, TimeUnit.SECONDS)); assertNull(failure, failure); return result; }
        void fails(String code) throws Exception { assertTrue(done.await(10, TimeUnit.SECONDS)); assertEquals(code, failure); }
    }
    private static final class Scope implements AutoCloseable {
        final Context context; final File directory; DumbModeController controller;
        Scope() {
            Context target = InstrumentationRegistry.getInstrumentation().getTargetContext();
            assertEquals("Migration fixtures must never touch the Play app", "com.nokialauncher.uismoke", target.getPackageName());
            directory = new File(target.getCacheDir(), "dumb-v3-test-" + UUID.randomUUID()); assertTrue(directory.mkdirs());
            context = new ContextWrapper(target) { @Override public File getNoBackupFilesDir() { return directory; } };
        }
        void start() throws Exception {
            Constructor<DumbModeController> constructor = DumbModeController.class.getDeclaredConstructor(Context.class);
            constructor.setAccessible(true); controller = constructor.newInstance(context);
            worker().submit(() -> {}).get(10, TimeUnit.SECONDS);
        }
        ThreadPoolExecutor worker() throws Exception { return (ThreadPoolExecutor) field("executor"); }
        Object field(String name) throws Exception { Field value = DumbModeController.class.getDeclaredField(name); value.setAccessible(true); return value.get(controller); }
        void stop() throws Exception {
            if (controller == null) return;
            context.unregisterReceiver((BroadcastReceiver) field("packageReceiver"));
            ((Handler) field("main")).removeCallbacksAndMessages(null);
            worker().shutdownNow(); controller = null;
        }
        @Override public void close() throws Exception { stop(); delete(directory); }
        private void delete(File file) { File[] children = file.listFiles(); if (children != null) for (File child : children) delete(child); assertTrue(file.delete()); }
    }
    private JSONObject legacyMode(int version) throws Exception {
        return new JSONObject().put("version", version).put("revision", 8).put("active", true)
                .put("sessionId", UUID.randomUUID().toString()).put("blocked", new JSONArray().put("old.distraction").put("snake"))
                .put("seen", new JSONArray().put("old.distraction")).put("unlockMethod", "friend_totp")
                .put("selectedFriendIds", new JSONArray().put("obsolete-friend"));
    }
    private void write(File file, String value) throws Exception {
        try (FileOutputStream out = new FileOutputStream(file)) { out.write(value.getBytes(StandardCharsets.UTF_8)); }
    }
    private void encryptedLegacy(Scope scope, JSONObject mode) throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore"); keys.load(null);
        SecretKey key = (SecretKey) keys.getKey("nokia_friend_auth_aes_v1", null);
        if (key == null) {
            KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder("nokia_friend_auth_aes_v1", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
            key = generator.generateKey();
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key);
        cipher.updateAAD("nokia-friend-envelope-v1".getBytes(StandardCharsets.US_ASCII));
        JSONObject envelope = new JSONObject().put("v", 1).put("mode", mode).put("records", new JSONArray().put(new JSONObject().put("secret", "obsolete")));
        JSONObject encrypted = new JSONObject().put("v", 1).put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .put("data", Base64.encodeToString(cipher.doFinal(envelope.toString().getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP));
        write(new File(scope.directory, "friend-auth-v1.enc"), encrypted.toString());
    }
    private JSObject args(long revision) { JSObject value = new JSObject(); value.put("expectedRevision", revision); return value; }
    private JSObject challengeArgs(JSObject challenge, long revision) {
        JSObject value = args(revision); value.put("challengeId", challenge.getString("challengeId")); return value;
    }
    private String answer(JSObject challenge) throws Exception {
        StringBuilder digits = new StringBuilder(); JSONArray indices = challenge.getJSONArray("blankIndices");
        for (int i = 0; i < indices.length(); i++) digits.append(challenge.getString("reference").charAt(indices.getInt(i)));
        return digits.toString();
    }
    @Test public void encryptedActiveModeMigratesThenLocalExitKeepsConfirmedSelectionAcrossRestart() throws Exception {
        try (Scope scope = new Scope()) {
            encryptedLegacy(scope, legacyMode(2)); scope.start();
            JSObject state = scope.controller.snapshot(); assertTrue(state.getBoolean("active"));
            assertTrue(state.getJSONArray("blockedIds").toString().contains("old.distraction"));
            assertFalse(state.getJSONArray("blockedIds").toString().contains("snake"));
            JSONObject persisted = new DumbModeStore(scope.context).read(); assertEquals(3, persisted.getInt("version"));
            assertFalse(persisted.has("selectedFriendIds")); assertFalse(persisted.has("verifier"));
            assertFalse(new File(scope.directory, "friend-auth-v1.enc").exists());
            Object owner = new Object(); DumbModeController.Listener listener = ignored -> {}; scope.controller.attach(listener, owner);
            long revision = state.getLong("revision");
            ResultCall begin = new ResultCall(args(revision)); scope.controller.beginUnlockChallenge(begin, owner); JSObject challenge = begin.awaitResult();
            ResultCall premature = new ResultCall(challengeArgs(challenge, revision)); scope.controller.unlock(premature, owner); premature.fails("challenge_not_verified");
            JSObject wrongArgs = challengeArgs(challenge, revision); wrongArgs.put("digits", "wrong");
            ResultCall wrong = new ResultCall(wrongArgs); scope.controller.verifyUnlockChallenge(wrong, owner); wrong.fails("incorrect_digits");
            JSObject correctArgs = challengeArgs(challenge, revision); correctArgs.put("digits", answer(challenge));
            ResultCall verify = new ResultCall(correctArgs); scope.controller.verifyUnlockChallenge(verify, owner); assertTrue(verify.awaitResult().getBoolean("validated"));
            assertTrue(scope.controller.snapshot().getBoolean("active"));
            ResultCall unlock = new ResultCall(challengeArgs(challenge, revision)); scope.controller.unlock(unlock, owner); assertFalse(unlock.awaitResult().getBoolean("active"));
            assertTrue(scope.controller.snapshot().getBoolean("hasSavedSelection"));
            scope.controller.detach(listener, owner); scope.stop(); scope.start();
            assertFalse(scope.controller.snapshot().getBoolean("active"));
            assertTrue(scope.controller.snapshot().getBoolean("hasSavedSelection"));
            assertTrue(scope.controller.snapshot().getJSONArray("savedIds").toString().contains("old.distraction"));
        }
    }
    @Test public void unreadableLegacyStaysErrorUntilVerifiedLocalRecoveryPersistsOff() throws Exception {
        try (Scope scope = new Scope()) {
            write(new File(scope.directory, "friend-auth-v1.enc"), "corrupt"); scope.start();
            assertEquals("ERROR", scope.controller.snapshot().getString("state"));
            assertTrue(scope.controller.snapshot().getBoolean("storageUnavailableBlock"));
            assertNull(new DumbModeStore(scope.context).read());
            Object owner = new Object(); DumbModeController.Listener listener = ignored -> {}; scope.controller.attach(listener, owner);
            long revision = scope.controller.snapshot().getLong("revision");
            ResultCall begin = new ResultCall(args(revision)); scope.controller.beginUnlockChallenge(begin, owner); JSObject challenge = begin.awaitResult();
            JSObject correct = challengeArgs(challenge, revision); correct.put("digits", answer(challenge));
            ResultCall verify = new ResultCall(correct); scope.controller.verifyUnlockChallenge(verify, owner); verify.awaitResult();
            ResultCall unlock = new ResultCall(challengeArgs(challenge, revision)); scope.controller.unlock(unlock, owner); assertEquals("OFF", unlock.awaitResult().getString("state"));
            assertFalse(new DumbModeStore(scope.context).read().getBoolean("active"));
            scope.controller.detach(listener, owner);
        }
    }
    @Test public void staticLegacyMigrationNeedsNoObsoleteVerifierAndPreservesRestrictions() throws Exception {
        try (Scope scope = new Scope()) {
            JSONObject legacy = legacyMode(1); legacy.put("verifier", "retired-verifier");
            write(new File(scope.directory, "dumb-mode-v1.json"), legacy.toString()); scope.start();
            assertTrue(scope.controller.snapshot().getBoolean("active"));
            assertTrue(scope.controller.snapshot().getJSONArray("blockedIds").toString().contains("old.distraction"));
            assertFalse(scope.controller.snapshot().getJSONArray("mandatoryIds").toString().contains("snake"));
            assertFalse(new File(scope.directory, "dumb-mode-v1.json").exists());
        }
    }
    @Test public void legacyGameFlagRemainsMandatoryEvenWithAnotherMetadataCategory() {
        android.content.pm.ApplicationInfo app = new android.content.pm.ApplicationInfo();
        app.flags = android.content.pm.ApplicationInfo.FLAG_IS_GAME;
        if (android.os.Build.VERSION.SDK_INT >= 26) app.category = android.content.pm.ApplicationInfo.CATEGORY_PRODUCTIVITY;
        assertEquals(0, DumbModeController.category(app));
    }
}
