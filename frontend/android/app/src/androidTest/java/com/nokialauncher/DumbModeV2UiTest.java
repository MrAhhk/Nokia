package com.nokialauncher;

import android.graphics.Bitmap;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

/** End-to-end real packaged UI/bridge. Only the isolated offline package is permitted. */
public class DumbModeV2UiTest {
    private WebView web;
    private String js(String code) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> value = new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> web.evaluateJavascript(code, result -> {value.set(result);done.countDown();}));
        assertTrue(done.await(5, TimeUnit.SECONDS)); return value.get();
    }
    private void ready(String code) throws Exception {
        long until=SystemClock.uptimeMillis()+15000;
        do {if("true".equals(js(code)))return;SystemClock.sleep(70);}while(SystemClock.uptimeMillis()<until);
        fail("Not ready: "+code+" UI="+js("document.querySelector('.lcd-screen')?.textContent"));
    }
    private void click(String selector) throws Exception {
        ready("(()=>{let e=document.querySelector("+JSONObject.quote(selector)+");return !!e&&!e.disabled})()");
        js("document.querySelector("+JSONObject.quote(selector)+").click()");
    }
    private void button(String text) throws Exception {
        String find="Array.from(document.querySelectorAll('.dumb-mode button')).find(b=>b.textContent.trim().startsWith("+JSONObject.quote(text)+"))";
        ready("!!("+find+")&&!("+find+").disabled");js("("+find+").click()");
    }
    private void title(String text) throws Exception {ready("document.querySelector('.dumb-mode h2')?.textContent==="+JSONObject.quote(text));}
    private void home() throws Exception {js("window.dispatchEvent(new Event('nokia-home-request'))");ready("!!document.querySelector('[data-testid=home-dumb-lock]')");}
    private void capture(String name) throws Exception {
        SystemClock.sleep(350);
        File directory=InstrumentationRegistry.getInstrumentation().getTargetContext().getExternalFilesDir(null);
        Bitmap image=InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).takeScreenshot();
        try(FileOutputStream out=new FileOutputStream(new File(directory,"dumb-v2-"+name+".png"))){assertTrue(image.compress(Bitmap.CompressFormat.PNG,100,out));}
        image.recycle();
    }
    private void solve() throws Exception {
        ready("document.querySelectorAll('.dm-v2__answers input').length===8&&document.querySelector('.dm-v2__reference')?.textContent.length===16");
        String reference=new org.json.JSONTokener(js("document.querySelector('.dm-v2__reference').textContent")).nextValue().toString().replace(" ","");
        String blanks=js("JSON.stringify(Array.from(document.querySelectorAll('.dm-v2__answers input')).map(b=>Number(b.getAttribute('aria-label').match(/position (\\d+)/)[1])-1))");
        org.json.JSONArray positions=new org.json.JSONArray(new org.json.JSONTokener(blanks).nextValue().toString());
        assertEquals(16,reference.length());assertEquals(8,positions.length());
        // Use the actual launcher keypad, rather than writing a React value or bypassing verify.
        for(int i=0;i<8;i++){click("[data-testid='keypad-btn-"+reference.charAt(positions.getInt(i))+"']");SystemClock.sleep(35);}
        ready("Array.from(document.querySelectorAll('[data-digit-slot]')).every(e=>e.value.length===1)");
    }
    private void touch(String selector, long duration) throws Exception {
        JSONObject point=new JSONObject(js("(()=>{let r=document.querySelector("+JSONObject.quote(selector)+").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,width:innerWidth}})()"));
        float scale=web.getWidth()/(float)point.getDouble("width");int[] origin=new int[2];
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->web.getLocationOnScreen(origin));
        float x=origin[0]+(float)point.getDouble("x")*scale,y=origin[1]+(float)point.getDouble("y")*scale;
        long now=SystemClock.uptimeMillis();
        android.view.MotionEvent down=android.view.MotionEvent.obtain(now,now,0,x,y,0),up=android.view.MotionEvent.obtain(now,now+duration,1,x,y,0);
        try{InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).injectInputEvent(down,true);SystemClock.sleep(duration);InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).injectInputEvent(up,true);}finally{down.recycle();up.recycle();}
    }
    private void holdStar() throws Exception {touch("[data-testid=keypad-btn-star]",500);}
    @Test public void pickerConfirmationChallengeSavedShortcutAndAlphabetNavigation() throws Exception {
        assertEquals("com.nokialauncher.uismoke",InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName());
        boolean manualAccess = "true".equals(InstrumentationRegistry.getArguments().getString("manualAccess"));
        AccessibilityConsent.accept(InstrumentationRegistry.getInstrumentation().getTargetContext());
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            web=DeviceWebView.await(scenario);
            if (!manualAccess) {
            // Instrumentation restarts the target process; rebind the emulator-only service after that restart.
            try(android.os.ParcelFileDescriptor fd=InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).executeShellCommand("settings put secure enabled_accessibility_services ''")){SystemClock.sleep(200);}
            try(android.os.ParcelFileDescriptor fd=InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).executeShellCommand("settings put secure enabled_accessibility_services com.nokialauncher.uismoke/com.nokialauncher.NokiaAccessibilityService")){SystemClock.sleep(500);}

            }
            ready("!!document.querySelector('.onboarding-coach,.lcd-home,[data-tone-choice=skip]')");
            js("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Skip guide'))?.click()");
            ready("(()=>{document.querySelector('[data-tone-choice=skip]')?.click();document.querySelector('[data-notice-dismiss]')?.click();return !!document.querySelector('[data-testid=home-dumb-lock]')&&!document.querySelector('.onboarding-coach')})()");
            js("window.__dmErrors=[];window.addEventListener('error',e=>window.__dmErrors.push(String(e.message)));window.addEventListener('unhandledrejection',e=>window.__dmErrors.push(String(e.reason)))");
            ready("document.querySelector('[data-testid=home-dumb-lock]').dataset.state==='off'&&!document.querySelector('[data-testid=home-dumb-lock]').disabled");
            js("window.__dmLoadingFrames=0;const check=()=>{if(/loading apps|please wait/i.test(document.querySelector('.dumb-mode')?.textContent||''))window.__dmLoadingFrames++;};new MutationObserver(check).observe(document.body,{subtree:true,childList:true,characterData:true});window.__dmLoadingCheck=check");
            capture("home-off");
            js("window.dispatchEvent(new Event('nokia-accessibility-disclosure-request'))");
            ready("!!document.querySelector('[data-testid=accessibility-home-notice]')");capture("home-accessibility");
            assertEquals("true",js("(()=>{let a=document.querySelector('[data-testid=accessibility-home-notice]').getBoundingClientRect(),b=document.querySelector('.lcd-screen').getBoundingClientRect();return a.height<=b.height*.5})()"));
            assertEquals("true",js("(()=>{let a=document.querySelector('.accessibility-home-notice__copy');return a.scrollHeight<=a.clientHeight+1})()"));
            click("[data-notice-dismiss]");holdStar();title("Block distractions");
            ready("!!document.querySelector('.dm-app-row input:not(:disabled)')");
            assertEquals("0",js("Array.from(document.querySelectorAll('.dm-app-row')).filter(e=>e.textContent==='Snake').length"));
            capture("picker");
            js("(()=>{let e=document.querySelector('.dm-app-row input:not(:disabled)');if(!e.checked)e.click()})()");
            button("Continue");title("Confirm Dumb Mode");capture("confirm");
            if (!manualAccess) {
            try(android.os.ParcelFileDescriptor fd=InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).executeShellCommand("settings put secure enabled_accessibility_services ''")){SystemClock.sleep(300);}
            try(android.os.ParcelFileDescriptor fd=InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).executeShellCommand("cmd role add-role-holder android.app.role.HOME com.google.android.apps.nexuslauncher")){SystemClock.sleep(300);}
            js("window.__fresh=false;window.Capacitor.Plugins.LauncherApps.getDumbModeState().then(()=>window.__fresh=true)");ready("window.__fresh===true");
            ready("!!document.querySelector('[aria-label=\"Enable app blocking\"]')");click("[aria-label='Check requirements']");capture("requirements");
            assertEquals("true",js("(()=>{let a=document.querySelector('.dm-setup').getBoundingClientRect(),b=document.querySelector('.dumb-mode').getBoundingClientRect();return a.height<b.height*.5&&a.top<b.top+b.height*.25})()"));
            click("[aria-label='Enable app blocking']");capture("accessibility");
            assertEquals("true",js("(()=>{let a=document.querySelector('.dm-consent').getBoundingClientRect(),b=document.querySelector('.dumb-mode').getBoundingClientRect();return a.height<=b.height*.5})()"));
            assertEquals("true",js("(()=>{let a=document.querySelector('.dm-consent__copy');return a.scrollHeight<=a.clientHeight+1})()"));
            button("Decline");
            try(android.os.ParcelFileDescriptor fd=InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).executeShellCommand("cmd role add-role-holder android.app.role.HOME com.nokialauncher.uismoke")){SystemClock.sleep(300);}
            try(android.os.ParcelFileDescriptor fd=InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).executeShellCommand("settings put secure enabled_accessibility_services com.nokialauncher.uismoke/com.nokialauncher.NokiaAccessibilityService")){SystemClock.sleep(700);}
            js("window.Capacitor.Plugins.LauncherApps.getDumbModeState()");

            }
            button("Turn on");ready("document.querySelector('[data-testid=home-dumb-lock]')?.dataset.state==='on'");capture("home-on");
            js("window.__launchDenied=null;window.Capacitor.Plugins.LauncherApps.getDumbModeState().then(s=>window.Capacitor.Plugins.LauncherApps.launchApp({packageName:s.blockedIds[0]})).then(()=>window.__launchDenied=false,e=>window.__launchDenied=String(e.message||e).includes('dumb_mode_blocked'))");
            ready("window.__launchDenied===true");
            holdStar();title("Dumb Mode");capture("details");button("Turn off");title("A deliberate exit");capture("challenge");assertEquals("8",js("document.querySelectorAll('.dumb-mode input').length"));
            String first=js("document.querySelector('.dm-v2__reference').textContent");
            solve();capture("challenge-filled");button("Continue");title("Turn Dumb Mode off?");capture("final");
            button("Back");title("A deliberate exit");assertNotEquals(first,js("document.querySelector('.dm-v2__reference').textContent"));
            assertEquals("\"\"",js("Array.from(document.querySelectorAll('[data-digit-slot]')).map(e=>e.value).join('')"));
            solve();button("Continue");button("Turn off");ready("document.querySelector('[data-testid=home-dumb-lock]')?.dataset.state==='off'");
            holdStar();ready("document.querySelector('[data-testid=home-dumb-lock]')?.dataset.state==='on'");
            assertEquals("null",js("document.querySelector('.dumb-mode')"));
            click("[data-testid=home-dumb-lock]");title("Dumb Mode");button("Turn off");solve();button("Continue");button("Turn off");
            home();js("Array.from(document.querySelectorAll('.lcd-softkeys button')).find(b=>b.textContent==='Settings').click()");
            ready("!!document.querySelector('[data-testid=screen-settings] [data-alphabet-rail]')");capture("settings-alphabet");
            touch("[aria-label=Right]",35);ready("document.activeElement?.getAttribute('role')==='slider'");
            touch("[aria-label=Down]",35);touch("[aria-label=Select]",35);ready("document.activeElement?.getAttribute('role')==='slider'");
            touch("[aria-label='Settings or Back']",35);ready("document.activeElement?.matches('[data-alphabet-row]')===true");
            assertEquals("true",js("(()=>{let a=Array.from(document.querySelectorAll('.lcd-list-row')).map(e=>e.textContent);return a.every((v,i)=>!i||a[i-1].localeCompare(v,undefined,{sensitivity:'base'})<=0)})()"));
            home();js("Array.from(document.querySelectorAll('.lcd-softkeys button')).find(b=>b.textContent==='Menu').click()");ready("!!document.querySelector('[data-testid=screen-menu] [data-alphabet-rail]')");capture("drawer-alphabet");
            assertEquals("0",js("window.__dmErrors.length"));
            home();
            for(int i=0;i<20;i++)touch("[data-testid=keypad-btn-2]",35);
            ready("document.querySelector('.lcd-dial-number')?.textContent==='22222222222222222222'");
            for(int i=0;i<5;i++){home();js("Array.from(document.querySelectorAll('.lcd-softkeys button')).find(b=>b.textContent==='Menu').click()");ready("!!document.querySelector('[data-testid=screen-menu]')");}
            assertEquals("0",js("window.__dmLoadingFrames"));
            home();System.out.println("DUMB_MODE_V2_UI_PASS real picker/confirmation, native activation, keypad 8-of-16 exit, Back reroll, saved hold-star, Settings/drawer A-Z, screenshots");
        }
    }
}
