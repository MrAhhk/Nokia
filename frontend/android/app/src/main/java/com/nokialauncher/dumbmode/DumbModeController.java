package com.nokialauncher.dumbmode;

import android.content.*;
import android.content.pm.*;
import android.os.*;
import android.provider.Settings;
import android.provider.Telephony;
import android.telecom.TelecomManager;
import android.view.inputmethod.InputMethodManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.nokialauncher.NokiaAccessibilityService;
import org.json.*;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Process-scoped authority shared by bridge and Accessibility. All scans/storage use one worker. */
public final class DumbModeController {
    public interface Listener { void changed(JSObject snapshot); default void blocked() {} }
    private static volatile DumbModeController instance;
    public static DumbModeController get(Context context) {
        if (instance == null) synchronized (DumbModeController.class) {
            if (instance == null) instance = new DumbModeController(context.getApplicationContext());
        }
        return instance;
    }
    private final Context context;
    private final DumbModeStore store;
    private final ThreadPoolExecutor executor = new ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS,
            new ArrayBlockingQueue<>(24), runnable -> new Thread(runnable, "nokia-dumb-mode"), new ThreadPoolExecutor.AbortPolicy());
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Set<Listener> listeners = new CopyOnWriteArraySet<>();
    private final Set<Runnable> enforcementListeners = new CopyOnWriteArraySet<>();
    private final AtomicBoolean pendingBlockedNotice = new AtomicBoolean();
    private final AtomicBoolean blockedHomePosted = new AtomicBoolean();
    private volatile boolean homeForeground;
    private final AtomicBoolean refreshQueued = new AtomicBoolean(), availabilityQueued = new AtomicBoolean();
    private volatile Set<String> enforced = Collections.emptySet();
    private volatile Set<String> enforcedHosts = Collections.emptySet();
    private boolean refreshDomains = true;
    private volatile String state = "LOADING";
    private volatile boolean active;
    private final DumbModeLaunchGate paymentLaunchGate = new DumbModeLaunchGate();
    private boolean storageUnavailableBlock, hasSavedSelection;
    private volatile JSObject published = new JSObject();
    private long revision;
    private long inventoryRevision;
    // Accessed only by the inventory worker, invalidated on package changes.
    private final Map<String, Integer> supplementalCategories = new HashMap<>();
    private Map<String, String> inventorySignature = Collections.emptyMap();
    private String error, sessionId, recoverySession = UUID.randomUUID().toString();
    private Set<String> blocked = new HashSet<>(), seen = new HashSet<>(), mandatory = new HashSet<>(), saved = new HashSet<>();
    private Object setupOwner;
    private String setupId;
    private Set<String> pendingSelected, pendingSeen;
    private final Set<Object> owners = Collections.newSetFromMap(new IdentityHashMap<>());
    private final DumbModeUnlockChallenge challenges = new DumbModeUnlockChallenge(new SecureRandom());
    private DumbModeUnlockChallenge.Attempt challenge;
    private volatile Set<String> essential = Collections.emptySet();
    private volatile DumbModeSchedule scheduleState = DumbModeSchedule.defaults();
    private final Runnable scheduleBoundaryRunnable = () -> submitInternal(this::evaluateScheduleAndPublish);
    private final BroadcastReceiver packageReceiver;
    private final BroadcastReceiver timeReceiver;

    private DumbModeController(Context context) {
        this.context = context; store = new DumbModeStore(context); publish();
        packageReceiver = new BroadcastReceiver() {
            // Never depend on a UI plugin's optional LauncherApps callback for enforcement.
            // Duplicate system/callback notifications coalesce in packagesChanged().
            @Override public void onReceive(Context c, Intent intent) { packagesChanged(); }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_PACKAGE_ADDED); filter.addAction(Intent.ACTION_PACKAGE_REMOVED);
        filter.addAction(Intent.ACTION_PACKAGE_CHANGED); filter.addAction(Intent.ACTION_PACKAGE_REPLACED);
        filter.addDataScheme("package");
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(packageReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        else context.registerReceiver(packageReceiver, filter);
        timeReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent intent) { submitInternal(DumbModeController.this::evaluateScheduleAndPublish); }
        };
        IntentFilter timeFilter = new IntentFilter();
        timeFilter.addAction(Intent.ACTION_TIME_CHANGED);
        timeFilter.addAction(Intent.ACTION_TIMEZONE_CHANGED);
        timeFilter.addAction(Intent.ACTION_DATE_CHANGED);
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(timeReceiver, timeFilter, Context.RECEIVER_NOT_EXPORTED);
        else context.registerReceiver(timeReceiver, timeFilter);
        executor.execute(() -> {
            try {
                scheduleState = DumbModeSchedule.load(context);
                JSONObject data = store.read(); boolean migrate = data == null;
                if (migrate) data = store.readLegacyMode();
                if (data != null) load(data, migrate);
                state = active ? "ACTIVE" : "OFF";
                // Persist/verify the migrated restrictions before deleting any old envelope or key.
                if (migrate) store.write(modeJson(active, revision, blocked, seen, saved, hasSavedSelection, sessionId));
                store.cleanLegacy();
                refreshApps();
                paymentLaunchGate.commit(active ? DumbModeLaunchGate.State.ACTIVE : DumbModeLaunchGate.State.OFF, () -> {});
                evaluateScheduleAndPublish();
            } catch (Exception failure) {
                if (revision < 0 || revision == Long.MAX_VALUE) revision = 0;
                paymentLaunchGate.commit(DumbModeLaunchGate.State.ERROR, () -> {
                    state = "ERROR"; error = "storage_unavailable"; storageUnavailableBlock = true;
                });
                // A corrupt envelope cannot prove OFF. A local challenge still permits a deliberate exit.
                try { for (App app : scan()) if (!"snake".equals(app.id)) blocked.add(app.id); }
                catch (Exception unavailable) { /* Keep any known restrictions; never block Snake. */ }
                blocked.remove("snake"); publish();
            }
        });
    }
    private void load(JSONObject data, boolean legacy) throws Exception {
        int version = data.getInt("version");
        if (legacy ? version != 1 && version != 2 : version != 3) throw new IllegalArgumentException("invalid_store");
        active = data.getBoolean("active"); revision = data.getLong("revision");
        if (revision < 0 || revision == Long.MAX_VALUE) throw new IllegalArgumentException("invalid_store");
        blocked = stringSet(data.getJSONArray("blocked")); blocked.remove("snake");
        seen = stringSet(data.getJSONArray("seen"));
        if (active) {
            sessionId = data.getString("sessionId");
            if (!UUID.fromString(sessionId).toString().equals(sessionId)) throw new IllegalArgumentException("invalid_store");
        }
        saved = legacy ? new HashSet<>(blocked) : stringSet(data.getJSONArray("savedIds")); saved.remove("snake");
        hasSavedSelection = legacy ? active && !saved.isEmpty() : data.getBoolean("hasSavedSelection");
        if (!active) blocked.clear();
        if (legacy) revision++;
    }
    public synchronized void attach(Listener listener, Object owner) {
        owners.add(owner); listeners.add(listener); availabilityChanged();
        main.post(() -> { if (listeners.contains(listener) && pendingBlockedNotice.getAndSet(false)) listener.blocked(); });
    }
    /** Native rejection returns to the one canonical Home task. Notice is a bounded, transient UI event. */
    public void observeForegroundPackage(String packageName) {
        homeForeground = context.getPackageName().equals(packageName);
        DumbModeSchedule s = scheduleState;
        if (s.enabled && s.isInWindowNow(Calendar.getInstance()) != active) availabilityChanged();
    }
    public void returnHomeAfterBlock() {
        if (!blockedHomePosted.compareAndSet(false, true)) return;
        pendingBlockedNotice.set(true);
        main.post(() -> {
            try {
                boolean delivered = false;
                for (Listener listener : listeners) try { listener.blocked(); delivered = true; } catch (RuntimeException ignored) {}
                if (delivered) pendingBlockedNotice.set(false);
                // The built-in browser shares MainActivity with Home. Its surface is
                // already detached by its owner; the notice restores the React route.
                // Starting HOME here again would generate more window events/jank.
                if (homeForeground) return;
                if (NokiaAccessibilityService.returnHome()) return;
                Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).setPackage(context.getPackageName())
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NO_ANIMATION);
                try { context.startActivity(home, android.app.ActivityOptions.makeCustomAnimation(context, 0, 0).toBundle()); }
                catch (RuntimeException denied) { NokiaAccessibilityService.returnHome(); }
            } finally { blockedHomePosted.set(false); }
        });
    }

    public void detach(Listener listener, Object owner) {
        listeners.remove(listener);
        synchronized (this) {
            owners.remove(owner); if (setupOwner == owner) clearSetup();
            if (challenge != null && challenge.ownedBy(owner)) { challenge.cancel(); challenge = null; }
        }
    }
    public JSObject snapshot() { return published; }
    public boolean allowsPaymentLaunch() { return paymentLaunchGate.allowsPaymentLaunch(); }
    public boolean runPaymentLaunchIfAllowed(Runnable entry) { return paymentLaunchGate.runPaymentLaunchIfAllowed(entry); }
    public boolean isBlocked(String packageName) { return enforced.contains(packageName); }
    public boolean hasRestrictions() { return !enforced.isEmpty(); }
    public boolean isWebUrlBlocked(String url) { return DumbModeWebPolicy.isBlockedByHosts(url, enforcedHosts); }
    public void addEnforcementListener(Runnable listener) { enforcementListeners.add(listener); }
    public void removeEnforcementListener(Runnable listener) { enforcementListeners.remove(listener); }
    public String launchError(String packageName) {
        if ("snake".equals(packageName) || essential.contains(packageName)) return null;
        if ("LOADING".equals(state)) return "dumb_mode_loading";
        if ("ERROR".equals(state)) return "dumb_mode_error";
        return isBlocked(packageName) ? "dumb_mode_blocked" : null;
    }
    public static int category(ApplicationInfo app) {
        return DumbModePolicy.resolveCategory(app.packageName, Build.VERSION.SDK_INT >= 26 ? app.category : -1,
            (app.flags & ApplicationInfo.FLAG_IS_GAME) != 0);
    }
    public void availabilityChanged() {
        if (!availabilityQueued.compareAndSet(false, true)) return;
        submitInternal(() -> {
            try {
                essential = essentialPackages(context.getPackageManager());
                evaluateSchedule();
                publish();
            } finally { availabilityQueued.set(false); }
        });
    }
    public void packagesChanged() {
        if (!refreshQueued.compareAndSet(false, true)) return;
        main.postDelayed(() -> submitInternal(() -> {
            refreshQueued.set(false);
            try { if (!"ERROR".equals(state)) refreshApps(); }
            catch (Exception failure) { error = "app_refresh_failed"; publish(); }
        }), 150);
    }
    private void submitInternal(Runnable action) {
        try { executor.execute(action); }
        catch (RejectedExecutionException busy) { main.postDelayed(() -> submitInternal(action), 250); }
    }
    private interface Operation { void run() throws Exception; }
    private void run(PluginCall call, Operation operation) {
        try { executor.execute(() -> {
            try { operation.run(); }
            catch (ModeFailure | IllegalArgumentException failure) { call.reject(failure.getMessage(), failure.getMessage()); }
            catch (java.io.IOException | java.security.GeneralSecurityException failure) { call.reject("storage_unavailable", "storage_unavailable"); }
            catch (Exception failure) { call.reject("dumb_mode_operation_failed", "dumb_mode_operation_failed"); }
        }); } catch (RejectedExecutionException busy) { call.reject("dumb_mode_busy", "dumb_mode_busy"); }
    }
    private static final class ModeFailure extends Exception { ModeFailure(String code) { super(code); } }
    private void ready() throws ModeFailure {
        if ("ERROR".equals(state) || "LOADING".equals(state)) throw new ModeFailure("dumb_mode_" + state.toLowerCase(Locale.ROOT));
    }
    private void exitReady() throws ModeFailure {
        if ("LOADING".equals(state)) throw new ModeFailure("dumb_mode_loading");
        if (!active && !storageUnavailableBlock) throw new ModeFailure("not_active");
    }
    private void checkRevision(PluginCall call) throws ModeFailure {
        Number expected = call.getData().opt("expectedRevision") instanceof Number ? (Number) call.getData().opt("expectedRevision") : null;
        if (expected == null || expected.doubleValue() != revision) throw new ModeFailure("stale_revision");
    }
    private synchronized void requireOwner(Object owner) throws ModeFailure {
        if (!owners.contains(owner)) throw new ModeFailure("plugin_destroyed");
    }
    private void requirePaid(Object owner, String command) throws ModeFailure {
        if (!(owner instanceof com.nokialauncher.billing.BillingCommandPolicy.Authority)
                || !((com.nokialauncher.billing.BillingCommandPolicy.Authority) owner).permits(command)) throw new ModeFailure("billing_access_required");
    }
    public void getState(PluginCall call) { run(call, () -> { publish(false); call.resolve(snapshot()); }); }
    public void getApps(PluginCall call, Object owner) { run(call, () -> {
        requirePaid(owner, "getDumbModeApps"); requireOwner(owner); ready();
        List<App> apps = scan(); JSONArray rows = new JSONArray();
        Map<String,Integer> current = categories(apps);
        Set<String> selected = active ? DumbModePolicy.reconcileGames(blocked, current)
            : hasSavedSelection ? DumbModePolicy.reconcile(saved, seen, current)
            : DumbModePolicy.reconcile(Collections.emptySet(), Collections.emptySet(), current);
        for (App app : apps) rows.put(app.json(selected.contains(app.id),
            !active && hasSavedSelection && DumbModePolicy.newlySuggested(app.id, app.category, seen)));
        // Reading an OFF inventory never advances seen; a suggestion is not a confirmed choice.
        publish(false);
        JSObject result = new JSObject(); result.put("apps", rows); result.put("snapshot", snapshot()); call.resolve(result);
    }); }
    public void prepare(PluginCall call, Object owner) { run(call, () -> {
        requirePaid(owner, "prepareDumbMode"); ready(); checkRevision(call); if (active) throw new ModeFailure("already_active");
        JSONArray selected = call.getData().optJSONArray("selectedIds");
        if (selected == null) throw new ModeFailure("invalid_selection");
        Map<String,Integer> current = categories(scan());
        Set<String> chosen = stringSet(selected); chosen.remove("snake");
        if (!current.keySet().containsAll(chosen)) throw new ModeFailure("invalid_selection");
        chosen = DumbModePolicy.reconcile(chosen, current.keySet(), current); chosen.removeAll(essential);
        if (chosen.isEmpty()) throw new ModeFailure("empty_selection");
        if (hasSavedSelection) chosen = DumbModePolicy.preserveMissingSelection(chosen, saved, current.keySet());
        chosen.removeAll(essential);
        synchronized (this) {
            requireOwner(owner); requirePaid(owner, "prepareDumbMode"); clearSetup();
            setupOwner = owner; setupId = UUID.randomUUID().toString(); pendingSelected = chosen;
            // Every app visible at confirmation has an explicit checked/unchecked choice.
            // Keep historical absences too, so uninstall/reinstall cannot erase an old opt-out.
            pendingSeen = DumbModePolicy.rememberSeen(seen, current.keySet());
            JSObject result = new JSObject(); result.put("setupId", setupId); result.put("snapshot", snapshot()); call.resolve(result);
        }
    }); }
    public void activate(PluginCall call, Object owner) { run(call, () -> {
        requirePaid(owner, "activateDumbMode"); ready(); checkRevision(call);
        if (active) throw new ModeFailure("already_active");
        final Set<String> selected, activationSeen;
        final boolean reuse = Boolean.TRUE.equals(call.getBoolean("reuseSaved", false));
        synchronized (this) {
            requireOwner(owner);
            if (reuse) {
                if (!hasSavedSelection) throw new ModeFailure("saved_selection_unavailable");
                selected = new HashSet<>(saved); activationSeen = new HashSet<>(seen);
            } else {
                requireSetup(call.getString("setupId"), owner);
                selected = new HashSet<>(pendingSelected); activationSeen = new HashSet<>(pendingSeen);
            }
        }
        if (!enforcementAvailable()) throw new ModeFailure("enforcement_unavailable");
        Map<String,Integer> current = categories(scan());
        Set<String> next = DumbModePolicy.reconcileGames(selected, current); next.removeAll(essential);
        // Only the prepared picker cohort represents explicit choices. Apps arriving
        // afterwards (or while reusing saved settings) must not silently opt out social apps.
        Set<String> nextSeen = DumbModePolicy.rememberClassifiedSeen(activationSeen, current);
        // Keep uninstalled selections for reinstall, but do not call an empty installed set a lock.
        Set<String> installed = new HashSet<>(next); installed.retainAll(current.keySet());
        if (installed.isEmpty()) throw new ModeFailure("empty_selection");
        String nextSession = UUID.randomUUID().toString();
        synchronized (this) {
            requireOwner(owner); if (!reuse) requireSetup(call.getString("setupId"), owner);
            requirePaid(owner, "activateDumbMode"); clearSetup();
        }
        JSONObject mode = modeJson(true, revision + 1, next, nextSeen, next, true, nextSession);
        requirePaid(owner, "activateDumbMode");
        paymentLaunchGate.reserveActivation();
        try { store.write(mode); }
        catch (Exception failure) {
            paymentLaunchGate.commit(DumbModeLaunchGate.State.ERROR, () -> {
                state = "ERROR"; error = "storage_unavailable"; storageUnavailableBlock = true; blocked = next;
            });
            publish(); throw failure;
        }
        paymentLaunchGate.commit(DumbModeLaunchGate.State.ACTIVE, () -> {
            sessionId = nextSession; active = true; revision++; blocked = next; saved = new HashSet<>(next); hasSavedSelection = true;
            seen = nextSeen; state = "ACTIVE"; error = null; storageUnavailableBlock = false;
        });
        if (scheduleState.scheduledSession) {
            scheduleState = scheduleState.withSessionState(false, scheduleState.skippedWindowKey, scheduleState.completedSessions);
            scheduleState.save(context);
        }
        invalidateChallenge(); publish(); call.resolve(snapshot());
    }); }

    public void setSchedule(PluginCall call, Object owner) { run(call, () -> {
        requirePaid(owner, "setDumbModeSchedule"); requireOwner(owner); ready();
        boolean nextEnabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        String nextPreset = call.getString("preset", nextEnabled ? DumbModeSchedule.PRESET_CUSTOM : DumbModeSchedule.PRESET_OFF);
        int nextStart = call.getInt("startMinutes", DumbModeSchedule.WORK_START);
        int nextEnd = call.getInt("endMinutes", DumbModeSchedule.WORK_END);
        JSONArray selectedIds = call.getData().optJSONArray("selectedIds");
        if (selectedIds != null && !active) {
            Map<String,Integer> current = categories(scan());
            Set<String> chosen = stringSet(selectedIds); chosen.remove("snake");
            if (current.keySet().containsAll(chosen)) {
                chosen = DumbModePolicy.reconcile(chosen, current.keySet(), current);
                chosen.removeAll(essential);
                if (!chosen.isEmpty()) {
                    if (hasSavedSelection) chosen = DumbModePolicy.preserveMissingSelection(chosen, saved, current.keySet());
                    chosen.removeAll(essential);
                    Set<String> nextSeen = DumbModePolicy.rememberSeen(seen, current.keySet());
                    store.write(modeJson(false, revision + 1, Collections.emptySet(), nextSeen, chosen, true, null));
                    revision++; saved = new HashSet<>(chosen); seen = nextSeen; hasSavedSelection = true;
                }
            }
        }
        boolean wasScheduledSession = scheduleState.scheduledSession;
        scheduleState = scheduleState.withConfig(nextEnabled, nextPreset, nextStart, nextEnd);
        if (!scheduleState.enabled && wasScheduledSession && active) {
            // Turning off the schedule ends a schedule-owned session cleanly without affecting manual locks.
            store.write(modeJson(false, revision + 1, Collections.emptySet(), seen, saved, hasSavedSelection, null));
            paymentLaunchGate.commit(DumbModeLaunchGate.State.OFF, () -> {
                active = false; revision++; blocked = new HashSet<>(); sessionId = null;
                state = "OFF"; error = null; storageUnavailableBlock = false;
            });
            scheduleState = scheduleState.withSessionState(false, "", scheduleState.completedSessions);
            invalidateChallenge();
        }
        scheduleState.save(context);
        evaluateSchedule();
        publish();
        call.resolve(snapshot());
    }); }

    private void evaluateScheduleAndPublish() {
        if (evaluateSchedule()) publish();
    }

    private boolean evaluateSchedule() {
        main.removeCallbacks(scheduleBoundaryRunnable);
        if ("LOADING".equals(state) || "ERROR".equals(state) || storageUnavailableBlock) return false;
        DumbModeSchedule s = scheduleState;
        if (!s.enabled) {
            if (s.scheduledSession) {
                scheduleState = s.withSessionState(false, s.skippedWindowKey, s.completedSessions);
                scheduleState.save(context);
                return true;
            }
            return false;
        }
        Calendar now = Calendar.getInstance();
        long delay = s.nextBoundaryDelayMs(now);
        if (delay > 0) main.postDelayed(scheduleBoundaryRunnable, delay);
        boolean inWindow = s.isInWindowNow(now);
        String winKey = s.windowKey(now);
        try {
            if (inWindow && !active) {
                if (winKey.equals(s.skippedWindowKey) || !hasSavedSelection || !enforcementAvailable()) return false;
                Map<String,Integer> current = categories(scan());
                Set<String> next = DumbModePolicy.reconcileGames(saved, current); next.removeAll(essential);
                Set<String> installed = new HashSet<>(next); installed.retainAll(current.keySet());
                if (installed.isEmpty()) return false;
                Set<String> nextSeen = DumbModePolicy.rememberClassifiedSeen(seen, current);
                String nextSession = UUID.randomUUID().toString();
                JSONObject mode = modeJson(true, revision + 1, next, nextSeen, next, true, nextSession);
                paymentLaunchGate.reserveActivation();
                store.write(mode);
                paymentLaunchGate.commit(DumbModeLaunchGate.State.ACTIVE, () -> {
                    sessionId = nextSession; active = true; revision++; blocked = next; saved = new HashSet<>(next);
                    hasSavedSelection = true; seen = nextSeen; state = "ACTIVE"; error = null; storageUnavailableBlock = false;
                });
                scheduleState = s.withSessionState(true, s.skippedWindowKey, s.completedSessions);
                scheduleState.save(context);
                invalidateChallenge();
                return true;
            } else if (!inWindow && active && s.scheduledSession) {
                store.write(modeJson(false, revision + 1, Collections.emptySet(), seen, saved, hasSavedSelection, null));
                store.cleanLegacy();
                paymentLaunchGate.commit(DumbModeLaunchGate.State.OFF, () -> {
                    active = false; revision++; blocked = new HashSet<>(); sessionId = null;
                    state = "OFF"; error = null; storageUnavailableBlock = false;
                });
                scheduleState = s.withSessionState(false, "", s.completedSessions + 1);
                scheduleState.save(context);
                invalidateChallenge();
                return true;
            }
        } catch (Exception ignored) {
            // Keep existing durable state on transient schedule error; next boundary or resume retries.
        }
        return false;
    }
    public void cancel(PluginCall call, Object owner) { run(call, () -> {
        synchronized (this) { requireOwner(owner); if (setupOwner == owner && Objects.equals(setupId, call.getString("setupId"))) clearSetup(); }
        call.resolve(snapshot());
    }); }
    private String exitSession() { return active && sessionId != null ? sessionId : recoverySession; }
    public void beginUnlockChallenge(PluginCall call, Object owner) { run(call, () -> {
        exitReady(); checkRevision(call);
        synchronized (this) {
            requireOwner(owner); invalidateChallenge(); challenge = challenges.begin(owner, exitSession(), revision);
            JSObject result = new JSObject(); result.put("challengeId", challenge.id); result.put("reference", challenge.reference);
            JSONArray indices = new JSONArray(); for (int index : challenge.blankIndices()) indices.put(index);
            result.put("blankIndices", indices); result.put("snapshot", snapshot()); call.resolve(result);
        }
    }); }
    private synchronized DumbModeUnlockChallenge.Attempt requireChallenge(PluginCall call, Object owner) throws ModeFailure {
        requireOwner(owner);
        if (challenge == null || !challenge.valid(owner, exitSession(), revision, call.getString("challengeId"))) throw new ModeFailure("challenge_expired");
        return challenge;
    }
    public void verifyUnlockChallenge(PluginCall call, Object owner) { run(call, () -> {
        exitReady(); checkRevision(call);
        synchronized (this) {
            DumbModeUnlockChallenge.Attempt attempt = requireChallenge(call, owner);
            if (!attempt.verify(owner, exitSession(), revision, call.getString("challengeId"), call.getString("digits"))) throw new ModeFailure("incorrect_digits");
            JSObject result = new JSObject(); result.put("validated", true); call.resolve(result);
        }
    }); }
    public void cancelUnlockChallenge(PluginCall call, Object owner) { run(call, () -> {
        synchronized (this) {
            requireOwner(owner);
            if (challenge != null && challenge.ownedBy(owner) && challenge.id.equals(call.getString("challengeId"))) invalidateChallenge();
        }
        call.resolve();
    }); }
    public void unlock(PluginCall call, Object owner) { run(call, () -> {
        exitReady(); checkRevision(call);
        synchronized (this) {
            if (!requireChallenge(call, owner).consume(owner, exitSession(), revision, call.getString("challengeId"))) throw new ModeFailure("challenge_not_verified");
        }
        // A failed durable write retains the restrictions and consumes this authority. Reentry is a new attempt.
        store.write(modeJson(false, revision + 1, Collections.emptySet(), seen, saved, hasSavedSelection, null));
        store.cleanLegacy();
        paymentLaunchGate.commit(DumbModeLaunchGate.State.OFF, () -> {
            active = false; revision++; blocked = new HashSet<>(); sessionId = null;
            state = "OFF"; error = null; storageUnavailableBlock = false;
        });
        Calendar now = Calendar.getInstance();
        String skipKey = scheduleState.enabled && scheduleState.isInWindowNow(now)
                ? scheduleState.windowKey(now) : scheduleState.skippedWindowKey;
        scheduleState = scheduleState.withSessionState(false, skipKey, scheduleState.completedSessions + 1);
        scheduleState.save(context);
        invalidateChallenge(); publish(); call.resolve(snapshot());
    }); }
    private synchronized void invalidateChallenge() { if (challenge != null) challenge.cancel(); challenge = null; }
    private synchronized void requireSetup(String id, Object owner) throws ModeFailure {
        requireOwner(owner);
        if (setupId == null || !setupId.equals(id) || setupOwner != owner) throw new ModeFailure("setup_expired");
    }
    private synchronized void clearSetup() { setupId = null; pendingSelected = null; pendingSeen = null; setupOwner = null; }
    private static JSONObject modeJson(boolean enabled, long rev, Set<String> ids, Set<String> known, Set<String> saved, boolean confirmed, String session) throws Exception {
        JSONObject json = new JSONObject(); json.put("version", 3); json.put("active", enabled); json.put("revision", rev);
        json.put("blocked", new JSONArray(ids)); json.put("seen", new JSONArray(known));
        json.put("savedIds", new JSONArray(saved)); json.put("hasSavedSelection", confirmed);
        if (session != null) json.put("sessionId", session); return json;
    }
    private static Set<String> stringSet(JSONArray array) throws JSONException {
        if (array.length() > 4096) throw new JSONException("too_many_apps");
        Set<String> result = new HashSet<>();
        for (int i = 0; i < array.length(); i++) {
            String value = array.getString(i); if (value.isEmpty() || value.length() > 300) throw new JSONException("invalid_id"); result.add(value);
        }
        return result;
    }
    private void publish() { publish(true); }
    private void publish(boolean notify) {
        boolean available = enforcementAvailable();
        String displayState = state;
        if (!"ERROR".equals(state) && !"LOADING".equals(state)) displayState = active ? (available && error == null ? "ACTIVE" : "DEGRADED") : "OFF";
        Set<String> effective = new HashSet<>(blocked); effective.removeAll(essential); effective.remove("snake");
        Set<String> previousEnforced = enforced;
        enforced = active || storageUnavailableBlock ? Collections.unmodifiableSet(effective) : Collections.emptySet();
        if (refreshDomains || !previousEnforced.equals(enforced)) {
            enforcedHosts = appLinkHosts(enforced); refreshDomains = false;
        }
        Set<String> savedEffective = new HashSet<>(saved); savedEffective.removeAll(essential); savedEffective.remove("snake");
        JSObject result = new JSObject(); result.put("state", displayState); result.put("active", active); result.put("revision", revision);
        result.put("inventoryRevision", inventoryRevision);
        result.put("blockedIds", new JSONArray(effective)); result.put("mandatoryIds", new JSONArray(mandatory));
        result.put("savedIds", new JSONArray(savedEffective)); result.put("hasSavedSelection", hasSavedSelection);
        result.put("enforcementAvailable", available); result.put("accessibilityAvailable", NokiaAccessibilityService.isAvailable());
        result.put("defaultLauncherAvailable", defaultLauncherAvailable()); result.put("storageUnavailableBlock", storageUnavailableBlock);
        if (error != null) result.put("error", error); else if (active && !available) result.put("error", "enforcement_unavailable");
        if (com.nokialauncher.BuildConfig.DEBUG) result.put("blockingDiagnostics", DumbModeEnforcer.diagnostics());
        result.put("notificationBlockingAvailable", com.nokialauncher.NokiaNotificationListener.hasAccess(context));
        result.put("completedSessions", scheduleState.completedSessions);
        result.put("schedule", scheduleState.toJson());
        published = result;
        if (!previousEnforced.equals(enforced)) for (Runnable listener : enforcementListeners)
            main.post(() -> { if (enforcementListeners.contains(listener)) listener.run(); });
        if (notify) for (Listener listener : listeners) main.post(() -> { if (listeners.contains(listener)) listener.changed(result); });
    }
    private Set<String> appLinkHosts(Set<String> packages) {
        Set<String> hosts = DumbModeWebPolicy.domainsFor(packages);
        // Only Android-verified or explicitly selected hosts. Never infer a domain from an app's label.
        if (Build.VERSION.SDK_INT >= 31 && !packages.isEmpty()) {
            android.content.pm.verify.domain.DomainVerificationManager manager = context.getSystemService(android.content.pm.verify.domain.DomainVerificationManager.class);
            if (manager != null) for (String pkg : packages) try {
                android.content.pm.verify.domain.DomainVerificationUserState links = manager.getDomainVerificationUserState(pkg);
                if (links != null) for (Map.Entry<String,Integer> link : links.getHostToStateMap().entrySet()) {
                    if (link.getValue() != android.content.pm.verify.domain.DomainVerificationUserState.DOMAIN_STATE_VERIFIED
                            && link.getValue() != android.content.pm.verify.domain.DomainVerificationUserState.DOMAIN_STATE_SELECTED) continue;
                    String host = DumbModeWebPolicy.normalizeDomain(link.getKey()); if (host != null) hosts.add(host);
                }
            } catch (PackageManager.NameNotFoundException | RuntimeException unavailable) { /* Keep the local known-host rules. */ }
        }
        return Collections.unmodifiableSet(hosts);
    }
    private void refreshApps() throws Exception {
        supplementalCategories.clear();
        refreshDomains = true;
        Map<String,Integer> current = categories(scan());
        Set<String> nextMandatory = new HashSet<>();
        for (Map.Entry<String,Integer> app : current.entrySet()) if (app.getValue() == 0 && !"snake".equals(app.getKey())) nextMandatory.add(app.getKey());
        mandatory = nextMandatory;
        if (active) {
            Set<String> next = DumbModePolicy.reconcileGames(blocked, current); next.removeAll(essential);
            // A passive sighting without usable classification is not a user opt-out.
            // Keep it eligible if the installer supplies distraction metadata later.
            Set<String> nextSeen = DumbModePolicy.rememberClassifiedSeen(seen, current);
            Set<String> nextSaved = DumbModePolicy.reconcileGames(saved, current); nextSaved.removeAll(essential);
            if (!next.equals(blocked) || !nextSeen.equals(seen) || !nextSaved.equals(saved)) {
                store.write(modeJson(true, revision + 1, next, nextSeen, nextSaved, hasSavedSelection, sessionId));
                blocked = next; seen = nextSeen; saved = nextSaved; revision++; invalidateChallenge();
            }
        }
        error = null; publish();
    }
    private static Map<String,Integer> categories(List<App> apps) {
        Map<String,Integer> values = new HashMap<>(); for (App app : apps) values.put(app.id, app.category); return values;
    }
    private List<App> scan() {
        PackageManager pm = context.getPackageManager(); essential = essentialPackages(pm);
        Map<String,App> apps = new TreeMap<>();
        for (ResolveInfo info : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
            if (info.activityInfo == null || essential.contains(info.activityInfo.packageName)) continue;
            String id = info.activityInfo.packageName;
            apps.put(id, new App(id, String.valueOf(info.loadLabel(pm)), inventoryCategory(pm, info.activityInfo.applicationInfo)));
        }
        apps.put("snake", new App("snake", "Snake", 0));
        Map<String, String> signature = new HashMap<>();
        for (App app : apps.values()) signature.put(app.id, app.name + '\u0000' + app.category);
        if (!signature.equals(inventorySignature)) { inventorySignature = signature; inventoryRevision++; }
        return new ArrayList<>(apps.values());
    }

    private int inventoryCategory(PackageManager pm, ApplicationInfo app) {
        int declared = category(app);
        if (declared >= 0) return declared;
        Integer cached = supplementalCategories.get(app.packageName);
        if (cached != null) return cached;
        try {
            PackageInfo info = pm.getPackageInfo(app.packageName,
                    PackageManager.GET_META_DATA | PackageManager.GET_ACTIVITIES | PackageManager.GET_PROVIDERS);
            ApplicationInfo fresh = info.applicationInfo;
            if (fresh == null) return -1;
            int resolved = category(fresh);
            if (resolved < 0) {
                boolean cocosActivity = false;
                if (info.activities != null) for (ActivityInfo activity : info.activities) {
                    if ("com.cocos2dx.cpp.AppActivity".equals(activity.name)
                            || "org.cocos2dx.cpp.AppActivity".equals(activity.name)) {
                        cocosActivity = true;
                        break;
                    }
                }
                boolean gameTrackingProvider = false;
                if (info.providers != null) for (ProviderInfo provider : info.providers) {
                    if ("com.oplus.track.GamesTrackProvider".equals(provider.name)) {
                        gameTrackingProvider = true;
                        break;
                    }
                }
                String library = fresh.metaData == null ? null : fresh.metaData.getString("android.app.lib_name");
                if (DumbModePolicy.hasCorroboratedGameEvidence(library, cocosActivity, gameTrackingProvider)) {
                    resolved = ApplicationInfo.CATEGORY_GAME;
                }
            }
            supplementalCategories.put(app.packageName, resolved);
            return resolved;
        } catch (PackageManager.NameNotFoundException | RuntimeException unavailable) {
            return -1;
        }
    }
    private boolean enforcementAvailable() {
        return NokiaAccessibilityService.isAvailable() && defaultLauncherAvailable();
    }
    private boolean defaultLauncherAvailable() {
        ResolveInfo home = context.getPackageManager().resolveActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY);
        return home != null && home.activityInfo != null && context.getPackageName().equals(home.activityInfo.packageName);
    }
    private Set<String> essentialPackages(PackageManager pm) {
        Set<String> ids = new HashSet<>(); ids.add(context.getPackageName()); ids.add("android");
        addResolved(ids, pm, new Intent(Settings.ACTION_SETTINGS));
        addResolved(ids, pm, new Intent(Intent.ACTION_DIAL, android.net.Uri.parse("tel:")));
        addResolved(ids, pm, new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME));
        String sms = Telephony.Sms.getDefaultSmsPackage(context); if (sms != null) ids.add(sms);
        TelecomManager telecom = (TelecomManager) context.getSystemService(Context.TELECOM_SERVICE);
        if (telecom != null && telecom.getDefaultDialerPackage() != null) ids.add(telecom.getDefaultDialerPackage());
        InputMethodManager ime = (InputMethodManager) context.getSystemService(Context.INPUT_METHOD_SERVICE);
        if (ime != null) for (android.view.inputmethod.InputMethodInfo info : ime.getEnabledInputMethodList()) ids.add(info.getPackageName());
        addResolved(ids, pm, new Intent("android.intent.action.MANAGE_PERMISSIONS"));
        return ids;
    }
    private static void addResolved(Set<String> ids, PackageManager pm, Intent intent) {
        ResolveInfo info = pm.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY);
        if (info != null && info.activityInfo != null) ids.add(info.activityInfo.packageName);
    }
    private static final class App {
        final String id, name; final int category;
        App(String id, String name, int category) { this.id=id; this.name=name; this.category=category; }
        JSObject json(boolean selected, boolean newlySuggested) {
            JSObject value = new JSObject(); value.put("id", id); value.put("packageName", "snake".equals(id) ? "" : id);
            value.put("name", name); value.put("androidCategory", category); value.put("categoryGroup", DumbModePolicy.group(category));
            boolean game = category == 0 && !"snake".equals(id);
            value.put("mandatory", game); value.put("selected", !"snake".equals(id) && (selected || game));
            value.put("newlySuggested", !"snake".equals(id) && newlySuggested); return value;
        }
    }
}
