package com.nokialauncher;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

/** Owner-authorized device flow. Captures one temporary photo and one SILENT 2s
 * video locally; deletes only the exact returned test URIs and restores catalog.
 * No upload, payment, microphone grant or existing-media deletion.
 */
public class CameraCaptureAuditTest {
    private static final class ObservedCall extends com.getcapacitor.PluginCall {
        String result;
        ObservedCall(String method) { super(null,"LauncherApps","-1",method,new com.getcapacitor.JSObject()); }
        @Override public void reject(String reason) { result=reason; }
        @Override public void resolve(com.getcapacitor.JSObject value) { result="resolved"; }
    }

    private void cancelledPermissionDoesNotReopen(MainActivity activity) {
        try {
            LauncherAppsPlugin plugin=(LauncherAppsPlugin)activity.getBridge().getPlugin("LauncherApps").getInstance();
            java.lang.reflect.Field owner=LauncherAppsPlugin.class.getDeclaredField("cameraController");owner.setAccessible(true);
            com.nokialauncher.camera.BuiltInCameraController controller=(com.nokialauncher.camera.BuiltInCameraController)owner.get(plugin);
            ObservedCall pending=new ObservedCall("startVideo"),stop=new ObservedCall("stopCamera");
            controller.prepareVideoPermission(pending);
            controller.stopCamera(stop);
            assertEquals("resolved",stop.result);
            controller.startVideoAfterPermission(pending,false);
            assertEquals("video_recording_cancelled",pending.result);
            java.lang.reflect.Field preview=controller.getClass().getDeclaredField("previewView");preview.setAccessible(true);
            assertNull("A late permission callback must not resurrect the preview",preview.get(controller));
        } catch(ReflectiveOperationException error) {throw new AssertionError(error);}
    }
    private WebView web;
    private String js(String code) throws Exception {
        CountDownLatch done=new CountDownLatch(1);AtomicReference<String> value=new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->web.evaluateJavascript(code,r->{value.set(r);done.countDown();}));
        assertTrue(done.await(5,TimeUnit.SECONDS));return value.get();
    }
    private void ready(String condition) throws Exception {
        long end=SystemClock.uptimeMillis()+15000;
        do{if("true".equals(js(condition)))return;SystemClock.sleep(80);}while(SystemClock.uptimeMillis()<end);
        fail("Camera readiness: "+condition+" error="+js("window.__captureError"));
    }
    private JSONObject operation(String expression) throws Exception {
        js("window.__captureResult=null;window.__captureError=null;window.__captureStarted=performance.now();("+expression+").then(r=>window.__captureResult={...r,elapsedMs:performance.now()-window.__captureStarted}).catch(e=>window.__captureError=String(e.message||e))");
        if (expression.contains(".startCamera(")) DevicePermissions.allowCameraOnceIfPresent();
        ready("window.__captureResult!==null||window.__captureError!==null");
        assertEquals("Native camera operation failed","null",js("window.__captureError"));
        return new JSONObject(js("window.__captureResult"));
    }
    @Test public void photoAndSilentVideoFinalizeAndReturnResources() throws Exception {
        DeviceTestScope.requireOffline();Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        SharedPreferences prefs=context.getSharedPreferences("nokia_camera_catalog",0);String original=prefs.getString("media","[]");
        ArrayList<Uri> created=new ArrayList<>();
        android.content.Intent homeIntent = new android.content.Intent(android.content.Intent.ACTION_MAIN)
            .addCategory(android.content.Intent.CATEGORY_HOME).setPackage(context.getPackageName());
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(homeIntent)) {
            web=DeviceWebView.await(scenario);ready("!!document.querySelector('.lcd-home,.onboarding-coach')");
            js("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Skip guide'))?.click()");
            ready("(()=>{document.querySelector('[data-tone-choice=skip]')?.click();return !!document.querySelector('.lcd-home')})()");
            operation("Capacitor.Plugins.LauncherApps.startCamera({x:0,y:0,width:540,height:700,mode:'photo',lens:'back',grid:true})");
            JSONObject photo=operation("Capacitor.Plugins.LauncherApps.capturePhoto()");
            JSONObject image=photo.getJSONObject("media");created.add(Uri.parse(image.getString("uri")));
            assertEquals("photo",image.getString("type"));
            operation("Capacitor.Plugins.LauncherApps.showCameraMedia({..."+image.toString()+",x:0,y:0,width:540,height:700})");
            operation("Capacitor.Plugins.LauncherApps.hideCameraMedia()");
            operation("Capacitor.Plugins.LauncherApps.startCamera({x:0,y:0,width:540,height:700,mode:'video',lens:'back',grid:false})");
            // Always exercise resource loss, even if repeated OS permission denial
            // now returns synchronously without showing another permission dialog.
            scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED);
            // ColorOS rejects ActivityScenario's background start from STOPPED.
            // Return through the real explicit Home route used by our device probe.
            try (android.os.ParcelFileDescriptor command = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(
                    "am start -a android.intent.action.MAIN -c android.intent.category.HOME -p com.nokialauncher");
                 java.io.FileInputStream output = new java.io.FileInputStream(command.getFileDescriptor())) {
                byte[] buffer = new byte[1024]; while (output.read(buffer) != -1) { }
            }
            scenario.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED);
            js("window.__videoStart=null;Capacitor.Plugins.LauncherApps.startVideo().then(r=>window.__videoStart=r).catch(e=>window.__videoStart={error:String(e.message||e)})");
            DevicePermissions.denyIfPresent();ready("window.__videoStart!==null");
            assertEquals("Video start failed: "+js("window.__videoStart"),"null",js("window.__videoStart.error||null"));
            assertEquals("silent fallback after microphone denial","false",js("window.__videoStart.audioEnabled"));
            SystemClock.sleep(2000);
            JSONObject video=operation("Capacitor.Plugins.LauncherApps.stopVideo()");
            JSONObject movie=video.getJSONObject("media");created.add(Uri.parse(movie.getString("uri")));
            assertEquals("video",movie.getString("type"));assertTrue(movie.getLong("durationMs")>0);
            operation("Capacitor.Plugins.LauncherApps.stopCamera()");
            scenario.onActivity(this::cancelledPermissionDoesNotReopen);
            System.out.println("CAMERA_CAPTURE_PASS photoCallbackMs="+photo.getDouble("elapsedMs")+" videoFinalizeMs="+video.getDouble("elapsedMs")+" silent=true");
        } finally {
            for(Uri uri:created)context.getContentResolver().delete(uri,null,null);
            assertTrue("Restore original media catalog",prefs.edit().putString("media",original).commit());
        }
    }
}
