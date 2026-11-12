package com.nokialauncher;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.UiAutomation;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Rect;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.ArrayDeque;
import java.io.File;
import java.io.FileOutputStream;
import org.junit.Test;
import static org.junit.Assert.*;

public class ImeAuditTest {
    private UiAutomation ui;
    @Test public void actualImeFiveContactsForVisualTravelProbe() throws Exception {
        DeviceTestScope.requireOffline();
        ui=InstrumentationRegistry.getInstrumentation().getUiAutomation();
        AccessibilityServiceInfo info=ui.getServiceInfo();info.flags|=AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;ui.setServiceInfo(info);
        String selected=android.provider.Settings.Secure.getString(InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver(),"default_input_method");
        assertTrue("Expected main Nokia IME",selected!=null&&selected.startsWith("com.nokialauncher/")&&selected.endsWith("NokiaIME"));
        String testPackage=InstrumentationRegistry.getInstrumentation().getContext().getPackageName();
        InstrumentationRegistry.getInstrumentation().getTargetContext().startActivity(new Intent().setComponent(new ComponentName(testPackage,AuditEditorActivity.class.getName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK));
        long end=SystemClock.uptimeMillis()+7000;
        while(key("5")==null&&SystemClock.uptimeMillis()<end)SystemClock.sleep(40);
        MotionEvent.PointerProperties[] properties=new MotionEvent.PointerProperties[5];
        MotionEvent.PointerCoords[] coords=new MotionEvent.PointerCoords[5];
        for(int i=0;i<5;i++) {
            AccessibilityNodeInfo node=key(Integer.toString(i+1));assertNotNull("IME key "+(i+1),node);
            Rect rect=new Rect();node.getBoundsInScreen(rect);assertFalse(rect.isEmpty());
            properties[i]=new MotionEvent.PointerProperties();properties[i].id=i;properties[i].toolType=MotionEvent.TOOL_TYPE_FINGER;
            coords[i]=new MotionEvent.PointerCoords();coords[i].x=rect.centerX();coords[i].y=rect.centerY();coords[i].pressure=1;coords[i].size=1;
        }
        long start=SystemClock.uptimeMillis();
        try {
            for(int count=1;count<=5;count++) {
                int action=count==1?MotionEvent.ACTION_DOWN:MotionEvent.ACTION_POINTER_DOWN|((count-1)<<MotionEvent.ACTION_POINTER_INDEX_SHIFT);
                injectContacts(start,action,count,properties,coords);
            }
            // Deliberate visual probe only, not a latency measurement. The host
            // reads actual cap matrices from the real IME while contacts hold.
            System.out.println("IME_FIVE_CONTACTS_HELD");
            SystemClock.sleep(2200);
            for(int count=5;count>=1;count--) {
                int action=count==1?MotionEvent.ACTION_UP:MotionEvent.ACTION_POINTER_UP|((count-1)<<MotionEvent.ACTION_POINTER_INDEX_SHIFT);
                injectContacts(start,action,count,properties,coords);
            }
            SystemClock.sleep(500);
        } finally { injectContacts(start,MotionEvent.ACTION_CANCEL,1,properties,coords); }
    }
    private void injectContacts(long start,int action,int count,MotionEvent.PointerProperties[] properties,MotionEvent.PointerCoords[] coords) {
        MotionEvent event=MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,count,java.util.Arrays.copyOf(properties,count),java.util.Arrays.copyOf(coords,count),0,0,1,1,0,0,android.view.InputDevice.SOURCE_TOUCHSCREEN,0);
        try {boolean accepted=ui.injectInputEvent(event,true);if(action!=MotionEvent.ACTION_CANCEL)assertTrue(accepted);}finally{event.recycle();}
    }
    private AccessibilityNodeInfo find(AccessibilityNodeInfo root,String label,boolean editor) {
        if(root==null)return null;
        ArrayDeque<AccessibilityNodeInfo> nodes=new ArrayDeque<>();nodes.add(root);
        while(!nodes.isEmpty()) {
            AccessibilityNodeInfo n=nodes.removeFirst();
            if(editor && "android.widget.EditText".contentEquals(n.getClassName()))return n;
            if(!editor && (label.contentEquals(n.getContentDescription()==null?"":n.getContentDescription()) || label.contentEquals(n.getText()==null?"":n.getText())))return n;
            for(int i=0;i<n.getChildCount();i++){AccessibilityNodeInfo child=n.getChild(i);if(child!=null)nodes.add(child);}
        }
        return null;
    }
    private AccessibilityNodeInfo key(String label) {
        for(AccessibilityWindowInfo window:ui.getWindows())if(window.getType()==AccessibilityWindowInfo.TYPE_INPUT_METHOD){AccessibilityNodeInfo n=find(window.getRoot(),label,false);if(n!=null)return n;}
        return null;
    }
    private AccessibilityNodeInfo editor() {
        for(AccessibilityWindowInfo window:ui.getWindows())if(window.getType()==AccessibilityWindowInfo.TYPE_APPLICATION){AccessibilityNodeInfo n=find(window.getRoot(),"",true);if(n!=null)return n;}
        return null;
    }
    private void tap(AccessibilityNodeInfo node) {
        assertNotNull(node);Rect r=new Rect();node.getBoundsInScreen(r);assertFalse(r.isEmpty());
        long t=SystemClock.uptimeMillis();MotionEvent down=MotionEvent.obtain(t,t,MotionEvent.ACTION_DOWN,r.centerX(),r.centerY(),0),up=MotionEvent.obtain(t,t+30,MotionEvent.ACTION_UP,r.centerX(),r.centerY(),0);
        try { assertTrue(ui.injectInputEvent(down,true));SystemClock.sleep(30);assertTrue(ui.injectInputEvent(up,true)); }finally{down.recycle();up.recycle();}
    }
    @Test public void actualImeRetainsTwentyInputsAndSurvivesHideShow() throws Exception {
        DeviceTestScope.requireOffline();ui=InstrumentationRegistry.getInstrumentation().getUiAutomation();
        AccessibilityServiceInfo info=ui.getServiceInfo();info.flags|=AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;ui.setServiceInfo(info);
        String selected=android.provider.Settings.Secure.getString(InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver(),"default_input_method");
        assertTrue("Select the intended Nokia IME for this bounded test",selected!=null&&selected.contains("com.nokialauncher/")&&selected.endsWith("NokiaIME"));
        String testPackage=InstrumentationRegistry.getInstrumentation().getContext().getPackageName();
        InstrumentationRegistry.getInstrumentation().getTargetContext().startActivity(new Intent().setComponent(new ComponentName(testPackage,AuditEditorActivity.class.getName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK));
        long editorEnd=SystemClock.uptimeMillis()+5000;
        while(editor()==null&&SystemClock.uptimeMillis()<editorEnd)SystemClock.sleep(100);
        if(editor()!=null)tap(editor());
        long end=SystemClock.uptimeMillis()+15000;while(key("2")==null&&SystemClock.uptimeMillis()<end)SystemClock.sleep(100);
        if(key("2")==null) {
            try(FileOutputStream out=new FileOutputStream(new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getExternalFilesDir(null),"performance-ime-failure.png"))){ui.takeScreenshot().compress(android.graphics.Bitmap.CompressFormat.PNG,100,out);}
            StringBuilder windows=new StringBuilder();
            for(AccessibilityWindowInfo w:ui.getWindows())windows.append(" type=").append(w.getType()).append(" root=").append(w.getRoot());
            fail("Nokia keypad did not appear; editor="+editor()+" windows="+windows);
        }
        String digits="23456789234567892345",letters="adgjmptw";StringBuilder expected=new StringBuilder();
        long started=SystemClock.uptimeMillis();
        for(char digit:digits.toCharArray()){tap(key(String.valueOf(digit)));expected.append(letters.charAt(digit-'2'));SystemClock.sleep(40);}
        SystemClock.sleep(350);
        assertNotNull(editor());assertEquals("Real InputConnection lost/reordered text",expected.toString(),String.valueOf(editor().getText()));
        System.out.println("IME_ORDER_PASS inputs=20 totalIncludingTransportMs="+(SystemClock.uptimeMillis()-started));
        tap(key("*"));SystemClock.sleep(100);assertEquals(expected.substring(0,19),String.valueOf(editor().getText()));
        for(int i=0;i<5;i++) {
            long now=SystemClock.uptimeMillis();ui.injectInputEvent(new KeyEvent(now,now,KeyEvent.ACTION_DOWN,KeyEvent.KEYCODE_BACK,0),true);ui.injectInputEvent(new KeyEvent(now,now+20,KeyEvent.ACTION_UP,KeyEvent.KEYCODE_BACK,0),true);
            SystemClock.sleep(100);tap(editor());
            end=SystemClock.uptimeMillis()+5000;while(key("2")==null&&SystemClock.uptimeMillis()<end)SystemClock.sleep(100);
            assertNotNull("IME reopen "+i,key("2"));
        }
        try(FileOutputStream out=new FileOutputStream(new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getExternalFilesDir(null),"performance-ime.png"))){ui.takeScreenshot().compress(android.graphics.Bitmap.CompressFormat.PNG,100,out);}
    }
}
