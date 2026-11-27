package com.nokialauncher.browser;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.text.Editable;
import android.view.Gravity;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.view.inputmethod.InputConnection;
import android.content.Context;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.RenderProcessGoneDetail;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.util.ArrayList;
import java.util.List;

/** Owns the isolated native WebView surface used by the launcher browser. */
public final class BuiltInBrowserController {
    private com.nokialauncher.themes.NativeMiniscreenTheme miniscreenTheme =
            com.nokialauncher.themes.NativeMiniscreenTheme.DEFAULT;
    private Integer pageChromeColor;

    public void setMiniscreenTheme(com.nokialauncher.themes.NativeMiniscreenTheme theme) {
        if (miniscreenTheme == theme) return;
        miniscreenTheme = theme;
        if (chromeBar != null) renderChromePalette();
    }
    private static final String START_URL = "https://www.google.com";
    private static final int MAX_TABS = 4;
    private static final int OLIVE = Color.rgb(157, 168, 77);
    private static final int INK = Color.rgb(17, 24, 3);
    private static final int PAGE = Color.rgb(248, 248, 242);
    private static final int CHROME = Color.rgb(240, 241, 235);
    private static final int CHROME_LINE = Color.rgb(192, 196, 184);
    private static final String DISABLE_SYSTEM_IME_SCRIPT =
        "(function(){"
            + "const selector='input,textarea,[contenteditable=\"true\"]';"
            + "const mark=root=>{if(root.matches&&root.matches(selector))root.setAttribute('inputmode','none');"
            + "if(root.querySelectorAll)root.querySelectorAll(selector).forEach(el=>el.setAttribute('inputmode','none'));};"
            + "mark(document);"
            + "if(!window.__nokiaImeObserver){window.__nokiaImeObserver=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===1)mark(node);})));"
            + "window.__nokiaImeObserver.observe(document.documentElement,{childList:true,subtree:true});}"
            + "})();";

    public interface BrowserStateListener {
        void onState(String event, String url, String title, int progress);
    }

    private static final class LauncherBrowserWebView extends WebView {
        LauncherBrowserWebView(Context context) {
            super(context);
        }

        @Override
        public boolean onCheckIsTextEditor() {
            return false;
        }

        @Override
        public InputConnection onCreateInputConnection(EditorInfo outAttrs) {
            return null;
        }

        InputConnection createLauncherInputConnection(EditorInfo outAttrs) {
            return super.onCreateInputConnection(outAttrs);
        }
    }

    private final java.util.function.BooleanSupplier paidAccess;
    private final AppCompatActivity activity;
    private final com.nokialauncher.dumbmode.DumbModeController dumbMode;
    private final Runnable restrictionChanged = this::refreshBlockedTabs;
    private boolean blockExitPending;
    private final android.os.Handler retirementHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private final List<WebView> retiredTabs = new ArrayList<>();
    private final List<WebView> readyRetiredTabs = new ArrayList<>();
    private final java.util.Set<WebView> retiredDeadRenderers = new java.util.HashSet<>();
    private boolean retirementScheduled, retirementFrameQueued;
    private final Runnable retireRemovedTabs = () -> {
        retirementScheduled = false;
        List<WebView> removed = new ArrayList<>(readyRetiredTabs);
        readyRetiredTabs.clear();
        retiredTabs.removeAll(removed);
        destroyRetiredTabs(removed);
        // A tab removed after the frame callback belongs to a later Home dispatch.
        // Give that new batch its own frame rather than destroying it too early.
        scheduleRetirement();
    };
    private final android.view.Choreographer.FrameCallback retirementFrame = this::afterRetirementFrame;

    private void afterRetirementFrame(long frameTimeNanos) {
        retirementFrameQueued = false;
        if (activity.isFinishing() || activity.isDestroyed()) {
            drainRetiredTabs();
            return;
        }
        readyRetiredTabs.addAll(retiredTabs);
        // The callback runs before traversal; a message runs after this frame's
        // traversal instead of letting Chromium destruction block its first paint.
        retirementHandler.post(retireRemovedTabs);
    }

    private void destroyRetiredTabs(List<WebView> removed) {
        for (WebView tab : removed) {
            // A gone renderer may only be destroyed, not navigated or queried.
            if (retiredDeadRenderers.remove(tab)) tab.destroy();
            else destroyWebView(tab);
        }
    }

    private void scheduleRetirement() {
        if (retiredTabs.isEmpty() || retirementScheduled) return;
        retirementScheduled = true;
        retirementFrameQueued = true;
        android.view.Choreographer.getInstance().postFrameCallback(retirementFrame);
    }

    private void drainRetiredTabs() {
        retirementHandler.removeCallbacks(retireRemovedTabs);
        if (retirementFrameQueued) android.view.Choreographer.getInstance().removeFrameCallback(retirementFrame);
        retirementFrameQueued = false;
        retirementScheduled = false;
        readyRetiredTabs.clear();
        List<WebView> removed = new ArrayList<>(retiredTabs);
        retiredTabs.clear();
        destroyRetiredTabs(removed);
    }

    /** Detach before routing Home so a blocked page cannot remain over the launcher.
     * Network interception may call this off-thread; all WebView/lifecycle work stays on Main.
     */
    private void returnHomeAfterBlock(WebView target) {
        returnHomeAfterBlock(target, false);
    }

    private void returnHomeAfterBlock(WebView target, boolean forceHome) {
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) return;
            if (target != null && !tabs.contains(target)) return;
            boolean exit = target == null || forceHome || (active && target == webView);
            // Close membership and detach first. Callbacks from this view can no
            // longer find a live tab or restore it while Home is being dispatched.
            if (target != null) {
                tabs.remove(target);
                if (target.getParent() instanceof ViewGroup) ((ViewGroup) target.getParent()).removeView(target);
                if (webView == target) webView = null;
                activeTabIndex = tabs.indexOf(webView);
                retiredTabs.add(target);
                updateTabCount();
            }
            if (exit && !blockExitPending) {
                blockExitPending = true;
                dismissForHome();
                dumbMode.returnHomeAfterBlock();
            }
            // Wait for a frame after the queued Home dispatch, then destroy off
            // that frame's traversal. No recurring timer or idle polling.
            scheduleRetirement();
        });
    }

    private void refreshBlockedTabs() {
        for (WebView tab : new ArrayList<>(tabs)) {
            if (!dumbMode.isWebUrlBlocked(tab.getUrl())) continue;
            returnHomeAfterBlock(tab);
        }
    }

    private boolean navigateHistory(int delta) {
        if (webView == null) return false;
        android.webkit.WebBackForwardList history = webView.copyBackForwardList();
        int index = history.getCurrentIndex() + delta;
        if (index < 0 || index >= history.getSize()) return false;
        if (dumbMode.isWebUrlBlocked(history.getItemAtIndex(index).getUrl())) {
            returnHomeAfterBlock(webView);
            return false;
        }
        webView.goBackOrForward(delta);
        return true;
    }

    private boolean reloadCurrentPage() {
        if (webView == null) return false;
        if (dumbMode.isWebUrlBlocked(webView.getUrl())) {
            returnHomeAfterBlock(webView);
            return false;
        }
        webView.reload();
        return true;
    }
    private final BrowserStateListener stateListener;
    private FrameLayout browserContainer;
    private LinearLayout browserSurface;
    private FrameLayout webHost;
    private LinearLayout chromeBar;
    private WebView webView;
    private final List<WebView> tabs = new ArrayList<>();
    private int activeTabIndex = -1;
    private EditText addressField;
    private TextView tabCountButton;
    private TextView chromeDivider;
    private ProgressBar progressBar;
    private boolean addressPreviewActive;
    private boolean active;
    private int surfaceX;
    private int surfaceY;
    private int surfaceWidth;
    private int surfaceHeight;

    public BuiltInBrowserController(AppCompatActivity activity, BrowserStateListener stateListener, java.util.function.BooleanSupplier paidAccess) {
        this.paidAccess = java.util.Objects.requireNonNull(paidAccess);
        this.activity = activity;
        this.dumbMode = com.nokialauncher.dumbmode.DumbModeController.get(activity);
        this.dumbMode.addEnforcementListener(restrictionChanged);
        this.stateListener = stateListener;
    }

    private boolean requirePaid(PluginCall call) {
        if (paidAccess.getAsBoolean()) return true;
        call.reject("billing_access_required"); return false;
    }

    public void startBrowser(PluginCall call) {
        String requestedUrl = normalizeHttpUrl(call.getString("url", START_URL));
        if (requestedUrl == null) {
            call.reject("Only http and https URLs are supported");
            return;
        }
        activity.runOnUiThread(() -> {
            if (!requirePaid(call)) return;
            if (!activity.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                call.reject("browser_host_inactive");
                return;
            }
            updateBounds(call);
            blockExitPending = false;
            if (dumbMode.isWebUrlBlocked(requestedUrl)
                    || (webView != null && dumbMode.isWebUrlBlocked(webView.getUrl()))) {
                WebView blocked = webView != null && dumbMode.isWebUrlBlocked(webView.getUrl()) ? webView : null;
                returnHomeAfterBlock(blocked, true);
                call.reject("dumb_mode_blocked"); return;
            }
            active = true;
            ensureBrowserView();
            attachToRoot();
            boolean createdTab = webView == null;
            if (createdTab) createTab(requestedUrl, true);
            if (blockExitPending) { call.reject("dumb_mode_blocked"); return; }
            for (WebView tab : tabs) tab.onResume();
            if (!createdTab && (webView.getUrl() == null || "about:blank".equals(webView.getUrl()))) {
                webView.loadUrl(requestedUrl);
            }
            JSObject result = new JSObject();
            result.put("started", true);
            result.put("native", true);
            result.put("url", requestedUrl);
            call.resolve(result);
            emitState("started");
        });
    }

    public void navigate(PluginCall call) {
        String requestedUrl = normalizeHttpUrl(call.getString("url"));
        if (requestedUrl == null) {
            call.reject("Only http and https URLs are supported");
            return;
        }
        activity.runOnUiThread(() -> {
            if (!requirePaid(call)) return;
            if (webView == null) {
                call.reject("browser_not_started");
                return;
            }
            if (dumbMode.isWebUrlBlocked(requestedUrl)) { returnHomeAfterBlock(webView); call.reject("dumb_mode_blocked"); return; }
            webView.loadUrl(requestedUrl);
            JSObject result = new JSObject();
            result.put("url", requestedUrl);
            call.resolve(result);
        });
    }

    public void control(PluginCall call) {
        String command = call.getString("command", "");
        activity.runOnUiThread(() -> {
            if (!requirePaid(call)) return;
            if (webView == null) {
                call.reject("browser_not_started");
                return;
            }
            boolean handled = true;
            switch (command) {
                case "back":
                    handled = navigateHistory(-1);
                    break;
                case "forward":
                    handled = navigateHistory(1);
                    break;
                case "reload":
                    handled = reloadCurrentPage();
                    break;
                case "scroll-up":
                    webView.pageUp(false);
                    break;
                case "scroll-down":
                    webView.pageDown(false);
                    break;
                case "focus-address":
                    focusAddressField();
                    break;
                case "input-preview":
                    handled = replaceInputPreview(call.getString("text", ""));
                    break;
                case "input-commit":
                    addressPreviewActive = false;
                    break;
                case "input-cancel-preview":
                    handled = cancelInputPreview();
                    break;
                case "input-text":
                    commitInputText(call.getString("text", ""));
                    break;
                case "backspace":
                    handled = deleteInputText();
                    break;
                case "submit":
                    submitFocusedInput();
                    break;
                case "tabs":
                    showTabsMenu(tabCountButton);
                    break;
                case "tab-next":
                    handled = switchRelativeTab(1);
                    break;
                case "tab-previous":
                    handled = switchRelativeTab(-1);
                    break;
                case "open-external":
                    openExternally();
                    break;
                default:
                    handled = false;
            }
            JSObject result = new JSObject();
            result.put("handled", handled);
            result.put("command", command);
            call.resolve(result);
        });
    }

    public void updateSurfaceBounds(PluginCall call) {
        updateBounds(call);
        activity.runOnUiThread(() -> {
            if (!requirePaid(call)) return;
            if (browserContainer != null) applyBounds();
            JSObject result = new JSObject();
            result.put("updated", browserContainer != null);
            call.resolve(result);
        });
    }

    public void stopBrowser(PluginCall call) {
        activity.runOnUiThread(() -> {
            stop();
            JSObject result = new JSObject();
            result.put("stopped", true);
            call.resolve(result);
        });
    }

    public void pauseForBackground() {
        activity.runOnUiThread(() -> {
            if (!active || webView == null) return;
            for (WebView tab : tabs) tab.onPause();
            detachFromRoot();
        });
    }

    public void resumeFromBackground() {
        activity.runOnUiThread(() -> {
            if (!active || browserContainer == null || webView == null) return;
            if (!paidAccess.getAsBoolean()) { stop(); return; }
            if (dumbMode.isWebUrlBlocked(webView.getUrl())) { returnHomeAfterBlock(webView); return; }
            attachToRoot();
            for (WebView tab : tabs) tab.onResume();
        });
    }

    /** HOME is a route exit, not a temporary background/resume. Detach before
     * the renderer processes its Home event; normal feature cleanup owns destroy.
     * Do not destroy Chromium on this critical input path or create another host.
     */
    public void dismissForHome() {
        activity.runOnUiThread(() -> {
            active = false;
            detachFromRoot();
            for (WebView tab : tabs) tab.onPause();
        });
    }

    public void stop() {
        active = false;
        blockExitPending = false;
        hideKeyboard();
        detachFromRoot();
        List<WebView> remaining = new ArrayList<>(tabs);
        tabs.clear();
        activeTabIndex = -1;
        webView = null;
        for (WebView tab : remaining) {
            // Invalidate membership/current identity before detach callbacks, then
            // retire allowed tabs too: route exit must not gate Home on Chromium.
            if (!retiredTabs.contains(tab)) retiredTabs.add(tab);
            if (tab.getParent() instanceof ViewGroup) ((ViewGroup) tab.getParent()).removeView(tab);
        }
        // Route cleanup must not destroy any tab before its Home frame. Actual
        // Activity/plugin destruction drains immediately in destroy().
        scheduleRetirement();
        webHost = null;
        addressField = null;
        tabCountButton = null;
        chromeBar = null;
        chromeDivider = null;
        progressBar = null;
        browserSurface = null;
        browserContainer = null;
    }

    public void destroy() {
        dumbMode.removeEnforcementListener(restrictionChanged);
        activity.runOnUiThread(() -> { stop(); drainRetiredTabs(); });
    }

    private void ensureBrowserView() {
        if (browserContainer != null) return;

        pageChromeColor = null;
        browserContainer = new FrameLayout(activity);
        browserContainer.setBackgroundColor(Color.rgb(8, 10, 9));

        LinearLayout column = new LinearLayout(activity);
        browserSurface = column;
        column.setOrientation(LinearLayout.VERTICAL);
        column.setBackground(roundedDrawable(CHROME, dp(9), 0, Color.TRANSPARENT));
        column.setClipToOutline(true);
        browserContainer.addView(column, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        column.addView(createTopBar(), new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dpInt(56)
        ));

        progressBar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgressTintList(android.content.res.ColorStateList.valueOf(OLIVE));
        progressBar.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(CHROME));
        column.addView(progressBar, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dpInt(2)
        ));

        webHost = new FrameLayout(activity);
        webHost.setBackgroundColor(PAGE);
        column.addView(webHost, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));
        if (miniscreenTheme.enabled) renderChromePalette();
    }

    private View createTopBar() {
        LinearLayout bar = new LinearLayout(activity);
        chromeBar = bar;
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dpInt(5), dpInt(4), dpInt(5), dpInt(4));
        bar.setBackgroundColor(CHROME);

        TextView back = controlButton("‹", "Back");
        back.setTextSize(24);
        back.setOnClickListener(view -> {
            if (!paidAccess.getAsBoolean()) { stop(); return; }
            navigateHistory(-1);
        });
        bar.addView(back, new LinearLayout.LayoutParams(dpInt(48), ViewGroup.LayoutParams.MATCH_PARENT));

        addressField = new EditText(activity);
        addressField.setSingleLine(true);
        addressField.setTextSize(15);
        addressField.setTypeface(android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.NORMAL));
        addressField.setTextColor(INK);
        addressField.setHintTextColor(Color.rgb(104, 108, 99));
        addressField.setHint("Search or enter address");
        addressField.setPadding(dpInt(12), 0, dpInt(8), 0);
        addressField.setSelectAllOnFocus(true);
        addressField.setShowSoftInputOnFocus(false);
        addressField.setImeOptions(EditorInfo.IME_ACTION_GO);
        addressField.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        addressField.setBackgroundColor(Color.TRANSPARENT);
        addressField.setOnEditorActionListener((view, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO || (event != null && event.getKeyCode() == android.view.KeyEvent.KEYCODE_ENTER)) {
                navigateFromAddress();
                return true;
            }
            return false;
        });
        LinearLayout addressAndTabs = new LinearLayout(activity);
        addressAndTabs.setGravity(Gravity.CENTER_VERTICAL);
        addressAndTabs.setBackground(roundedDrawable(Color.TRANSPARENT, dp(8), dpInt(1), CHROME_LINE));
        LinearLayout.LayoutParams addressParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f);
        addressAndTabs.addView(addressField, addressParams);

        tabCountButton = controlButton("1", "Tabs");
        tabCountButton.setTextSize(14);
        tabCountButton.setBackgroundColor(Color.TRANSPARENT);
        tabCountButton.setOnClickListener(this::showTabsMenu);
        TextView divider = new TextView(activity);
        chromeDivider = divider;
        divider.setBackgroundColor(CHROME_LINE);
        addressAndTabs.addView(divider, new LinearLayout.LayoutParams(dpInt(1), dpInt(20)));
        addressAndTabs.addView(tabCountButton, new LinearLayout.LayoutParams(dpInt(48), ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout.LayoutParams navigationParams = new LinearLayout.LayoutParams(0, dpInt(48), 1f);
        navigationParams.setMargins(dpInt(2), 0, dpInt(4), 0);
        bar.addView(addressAndTabs, navigationParams);

        TextView menu = controlButton("⋮", "Browser menu");
        menu.setTextSize(22);
        menu.setOnClickListener(this::showBrowserMenu);
        bar.addView(menu, new LinearLayout.LayoutParams(dpInt(48), ViewGroup.LayoutParams.MATCH_PARENT));
        return bar;
    }

    private TextView controlButton(String glyph, String description) {
        TextView button = new TextView(activity);
        button.setText(glyph);
        button.setTextColor(INK);
        button.setTextSize(22);
        button.setMinHeight(dpInt(48));
        button.setTypeface(android.graphics.Typeface.create(android.graphics.Typeface.MONOSPACE, android.graphics.Typeface.NORMAL));
        button.setGravity(Gravity.CENTER);
        button.setContentDescription(description);
        button.setClickable(true);
        button.setFocusable(true);
        button.setBackgroundColor(Color.TRANSPARENT);
        return button;
    }

    private void configureWebView(WebView target) {
        target.setBackgroundColor(PAGE);
        target.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
        target.setVerticalScrollBarEnabled(true);
        target.setHorizontalScrollBarEnabled(false);
        target.setFocusableInTouchMode(true);
        target.setOnTouchListener((view, event) -> {
            addressPreviewActive = false;
            hideKeyboardSoon();
            return false;
        });

        WebSettings settings = target.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) settings.setSafeBrowsingEnabled(true);

        CookieManager.getInstance().setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            CookieManager.getInstance().setAcceptThirdPartyCookies(target, false);
        }

        target.setWebViewClient(new WebViewClient() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (retiredTabs.contains(view)) {
                    retiredDeadRenderers.add(view);
                    return true; // Deferred retirement already owns this view.
                }
                if (!tabs.contains(view)) return true;
                // A renderer can be shared by several tabs. Clean only this callback's
                // view; do not navigate or query another potentially dead renderer here.
                tabs.remove(view);
                if (view.getParent() instanceof ViewGroup) {
                    ((ViewGroup) view.getParent()).removeView(view);
                }
                if (webView == view) webView = null;
                view.destroy();
                activeTabIndex = tabs.indexOf(webView);
                activity.getWindow().getDecorView().post(() -> {
                    if (!active || webHost == null || activity.isDestroyed()) return;
                    if (tabs.isEmpty()) createTab(START_URL, true);
                    else if (webView == null) switchToTab(0);
                    updateTabCount();
                });
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() && dumbMode.isWebUrlBlocked(request.getUrl().toString())) return true;
                return handleRequestedUrl(view, request.getUrl());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleRequestedUrl(view, Uri.parse(url));
            }

            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!dumbMode.isWebUrlBlocked(request.getUrl().toString())) return null;
                if (request.isForMainFrame()) returnHomeAfterBlock(view);
                // An embed/tracker cannot cause a Home redirect from an unrelated site.
                return new android.webkit.WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", java.util.Collections.emptyMap(), new java.io.ByteArrayInputStream(new byte[0]));
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (!tabs.contains(view)) return;
                if (dumbMode.isWebUrlBlocked(url)) { returnHomeAfterBlock(view); return; }
                if (!active || view != webView) return;
                setDisplayedAddress(url);
                emitState("loading");
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!active || view != webView) return;
                installLauncherInputMode(view);
                syncChromeToPage(view);
                setDisplayedAddress(url);
                emitState("ready");
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                if (!active || view != webView || !tabs.contains(view)) return;
                Toast.makeText(activity, "Secure connection failed", Toast.LENGTH_SHORT).show();
                emitState("ssl-error");
            }
        });

        target.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int progress) {
                if (!active || view != webView) return;
                if (progressBar != null) {
                    progressBar.setProgress(progress);
                    progressBar.setVisibility(progress >= 100 ? View.INVISIBLE : View.VISIBLE);
                }
            }
        });
    }

    private void installLauncherInputMode(WebView target) {
        if (target != null) target.evaluateJavascript(DISABLE_SYSTEM_IME_SCRIPT, null);
    }

    private void syncChromeToPage(WebView target) {
        target.evaluateJavascript(
            "(function(){"
                + "const clear=c=>!c||c==='transparent'||c==='rgba(0, 0, 0, 0)';"
                + "let c=getComputedStyle(document.body).backgroundColor;"
                + "if(clear(c))c=getComputedStyle(document.documentElement).backgroundColor;"
                + "const m=(c||'').match(/\\d+/g);"
                + "return m&&m.length>=3?((+m[0]<<16)|(+m[1]<<8)|+m[2]):null;"
                + "})()",
            value -> {
                if (!active || target != webView || !tabs.contains(target)) return;
                if (value == null || "null".equals(value)) return;
                try {
                    int pageColor = Color.rgb(
                        (Integer.parseInt(value) >> 16) & 0xff,
                        (Integer.parseInt(value) >> 8) & 0xff,
                        Integer.parseInt(value) & 0xff
                    );
                    applyChromeColor(pageColor);
                } catch (NumberFormatException ignored) {
                    // Keep the neutral fallback until the page exposes a background.
                }
            }
        );
    }

    private void applyChromeColor(int pageColor) {
        pageChromeColor = pageColor;
        if (!miniscreenTheme.enabled) renderChromePalette();
    }

    private void renderChromePalette() {
        int pageColor = miniscreenTheme.backgroundOr(pageChromeColor == null ? CHROME : pageChromeColor);
        int red = Color.red(pageColor);
        int green = Color.green(pageColor);
        int blue = Color.blue(pageColor);
        boolean light = (red * 299 + green * 587 + blue * 114) >= 150000;
        int foreground = miniscreenTheme.foregroundOr(pageChromeColor == null || light ? INK : Color.WHITE);
        if (chromeBar != null) {
            chromeBar.setBackgroundColor(pageColor);
            applyTextColor(chromeBar, foreground);
        }
        if (browserSurface != null) {
            browserSurface.setBackground(roundedDrawable(pageColor, dp(9), 0, Color.TRANSPARENT));
        }
        boolean defaultChrome = !miniscreenTheme.enabled && pageChromeColor == null;
        int dividerColor = defaultChrome ? CHROME_LINE : (foreground & 0x00ffffff) | 0x50000000;
        if (addressField != null) {
            addressField.setHintTextColor(defaultChrome ? Color.rgb(104, 108, 99) : (foreground & 0x00ffffff) | 0x96000000);
            if (addressField.getParent() instanceof View) {
                ((View) addressField.getParent()).setBackground(roundedDrawable(Color.TRANSPARENT, dp(8), dpInt(1),
                        miniscreenTheme.enabled ? dividerColor : CHROME_LINE));
            }
        }
        if (chromeDivider != null) chromeDivider.setBackgroundColor(dividerColor);
        if (progressBar != null) {
            progressBar.setProgressTintList(android.content.res.ColorStateList.valueOf(miniscreenTheme.foregroundOr(OLIVE)));
            progressBar.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(pageColor));
        }
    }

    private void applyTextColor(View view, int color) {
        if (view instanceof TextView) ((TextView) view).setTextColor(color);
        if (!(view instanceof ViewGroup)) return;
        ViewGroup group = (ViewGroup) view;
        for (int index = 0; index < group.getChildCount(); index++) applyTextColor(group.getChildAt(index), color);
    }

    private void createTab(String url, boolean select) {
        if (!paidAccess.getAsBoolean()) return;
        if (dumbMode.isWebUrlBlocked(url)) { returnHomeAfterBlock(null); return; }
        if (tabs.size() >= MAX_TABS || webHost == null) {
            Toast.makeText(activity, "Four calm tabs are enough", Toast.LENGTH_SHORT).show();
            return;
        }
        WebView tab = new LauncherBrowserWebView(activity);
        configureWebView(tab);
        tabs.add(tab);
        webHost.addView(tab, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        if (select) switchToTab(tabs.size() - 1);
        if (dumbMode.isWebUrlBlocked(url)) returnHomeAfterBlock(tab); else tab.loadUrl(url == null ? START_URL : url);
        updateTabCount();
    }

    private void switchToTab(int index) {
        if (!paidAccess.getAsBoolean()) { stop(); return; }
        if (index < 0 || index >= tabs.size()) return;
        WebView candidate = tabs.get(index);
        if (dumbMode.isWebUrlBlocked(candidate.getUrl())) {
            returnHomeAfterBlock(candidate, true);
            return;
        }
        for (int i = 0; i < tabs.size(); i++) {
            tabs.get(i).setVisibility(i == index ? View.VISIBLE : View.GONE);
        }
        activeTabIndex = index;
        addressPreviewActive = false;
        webView = tabs.get(index);
        webView.bringToFront();
        setDisplayedAddress(webView.getUrl());
        if (progressBar != null) {
            int progress = webView.getProgress();
            progressBar.setProgress(progress);
            progressBar.setVisibility(progress >= 100 ? View.INVISIBLE : View.VISIBLE);
        }
        updateTabCount();
        emitState("tab-selected");
    }

    private void closeCurrentTab() {
        if (activeTabIndex < 0 || activeTabIndex >= tabs.size()) return;
        WebView closing = tabs.remove(activeTabIndex);
        if (webHost != null) webHost.removeView(closing);
        destroyWebView(closing);
        if (tabs.isEmpty()) {
            webView = null;
            activeTabIndex = -1;
            createTab(START_URL, true);
        } else {
            switchToTab(Math.min(activeTabIndex, tabs.size() - 1));
        }
        updateTabCount();
    }

    private void destroyWebView(WebView target) {
        if (target == null) return;
        target.stopLoading();
        target.loadUrl("about:blank");
        target.clearHistory();
        target.removeAllViews();
        target.destroy();
    }

    private void updateTabCount() {
        if (tabCountButton != null) tabCountButton.setText(String.valueOf(Math.max(1, tabs.size())));
    }

    private boolean switchRelativeTab(int delta) {
        if (tabs.size() < 2 || activeTabIndex < 0) return false;
        int next = (activeTabIndex + delta) % tabs.size();
        if (next < 0) next += tabs.size();
        switchToTab(next);
        return true;
    }

    private void showTabsMenu(View anchor) {
        if (!paidAccess.getAsBoolean()) { stop(); return; }
        if (anchor == null) return;
        final int tabBase = 100;
        final int newTab = 200;
        final int closeTab = 201;
        PopupMenu popup = new PopupMenu(activity, anchor);
        for (int i = 0; i < tabs.size(); i++) {
            WebView tab = tabs.get(i);
            String title = tab.getTitle();
            if (title == null || title.trim().isEmpty()) title = "New tab";
            if (title.length() > 28) title = title.substring(0, 28) + "…";
            popup.getMenu().add(0, tabBase + i, i, (i == activeTabIndex ? "✓ " : "") + title);
        }
        if (tabs.size() < MAX_TABS) popup.getMenu().add(1, newTab, 100, "+ New tab");
        popup.getMenu().add(1, closeTab, 101, "Close current tab");
        popup.setOnMenuItemClickListener(item -> {
            int id = item.getItemId();
            if (!paidAccess.getAsBoolean()) { stop(); return true; }
            if (id >= tabBase && id < tabBase + tabs.size()) switchToTab(id - tabBase);
            else if (id == newTab) createTab(START_URL, true);
            else if (id == closeTab) closeCurrentTab();
            return true;
        });
        popup.show();
    }

    private boolean handleRequestedUrl(WebView view, Uri uri) {
        if (!paidAccess.getAsBoolean() || !tabs.contains(view)) return true;
        String normalized = normalizeHttpUrl(uri == null ? null : uri.toString());
        if (dumbMode.isWebUrlBlocked(normalized)) { returnHomeAfterBlock(view); return true; }
        if (normalized == null) {
            Toast.makeText(activity, "This link is not supported", Toast.LENGTH_SHORT).show();
            return true;
        }
        return false;
    }

    private void navigateFromAddress() {
        if (!paidAccess.getAsBoolean()) return;
        if (addressField == null || webView == null) return;
        String input = addressField.getText().toString().trim();
        String url = resolveAddressInput(input);
        if (url == null) {
            Toast.makeText(activity, "This address is not supported", Toast.LENGTH_SHORT).show();
            return;
        }
        hideKeyboard();
        addressField.clearFocus();
        webView.requestFocus();
        if (dumbMode.isWebUrlBlocked(url)) returnHomeAfterBlock(webView); else webView.loadUrl(url);
    }

    private String resolveAddressInput(String input) {
        if (input == null || input.trim().isEmpty()) return START_URL;
        String value = input.trim();
        String lower = value.toLowerCase(java.util.Locale.US);
        if (lower.startsWith("javascript:") || lower.startsWith("file:") || lower.startsWith("content:")
            || lower.startsWith("data:") || lower.startsWith("intent:")) return null;
        String direct = normalizeHttpUrl(value);
        if (direct != null) return direct;
        if (!value.contains(" ") && (value.contains(".") || "localhost".equalsIgnoreCase(value))) {
            return "https://" + value;
        }
        return "https://www.google.com/search?q=" + Uri.encode(value);
    }

    private String normalizeHttpUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return null;
        Uri uri = Uri.parse(rawUrl.trim());
        String scheme = uri.getScheme();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) return null;
        return uri.toString();
    }

    private void setDisplayedAddress(String url) {
        if (addressField == null || addressField.hasFocus() || url == null || "about:blank".equals(url)) return;
        addressField.setText(url);
    }

    private void focusAddressField() {
        if (addressField == null) return;
        addressField.requestFocus();
        addressField.selectAll();
        addressPreviewActive = false;
        hideKeyboardSoon();
    }

    private boolean replaceInputPreview(String text) {
        if (text == null || text.isEmpty()) return false;
        if (addressPreviewActive) deleteInputCharacter();
        boolean handled = commitInputCharacter(text);
        addressPreviewActive = handled;
        return handled;
    }

    private boolean cancelInputPreview() {
        if (!addressPreviewActive) return false;
        boolean handled = deleteInputCharacter();
        addressPreviewActive = false;
        return handled;
    }

    private void commitInputText(String text) {
        addressPreviewActive = false;
        if (text != null && !text.isEmpty()) commitInputCharacter(text);
    }

    private boolean deleteInputText() {
        addressPreviewActive = false;
        return deleteInputCharacter();
    }

    private boolean commitInputCharacter(String text) {
        if (addressField != null && addressField.hasFocus()) {
            Editable editable = addressField.getText();
            int start = Math.max(0, addressField.getSelectionStart());
            int end = Math.max(start, addressField.getSelectionEnd());
            editable.replace(start, end, text);
            addressField.setSelection(start + text.length());
            return true;
        }
        InputConnection connection = currentWebInputConnection();
        if (connection != null) return connection.commitText(text, 1);
        KeyEvent[] events = KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD).getEvents(text.toCharArray());
        if (events == null || webView == null) return false;
        for (KeyEvent event : events) webView.dispatchKeyEvent(event);
        return true;
    }

    private boolean deleteInputCharacter() {
        if (addressField != null && addressField.hasFocus()) {
            Editable editable = addressField.getText();
            int start = Math.max(0, addressField.getSelectionStart());
            int end = Math.max(start, addressField.getSelectionEnd());
            if (start != end) editable.delete(start, end);
            else if (start > 0) editable.delete(start - 1, start);
            return start != end || start > 0;
        }
        InputConnection connection = currentWebInputConnection();
        if (connection != null && connection.deleteSurroundingText(1, 0)) return true;
        return webView != null && webView.dispatchKeyEvent(
            new KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DEL)
        );
    }

    private void submitFocusedInput() {
        addressPreviewActive = false;
        if (addressField != null && addressField.hasFocus()) {
            navigateFromAddress();
            return;
        }
        InputConnection connection = currentWebInputConnection();
        if (connection != null && connection.performEditorAction(EditorInfo.IME_ACTION_GO)) return;
        if (webView != null) {
            webView.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER));
            webView.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ENTER));
        }
    }

    private InputConnection currentWebInputConnection() {
        if (!(webView instanceof LauncherBrowserWebView) || !webView.hasFocus()) return null;
        return ((LauncherBrowserWebView) webView).createLauncherInputConnection(new EditorInfo());
    }

    private void hideKeyboard() {
        InputMethodManager input = (InputMethodManager) activity.getSystemService(Context.INPUT_METHOD_SERVICE);
        View focus = activity.getCurrentFocus();
        if (input != null && focus != null) input.hideSoftInputFromWindow(focus.getWindowToken(), 0);
    }

    private void hideKeyboardSoon() {
        hideKeyboard();
        if (browserContainer == null) return;
        browserContainer.postDelayed(this::hideKeyboard, 80);
        browserContainer.postDelayed(this::hideKeyboard, 240);
    }

    private void showBrowserMenu(View anchor) {
        if (!paidAccess.getAsBoolean()) { stop(); return; }
        PopupMenu popup = new PopupMenu(activity, anchor);
        popup.getMenu().add("Tabs");
        popup.getMenu().add("Reload");
        popup.getMenu().add("Forward");
        popup.getMenu().add("Open in browser");
        popup.getMenu().add("Clear session");
        popup.getMenu().add("Close");
        popup.setOnMenuItemClickListener(item -> {
            String title = String.valueOf(item.getTitle());
            if (!"Close".equals(title) && !paidAccess.getAsBoolean()) { stop(); return true; }
            if ("Tabs".equals(title)) {
                showTabsMenu(anchor);
            } else if ("Reload".equals(title)) {
                reloadCurrentPage();
            } else if ("Forward".equals(title)) {
                navigateHistory(1);
            } else if ("Open in browser".equals(title)) {
                openExternally();
            } else if ("Clear session".equals(title)) {
                CookieManager.getInstance().removeSessionCookies(null);
                WebStorage.getInstance().deleteAllData();
                if (webView != null) {
                    webView.clearHistory();
                    webView.loadUrl(START_URL);
                }
            } else if ("Close".equals(title)) {
                stop();
                emitState("closed");
            }
            return true;
        });
        popup.show();
    }

    private void openExternally() {
        if (!paidAccess.getAsBoolean()) { stop(); return; }
        if (webView != null && dumbMode.isWebUrlBlocked(webView.getUrl())) { returnHomeAfterBlock(webView); return; }
        if (webView == null) return;
        String url = normalizeHttpUrl(webView.getUrl());
        if (url == null) return;
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception error) {
            Toast.makeText(activity, "No browser can open this page", Toast.LENGTH_SHORT).show();
        }
    }

    private void emitState(String event) {
        if (stateListener == null) return;
        String url = webView == null || webView.getUrl() == null ? "" : webView.getUrl();
        String title = webView == null || webView.getTitle() == null ? "" : webView.getTitle();
        int progress = webView == null ? 0 : webView.getProgress();
        stateListener.onState(event, url, title, progress);
    }

    private void updateBounds(PluginCall call) {
        surfaceX = Math.max(0, call.getInt("x", 0));
        surfaceY = Math.max(0, call.getInt("y", 0));
        surfaceWidth = Math.max(1, call.getInt("width", activity.getResources().getDisplayMetrics().widthPixels));
        surfaceHeight = Math.max(1, call.getInt("height", activity.getResources().getDisplayMetrics().heightPixels / 2));
    }

    private void attachToRoot() {
        if (browserContainer == null) return;
        FrameLayout root = activity.findViewById(android.R.id.content);
        if (browserContainer.getParent() instanceof ViewGroup) {
            ((ViewGroup) browserContainer.getParent()).removeView(browserContainer);
        }
        root.addView(browserContainer);
        applyBounds();
        browserContainer.bringToFront();
    }

    private void applyBounds() {
        if (browserContainer == null) return;
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(surfaceWidth, surfaceHeight);
        params.leftMargin = surfaceX;
        params.topMargin = surfaceY;
        browserContainer.setLayoutParams(params);
    }

    private void detachFromRoot() {
        if (browserContainer != null && browserContainer.getParent() instanceof ViewGroup) {
            ((ViewGroup) browserContainer.getParent()).removeView(browserContainer);
        }
    }

    private GradientDrawable roundedDrawable(int color, float radius, int strokeWidth, int strokeColor) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(radius);
        if (strokeWidth > 0) drawable.setStroke(strokeWidth, strokeColor);
        return drawable;
    }

    private int dpInt(float value) {
        return Math.round(dp(value));
    }

    private float dp(float value) {
        return value * activity.getResources().getDisplayMetrics().density;
    }
}
