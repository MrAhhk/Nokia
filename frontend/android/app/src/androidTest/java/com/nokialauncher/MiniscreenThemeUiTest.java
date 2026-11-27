package com.nokialauncher;

import android.os.SystemClock;
import android.view.KeyEvent;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONObject;
import org.junit.Test;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/** Isolated emulator/device UI acceptance. No purchases, real calls or messages. */
public class MiniscreenThemeUiTest {
    private WebView web;
    private String js(String code) throws Exception {
        CountDownLatch done=new CountDownLatch(1); AtomicReference<String> value=new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->web.evaluateJavascript(code,result->{value.set(result);done.countDown();}));
        assertTrue("UI bridge timed out",done.await(8,TimeUnit.SECONDS)); return value.get();
    }
    private void ready(String condition) throws Exception {
        long limit=SystemClock.uptimeMillis()+15000;
        while(SystemClock.uptimeMillis()<limit){if("true".equals(js(condition)))return;SystemClock.sleep(70);}
        fail("UI condition timed out: "+condition+" state="+js("JSON.stringify({screens:Array.from(document.querySelectorAll('[data-testid^=screen-]')).map(e=>e.dataset.testid),hidden:document.hidden,guide:!!document.querySelector('.onboarding-coach')})"));
    }
    private void click(String selector) throws Exception {
        ready("!!document.querySelector("+JSONObject.quote(selector)+")");
        js("document.querySelector("+JSONObject.quote(selector)+").click()");
    }
    private void home() throws Exception { js("window.dispatchEvent(new Event('nokia-home-request'))"); ready("!!document.querySelector('.lcd-home')"); }
    private void reload() throws Exception {
        // Navigation may discard evaluateJavascript's callback; request it only
        // after the pre-navigation marker was acknowledged.
        js("window.__themeReloadMarker=true");
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->web.reload());
        // A navigation can also discard the first polling callback if it was
        // queued against the outgoing document. Retry that read inside the same
        // fixed deadline; successful Apply/persistence assertions remain required.
        long limit=SystemClock.uptimeMillis()+15000;
        while(SystemClock.uptimeMillis()<limit){
            CountDownLatch done=new CountDownLatch(1);AtomicReference<String> value=new AtomicReference<>();
            InstrumentationRegistry.getInstrumentation().runOnMainSync(()->web.evaluateJavascript(
                "!window.__themeReloadMarker&&document.readyState==='complete'&&!!document.querySelector('.lcd-home')",
                result->{value.set(result);done.countDown();}));
            if(done.await(1,TimeUnit.SECONDS)&&"true".equals(value.get()))return;
            SystemClock.sleep(70);
        }
        fail("Reload did not reach the new Home document within 15 seconds");
    }
    private void customize() throws Exception {
        home();click(".lcd-home .lcd-softkeys button:last-child");ready("!!document.querySelector('[data-testid=screen-settings]')");click("[data-testid=settings-item-customization]");
    }
    @Test public void themesPersistWithoutColoredRimAndPickerCancellationKeepsSelection() throws Exception {
        DeviceTestScope.requireOffline();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            web=DeviceWebView.await(scenario);
            String saved=js("Object.fromEntries(['nokia-launcher.onboarding','nokia-launcher.miniscreen-theme.v1','nokia-launcher-system-tone-setup.v1'].map(k=>[k,localStorage.getItem(k)]))");
            try{
                js("localStorage.setItem('nokia-launcher.onboarding',JSON.stringify({completed:true}));localStorage.setItem('nokia-launcher-system-tone-setup.v1','skipped')");
                reload();
                customize();click("[data-testid=open-miniscreen-theme]");click("[data-theme-group=nokia]");
                ready("document.querySelector('.nokia-launcher').dataset.miniscreenTheme.startsWith('nokia-')&&document.querySelector('.nokia-launcher').dataset.themeReady==='true'");
                assertEquals("\"rgba(0, 0, 0, 0)\"",js("getComputedStyle(document.querySelector('.lcd-screen')).borderTopColor"));
                click("[data-testid=theme-apply]");ready("document.querySelector('.theme-feedback').textContent==='Applied'");
                String selected=js("JSON.parse(localStorage.getItem('nokia-launcher.miniscreen-theme.v1')).wallpaperId");
                click("[data-theme-group=custom]");click(".theme-import");
                SystemClock.sleep(800);
                InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
                ready("!document.hidden&&!!document.querySelector('[data-testid=screen-miniscreen-theme]')&&!document.querySelector('.theme-crop')&&!document.querySelector('.theme-import').disabled");
                assertEquals(selected,js("JSON.parse(localStorage.getItem('nokia-launcher.miniscreen-theme.v1')).wallpaperId"));
                home();reload();
                ready("document.querySelector('.nokia-launcher')?.dataset.themeReady==='true'&&!!document.querySelector('.lcd-home')");
                assertEquals(selected,js("document.querySelector('.nokia-launcher').dataset.miniscreenTheme"));
                // Exercise every newly added monochrome model through the real UI,
                // persist it, reload, and ensure independent app icons survive.
                for(String model:new String[]{"3310","1110","1280"}){
                    String id="nokia-"+model+"-lcd";
                    customize();click("[data-testid=open-miniscreen-theme]");click("[data-theme-group=lcd]");
                    click("[data-wallpaper-id="+id+"]");
                    ready("document.querySelector('.nokia-launcher').dataset.miniscreenTheme==='"+id+"'&&document.querySelector('.nokia-launcher').dataset.themeReady==='true'");
                    click("[data-testid=theme-apply]");ready("document.querySelector('.theme-feedback').textContent==='Applied'");
                    home();reload();ready("document.querySelector('.nokia-launcher').dataset.miniscreenTheme==='"+id+"'&&document.querySelector('.nokia-launcher').dataset.themeReady==='true'");
                    assertEquals("\"rgba(0,0,0,0)\"",js("getComputedStyle(document.querySelector('.nokia-launcher__screen')).getPropertyValue('--theme-scrim').trim()"));
                }
                selected=js("document.querySelector('.nokia-launcher').dataset.miniscreenTheme");
                customize();click("[data-testid=open-icon-style]");click("[data-icon-set=s60]");
                click("[data-testid=theme-apply]");ready("document.querySelector('.theme-feedback').textContent==='Applied'");
                home();assertEquals("\"s60\"",js("document.querySelector('.nokia-launcher').dataset.iconSet"));
                assertEquals(selected,js("document.querySelector('.nokia-launcher').dataset.miniscreenTheme"));
            }finally{
                js("Object.entries("+saved+").forEach(([k,v])=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v));window.dispatchEvent(new Event('nokia-home-request'))");
            }
        }
    }
}
