package com.nokialauncher;

import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Test;
import static org.junit.Assert.*;

/** Screenshot-free evidence for competing scroll writers, footer reflow and transient blank content. */
public class UiStabilityTest {
    private WebView web;
    private String js(String code) throws Exception {
        CountDownLatch done=new CountDownLatch(1);AtomicReference<String> result=new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->web.evaluateJavascript(code,v->{result.set(v);done.countDown();}));
        assertTrue(done.await(5,TimeUnit.SECONDS));return result.get();
    }
    private void ready(String code) throws Exception {
        long end=SystemClock.uptimeMillis()+15000;
        do{if("true".equals(js(code)))return;SystemClock.sleep(30);}while(SystemClock.uptimeMillis()<end);
        fail("Not ready: "+code+" UI="+js("document.querySelector('.lcd-screen')?.textContent"));
    }
    private void click(String selector) throws Exception {
        ready("!!document.querySelector("+JSONObject.quote(selector)+")&&!document.querySelector("+JSONObject.quote(selector)+").disabled");
        js("document.querySelector("+JSONObject.quote(selector)+").click()");
    }
    private void action(String text) throws Exception {
        js("Array.from(document.querySelectorAll('.dumb-mode button')).find(b=>b.textContent.trim().startsWith("+JSONObject.quote(text)+"))?.click()");
    }
    @Test public void twentyNativeTouchInputsStayOrdered() throws Exception {
        assertEquals("com.nokialauncher.uismoke",InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName());
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            web=DeviceWebView.await(scenario);ready("!!document.querySelector('.onboarding-coach,.lcd-home,[data-tone-choice=skip]')");
            js("document.querySelector('.onboarding-coach__skip')?.click()");
            ready("(()=>{document.querySelector('[data-tone-choice=skip]')?.click();document.querySelector('[data-notice-dismiss]')?.click();Array.from(document.querySelectorAll('.lcd-home .lcd-softkeys button')).find(b=>b.textContent==='Settings')?.click();return !!document.querySelector('[data-testid=screen-settings]')})()");
            js("window.dispatchEvent(new Event('nokia-home-request'))");ready("(()=>{document.querySelector('[data-notice-dismiss]')?.click();document.querySelector('[data-tone-choice=skip]')?.click();return !!document.querySelector('[data-testid=home-dumb-lock]')})()");
            String profile=InstrumentationRegistry.getArguments().getString("themeProfile");
            if(profile!=null){
                assertTrue(profile.matches("default|lcd|nokia|nature"));
                click(".lcd-home .lcd-softkeys button:last-child");click("[data-testid=settings-item-customization]");click("[data-testid=open-miniscreen-theme]");
                click("[data-theme-group="+profile+"]");
                ready("document.querySelector('.nokia-launcher').dataset.themeReady==='true'");
                click("[data-testid=theme-apply]");ready("document.querySelector('.theme-feedback').textContent==='Applied'");
                js("window.dispatchEvent(new Event('nokia-home-request'))");ready("!!document.querySelector('.lcd-home')");
            }
            // RAF's supplied timestamp can precede the input event within the same
            // frame. Read the monotonic clock in the callback instead of subtracting
            // an older frame-start timestamp and reporting impossible negative latency.
            js("window.__tapFrames=[];window.__tapClicks=[];window.__clickObserver=e=>{if(e.target.closest('[data-testid=keypad-btn-2]'))window.__tapClicks.push({detail:e.detail,pointerType:e.pointerType,touch:e.sourceCapabilities?.firesTouchEvents})};document.addEventListener('click',window.__clickObserver,true);window.__tapCount=0;window.__tapObserver=e=>{if(!e.target.closest('[data-testid=keypad-btn-2]'))return;let start=performance.now(),n=++window.__tapCount,check=()=>{let text=document.querySelector('.lcd-dial-number')?.textContent;if(text?.length>=n)requestAnimationFrame(()=>window.__tapFrames.push({n,ms:performance.now()-start}));else requestAnimationFrame(check)};requestAnimationFrame(check)};document.addEventListener('pointerdown',window.__tapObserver,true)");
            String expected="";
            for(int i=0;i<20;i++){
                JSONObject point=new JSONObject(js("(()=>{let r=document.querySelector('[data-testid=keypad-btn-2]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,width:innerWidth}})()"));
                float scale=web.getWidth()/(float)point.getDouble("width");int[] origin=new int[2];
                InstrumentationRegistry.getInstrumentation().runOnMainSync(()->web.getLocationOnScreen(origin));
                float x=origin[0]+(float)point.getDouble("x")*scale,y=origin[1]+(float)point.getDouble("y")*scale;
                long now=SystemClock.uptimeMillis();android.view.MotionEvent down=android.view.MotionEvent.obtain(now,now,0,x,y,0),up=android.view.MotionEvent.obtain(now,now+35,1,x,y,0);
                try{InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).injectInputEvent(down,true);SystemClock.sleep(35);InstrumentationRegistry.getInstrumentation().getUiAutomation(android.app.UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES).injectInputEvent(up,true);}finally{down.recycle();up.recycle();}
                expected+="2";ready("document.querySelector('.lcd-dial-number')?.textContent==="+JSONObject.quote(expected));
            }
            ready("window.__tapFrames.length===20");js("document.removeEventListener('pointerdown',window.__tapObserver,true);document.removeEventListener('click',window.__clickObserver,true)");
            String raw=new JSONTokener(js("JSON.stringify({count:window.__tapCount,frames:window.__tapFrames,clicks:window.__tapClicks,oneFrame:document.querySelectorAll('[data-testid=nokia-launcher]').length})")).nextValue().toString();
            org.json.JSONArray measured=new JSONObject(raw).getJSONArray("frames");
            for(int i=0;i<measured.length();i++)assertTrue("Invalid input latency",measured.getJSONObject(i).getDouble("ms")>=0);
            String label=InstrumentationRegistry.getArguments().getString("evidence","probe");assertTrue(label.matches("[a-z-]+"));
            File target=new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getExternalFilesDir(null),"ui-input-"+label+".json");
            try(FileOutputStream out=new FileOutputStream(target)){out.write(raw.getBytes(StandardCharsets.UTF_8));}
            System.out.println("UI_INPUT_"+label+" "+raw);
            assertEquals("1",js("document.querySelectorAll('[data-testid=nokia-launcher]').length"));
            js("window.dispatchEvent(new Event('nokia-home-request'))");
        }
    }
    @Test public void repeatedInteractionHasOneScrollOwnerAndStableChrome() throws Exception {
        assertEquals("com.nokialauncher.uismoke",InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName());
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            web=DeviceWebView.await(scenario);ready("!!document.querySelector('.onboarding-coach,.lcd-home,[data-tone-choice=skip]')");
            js("document.querySelector('.onboarding-coach__skip')?.click()");
            ready("(()=>{document.querySelector('[data-tone-choice=skip]')?.click();document.querySelector('[data-notice-dismiss]')?.click();return !!document.querySelector('[data-testid=home-dumb-lock]')&&!document.querySelector('.onboarding-coach')})()");
            js("window.__stability={scroll:[],frames:[],mutations:[]};window.__phase='idle';window.__oldScroll=Element.prototype.scrollTo;Element.prototype.scrollTo=function(o){if(this.classList.contains('lcd-list'))window.__stability.scroll.push({time:performance.now(),phase:window.__phase,top:o?.top,behavior:o?.behavior,before:this.scrollTop});return window.__oldScroll.apply(this,arguments)};window.__sample=(kind,t)=>{let f=document.querySelector('.dm-footer'),b=document.querySelector('.dm-step-body');if(f)window.__stability[kind].push({time:t,phase:window.__phase,footer:f.getBoundingClientRect().height,footerTop:f.getBoundingClientRect().top,opacity:b?Number(getComputedStyle(b).opacity):null,step:document.querySelector('.dumb-mode')?.dataset.step})};window.__record=true;window.__raf=t=>{if(!window.__record)return;window.__sample('frames',t);requestAnimationFrame(window.__raf)};requestAnimationFrame(window.__raf);window.__mo=new MutationObserver(()=>window.__sample('mutations',performance.now()));window.__mo.observe(document.querySelector('[data-testid=nokia-launcher]'),{subtree:true,childList:true})");
            ready("(()=>{document.querySelector('[data-tone-choice=skip]')?.click();document.querySelector('[data-notice-dismiss]')?.click();Array.from(document.querySelectorAll('.lcd-home .lcd-softkeys button')).find(b=>b.textContent==='Settings')?.click();return !!document.querySelector('[data-testid=screen-settings] [role=slider]')})()");SystemClock.sleep(150);
            js("window.__phase='rail';document.querySelector('[role=slider]').focus()");
            for(int i=0;i<3;i++){js("document.querySelector('[role=slider]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))");SystemClock.sleep(35);}
            js("document.querySelector('[role=slider]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
            SystemClock.sleep(500);
            js("window.dispatchEvent(new Event('nokia-home-request'))");ready("(()=>{document.querySelector('[data-notice-dismiss]')?.click();document.querySelector('[data-tone-choice=skip]')?.click();return !!document.querySelector('[data-testid=home-dumb-lock]')})()");
            click("[data-testid=home-dumb-lock]");ready("!!document.querySelector('.dm-app-row input:not(:disabled)')");
            js("(()=>{let c=document.querySelector('.dm-app-row input:not(:disabled)');if(!c.checked)c.click();window.__phase='setup'})()");
            for(int i=0;i<8;i++){
                action("Continue");ready("document.querySelector('.dumb-mode')?.dataset.step==='confirm'");SystemClock.sleep(190);
                action("Back");ready("document.querySelector('.dumb-mode')?.dataset.step==='choose'");SystemClock.sleep(60);
            }
            js("window.__record=false;window.__mo.disconnect();Element.prototype.scrollTo=window.__oldScroll");
            String raw=new JSONTokener(js("JSON.stringify(window.__stability)")).nextValue().toString();
            String label=InstrumentationRegistry.getArguments().getString("evidence","probe");assertTrue(label.matches("[a-z-]+"));
            File target=new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getExternalFilesDir(null),"ui-stability-"+label+".json");
            try(FileOutputStream out=new FileOutputStream(target)){out.write(raw.getBytes(StandardCharsets.UTF_8));}
            JSONObject summary=new JSONObject(new JSONTokener(js("JSON.stringify((()=>{let a=window.__stability;let h=a.mutations.filter(x=>x.phase==='setup').map(x=>x.footer);let f=a.frames.filter(x=>x.phase==='setup'&&x.opacity!==null);return {railWrites:a.scroll.filter(x=>x.phase==='rail').length,footerShift:Math.max(...h)-Math.min(...h),fadedFrames:f.filter(x=>x.opacity<.95).length,minOpacity:Math.min(...f.map(x=>x.opacity)),samples:f.length}})())")).nextValue().toString());
            System.out.println("UI_STABILITY_"+label+" "+summary);
            assertEquals("A rail jump must have one scroll writer",1,summary.getInt("railWrites"));
            assertTrue("Busy state must not change footer height: "+summary,summary.getDouble("footerShift")<=1);
            assertEquals("Step content must never blink out during entry",0,summary.getInt("fadedFrames"));
        }
    }
}
