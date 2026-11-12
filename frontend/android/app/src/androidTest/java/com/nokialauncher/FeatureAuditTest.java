package com.nokialauncher;

import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import static org.junit.Assert.*;

/** Nonmutating route/lifecycle coverage on the isolated offline package. No calls,
 * purchases, sharing, contacts extraction, mode activation or media capture.
 * Route clicks exercise real React/native owners; separate input probes use MotionEvents.
 */
public class FeatureAuditTest {
    private WebView web;
    private MainActivity host;
    private String js(String code) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> web.evaluateJavascript(code, value -> { result.set(value); done.countDown(); }));
        assertTrue("JS callback timeout", done.await(5, TimeUnit.SECONDS)); return result.get();
    }
    private void ready(String condition) throws Exception {
        long end=SystemClock.uptimeMillis()+12000;
        do { if("true".equals(js(condition)))return; SystemClock.sleep(60); } while(SystemClock.uptimeMillis()<end);
        fail("Route readiness: " + condition + " state=" + js("JSON.stringify({screens:Array.from(document.querySelectorAll('[data-testid^=screen-]')).map(e=>e.dataset.testid),coaches:document.querySelectorAll('.onboarding-coach').length,hidden:document.hidden,error:window.__auditLastError})"));
    }
    private void click(String selector) throws Exception {
        ready("(()=>{let e=document.querySelector("+org.json.JSONObject.quote(selector)+");return !!e&&!e.disabled})()");
        js("document.querySelector("+org.json.JSONObject.quote(selector)+").click()");
    }
    private void home() throws Exception {
        js("window.dispatchEvent(new Event('nokia-home-request'))");
        ready("!!document.querySelector('[data-testid=screen-home]')");
    }
    private void setting(String label, String screen) throws Exception {
        home();
        js("Array.from(document.querySelectorAll('.lcd-home .lcd-softkeys button')).find(b=>b.textContent==='Settings').click()");
        ready("!!document.querySelector('[data-testid=screen-settings]')");
        js("Array.from(document.querySelectorAll('.lcd-list-row')).find(b=>b.textContent.includes("+org.json.JSONObject.quote(label)+")).click()");
        if ("Dumb Mode".equals(label)) {
            ready("!!document.querySelector('.dumb-mode,.dm-guide-host')");
            js("Array.from(document.querySelectorAll('.dm-guide-host button')).find(b=>b.textContent.includes('Skip guide'))?.click()");
        }
        ready("!!document.querySelector("+org.json.JSONObject.quote(screen)+")");
    }
    private int webViews(View view) {
        int count=view instanceof WebView?1:0;
        if(view instanceof ViewGroup)for(int i=0;i<((ViewGroup)view).getChildCount();i++)count+=webViews(((ViewGroup)view).getChildAt(i));
        return count;
    }
    @Test public void routesAndResourceTeardownRemainUsableAcrossRepeatedCycles() throws Exception {
        DeviceTestScope.requireOffline();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)) {
            web=DeviceWebView.await(scenario);scenario.onActivity(activity->host=activity);
            ready("!!document.querySelector('.onboarding-coach,.lcd-home')");
            js("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Skip guide'))?.click()");
            ready("(()=>{document.querySelector('[data-tone-choice=skip]')?.click();document.querySelector('[data-notice-dismiss]')?.click();return !!document.querySelector('.lcd-home')&&!document.querySelector('.onboarding-coach')})()");
            js("window.__auditErrors=0;window.addEventListener('error',e=>{window.__auditErrors++;window.__auditLastError=String(e.error?.stack||e.message)});window.addEventListener('unhandledrejection',e=>{window.__auditErrors++;window.__auditLastError=String(e.reason?.stack||e.reason)})");

            click("[data-testid=home-time]");ready("!!document.querySelector('[data-testid=screen-clock]')");
            js("Array.from(document.querySelectorAll('.clock-modes button')).find(b=>b.textContent==='Stopwatch').click()");
            click(".clock-softkeys button:nth-child(2)");ready("document.querySelector('.clock-readout__caption').textContent==='RUNNING'");
            click(".clock-softkeys button:nth-child(2)");ready("document.querySelector('.clock-readout__caption').textContent==='PAUSED'");
            click(".clock-softkeys button:first-child");home();

            setting("Snake","[data-testid=screen-snake]");
            click(".snake-softkeys button:first-child");ready("document.querySelector('.snake-feature').textContent.includes('RUNNING')");
            click(".snake-softkeys button:first-child");ready("document.querySelector('.snake-feature').textContent.includes('PAUSED')");home();

            setting("Customization","[data-testid=screen-customization]");
            click("[data-testid=open-keyboard-color]");ready("document.querySelectorAll('.keyboard-color-option').length===9");home();
            setting("Phone name",".phone-name-screen");home();
            setting("Font",".font-screen");home();
            setting("Sound","[data-testid=sound-feature]");
            assertEquals("4",""+Integer.parseInt(js("document.querySelectorAll('[role=switch]').length")));home();
            setting("Dumb Mode",".dumb-mode");ready("!document.querySelector('.dm-loading')");
            ready("document.querySelector('.dumb-mode').textContent.includes('Block distractions')");home();

            // Native browser owns another WebView and must destroy it on every feature exit.
            for(int cycle=0;cycle<5;cycle++) {
                js("window.__browserReady=false;window.Capacitor.Plugins.LauncherApps.startBrowser({url:'https://example.com',x:0,y:0,width:500,height:500}).then(()=>window.__browserReady=true)");
                ready("window.__browserReady===true");
                AtomicReference<Integer> count=new AtomicReference<>();
                InstrumentationRegistry.getInstrumentation().runOnMainSync(()->count.set(webViews(host.getWindow().getDecorView())));
                assertEquals("one host and one browser WebView",Integer.valueOf(2),count.get());
                js("window.__browserStopped=false;window.Capacitor.Plugins.LauncherApps.stopBrowser().then(()=>window.__browserStopped=true)");
                ready("window.__browserStopped===true");
                InstrumentationRegistry.getInstrumentation().runOnMainSync(()->count.set(webViews(host.getWindow().getDecorView())));
                assertEquals("browser resources released",Integer.valueOf(1),count.get());
            }
            // Missing permission must settle through the newly deferred native result owner.
            click("[data-testid=home-menu-item-camera]");ready("!!document.querySelector('[data-testid=screen-camera]')");
            DevicePermissions.denyIfPresent();
            ready("document.querySelector('[data-testid=screen-camera]').textContent.includes('permission')||document.querySelector('[data-testid=screen-camera]').textContent.includes('Ready')");
            home();
            assertEquals("No unhandled frontend failures","0",js("window.__auditErrors"));
            System.out.println("FEATURE_AUDIT_PASS clock/stopwatch snake customization/colors phone-name font sound dumb-mode/friend-list browser(5x)/teardown camera-denial");
        }
    }
}
