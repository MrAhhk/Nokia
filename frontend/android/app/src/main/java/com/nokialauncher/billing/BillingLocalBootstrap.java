package com.nokialauncher.billing;

import org.json.JSONObject;
import static com.nokialauncher.billing.BillingSnapshot.*;
import static com.nokialauncher.billing.BillingPolicy.StoreRecord;

/** Read existing authenticated evidence before SDK construction. Never seals a new grant. */
public final class BillingLocalBootstrap {
    public final Legacy legacy;
    public final StoreRecord record;
    public final String owner;
    public final BillingController.Time time;

    BillingLocalBootstrap(Legacy legacy, StoreRecord record, String owner, BillingController.Time time) {
        this.legacy = legacy; this.record = record; this.owner = owner; this.time = time;
    }

    static BillingLocalBootstrap read(BillingStore store, BillingProviderConfig config, BillingController.Time time) {
        Legacy legacy = new LegacyGrantStore(store).readPersisted();
        if (legacy == null) return null;
        StoreRecord record = null;
        String owner = "local-startup";
        try {
            BillingStore.ReadResult binding = store.read(BillingStore.FileKind.IDENTITY);
            if (binding.status != BillingStore.Status.PRESENT && legacy.status != LegacyStatus.ELIGIBLE) return null;
            if (binding.status == BillingStore.Status.PRESENT) {
                JSONObject json = new JSONObject(binding.json);
                if (json.length() != 2 || json.getInt("schema") != 1) return null;
                owner = BillingRuntime.ownerIdentity(config, json.getString("anonymousId"));
                record = new BillingCacheStorage(store, owner).load();
            }
        } catch (Exception invalid) {
            // A valid legacy grant is independent of a store account/cache failure.
            if (legacy.status != LegacyStatus.ELIGIBLE) return null;
        }
        return new BillingLocalBootstrap(legacy, record, owner, time);
    }

    static void bindIdentity(BillingStore store, String anonymousId) {
        // Identity is not an access bit. Rights always come from the existing ACCESS record.
        if (store.read(BillingStore.FileKind.IDENTITY).status == BillingStore.Status.UNKNOWN) return;
        try {
            JSONObject json = new JSONObject().put("schema", 1).put("anonymousId", anonymousId);
            store.write(BillingStore.FileKind.IDENTITY, json.toString());
        } catch (Exception unavailable) { /* Cold optimization is optional, never a new grant. */ }
    }

    BillingSnapshot snapshot(String epoch, long sequence) {
        return BillingPolicy.snapshot(epoch, sequence, owner, legacy, record,
            time.bootToken(), time.elapsedRealtimeMs(), Operation.idle(), null,
            false, false, false, Issue.NONE, RevenueCatCatalog.unavailable().items);
    }
}
