package com.gymtracker.abc;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.NotificationManagerCompat;

public class RestTimerService extends Service {

    public static final String ACTION_SVC_START = "com.gymtracker.abc.SVC_REST_START";
    public static final String ACTION_SVC_EXPIRED = "com.gymtracker.abc.SVC_REST_EXPIRED";
    public static final String ACTION_SVC_SESSION = "com.gymtracker.abc.SVC_SESSION_PILL";

    private static final long MAX_ALARM_DURATION_MS = RestTimerNotificationHelper.MAX_ALARM_DURATION_MS;
    private static final long SILENT_VIBRATE_DURATION_MS = 1500L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable expireRunnable = null;
    private Runnable tickRunnable = null;
    private PowerManager.WakeLock wakeLock = null;
    private long currentScheduledEndMs = 0L;
    private boolean expirationRunning = false;
    private boolean detachedDoneNotification = false;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        RestTimerNotificationHelper.ensureChannels(this);
        if (intent == null) {
            stopSelfSafely();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        SharedPreferences prefs = getSharedPreferences(RestTimerNotificationHelper.PREFS_NAME, Context.MODE_PRIVATE);

        if (ACTION_SVC_SESSION.equals(action)) {
            long activeEnd = prefs.getLong(RestTimerNotificationHelper.KEY_END_TIME_MS, 0L);
            boolean countdownActive = prefs.getBoolean(RestTimerNotificationHelper.KEY_ACTIVE, false)
                && activeEnd > System.currentTimeMillis() + 500L;
            if (countdownActive || RestAlarmPlayer.isPlaying()) {
                return START_NOT_STICKY;
            }
            detachedDoneNotification = false;
            expirationRunning = false;
            currentScheduledEndMs = 0L;
            cancelPendingHandler();
            releaseWakeLock();

            String routineName = intent.getStringExtra(RestTimerNotificationHelper.EXTRA_ROUTINE_NAME);
            if (routineName == null) {
                routineName = prefs.getString(RestTimerNotificationHelper.KEY_SESSION_TITLE, "");
            }
            long startMs = intent.getLongExtra(
                RestTimerNotificationHelper.EXTRA_SESSION_START_MS,
                prefs.getLong(RestTimerNotificationHelper.KEY_SESSION_STARTED_MS, 0L)
            );
            Notification sessNotif = RestTimerNotificationHelper.buildSessionActiveNotification(this, routineName, startMs);
            startForegroundCompat(RestTimerNotificationHelper.NOTIF_ONGOING_ID, sessNotif);
            return START_NOT_STICKY;
        }

        if (ACTION_SVC_EXPIRED.equals(action)) {
            detachedDoneNotification = false;
            long endMs = intent.getLongExtra(
                RestTimerNotificationHelper.EXTRA_END_TIME_MS,
                prefs.getLong(RestTimerNotificationHelper.KEY_END_TIME_MS, 0L)
            );
            String exName = intent.getStringExtra(RestTimerNotificationHelper.EXTRA_EXERCISE_NAME);
            if (exName == null) {
                exName = prefs.getString(RestTimerNotificationHelper.KEY_EXERCISE_NAME, "");
            }
            boolean soundEnabled = intent.hasExtra(RestTimerNotificationHelper.EXTRA_SOUND_ENABLED)
                ? intent.getBooleanExtra(RestTimerNotificationHelper.EXTRA_SOUND_ENABLED, true)
                : prefs.getBoolean(RestTimerNotificationHelper.KEY_SOUND_ENABLED, true);

            Notification doneNotif = RestTimerNotificationHelper.buildFinishedNotification(this, exName);
            startForegroundCompat(RestTimerNotificationHelper.NOTIF_DONE_ID, doneNotif);
            handleExpiration(endMs, exName, soundEnabled);
            return START_NOT_STICKY;
        }

        if (ACTION_SVC_START.equals(action)) {
            detachedDoneNotification = false;
            long endMs = intent.getLongExtra(
                RestTimerNotificationHelper.EXTRA_END_TIME_MS,
                prefs.getLong(RestTimerNotificationHelper.KEY_END_TIME_MS, 0L)
            );
            String exName = intent.getStringExtra(RestTimerNotificationHelper.EXTRA_EXERCISE_NAME);
            if (exName == null) {
                exName = prefs.getString(RestTimerNotificationHelper.KEY_EXERCISE_NAME, "");
            }
            boolean soundEnabled = intent.hasExtra(RestTimerNotificationHelper.EXTRA_SOUND_ENABLED)
                ? intent.getBooleanExtra(RestTimerNotificationHelper.EXTRA_SOUND_ENABLED, true)
                : prefs.getBoolean(RestTimerNotificationHelper.KEY_SOUND_ENABLED, true);

            Notification ongoingNotif = RestTimerNotificationHelper.buildOngoingNotification(this, endMs, exName);
            startForegroundCompat(RestTimerNotificationHelper.NOTIF_ONGOING_ID, ongoingNotif);

            long now = System.currentTimeMillis();
            long remainingMs = endMs - now;
            if (remainingMs <= 500L) {
                handleExpiration(endMs, exName, soundEnabled);
                return START_NOT_STICKY;
            }

            expirationRunning = false;
            currentScheduledEndMs = endMs;
            RestAlarmPlayer.stop(this);
            cancelPendingHandler();
            RestTimerNotificationHelper.scheduleExactAlarm(this, endMs);

            long lockMs = Math.min(Math.max(remainingMs + 15000L, 15000L), 15L * 60L * 1000L);
            acquireTimedWakeLock(lockMs);

            final String finalExName = exName;
            final boolean finalSound = soundEnabled;
            final long targetEnd = endMs;
            expireRunnable = () -> handleExpiration(targetEnd, finalExName, finalSound);
            handler.postDelayed(expireRunnable, remainingMs);

            // Aggiorna ogni secondo il countdown grande in contentTitle + solo countdown su notch (setShortCriticalText)
            tickRunnable = new Runnable() {
                @Override
                public void run() {
                    if (expirationRunning || currentScheduledEndMs != targetEnd) return;
                    long rem = targetEnd - System.currentTimeMillis();
                    if (rem <= 400L) return;
                    try {
                        Notification updated = RestTimerNotificationHelper.buildOngoingNotification(
                            RestTimerService.this,
                            targetEnd,
                            finalExName
                        );
                        NotificationManagerCompat.from(RestTimerService.this).notify(
                            RestTimerNotificationHelper.NOTIF_ONGOING_ID,
                            updated
                        );
                    } catch (SecurityException ignored) {}
                    long mod = rem % 1000L;
                    long nextDelay = mod > 50L ? mod : 1000L;
                    handler.postDelayed(this, nextDelay);
                }
            };
            long firstMod = remainingMs % 1000L;
            handler.postDelayed(tickRunnable, firstMod > 50L ? firstMod : 1000L);
            return START_NOT_STICKY;
        }

        stopSelfSafely();
        return START_NOT_STICKY;
    }

    private void handleExpiration(long targetEndMs, String exerciseName, boolean soundEnabled) {
        SharedPreferences prefs = getSharedPreferences(RestTimerNotificationHelper.PREFS_NAME, Context.MODE_PRIVATE);
        long lastExpired = prefs.getLong(RestTimerNotificationHelper.KEY_LAST_EXPIRED_END_MS, -1L);
        if (targetEndMs > 0L && lastExpired == targetEndMs) {
            if (!RestAlarmPlayer.isPlaying() && !expirationRunning) {
                stopSelfSafely();
            }
            return;
        }
        if (expirationRunning && targetEndMs > 0L && currentScheduledEndMs == targetEndMs && RestAlarmPlayer.isPlaying()) {
            return;
        }

        expirationRunning = true;
        cancelPendingHandler();
        RestTimerNotificationHelper.cancelExactAlarm(this);

        long now = System.currentTimeMillis();
        prefs.edit()
            .putBoolean(RestTimerNotificationHelper.KEY_ACTIVE, false)
            .putLong(RestTimerNotificationHelper.KEY_END_TIME_MS, 0L)
            .putLong(RestTimerNotificationHelper.KEY_LAST_EXPIRED_END_MS, targetEndMs > 0L ? targetEndMs : now)
            .putString(RestTimerNotificationHelper.KEY_LAST_ACTION, "expired")
            .putLong(RestTimerNotificationHelper.KEY_UPDATED_AT_MS, now)
            .apply();

        NotificationManagerCompat nm = NotificationManagerCompat.from(this);
        Notification doneNotif = RestTimerNotificationHelper.buildFinishedNotification(this, exerciseName, soundEnabled);
        startForegroundCompat(RestTimerNotificationHelper.NOTIF_DONE_ID, doneNotif);
        nm.cancel(RestTimerNotificationHelper.NOTIF_ONGOING_ID);
        try {
            nm.notify(RestTimerNotificationHelper.NOTIF_DONE_ID, doneNotif);
        } catch (SecurityException ignored) {}

        wakeScreenBriefly();
        acquireTimedWakeLock(MAX_ALARM_DURATION_MS + 15000L);
        RestTimerPlugin.emitAction("expired", 0L, now, soundEnabled);

        long durationMs = soundEnabled ? MAX_ALARM_DURATION_MS : SILENT_VIBRATE_DURATION_MS;
        final Context appCtx = getApplicationContext();
        final String doneExName = exerciseName;
        RestAlarmPlayer.startLoop(appCtx, soundEnabled, durationMs, () -> {
            handler.post(() -> {
                expirationRunning = false;
                long endNow = System.currentTimeMillis();
                appCtx.getSharedPreferences(RestTimerNotificationHelper.PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putString(RestTimerNotificationHelper.KEY_LAST_ACTION, "alarm_ended")
                    .putLong(RestTimerNotificationHelper.KEY_UPDATED_AT_MS, endNow)
                    .apply();
                RestTimerPlugin.emitAction("alarm_ended", 0L, endNow, false);
                releaseWakeLock();
                detachedDoneNotification = true;
                try {
                    Notification settled = RestTimerNotificationHelper.buildFinishedNotification(appCtx, doneExName, false);
                    NotificationManagerCompat.from(appCtx).notify(RestTimerNotificationHelper.NOTIF_DONE_ID, settled);
                } catch (SecurityException ignored) {}
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    try {
                        stopForeground(STOP_FOREGROUND_DETACH);
                    } catch (Throwable ignored) {}
                } else {
                    try {
                        @SuppressWarnings("deprecation")
                        boolean keep = false;
                        stopForeground(keep);
                    } catch (Throwable ignored) {}
                }
                stopSelf();
            });
        });
    }

    private void startForegroundCompat(int notifId, Notification notif) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(notifId, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(notifId, notif);
            }
        } catch (RuntimeException ignored) {
            try {
                NotificationManagerCompat.from(this).notify(notifId, notif);
            } catch (SecurityException ignoredSec) {}
        }
    }

    private void cancelPendingHandler() {
        if (expireRunnable != null) {
            handler.removeCallbacks(expireRunnable);
            expireRunnable = null;
        }
        if (tickRunnable != null) {
            handler.removeCallbacks(tickRunnable);
            tickRunnable = null;
        }
    }

    private void wakeScreenBriefly() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                @SuppressWarnings("deprecation")
                PowerManager.WakeLock screenLock = pm.newWakeLock(
                    PowerManager.SCREEN_DIM_WAKE_LOCK
                        | PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | PowerManager.ON_AFTER_RELEASE,
                    "GymTracker:RestAlarmScreenWake"
                );
                screenLock.setReferenceCounted(false);
                screenLock.acquire(2500L);
            }
        } catch (Throwable ignored) {}
    }

    private void acquireTimedWakeLock(long timeoutMs) {
        releaseWakeLock();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "GymTracker:RestTimerWakeLock");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(timeoutMs);
            }
        } catch (Throwable ignored) {}
    }

    private void releaseWakeLock() {
        if (wakeLock != null) {
            try {
                if (wakeLock.isHeld()) wakeLock.release();
            } catch (Throwable ignored) {}
            wakeLock = null;
        }
    }

    private void stopSelfSafely() {
        releaseWakeLock();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                @SuppressWarnings("deprecation")
                boolean remove = true;
                stopForeground(remove);
            }
        } catch (Throwable ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        cancelPendingHandler();
        RestAlarmPlayer.stop(this);
        releaseWakeLock();
        if (!detachedDoneNotification) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } else {
                    @SuppressWarnings("deprecation")
                    boolean remove = true;
                    stopForeground(remove);
                }
            } catch (Throwable ignored) {}
        }
        super.onDestroy();
    }
}
