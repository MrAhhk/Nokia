package com.nokialauncher.billing;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import androidx.core.content.ContextCompat;

/** Android glue for {@link TrialScreenCheckpoints}: a non-exported screen on/off receiver on the application context. */
final class AndroidScreenRegistrar implements TrialScreenCheckpoints.Registrar {
    private final Context application;

    AndroidScreenRegistrar(Context application) { this.application = application; }

    @Override public BillingController.Cancellation register(Runnable onScreenEvent) {
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) { onScreenEvent.run(); }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_SCREEN_OFF);
        ContextCompat.registerReceiver(application, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        return () -> {
            try { application.unregisterReceiver(receiver); } catch (IllegalArgumentException alreadyGone) { /* idempotent */ }
        };
    }
}
