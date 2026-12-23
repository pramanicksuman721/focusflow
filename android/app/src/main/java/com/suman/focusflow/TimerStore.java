package com.suman.focusflow;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

/**
 * Keeps the native copy of the running timer and schedules an exact alarm for
 * its end time. The alarm posts a notification with sound when the app is not
 * on screen, so a finished session is never missed while the screen is off or
 * the app is in the background.
 */
final class TimerStore {

    private static final String PREFS = "focusflow_native";
    private static final int ALARM_REQUEST_CODE = 2001;

    private static final String KEY_RUNNING = "running";
    private static final String KEY_END_AT = "endAt";
    private static final String KEY_MODE = "mode";
    private static final String KEY_SOUND = "sound";
    private static final String KEY_CYCLE = "cycle";
    private static final String KEY_NOTIFIED_END_AT = "notifiedEndAt";

    private TimerStore() {
    }

    /** Called when the web timer starts, pauses, resets, switches mode or ends. */
    static void sync(Context context, boolean running, long endAt, String mode,
                     boolean sound, int cycleProgress) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        long now = System.currentTimeMillis();

        if (running && endAt > now) {
            prefs.edit()
                    .putBoolean(KEY_RUNNING, true)
                    .putLong(KEY_END_AT, endAt)
                    .putString(KEY_MODE, mode)
                    .putBoolean(KEY_SOUND, sound)
                    .putInt(KEY_CYCLE, cycleProgress)
                    .apply();
            schedule(context, alarmManager, endAt);
            return;
        }

        // The web timer is not running (or it just expired and the web app
        // already finished the session while the app was in the background).
        boolean wasRunning = prefs.getBoolean(KEY_RUNNING, false);
        long lastEndAt = prefs.getLong(KEY_END_AT, 0);
        String lastMode = prefs.getString(KEY_MODE, "focus");
        boolean lastSound = prefs.getBoolean(KEY_SOUND, true);
        int lastCycle = prefs.getInt(KEY_CYCLE, 0);

        cancel(context, alarmManager);
        prefs.edit()
                .putBoolean(KEY_RUNNING, false)
                .putLong(KEY_END_AT, 0)
                .apply();

        if (wasRunning && lastEndAt > 0 && lastEndAt <= now + 500) {
            long notified = prefs.getLong(KEY_NOTIFIED_END_AT, 0);
            if (!AppVisibility.isForeground() && notified != lastEndAt) {
                NotificationHelper.showCompletion(context, lastMode, lastCycle, lastSound);
            }
            prefs.edit().putLong(KEY_NOTIFIED_END_AT, lastEndAt).apply();
        }
    }

    /** Called by the alarm receiver at the session end time. */
    static void onAlarm(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_RUNNING, false)) {
            return;
        }
        long endAt = prefs.getLong(KEY_END_AT, 0);
        if (endAt <= 0) {
            return;
        }
        if (System.currentTimeMillis() + 1000 < endAt) {
            // Fired early for any reason: keep waiting for the real end time.
            schedule(context, (AlarmManager) context.getSystemService(Context.ALARM_SERVICE), endAt);
            return;
        }

        String mode = prefs.getString(KEY_MODE, "focus");
        boolean sound = prefs.getBoolean(KEY_SOUND, true);
        int cycle = prefs.getInt(KEY_CYCLE, 0);
        long notified = prefs.getLong(KEY_NOTIFIED_END_AT, 0);

        if (!AppVisibility.isForeground() && notified != endAt) {
            NotificationHelper.showCompletion(context, mode, cycle, sound);
        }
        prefs.edit().putLong(KEY_NOTIFIED_END_AT, endAt).apply();
    }

    private static void schedule(Context context, AlarmManager alarmManager, long triggerAt) {
        if (alarmManager == null) {
            return;
        }
        Intent intent = new Intent(context, TimerAlarmReceiver.class);
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
                context,
                ALARM_REQUEST_CODE,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        boolean canExact = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            canExact = alarmManager.canScheduleExactAlarms();
        }
        try {
            if (canExact) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent);
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent);
            }
        } catch (SecurityException e) {
            alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent);
        }
    }

    private static void cancel(Context context, AlarmManager alarmManager) {
        if (alarmManager == null) {
            return;
        }
        Intent intent = new Intent(context, TimerAlarmReceiver.class);
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
                context,
                ALARM_REQUEST_CODE,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        alarmManager.cancel(pendingIntent);
        pendingIntent.cancel();
    }
}
