package com.nokialauncher;

import android.content.Intent;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.webkit.TracingConfig;
import android.webkit.TracingController;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.filters.SdkSuppress;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;
import static org.junit.Assert.*;

/** Diagnostic only: not a latency benchmark. No purchase, permissions or user data. */
@SdkSuppress(minSdkVersion=28)
public class HomeChromiumTraceTest {
    private String js(ActivityScenario<MainActivity> scenario,String script) throws Exception {
        CountDownLatch done=new CountDownLatch(1);
        java.util.concurrent.atomic.AtomicReference<String> result=new java.util.concurrent.atomic.AtomicReference<>();
        scenario.onActivity(activity->activity.getBridge().getWebView().evaluateJavascript(script,value->{result.set(value);done.countDown();}));
        assertTrue("Diagnostic JS timed out",done.await(5,TimeUnit.SECONDS));
        return result.get();
    }
    private String shell(String command) throws Exception {
        try(ParcelFileDescriptor descriptor=InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command);
            FileInputStream input=new FileInputStream(descriptor.getFileDescriptor());
            java.io.ByteArrayOutputStream output=new java.io.ByteArrayOutputStream()) {
            byte[] buffer=new byte[4096];int count;
            while((count=input.read(buffer))!=-1)output.write(buffer,0,count);
            return output.toString("UTF-8");
        }
    }

    @Test public void recordRealHomeCompositorWaits() throws Exception {
        DeviceTestScope.requireOffline();
        android.content.Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("com.nokialauncher",context.getPackageName());
        Intent home=new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).setPackage(context.getPackageName());
        ExecutorService writer=Executors.newSingleThreadExecutor();
        CountDownLatch closed=new CountDownLatch(1);
        File file=new File(context.getExternalFilesDir(null),"owner-home-chromium-trace.json");
        FileOutputStream output=new FileOutputStream(file) {
            @Override public void close() throws IOException {try{super.close();}finally{closed.countDown();}}
        };
        AtomicBoolean started=new AtomicBoolean();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(home)) {
            DeviceWebView.await(scenario);
            String savedAppearance=js(scenario,"localStorage.getItem('nokia-launcher.appearance.v1')");
            try {
            String skin=InstrumentationRegistry.getArguments().getString("skin", "nokia");
            assertTrue(skin.equals("nokia")||skin.equals("sidephone"));
            long skinDeadline=SystemClock.uptimeMillis()+15000;
            String expected=org.json.JSONObject.quote(skin);
            String choose="(()=>{document.querySelector('[data-notice-dismiss]')?.click();document.querySelector('[data-tone-choice=skip]')?.click();Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Skip guide'))?.click();const choice=document.querySelector('[data-testid=appearance-"+skin+" ]');if(choice){choice.click();return document.querySelector('.nokia-launcher')?.dataset.appearance??null;}const row=document.querySelector('.lcd-list-row.is-customization');if(row){row.click();return null;}Array.from(document.querySelectorAll('.lcd-home .lcd-softkeys button')).find(b=>b.textContent.trim()==='Settings')?.click();return null;})()";
            String observed=null;
            do {observed=js(scenario,choose);if(expected.equals(observed))break;SystemClock.sleep(100);}while(SystemClock.uptimeMillis()<skinDeadline);
            assertEquals("The measured appearance must be explicit; stored="+js(scenario,"localStorage.getItem('nokia-launcher.appearance.v1')"),expected,observed);
            js(scenario,"Array.from(document.querySelectorAll('.lcd-list-softkeys button')).find(b=>b.textContent.trim()==='Back')?.click()");
            SystemClock.sleep(100);
            js(scenario,"Array.from(document.querySelectorAll('.lcd-list-softkeys button')).find(b=>b.textContent.trim()==='Exit')?.click()");
            shell("am start -W -a android.intent.action.MAIN -c android.intent.category.HOME -p com.nokialauncher");
            AtomicBoolean focused=new AtomicBoolean();
            scenario.onActivity(activity->focused.set(activity.hasWindowFocus()));
            assertTrue("The measured MAIN window must have focus",focused.get());
            assertEquals("Only one hardware Home frame may be mounted", "1",
                js(scenario,"document.querySelectorAll('[data-testid=nokia-launcher]').length"));
            assertEquals("Native frame must fill all four viewport corners", "true",
                js(scenario,"(()=>{const r=document.querySelector('.nokia-launcher');return r.dataset.nativeDisplay==='true'&&[[1,1],[innerWidth-2,1],[1,innerHeight-2],[innerWidth-2,innerHeight-2]].every(([x,y])=>!!document.elementFromPoint(x,y)?.closest('.nokia-launcher'))})()"));
            System.out.println("MEASURED_SKIN="+skin);
            AtomicBoolean covered=new AtomicBoolean(true);
            long until=SystemClock.uptimeMillis()+15000;
            do {
                scenario.onActivity(activity->covered.set(activity.findViewById(android.R.id.content).findViewWithTag("nokia-startup-cover")!=null));
                if(!covered.get())break;
                SystemClock.sleep(100);
            }while(SystemClock.uptimeMillis()<until);
            assertFalse("Packaged visual content did not become ready",covered.get());
            if(InstrumentationRegistry.getArguments().getString("captureVisual", "false").equals("true")) {
                SystemClock.sleep(250); // Outside the measured/trace window, after cover removal.
                android.graphics.Bitmap screenshot=InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot();
                assertNotNull(screenshot);
                try(FileOutputStream image=new FileOutputStream(new File(context.getExternalFilesDir(null),"owner-rim-visual.png"))) {
                    assertTrue(screenshot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,image));
                } finally {screenshot.recycle();}
            }
            String diagnosticStyle=InstrumentationRegistry.getArguments().getString("diagnosticStyle", "");
            assertTrue("Unknown diagnostic variant",diagnosticStyle.isEmpty() || diagnosticStyle.equals("no-rim-mask") || diagnosticStyle.equals("clip-rim"));
            if(!diagnosticStyle.isEmpty()) {
                CountDownLatch applied=new CountDownLatch(1);
                String css=diagnosticStyle.equals("no-rim-mask") ? ".nokia-shell-rim::before{content:none!important}" : "";
                String script=diagnosticStyle.equals("clip-rim") ?
                    "(()=>{const rim=document.querySelector('.nokia-shell-rim');const b=rim.getBoundingClientRect();const r=parseFloat(getComputedStyle(rim).borderTopLeftRadius);const w=b.width,h=b.height;const points=['0 0','100% 0','100% 100%','0 100%','0 0'];const inner=[];for(const [cx,cy,start] of [[r,r,180],[w-r,r,270],[w-r,h-r,0],[r,h-r,90]])for(let i=0;i<=16;i++){const a=(start+i*90/16)*Math.PI/180;inner.push(`${cx+(r-2)*Math.cos(a)}px ${cy+(r-2)*Math.sin(a)}px`)}inner.push(inner[0]);const s=document.createElement('style');s.textContent='.nokia-shell-rim::before{-webkit-mask:none!important;mask:none!important;clip-path:polygon(evenodd,'+points.concat(inner).join(',')+')}';document.head.append(s);return true})()" :
                    "(()=>{const s=document.createElement('style');s.textContent="+org.json.JSONObject.quote(css)+";document.head.append(s);return true})()";
                scenario.onActivity(activity->activity.getBridge().getWebView().evaluateJavascript(
                    script,
                    value->applied.countDown()));
                assertTrue(applied.await(5,TimeUnit.SECONDS));
                SystemClock.sleep(500);
            }
            shell("dumpsys gfxinfo com.nokialauncher reset");
            js(scenario,"(()=>{window.__ownerViewport=[];const record=(event)=>{if(window.__ownerViewport.length<256)window.__ownerViewport.push({event,t:performance.now(),w:innerWidth,h:innerHeight,vw:visualViewport?.width,vh:visualViewport?.height,visible:document.visibilityState})};for(const name of ['resize','nokia-home-request'])window.addEventListener(name,()=>record(name));document.addEventListener('visibilitychange',()=>record('visibility'));record('start');return true})()");
            if(!InstrumentationRegistry.getArguments().getString("traceEnabled", "true").equals("false")) InstrumentationRegistry.getInstrumentation().runOnMainSync(()->{
                assertFalse("Do not replace another active tracing session",TracingController.getInstance().isTracing());
                TracingController.getInstance().start(new TracingConfig.Builder()
                    .addCategories(TracingConfig.CATEGORIES_ANDROID_WEBVIEW,TracingConfig.CATEGORIES_RENDERING,
                        TracingConfig.CATEGORIES_INPUT_LATENCY,TracingConfig.CATEGORIES_WEB_DEVELOPER)
                    .setTracingMode(TracingConfig.RECORD_CONTINUOUSLY).build());
                started.set(true);
            });
            int cycles=Integer.parseInt(InstrumentationRegistry.getArguments().getString("cycles", "20"));
            assertTrue("Only bounded diagnostic cycles",cycles>=0&&cycles<=30);
            boolean compareLayer=InstrumentationRegistry.getArguments().getString("compareHardwareLayer", "false").equals("true");
            String[] phases=compareLayer?new String[]{"none-a","hardware","none-b"}:new String[]{"current"};
            for(String phase:phases) {
            if(compareLayer) {
                scenario.onActivity(activity->activity.getBridge().getWebView().setLayerType(
                    phase.equals("hardware")?android.view.View.LAYER_TYPE_HARDWARE:android.view.View.LAYER_TYPE_NONE,null));
                shell("am start -W -a android.settings.SETTINGS");
                SystemClock.sleep(250);
                shell("am start -W -a android.intent.action.MAIN -c android.intent.category.HOME -p com.nokialauncher");
                SystemClock.sleep(500);
                shell("dumpsys gfxinfo com.nokialauncher reset");
            }
            for(int cycle=0;cycle<cycles;cycle++) {
                shell("am start -W -a android.settings.SETTINGS");
                SystemClock.sleep(250);
                shell("am start -W -a android.intent.action.MAIN -c android.intent.category.HOME -p com.nokialauncher");
                SystemClock.sleep(350);
            }
            if(compareLayer) {
                try(FileOutputStream frames=new FileOutputStream(new File(context.getExternalFilesDir(null),"owner-layer-"+phase+".txt"))) {
                    frames.write(shell("dumpsys gfxinfo com.nokialauncher framestats").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                }
            }
            }
            try(ParcelFileDescriptor descriptor=InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand("dumpsys gfxinfo com.nokialauncher framestats");
                FileInputStream input=new FileInputStream(descriptor.getFileDescriptor());
                FileOutputStream frames=new FileOutputStream(new File(context.getExternalFilesDir(null),"owner-home-trace-frames.txt"))) {
                byte[] buffer=new byte[4096];int count;
                while((count=input.read(buffer))!=-1)frames.write(buffer,0,count);
            }
            String viewport=js(scenario,"JSON.stringify({skin:document.querySelector('.nokia-launcher')?.dataset.appearance,events:window.__ownerViewport})");
            try(FileOutputStream metadata=new FileOutputStream(new File(context.getExternalFilesDir(null),"owner-home-viewport.json"))) {
                metadata.write(((String)new org.json.JSONTokener(viewport).nextValue()).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            }
            String activities=shell("dumpsys activity activities");
            java.util.regex.Matcher records=java.util.regex.Pattern.compile("(?m)^\\s*\\* Hist\\s+#\\d+: ActivityRecord\\{([0-9a-f]+) u\\d+ com\\.nokialauncher/\\.MainActivity[}\\s]").matcher(activities);
            java.util.Set<String> ids=new java.util.HashSet<>();
            while(records.find())ids.add(records.group(1));
            try(FileOutputStream tasks=new FileOutputStream(new File(context.getExternalFilesDir(null),"owner-home-tasks.txt"))) {
                tasks.write(activities.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            }
            assertEquals("Home must retain exactly one MainActivity",1,ids.size());
            } finally {
                js(scenario,"(()=>{const v="+savedAppearance+";v===null?localStorage.removeItem('nokia-launcher.appearance.v1'):localStorage.setItem('nokia-launcher.appearance.v1',v);return true})()");
            }
        } finally {
            if(started.get()) {
                InstrumentationRegistry.getInstrumentation().runOnMainSync(()->assertTrue(TracingController.getInstance().stop(output,writer)));
                assertTrue("Chromium trace flush timed out",closed.await(20,TimeUnit.SECONDS));
            } else output.close();
            writer.shutdown();
        }
        if(started.get())assertTrue(file.length()>100);
        System.out.println("CHROMIUM_TRACE_SAVED bytes="+file.length()+"; diagnostic only, no performance pass claim");
    }
}
