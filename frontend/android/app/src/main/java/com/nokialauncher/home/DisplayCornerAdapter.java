package com.nokialauncher.home;

import android.view.View;
import android.webkit.WebView;
import androidx.webkit.ScriptHandler;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.nokialauncher.billing.BillingBridgeAuthority;
import java.util.Collections;

/** Window geometry only. No bridge privileges, model table, preferences or polling. */
public final class DisplayCornerAdapter implements AutoCloseable {
    private final WebView webView;
    private final View geometrySource;
    private ScriptHandler documentScript;
    private DisplayCornerProfile profile;
    private boolean closed;
    private final View.OnLayoutChangeListener layoutListener = (v,l,t,r,b,ol,ot,or,ob) -> refresh();

    public DisplayCornerAdapter(WebView webView, View geometrySource) {
        this.webView = webView; this.geometrySource = geometrySource;
        webView.setOnApplyWindowInsetsListener((view, insets) -> { webView.post(this::refresh); return insets; });
        webView.addOnLayoutChangeListener(layoutListener);
        DisplayCornerReader.whenPrepared(() -> webView.post(this::refresh));
        refresh();
    }
    public DisplayCornerProfile profile() { return profile == null ? DisplayCornerProfile.square(false) : profile; }
    public void refresh() {
        if (!closed) update(DisplayCornerReader.read(geometrySource));
    }
    private void update(DisplayCornerProfile next) {
        if (closed || next.equals(profile)) return;
        profile = next;
        clearDocumentScript();
        if (!isKeyboard() && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            try {
                documentScript = WebViewCompat.addDocumentStartJavaScript(webView, script(next),
                    Collections.singleton("https://localhost"));
            } catch (RuntimeException unavailable) { /* Older providers use the committed-page fallback. */ }
        }
        onPageReady();
    }
    /** Also covers providers without document-start support. Never evaluate in a remote page. */
    public void onPageReady() {
        String url=webView.getUrl();
        if (!closed && (BillingBridgeAuthority.permits(url) || (url != null && url.startsWith("file:///android_asset/public/index.html?view=keyboard"))))
            webView.evaluateJavascript(script(profile()), null);
    }
    private boolean isKeyboard() { return geometrySource == webView; }
    static String script(DisplayCornerProfile profile) {
        // Runs before DOM creation when supported. Share one resize handler per document,
        // so display-density changes reproject physical pixels without a native round trip.
        return "(()=>{window.__nokiaDisplayCorners=" + profile.json() + ";"
            + "if(window.__nokiaApplyDisplayCorners){window.__nokiaApplyDisplayCorners();return;}"
            + "const apply=()=>{const root=document.documentElement;if(!root)return false;"
            + "const scale=Number.isFinite(devicePixelRatio)&&devicePixelRatio>0?devicePixelRatio:1;"
            + "const p=window.__nokiaDisplayCorners;['tl','tr','br','bl'].forEach((key,i)=>"
            + "root.style.setProperty('--display-corner-'+key,(p.radiiPx[i]/scale)+'px'));window.dispatchEvent(new Event('nokia-display-corners-change'));return true;};"
            + "window.__nokiaApplyDisplayCorners=apply;window.addEventListener('resize',apply);"
            + "if(!apply()){const observer=new MutationObserver(()=>{if(apply())observer.disconnect();});"
            + "observer.observe(document,{childList:true});}})();";
    }
    @Override public void close() {
        closed = true;
        webView.removeOnLayoutChangeListener(layoutListener);
        webView.setOnApplyWindowInsetsListener(null);
        clearDocumentScript();
    }
    private void clearDocumentScript() {
        if (documentScript == null) return;
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) documentScript.remove();
        documentScript = null;
    }
}
