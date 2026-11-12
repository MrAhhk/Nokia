package com.nokialauncher;

import android.app.Activity;
import android.os.Bundle;
import android.text.InputType;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.view.inputmethod.InputMethodManager;

/** A local empty editor for real InputConnection checks; no network or personal content. */
public class AuditEditorActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);
        TextView title=new TextView(this);title.setText("Nokia performance test · synthetic text only");root.addView(title);
        EditText editor=new EditText(this);editor.setHint("Audit synthetic input");
        editor.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        root.addView(editor,new LinearLayout.LayoutParams(-1,300));setContentView(root);
        editor.requestFocus();editor.postDelayed(()->((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).showSoftInput(editor,InputMethodManager.SHOW_IMPLICIT),250);
        if (getIntent().getBooleanExtra("chooseIme", false)) editor.postDelayed(
            () -> ((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).showInputMethodPicker(), 800);
    }
}
