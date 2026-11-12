package com.nokialauncher;

import android.content.Intent;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.junit.Test;
import static org.junit.Assert.*;

/** Actual Android multi-pointer events through Chromium, isolated offline package only. */
public class PhysicalKeyFeedbackTest {
    private String js(ActivityScenario<MainActivity> scenario,String expression) throws Exception {
        CountDownLatch done=new CountDownLatch(1);AtomicReference<String> result=new AtomicReference<>();
        scenario.onActivity(a->a.getBridge().getWebView().evaluateJavascript(expression,v->{result.set(v);done.countDown();}));
        assertTrue(done.await(8,TimeUnit.SECONDS));return result.get();
    }
    private void await(ActivityScenario<MainActivity> scenario,String expression,String expected) throws Exception {
        long deadline=SystemClock.uptimeMillis()+5000;
        while(!expected.equals(js(scenario,expression))) {
            assertTrue("Expected UI state: "+expected,SystemClock.uptimeMillis()<deadline);SystemClock.sleep(25);
        }
    }
    private float[] center(ActivityScenario<MainActivity> scenario,String selector) throws Exception {
        String encoded=js(scenario,"JSON.stringify((()=>{const r=document.querySelector('"+selector+"').getBoundingClientRect();return [(r.x+r.width/2)*devicePixelRatio,(r.y+r.height/2)*devicePixelRatio]})())");
        JSONArray xy=new JSONArray(new org.json.JSONTokener(encoded).nextValue().toString());
        return new float[]{(float)xy.getDouble(0),(float)xy.getDouble(1)};
    }
    private void touch(ActivityScenario<MainActivity> scenario,long start,int action,int[] ids,float[]... points) {
        MotionEvent.PointerProperties[] properties=new MotionEvent.PointerProperties[ids.length];
        MotionEvent.PointerCoords[] coords=new MotionEvent.PointerCoords[ids.length];
        for(int i=0;i<ids.length;i++) {
            properties[i]=new MotionEvent.PointerProperties();properties[i].id=ids[i];properties[i].toolType=MotionEvent.TOOL_TYPE_FINGER;
            coords[i]=new MotionEvent.PointerCoords();coords[i].x=points[i][0];coords[i].y=points[i][1];coords[i].pressure=1;coords[i].size=1;
        }
        MotionEvent event=MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,ids.length,properties,coords,0,0,1,1,0,0,InputDevice.SOURCE_TOUCHSCREEN,0);
        if(systemDelivery) {
            int[] location=new int[2];scenario.onActivity(a->a.getBridge().getWebView().getLocationOnScreen(location));
            event.offsetLocation(location[0],location[1]);
            boolean injected=InstrumentationRegistry.getInstrumentation().getUiAutomation().injectInputEvent(event,true);
            if(event.getActionMasked()!=MotionEvent.ACTION_CANCEL)assertTrue("Android rejected injected action "+event.getActionMasked()+" count "+ids.length,injected);
        } else scenario.onActivity(a->a.getBridge().getWebView().dispatchTouchEvent(event));
        event.recycle();
    }
    @Test public void unlimitedPointerOwnershipWithMechanicalRelease() throws Exception { exercise(false); }
    @Test public void systemDeliveredPointersAndScreenEdges() throws Exception { exercise(true); }

    private boolean systemDelivery;
    private void exercise(boolean throughSystem) throws Exception {
        DeviceTestScope.requireOffline();
        String pkg=InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName();
        assertEquals("com.nokialauncher.uismoke",pkg);
        systemDelivery=throughSystem;
        java.util.List<String> nativeEvents=new java.util.concurrent.CopyOnWriteArrayList<>();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).setPackage(pkg))) {
            scenario.onActivity(a->a.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
            DeviceWebView.await(scenario);
            await(scenario,"!!document.querySelector('.physical-number')","true");
            if(throughSystem) {
                java.util.concurrent.atomic.AtomicBoolean focused=new java.util.concurrent.atomic.AtomicBoolean();
                long focusDeadline=SystemClock.uptimeMillis()+5000;
                do {scenario.onActivity(a->focused.set(a.hasWindowFocus()));if(focused.get())break;SystemClock.sleep(25);}while(SystemClock.uptimeMillis()<focusDeadline);
                assertTrue("Real input dispatch requires a focused/unlocked test window",focused.get());
            }
            scenario.onActivity(a->a.getBridge().getWebView().setOnTouchListener((v,e)->{
                if(nativeEvents.size()<128)nativeEvents.add(e.getActionMasked()+":"+e.getPointerCount());return false;
            }));
            js(scenario,"document.querySelector('[data-notice-dismiss]')?.click();document.querySelector('[data-tone-choice=skip]')?.click();Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Skip guide'))?.click()");
            float[][] points=new float[5][];
            for(int i=0;i<5;i++)points[i]=center(scenario,"[data-testid=keypad-btn-"+(i+1)+"]");
            String resting=js(scenario,"getComputedStyle(document.querySelector('[data-testid=keypad-btn-2] .physical-key__face')).transform");
            long start=SystemClock.uptimeMillis();
            try {
                for(int count=1;count<=points.length;count++) {
                    int action=count==1?MotionEvent.ACTION_DOWN:MotionEvent.ACTION_POINTER_DOWN|((count-1)<<MotionEvent.ACTION_POINTER_INDEX_SHIFT);
                    touch(scenario,start,action,java.util.stream.IntStream.range(0,count).toArray(),java.util.Arrays.copyOf(points,count));
                    await(scenario,"document.querySelectorAll('[data-pressed=true]').length",Integer.toString(count));
                }
                SystemClock.sleep(140); // allow the short mechanical press, not a loading delay
                assertEquals("5",js(scenario,"document.querySelectorAll('[data-pressed=true]').length"));
                System.out.println("FIVE_CAP_TRANSFORMS "+js(scenario,"Array.from(document.querySelectorAll('[data-pressed=true] .physical-key__face')).map(e=>getComputedStyle(e).transform)"));
                assertEquals("true",js(scenario,"Array.from(document.querySelectorAll('[data-pressed=true] .physical-key__face')).every(e=>{const m=new DOMMatrix(getComputedStyle(e).transform);return m.m42>=2.9&&m.m22<=.951})"));
                for(int count=points.length;count>=1;count--) {
                    int action=count==1?MotionEvent.ACTION_UP:MotionEvent.ACTION_POINTER_UP|((count-1)<<MotionEvent.ACTION_POINTER_INDEX_SHIFT);
                    touch(scenario,start,action,java.util.stream.IntStream.range(0,count).toArray(),java.util.Arrays.copyOf(points,count));
                    await(scenario,"document.querySelectorAll('[data-pressed=true]').length",Integer.toString(count-1));
                }
                for(int i=0;i<20;i++) {
                    long now=SystemClock.uptimeMillis();touch(scenario,now,MotionEvent.ACTION_DOWN,new int[]{0},points[1]);
                    await(scenario,"document.querySelector('[data-testid=keypad-btn-2]').dataset.pressed==='true'","true");
                    touch(scenario,now,MotionEvent.ACTION_UP,new int[]{0},points[1]);
                    await(scenario,"document.querySelectorAll('[data-pressed=true]').length","0");
                }
                long released=SystemClock.uptimeMillis();
                await(scenario,"getComputedStyle(document.querySelector('[data-testid=keypad-btn-2] .physical-key__face')).transform",resting);
                assertTrue("Release must settle without an animation queue",SystemClock.uptimeMillis()-released<400);
                assertEquals("true",js(scenario,"(()=>{const root=document.querySelector('.nokia-launcher'),r=root.getBoundingClientRect();return r.x===0&&r.y===0&&Math.abs(r.width-innerWidth)<1&&Math.abs(r.height-innerHeight)<1&&getComputedStyle(root).borderTopLeftRadius==='0px'&&getComputedStyle(root.querySelector('.nokia-shell-rim')).display!=='none'&&Math.abs(parseFloat(getComputedStyle(root.querySelector('.nokia-shell-rim')).borderBottomLeftRadius)-(window.__nokiaDisplayCorners?.radiiPx[3]||0)/devicePixelRatio)<.5})()"));
            } finally {
                System.out.println("INPUT_DELIVERY "+(throughSystem?"system":"webview")+" "+nativeEvents);
                java.io.File report=new java.io.File(InstrumentationRegistry.getInstrumentation().getTargetContext().getExternalFilesDir(null),"pointer-delivery-"+(throughSystem?"system":"webview")+".txt");
                try(java.io.FileOutputStream out=new java.io.FileOutputStream(report)) { out.write(nativeEvents.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
                touch(scenario,start,MotionEvent.ACTION_CANCEL,new int[]{0},points[0]);
                scenario.onActivity(a->a.getBridge().getWebView().setOnTouchListener(null));
            }
            js(scenario,"window.dispatchEvent(new Event('nokia-home-request'))");
            await(scenario,"!!document.querySelector('[data-testid=screen-home]')","true");
            js(scenario,"document.querySelector('[data-notice-dismiss]')?.click()");
            await(scenario,"(()=>{document.querySelector('[data-notice-dismiss]')?.click();return !document.querySelector('[data-home-notice]')})()","true");
            js(scenario,"document.querySelector('[aria-label=\"Settings or Back\"]').click()");
            await(scenario,"!!document.querySelector('[data-testid=screen-settings]')","true");
            js(scenario,"Array.from(document.querySelectorAll('.lcd-list-row')).find(e=>e.textContent.includes('Customization'))?.click()");
            await(scenario,"!!document.querySelector('[data-testid=screen-customization]')","true");
            assertEquals("false",js(scenario,"!!document.querySelector('[data-testid=open-display-fit]')"));
            String originalAppearance=js(scenario,"document.querySelector('.nokia-launcher').dataset.appearance");
            String originalPreference=js(scenario,"localStorage.getItem('nokia-launcher.appearance.v1')");
            try {
                for(String appearance:new String[]{"sidephone","nokia"}) {
                    js(scenario,"document.querySelector('[data-testid=appearance-"+appearance+"]').click()");
                    await(scenario,"document.querySelector('.nokia-launcher').dataset.appearance",org.json.JSONObject.quote(appearance));
                    assertEquals("true",js(scenario,"(()=>{const root=document.querySelector('.nokia-launcher'),r=root.getBoundingClientRect();return Math.abs(r.width-innerWidth)<1&&Math.abs(r.height-innerHeight)<1&&getComputedStyle(root).borderTopLeftRadius==='0px'&&getComputedStyle(root.querySelector('.nokia-shell-rim')).display!=='none'&&Math.abs(parseFloat(getComputedStyle(root.querySelector('.nokia-shell-rim')).borderBottomLeftRadius)-(window.__nokiaDisplayCorners?.radiiPx[3]||0)/devicePixelRatio)<.5})()"));
                }
            } finally {
                js(scenario,"document.querySelector('[data-testid=appearance-'+"+originalAppearance+"]').click()");
                js(scenario,"(()=>{const old="+originalPreference+";if(old===null)localStorage.removeItem('nokia-launcher.appearance.v1');else localStorage.setItem('nokia-launcher.appearance.v1',old)})()");
            }
        }
    }
}
