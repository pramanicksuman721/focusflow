package com.suman.focusflow;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Fires at the saved timer end time and posts the completion notification. */
public class TimerAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        TimerStore.onAlarm(context);
    }
}
