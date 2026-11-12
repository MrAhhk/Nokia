package com.nokialauncher;

import android.os.Looper;
import android.service.notification.StatusBarNotification;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;
import static org.junit.Assert.*;

public class NotificationRefreshTest {
    @Test public void notificationBurstNeverQueriesBinderOnMainOrQueuesEveryEvent() throws Exception {
        CountDownLatch entered=new CountDownLatch(1), unblock=new CountDownLatch(1), published=new CountDownLatch(1);
        AtomicBoolean queriedMain=new AtomicBoolean();AtomicInteger reads=new AtomicInteger();
        NokiaNotificationListener listener=new NokiaNotificationListener() {
            @Override public StatusBarNotification[] getActiveNotifications() {
                queriedMain.set(queriedMain.get() || Looper.myLooper()==Looper.getMainLooper());
                reads.incrementAndGet();entered.countDown();
                try { if(!unblock.await(3,TimeUnit.SECONDS))throw new AssertionError("query stalled"); }
                catch(InterruptedException e){Thread.currentThread().interrupt();}
                return new StatusBarNotification[0];
            }
        };
        NokiaNotificationListener.NotificationCountListener observer=(counts,total)->published.countDown();
        NokiaNotificationListener.setCountListener(observer);
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(listener::onListenerConnected);
            assertTrue(entered.await(2,TimeUnit.SECONDS));
            InstrumentationRegistry.getInstrumentation().runOnMainSync(()->{
                for(int i=0;i<1000;i++)listener.onNotificationPosted(null);
            });
            assertFalse("blocking service query on UI",queriedMain.get());
            unblock.countDown();assertTrue(published.await(3,TimeUnit.SECONDS));
            assertTrue("burst should coalesce to at most current and latest read",reads.get()<=2);
        } finally {
            unblock.countDown();
            InstrumentationRegistry.getInstrumentation().runOnMainSync(listener::onDestroy);
            NokiaNotificationListener.clearCountListener(observer);
        }
    }
}
