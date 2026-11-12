package com.nokialauncher;

import android.os.SystemClock;
import android.webkit.WebView;
import android.view.MotionEvent;
import org.json.JSONObject;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/** Real configured native bootstrap/catalog on a fresh test-device installation. Never buys. */
@RunWith(AndroidJUnit4.class)
public class BillingEnabledDeviceTest {
    private WebView web;
    private String js(String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> web.evaluateJavascript(script, value -> { result.set(value); done.countDown(); }));
        assertTrue(done.await(5, TimeUnit.SECONDS));
        return result.get();
    }
    private void until(String condition) throws Exception {
        long end = SystemClock.uptimeMillis() + 30000;
        while (SystemClock.uptimeMillis() < end) {
            if ("true".equals(js(condition))) return;
            SystemClock.sleep(100);
        }
        fail("Device condition timed out: " + condition);
    }
    private void screenshot(String name) throws Exception {
        try (FileOutputStream out = new FileOutputStream(new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getExternalFilesDir(null), name + ".png"))) {
            InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot().compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out);
        }
    }
    @Test public void enabledBootstrapShowsPaywallAndRetainsItAfterRecreation() throws Exception {
        assertTrue("Billing must be enabled in the installed build", BuildConfig.BILLING_ROLLOUT_ENABLED);
        assertEquals("com.nokialauncher", InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName());
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            web = DeviceWebView.await(scenario);
            until("!!document.querySelector('.billing-onboarding,.billing-lcd')");
            js("Array.from(document.querySelectorAll('.billing-onboarding button')).find(b=>b.textContent.includes('Skip guide'))?.click()");
            until("!!document.querySelector('.billing-lcd[data-page=plans]')");
            // Wait for real asynchronous Play catalog, not just placeholder cards.
            until("Array.from(document.querySelectorAll('.billing-lcd__amount')).length===3 && Array.from(document.querySelectorAll('.billing-lcd__amount')).every(e=>!e.textContent.includes('unavailable'))");
            js("window.__billingProbe=null;Capacitor.Plugins.LauncherApps.getBillingSnapshot().then(v=>window.__billingProbe={full:v.access.full,legacy:v.legacy.status,issue:v.issue,catalog:v.catalog.map(c=>({key:c.key,available:c.available,priceText:c.priceText}))})");
            until("window.__billingProbe!==null");
            assertEquals("Fresh install must not bypass payment", "false", js("window.__billingProbe.full"));
            until("document.querySelectorAll('.billing-lcd__plans button').length===3");
            screenshot("billing-enabled-plans");
            for (String plan : new String[]{"lifetime", "monthly", "yearly"}) {
                js("document.querySelector('.billing-lcd__plans button[data-plan=" + plan + "]').click()");
                until("!!document.querySelector('.billing-lcd[data-page=details][data-plan=" + plan + "]')");
                if ("lifetime".equals(plan)) {
                    until("!!document.querySelector('.billing-lcd input[type=checkbox]')");
                    assertEquals("Lifetime acknowledgement defaults unchecked", "false", js("document.querySelector('.billing-lcd input[type=checkbox]').checked"));
                    assertEquals("Lifetime Buy disabled before consent", "true", js("document.querySelector('.billing-lcd__footer [data-primary]').disabled"));
                }
                screenshot("billing-enabled-" + plan);
                js("Array.from(document.querySelectorAll('.billing-lcd__footer button')).find(b=>b.textContent==='Back').click()");
                until("!!document.querySelector('.billing-lcd[data-page=plans]')");
            }
            js("window.__billingFrames=[];document.querySelector('[aria-label=Down]').addEventListener('pointerdown',()=>{const t=performance.now();requestAnimationFrame(()=>window.__billingFrames.push(performance.now()-t))});window.__billingFocus=[];document.querySelector('.billing-lcd').addEventListener('focusin',e=>window.__billingFocus.push(e.target.textContent))");
            JSONObject point = new JSONObject(js("(()=>{const r=document.querySelector('[aria-label=Down]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,width:innerWidth}})()"));
            float scale = web.getWidth()/(float)point.getDouble("width");
            int[] location = new int[2];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(()->web.getLocationOnScreen(location));
            float x=location[0]+(float)point.getDouble("x")*scale, y=location[1]+(float)point.getDouble("y")*scale;
            for (int i=0;i<20;i++) {
                long time=SystemClock.uptimeMillis();
                MotionEvent down=MotionEvent.obtain(time,time,MotionEvent.ACTION_DOWN,x,y,0);
                InstrumentationRegistry.getInstrumentation().sendPointerSync(down);
                SystemClock.sleep(30);
                MotionEvent up=MotionEvent.obtain(time,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,x,y,0);
                InstrumentationRegistry.getInstrumentation().sendPointerSync(up);
                down.recycle();up.recycle();
                until("window.__billingFocus.length==="+(i+1));
            }
            until("window.__billingFrames.length===20");
            assertEquals("20 keypad actions must move focus", "20", js("window.__billingFocus.length"));
            String evidence=js("JSON.stringify({snapshot:window.__billingProbe,orderedFocus:window.__billingFocus,frameMs:window.__billingFrames})");
            try(FileOutputStream out=new FileOutputStream(new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getExternalFilesDir(null),"billing-enabled-evidence.json"))) {out.write(evidence.getBytes(StandardCharsets.UTF_8));}
            scenario.recreate();
            web = DeviceWebView.await(scenario);
            until("!!document.querySelector('.billing-lcd[data-page=plans]')");
            // The first DOM can precede native settlement; inspect the settled view.
            SystemClock.sleep(8000);
            screenshot("billing-enabled-recreated");
            String settled=js("JSON.stringify({page:document.querySelector('.billing-lcd')?.dataset.page,text:document.querySelector('.billing-lcd,.billing-bootstrap')?.innerText})");
            try(FileOutputStream out=new FileOutputStream(new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getExternalFilesDir(null),"billing-enabled-settled.json"))) {out.write(settled.getBytes(StandardCharsets.UTF_8));}
            assertEquals("Settled recreation must retain payment gate", "true", js("!!document.querySelector('.billing-lcd[data-page=plans]')"));
        }
    }
}
