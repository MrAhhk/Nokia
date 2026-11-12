package com.nokialauncher.dumbmode;

import android.content.Context;
import android.util.AtomicFile;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** v3 stores restrictions only. Old encrypted secrets are readable solely for migration. */
final class DumbModeStore {
    private final AtomicFile file, legacy, friend;
    DumbModeStore(Context context) {
        File directory = context.getNoBackupFilesDir();
        file = new AtomicFile(new File(directory, "dumb-mode-v3.json"));
        legacy = new AtomicFile(new File(directory, "dumb-mode-v1.json"));
        friend = new AtomicFile(new File(directory, "friend-auth-v1.enc"));
    }
    private static JSONObject readJson(AtomicFile source, int limit) throws Exception {
        if (!source.getBaseFile().exists() && !new File(source.getBaseFile() + ".bak").exists()) return null;
        try (InputStream in = source.openRead(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096]; int n;
            while ((n = in.read(buffer)) != -1) {
                if (out.size() + n > limit) throw new IOException("invalid_store");
                out.write(buffer, 0, n);
            }
            return new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
        }
    }
    JSONObject read() throws Exception { return readJson(file, 1024 * 1024); }
    JSONObject readLegacyMode() throws Exception {
        JSONObject encrypted = readJson(friend, 262144);
        if (encrypted != null) {
            if (encrypted.getInt("v") != 1) throw new IOException("storage_unavailable");
            KeyStore keys = KeyStore.getInstance("AndroidKeyStore"); keys.load(null);
            SecretKey key = (SecretKey) keys.getKey("nokia_friend_auth_aes_v1", null);
            if (key == null) throw new IOException("storage_unavailable");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(encrypted.getString("iv"), Base64.NO_WRAP)));
            cipher.updateAAD("nokia-friend-envelope-v1".getBytes(StandardCharsets.US_ASCII));
            JSONObject envelope = new JSONObject(new String(cipher.doFinal(Base64.decode(encrypted.getString("data"), Base64.NO_WRAP)), StandardCharsets.UTF_8));
            if (envelope.getInt("v") != 1) throw new IOException("storage_unavailable");
            // Pairings/replay/cooldown fields cannot authorize any operation in v3.
            if (envelope.has("mode")) return envelope.getJSONObject("mode");
        }
        return readJson(legacy, 1024 * 1024);
    }
    void write(JSONObject state) throws Exception {
        FileOutputStream output = null;
        try {
            output = file.startWrite();
            output.write(state.toString().getBytes(StandardCharsets.UTF_8));
            output.getFD().sync(); file.finishWrite(output); output = null;
            JSONObject persisted = read();
            if (persisted == null || !state.toString().equals(persisted.toString())) throw new IOException("state_not_persisted");
        } catch (Exception error) { if (output != null) file.failWrite(output); throw error; }
    }
    /** Called only after a complete v3 read/write verification; safe to retry next startup. */
    void cleanLegacy() {
        legacy.delete(); friend.delete();
        try {
            KeyStore keys = KeyStore.getInstance("AndroidKeyStore"); keys.load(null);
            keys.deleteEntry("nokia_friend_auth_aes_v1"); keys.deleteEntry("nokia_dumb_mode_hmac_v1");
        } catch (Exception unavailable) { /* v3 owns authority; cleanup retries at startup. */ }
    }
}
