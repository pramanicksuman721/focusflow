package com.suman.focusflow;

import android.content.Context;
import android.webkit.JavascriptInterface;

/**
 * Small bridge that lets the bundled web app tell the Android shell when its
 * timer changes. Called from js/app.js as window.FocusFlowAndroid.syncTimer(...).
 */
public class TimerBridge {

    private final Context context;

    TimerBridge(Context context) {
        this.context = context.getApplicationContext();
    }

    @JavascriptInterface
    public void syncTimer(boolean running, double endAt, String mode, boolean sound, int cycleProgress) {
        TimerStore.sync(
                context,
                running,
                (long) endAt,
                mode == null ? "focus" : mode,
                sound,
                cycleProgress);
    }
}
