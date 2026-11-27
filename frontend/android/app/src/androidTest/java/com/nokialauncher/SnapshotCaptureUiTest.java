package com.nokialauncher;

import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/** Native cover handshake and lifecycle cleanup for visible Home clean-plate capture. */
public class SnapshotCaptureUiTest {
    private String evaluate(WebView web,String code) throws Exception {
        CountDownLatch done=new CountDownLatch(1);AtomicReference<String> result=new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->web.evaluateJavascript(code,value->{result.set(value);done.countDown();}));
        assertTrue(done.await(5,TimeUnit.SECONDS));return result.get();
    }
    private String prepare(ActivityScenario<MainActivity> scenario,WebView web) throws Exception {
        CountDownLatch done=new CountDownLatch(1);AtomicReference<String> result=new AtomicReference<>();
        scenario.onActivity(activity->activity.prepareIdleCover(web,value->{result.set(value);done.countDown();}));
        assertTrue("Cover request must finish",done.await(3,TimeUnit.SECONDS));return result.get();
    }
    @Test public void acknowledgedCoverIsRemovedAfterRestoredWebViewDraws() throws Exception {
        DeviceTestScope.requireOffline();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            WebView web=DeviceWebView.await(scenario);
            evaluate(web,"document.querySelector('.nokia-launcher')?.setAttribute('data-guide','native-cover-test')");
            SystemClock.sleep(250);
            int[] children={0};scenario.onActivity(a->children[0]=((ViewGroup)a.getWindow().getDecorView()).getChildCount());
            assertEquals("capture-covered",prepare(scenario,web));
            scenario.onActivity(a->assertEquals(children[0]+1,((ViewGroup)a.getWindow().getDecorView()).getChildCount()));
            evaluate(web,"document.querySelector('.nokia-launcher')?.removeAttribute('data-startup-plate')");
            CountDownLatch released=new CountDownLatch(1);
            scenario.onActivity(a->a.releaseIdleCover(web,status->{assertEquals("capture-uncovered",status);released.countDown();}));
            assertTrue(released.await(2,TimeUnit.SECONDS));
            scenario.onActivity(a->assertEquals(children[0],((ViewGroup)a.getWindow().getDecorView()).getChildCount()));
        }
    }
    @Test public void stoppedActivityRejectsNewCoverAndRetiresExistingPixels() throws Exception {
        DeviceTestScope.requireOffline();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            WebView web=DeviceWebView.await(scenario);
            evaluate(web,"document.querySelector('.nokia-launcher')?.setAttribute('data-guide','native-cover-test')");
            SystemClock.sleep(250);
            int[] children={0};scenario.onActivity(a->children[0]=((ViewGroup)a.getWindow().getDecorView()).getChildCount());
            assertEquals("capture-covered",prepare(scenario,web));
            scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED);
            assertEquals("not_ready",prepare(scenario,web));
            scenario.onActivity(a->assertEquals(children[0],((ViewGroup)a.getWindow().getDecorView()).getChildCount()));
        }
    }
}
