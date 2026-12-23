package com.suman.focusflow;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;

/** Builds the notification channels and the session-complete notification. */
final class NotificationHelper {

    private static final String CHANNEL_ALERTS = "focusflow_alerts";
    private static final String CHANNEL_SILENT = "focusflow_silent";
    private static final int NOTIFICATION_ID = 3001;
    private static final int COLOR_ACCENT = 0xFFC8FF5A;

    private NotificationHelper() {
    }

    static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) {
            return;
        }

        NotificationChannel alerts = new NotificationChannel(
                CHANNEL_ALERTS,
                context.getString(R.string.channel_alerts_name),
                NotificationManager.IMPORTANCE_HIGH);
        alerts.setDescription(context.getString(R.string.channel_alerts_desc));
        alerts.enableVibration(true);
        Uri sound = Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.focusflow_chime);
        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        alerts.setSound(sound, audioAttributes);

        NotificationChannel silent = new NotificationChannel(
                CHANNEL_SILENT,
                context.getString(R.string.channel_silent_name),
                NotificationManager.IMPORTANCE_LOW);
        silent.setDescription(context.getString(R.string.channel_silent_desc));
        silent.setSound(null, null);
        silent.enableVibration(false);

        manager.createNotificationChannel(alerts);
        manager.createNotificationChannel(silent);
    }

    static void showCompletion(Context context, String mode, int cycleProgress, boolean sound) {
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || !canNotify(context, manager)) {
            return;
        }

        String title;
        String text;
        if ("shortBreak".equals(mode)) {
            title = "Short break over";
            text = "Break over. Ready for the next focus session?";
        } else if ("longBreak".equals(mode)) {
            title = "Long break over";
            text = "Start a fresh cycle when you are ready.";
        } else {
            int next = Math.min(4, cycleProgress + 1);
            if (next >= 4) {
                title = "Four focus sessions done";
                text = "Focus session saved. Take a long break.";
            } else {
                title = "Focus session complete";
                text = "Focus session saved. Time for a short break.";
            }
        }

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                context,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(context, sound ? CHANNEL_ALERTS : CHANNEL_SILENT);
        } else {
            builder = new Notification.Builder(context);
            if (sound) {
                builder.setSound(Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.focusflow_chime));
                builder.setVibrate(new long[]{0, 250, 150, 250});
                builder.setPriority(Notification.PRIORITY_HIGH);
            } else {
                builder.setSound(null);
                builder.setVibrate(null);
                builder.setPriority(Notification.PRIORITY_LOW);
            }
        }

        builder.setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setColor(COLOR_ACCENT)
                .setAutoCancel(true)
                .setContentIntent(contentIntent)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setShowWhen(true);

        manager.notify(NOTIFICATION_ID, builder.build());
    }

    private static boolean canNotify(Context context, NotificationManager manager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        return manager.areNotificationsEnabled();
    }
}
