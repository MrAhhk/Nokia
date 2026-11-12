package com.nokialauncher.dumbmode;
import org.junit.Test;import static org.junit.Assert.*;
public class DumbModeDismissPolicyTest {
 @Test public void closesOnlyWindowOrBubbleControls(){
  assertTrue(DumbModeDismissPolicy.isCloseControl("android:id/close_window",null));
  assertTrue(DumbModeDismissPolicy.isCloseControl(null,"Close floating window"));
  assertTrue(DumbModeDismissPolicy.isCloseControl(null,"Dismiss bubble"));
  assertFalse(DumbModeDismissPolicy.isCloseControl("com.example:id/delete_conversation","Delete conversation"));
  assertFalse(DumbModeDismissPolicy.isCloseControl("com.android.systemui:id/clear_all","Clear all"));
  assertFalse(DumbModeDismissPolicy.isCloseControl(null,"Close account"));
 }
 @Test public void exactCloseNamesCannotMatchDestructiveSuffixes(){
  assertFalse(DumbModeDismissPolicy.isCloseControl("android:id/close_window_and_delete",null));
  assertFalse(DumbModeDismissPolicy.isCloseControl(null,"Dismiss bubble and delete chat"));
  assertTrue(DumbModeDismissPolicy.isCloseControl("com.oplus.zoomwindow:id/zoom_close_button",null));
 }
}
