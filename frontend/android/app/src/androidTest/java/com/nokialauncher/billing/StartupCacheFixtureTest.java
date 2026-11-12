package com.nokialauncher.billing;

import android.content.Context;
import android.os.Build;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import org.junit.Test;
import static org.junit.Assert.*;

/** Own emulator only. Real encrypted legacy evidence, never a purchase or billing-OFF build.
 * Backup/restore every exact billing file; the shell orchestrator always calls restore in finally. */
public class StartupCacheFixtureTest {
    private Context context() {
        assertEquals("true", InstrumentationRegistry.getArguments().getString("ownerCacheStartup"));
        assertTrue("Fixture requires emulator", Build.HARDWARE.contains("ranchu") || Build.HARDWARE.contains("goldfish"));
        return InstrumentationRegistry.getInstrumentation().getTargetContext();
    }
    private void copy(File from, File to) throws Exception {
        try (FileInputStream in = new FileInputStream(from); FileOutputStream out = new FileOutputStream(to)) {
            byte[] buffer = new byte[4096]; int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
            out.getFD().sync();
        }
    }
    @Test public void prepare() throws Exception {
        Context context = context();
        File backup = new File(context.getFilesDir(), "owner-startup-cache-backup");
        assertFalse("Existing fixture must be restored first", backup.exists());
        assertTrue(backup.mkdir());
        File billing = new File(context.getNoBackupFilesDir(), "billing");
        for (BillingStore.FileKind kind : BillingStore.FileKind.values()) {
            for (String suffix : new String[]{"", ".bak", ".new"}) {
                File original = new File(billing, kind.filename + suffix);
                if (original.exists()) copy(original, new File(backup, kind.filename + suffix));
            }
        }
        BillingStore store = new BillingStore(context);
        assertTrue(store.write(BillingStore.FileKind.LEGACY,
            "{\"schema\":1,\"status\":\"eligible\",\"ruleVersion\":\"owner-emulator-startup-fixture\"}"));
        assertEquals(BillingSnapshot.LegacyStatus.ELIGIBLE, new LegacyGrantStore(store).readPersisted().status);
    }
    @Test public void restore() throws Exception {
        Context context = context();
        File backup = new File(context.getFilesDir(), "owner-startup-cache-backup");
        assertTrue("Missing fixture backup", backup.isDirectory());
        File billing = new File(context.getNoBackupFilesDir(), "billing");
        for (BillingStore.FileKind kind : BillingStore.FileKind.values()) {
            for (String suffix : new String[]{"", ".bak", ".new"}) {
                File original = new File(billing, kind.filename + suffix);
                File saved = new File(backup, kind.filename + suffix);
                if (saved.exists()) { copy(saved, original); assertTrue(saved.delete()); }
                else if (original.exists()) assertTrue(original.delete());
            }
        }
        assertTrue(backup.delete());
    }
}
