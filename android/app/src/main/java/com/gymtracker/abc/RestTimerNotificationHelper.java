package com.gymtracker.abc;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.Locale;

public final class RestTimerNotificationHelper {

    public static final String PREFS_NAME = "gymtracker_rest_native";
    public static final String KEY_ACTIVE = "active";
    public static final String KEY_END_TIME_MS = "endTimeMs";
    public static final String KEY_EXERCISE_NAME = "exerciseName";
    public static final String KEY_SOUND_ENABLED = "soundEnabled";
    public static final String KEY_LAST_EXPIRED_END_MS = "lastExpiredEndMs";
    public static final String KEY_LAST_ACTION = "lastAction";
    public static final String KEY_UPDATED_AT_MS = "updatedAtMs";
    public static final String KEY_CUSTOM_SOUND_URI = "customSoundUri";
    public static final String KEY_CUSTOM_SOUND_TITLE = "customSoundTitle";
    public static final String KEY_ALARM_VOLUME = "alarmVolume";
    public static final String KEY_SESSION_PILL_ACTIVE = "sessionPillActive";
    public static final String KEY_SESSION_TITLE = "sessionTitle";
    public static final String KEY_SESSION_STARTED_MS = "sessionStartedMs";

    public static final long MAX_ALARM_DURATION_MS = 5L * 60L * 1000L;
    public static final int COLOR_ACCENT_BLUE = 0xFF0EA5E9;
    public static final int COLOR_ACCENT_ORANGE = 0xFFF97316;

    public static final String CHANNEL_ONGOING_LEGACY_ID = "gymtracker_rest_ongoing";
    public static final String CHANNEL_ONGOING_ID = "gymtracker_rest_ongoing_v2";
    public static final String CHANNEL_DONE_LEGACY_ID = "gymtracker_rest_done_v2";
    public static final String CHANNEL_DONE_ID = "gymtracker_rest_done_v3";

    public static final int NOTIF_ONGOING_ID = 92001;
    public static final int NOTIF_DONE_ID = 92002;
    private static final int ALARM_REQUEST_CODE = 92010;

    public static final String ACTION_MINUS_15 = "com.gymtracker.abc.REST_MINUS_15";
    public static final String ACTION_PLUS_15 = "com.gymtracker.abc.REST_PLUS_15";
    public static final String ACTION_STOP = "com.gymtracker.abc.REST_STOP";
    public static final String ACTION_STOP_OPEN = "com.gymtracker.abc.REST_STOP_AND_OPEN";
    public static final String ACTION_STOP_ALARM = "com.gymtracker.abc.REST_STOP_ALARM";
    public static final String ACTION_TIMER_EXPIRED = "com.gymtracker.abc.REST_EXPIRED";
    public static final String ACTION_HIDE_SESSION = "com.gymtracker.abc.SESSION_HIDE";

    public static final String EXTRA_END_TIME_MS = "extra_end_time_ms";
    public static final String EXTRA_EXERCISE_NAME = "extra_exercise_name";
    public static final String EXTRA_SOUND_ENABLED = "extra_sound_enabled";
    public static final String EXTRA_ROUTINE_NAME = "extra_routine_name";
    public static final String EXTRA_SESSION_START_MS = "extra_session_start_ms";

    private RestTimerNotificationHelper() {}

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;

        try {
            nm.deleteNotificationChannel(CHANNEL_ONGOING_LEGACY_ID);
            nm.deleteNotificationChannel(CHANNEL_DONE_LEGACY_ID);
        } catch (Throwable ignored) {}

        NotificationChannel ongoing = new NotificationChannel(
            CHANNEL_ONGOING_ID,
            "Recupero in corso",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        ongoing.setDescription("Mostra il countdown live nella barra di stato, notch e schermata di blocco");
        ongoing.setShowBadge(false);
        ongoing.setSound(null, null);
        ongoing.enableVibration(false);
        ongoing.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ongoing);

        NotificationChannel done = new NotificationChannel(
            CHANNEL_DONE_ID,
            "Fine Recupero",
            NotificationManager.IMPORTANCE_HIGH
        );
        done.setDescription("Avviso alla scadenza del recupero su schermata di blocco e notch");
        // Audio e vibrazione gestiti dal RestAlarmPlayer su flusso sveglia/media
        done.setSound(null, null);
        done.enableVibration(false);
        done.setBypassDnd(true);
        done.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(done);
    }

    public static String formatCountdown(long remainingMs) {
        long sec = Math.max(0L, (remainingMs + 999L) / 1000L);
        long m = sec / 60L;
        long r = sec % 60L;
        return String.format(Locale.US, "%02d:%02d", m, r);
    }

    private static NotificationCompat.Builder createOngoingBuilder(
        Context ctx,
        long endTimeMs,
        String mmss,
        String subLine
    ) {
        return new NotificationCompat.Builder(ctx, CHANNEL_ONGOING_ID)
            .setSmallIcon(R.drawable.ic_stat_timer)
            .setColor(COLOR_ACCENT_BLUE)
            .setContentTitle(mmss)
            .setContentText(subLine)
            .setShortCriticalText(mmss)
            .setOngoing(true)
            .setRequestPromotedOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setUsesChronometer(true)
            .setChronometerCountDown(true)
            .setWhen(endTimeMs)
            .setShowWhen(true)
            .setContentIntent(buildOpenAppIntent(ctx))
            .addAction(0, "Ferma e apri", buildOpenAppActionIntent(ctx, ACTION_STOP_OPEN, 92013))
            .addAction(0, "Ferma", buildActionIntent(ctx, ACTION_STOP, 92017))
            .addAction(0, "+15s", buildActionIntent(ctx, ACTION_PLUS_15, 92012));
    }

    private static NotificationCompat.Builder createSessionBuilder(
        Context ctx,
        String body,
        long sessionStartMs
    ) {
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ONGOING_ID)
            .setSmallIcon(R.drawable.ic_stat_timer)
            .setColor(COLOR_ACCENT_BLUE)
            .setContentTitle("ALLENAMENTO IN CORSO")
            .setContentText(body)
            .setShortCriticalText("GYM")
            .setOngoing(true)
            .setRequestPromotedOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(buildOpenAppIntent(ctx))
            .addAction(0, "Apri", buildOpenAppIntent(ctx))
            .addAction(0, "Nascondi", buildActionIntent(ctx, ACTION_HIDE_SESSION, 92016));
        if (sessionStartMs > 0L) {
            b.setUsesChronometer(true)
                .setChronometerCountDown(false)
                .setWhen(sessionStartMs)
                .setShowWhen(true);
        }
        return b;
    }

    public static Notification buildSessionActiveNotification(
        Context ctx,
        String routineName,
        long sessionStartMs
    ) {
        ensureChannels(ctx);
        String safeRoutine = routineName == null ? "" : routineName.trim().toUpperCase(Locale.getDefault());
        String body = safeRoutine.isEmpty() ? "Tocca per tornare in GymTracker" : safeRoutine;
        Notification publicVer = createSessionBuilder(ctx, body, sessionStartMs).build();
        return createSessionBuilder(ctx, body, sessionStartMs)
            .setPublicVersion(publicVer)
            .build();
    }

    public static Notification buildOngoingNotification(Context ctx, long endTimeMs, String exerciseName) {
        ensureChannels(ctx);
        long remMs = Math.max(0L, endTimeMs - System.currentTimeMillis());
        String mmss = formatCountdown(remMs);
        String safeName = exerciseName == null ? "" : exerciseName.trim().toUpperCase(Locale.getDefault());
        String subLine = safeName.isEmpty() ? "Recupero" : "Recupero · " + safeName;

        Notification publicVer = createOngoingBuilder(ctx, endTimeMs, mmss, subLine).build();
        return createOngoingBuilder(ctx, endTimeMs, mmss, subLine)
            .setPublicVersion(publicVer)
            .build();
    }

    private static NotificationCompat.Builder createFinishedBuilder(
        Context ctx,
        String body,
        boolean isAlarming
    ) {
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_DONE_ID)
            .setSmallIcon(R.drawable.ic_stat_timer)
            .setColor(COLOR_ACCENT_ORANGE)
            .setContentTitle(isAlarming ? "00:00 · FINE RECUPERO" : "Recupero completato")
            .setContentText(body)
            .setOngoing(isAlarming)
            .setRequestPromotedOngoing(isAlarming)
            .setAutoCancel(!isAlarming)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(buildOpenAppIntent(ctx))
            .setDeleteIntent(buildActionIntent(ctx, ACTION_STOP_ALARM, 92015))
            .addAction(0, "Ferma e apri", buildOpenAppActionIntent(ctx, ACTION_STOP_ALARM, 92014))
            .addAction(0, "Ferma", buildActionIntent(ctx, ACTION_STOP_ALARM, 92018))
            .addAction(0, "+15s", buildActionIntent(ctx, ACTION_PLUS_15, 92012));
        if (isAlarming) {
            b.setShortCriticalText("FINE");
        }
        return b;
    }

    public static Notification buildFinishedNotification(Context ctx, String exerciseName) {
        return buildFinishedNotification(ctx, exerciseName, true);
    }

    public static Notification buildFinishedNotification(Context ctx, String exerciseName, boolean isAlarming) {
        ensureChannels(ctx);
        String safeName = exerciseName == null ? "" : exerciseName.trim().toUpperCase(Locale.getDefault());
        String body = safeName.isEmpty()
            ? "Pronto per la prossima serie"
            : safeName;

        Notification publicVer = createFinishedBuilder(ctx, body, isAlarming).build();
        return createFinishedBuilder(ctx, body, isAlarming)
            .setPublicVersion(publicVer)
            .build();
    }

    public static void startCountdownService(
        Context ctx,
        long endTimeMs,
        String exerciseName,
        boolean soundEnabled,
        boolean clearAction
    ) {
        ensureChannels(ctx);
        String safeName = exerciseName == null ? "" : exerciseName.trim();

        SharedPreferences.Editor ed = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putBoolean(KEY_ACTIVE, true)
            .putLong(KEY_END_TIME_MS, endTimeMs)
            .putString(KEY_EXERCISE_NAME, safeName)
            .putBoolean(KEY_SOUND_ENABLED, soundEnabled);
        if (clearAction) {
            ed.putString(KEY_LAST_ACTION, "");
        }
        ed.apply();

        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        nm.cancel(NOTIF_DONE_ID);

        Intent svcIntent = new Intent(ctx, RestTimerService.class);
        svcIntent.setAction(RestTimerService.ACTION_SVC_START);
        svcIntent.putExtra(EXTRA_END_TIME_MS, endTimeMs);
        svcIntent.putExtra(EXTRA_EXERCISE_NAME, safeName);
        svcIntent.putExtra(EXTRA_SOUND_ENABLED, soundEnabled);

        try {
            ContextCompat.startForegroundService(ctx, svcIntent);
        } catch (RuntimeException ignored) {
            // Fallback se il sistema impedisce FGS dal background
            try {
                nm.notify(NOTIF_ONGOING_ID, buildOngoingNotification(ctx, endTimeMs, safeName));
            } catch (SecurityException ignoredSec) {}
            scheduleExactAlarm(ctx, endTimeMs);
        }
    }

    public static void triggerExpiredService(
        Context ctx,
        long targetEndMs,
        String exerciseName,
        boolean soundEnabled
    ) {
        ensureChannels(ctx);
        String safeName = exerciseName == null ? "" : exerciseName.trim();

        Intent svcIntent = new Intent(ctx, RestTimerService.class);
        svcIntent.setAction(RestTimerService.ACTION_SVC_EXPIRED);
        svcIntent.putExtra(EXTRA_END_TIME_MS, targetEndMs);
        svcIntent.putExtra(EXTRA_EXERCISE_NAME, safeName);
        svcIntent.putExtra(EXTRA_SOUND_ENABLED, soundEnabled);

        try {
            ContextCompat.startForegroundService(ctx, svcIntent);
        } catch (RuntimeException ignored) {
            // Fallback diretto se startForegroundService viene bloccato dall'OEM
            long now = System.currentTimeMillis();
            ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
                .putBoolean(KEY_ACTIVE, false)
                .putLong(KEY_END_TIME_MS, 0L)
                .putLong(KEY_LAST_EXPIRED_END_MS, targetEndMs > 0L ? targetEndMs : now)
                .putString(KEY_LAST_ACTION, "expired")
                .putLong(KEY_UPDATED_AT_MS, now)
                .apply();
            NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
            nm.cancel(NOTIF_ONGOING_ID);
            try {
                nm.notify(NOTIF_DONE_ID, buildFinishedNotification(ctx, safeName));
            } catch (SecurityException ignoredSec) {}
            RestAlarmPlayer.startLoop(
                ctx.getApplicationContext(),
                soundEnabled,
                soundEnabled ? MAX_ALARM_DURATION_MS : 1500L,
                null
            );
            RestTimerPlugin.emitAction("expired", 0L, now, soundEnabled);
        }
    }

    public static void startSessionPill(Context ctx, String routineName, long sessionStartMs) {
        ensureChannels(ctx);
        String safeRoutine = routineName == null ? "" : routineName.trim();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean(KEY_SESSION_PILL_ACTIVE, true)
            .putString(KEY_SESSION_TITLE, safeRoutine)
            .putLong(KEY_SESSION_STARTED_MS, Math.max(0L, sessionStartMs))
            .apply();

        long activeEnd = prefs.getLong(KEY_END_TIME_MS, 0L);
        if ((prefs.getBoolean(KEY_ACTIVE, false) && activeEnd > System.currentTimeMillis() + 500L) || RestAlarmPlayer.isPlaying()) {
            return;
        }
        launchSessionPillService(ctx, safeRoutine, Math.max(0L, sessionStartMs));
    }

    public static void stopSessionPill(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_SESSION_PILL_ACTIVE, false).apply();

        long activeEnd = prefs.getLong(KEY_END_TIME_MS, 0L);
        if ((prefs.getBoolean(KEY_ACTIVE, false) && activeEnd > System.currentTimeMillis() + 500L) || RestAlarmPlayer.isPlaying()) {
            return;
        }
        try {
            ctx.stopService(new Intent(ctx, RestTimerService.class));
        } catch (Throwable ignored) {}
        NotificationManagerCompat.from(ctx).cancel(NOTIF_ONGOING_ID);
    }

    public static void restoreSessionPillIfActive(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_SESSION_PILL_ACTIVE, false)) return;
        long activeEnd = prefs.getLong(KEY_END_TIME_MS, 0L);
        if ((prefs.getBoolean(KEY_ACTIVE, false) && activeEnd > System.currentTimeMillis() + 500L) || RestAlarmPlayer.isPlaying()) {
            return;
        }
        String routineName = prefs.getString(KEY_SESSION_TITLE, "");
        long startMs = prefs.getLong(KEY_SESSION_STARTED_MS, 0L);
        launchSessionPillService(ctx, routineName, startMs);
    }

    private static void launchSessionPillService(Context ctx, String routineName, long sessionStartMs) {
        Intent svcIntent = new Intent(ctx, RestTimerService.class);
        svcIntent.setAction(RestTimerService.ACTION_SVC_SESSION);
        svcIntent.putExtra(EXTRA_ROUTINE_NAME, routineName == null ? "" : routineName);
        svcIntent.putExtra(EXTRA_SESSION_START_MS, Math.max(0L, sessionStartMs));
        try {
            ContextCompat.startForegroundService(ctx, svcIntent);
        } catch (RuntimeException ignored) {
            try {
                NotificationManagerCompat.from(ctx).notify(
                    NOTIF_ONGOING_ID,
                    buildSessionActiveNotification(ctx, routineName, sessionStartMs)
                );
            } catch (SecurityException ignoredSec) {}
        }
    }

    public static void stopAlarmOnly(Context ctx) {
        RestAlarmPlayer.stop(ctx);
        try {
            ctx.stopService(new Intent(ctx, RestTimerService.class));
        } catch (Throwable ignored) {}
        NotificationManagerCompat.from(ctx).cancel(NOTIF_DONE_ID);

        long now = System.currentTimeMillis();
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putString(KEY_LAST_ACTION, "alarm_ended")
            .putLong(KEY_UPDATED_AT_MS, now)
            .apply();

        restoreSessionPillIfActive(ctx);
    }

    public static void cancelCountdown(Context ctx, boolean clearAction) {
        cancelExactAlarm(ctx);
        RestAlarmPlayer.stop(ctx);
        try {
            ctx.stopService(new Intent(ctx, RestTimerService.class));
        } catch (Throwable ignored) {}

        SharedPreferences.Editor ed = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putBoolean(KEY_ACTIVE, false)
            .putLong(KEY_END_TIME_MS, 0L);
        if (clearAction) {
            ed.putString(KEY_LAST_ACTION, "");
        }
        ed.apply();

        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        nm.cancel(NOTIF_ONGOING_ID);
        nm.cancel(NOTIF_DONE_ID);

        restoreSessionPillIfActive(ctx);
    }

    public static PendingIntent buildOpenAppIntent(Context ctx) {
        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(
            ctx,
            92000,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static PendingIntent buildOpenAppActionIntent(Context ctx, String action, int requestCode) {
        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setAction(action);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(
            ctx,
            requestCode,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static PendingIntent buildActionIntent(Context ctx, String action, int requestCode) {
        Intent intent = new Intent(ctx, RestTimerActionReceiver.class);
        intent.setAction(action);
        return PendingIntent.getBroadcast(
            ctx,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    public static void scheduleExactAlarm(Context ctx, long endTimeMs) {
        if (endTimeMs <= System.currentTimeMillis() + 500L) return;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent alarmIntent = new Intent(ctx, RestTimerActionReceiver.class);
        alarmIntent.setAction(ACTION_TIMER_EXPIRED);
        alarmIntent.putExtra(EXTRA_END_TIME_MS, endTimeMs);
        PendingIntent pi = PendingIntent.getBroadcast(
            ctx,
            ALARM_REQUEST_CODE,
            alarmIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) {
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(endTimeMs, buildOpenAppIntent(ctx));
                am.setAlarmClock(info, pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endTimeMs, pi);
            }
        } catch (SecurityException ignored) {
            try {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endTimeMs, pi);
            } catch (SecurityException ignoredInner) {}
        }
    }

    public static void cancelExactAlarm(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        am.cancel(buildActionIntent(ctx, ACTION_TIMER_EXPIRED, ALARM_REQUEST_CODE));
    }
}
