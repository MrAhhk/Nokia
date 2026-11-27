package com.nokialauncher.ads;

import android.app.Activity;

import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;

import java.util.ArrayList;
import java.util.List;

/**
 * Google UMP consent, gathered at most once per process and only when a free banner slot first
 * needs an ad. Callers queue behind a single in-flight request. UMP delivers its callbacks on the
 * main thread; every public method must be called there too.
 */
public final class AdsConsent {
    private final Activity activity;
    private final ConsentInformation info;
    private final Runnable statusChanged;
    private final List<Runnable> waiting = new ArrayList<>();
    private boolean inFlight;
    private boolean gathered;

    public AdsConsent(Activity activity, Runnable statusChanged) {
        this.activity = activity;
        this.info = UserMessagingPlatform.getConsentInformation(activity);
        this.statusChanged = statusChanged;
    }

    public boolean canRequestAds() {
        return info.canRequestAds();
    }

    /** Runs {@code onSettled} once consent has been gathered (or could not be). Never runs it twice per call. */
    public void gather(Runnable onSettled) {
        if (gathered) { onSettled.run(); return; }
        waiting.add(onSettled);
        if (inFlight) return;
        inFlight = true;
        info.requestConsentInfoUpdate(activity, new ConsentRequestParameters.Builder().build(),
                () -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity, formError -> settle(true)),
                updateError -> settle(false));
    }

    /** A failed update is retried on the next gather; a stored earlier decision may still allow ads. */
    private void settle(boolean updated) {
        inFlight = false;
        gathered = updated;
        statusChanged.run();
        List<Runnable> ready = new ArrayList<>(waiting);
        waiting.clear();
        for (Runnable callback : ready) callback.run();
    }

    /** Drops queued callbacks so a destroyed host is never called back. */
    public void cancel() {
        waiting.clear();
    }
}
