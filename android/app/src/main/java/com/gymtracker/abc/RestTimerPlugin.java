package com.gymtracker.abc;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;

@CapacitorPlugin(name = "RestTimer")
public class RestTimerPlugin extends Plugin {

    private static WeakReference<RestTimerPlugin> instanceRef = new WeakReference<>(null);

    @Override
    public void load() {
        super.load();
        instanceRef = new WeakReference<>(this);
    }

    private static long extractLong(PluginCall call, String key) {
        if (call == null || call.getData() == null) return 0L;
        Object raw = call.getData().opt(key);
        if (raw instanceof Number) {
            return ((Number) raw).longValue();
        }
        if (raw instanceof String) {
            try {
                return (long) Double.parseDouble(((String) raw).trim());
            } catch (NumberFormatException ignored) {
                return 0L;
            }
        }
        return 0L;
    }

    @PluginMethod
    public void startCountdown(PluginCall call) {
        long now = System.currentTimeMillis();
        long endTimeMs = extractLong(call, "endTimeMs");
        if (endTimeMs <= 0L) {
            long remainingMs = extractLong(call, "remainingMs");
            if (remainingMs > 0L) {
                endTimeMs = now + remainingMs;
            }
        }
        String exerciseName = call.getString("exerciseName", "");
        Boolean soundOpt = call.getBoolean("soundEnabled", true);
        boolean soundEnabled = soundOpt == null || soundOpt;
        boolean notificationsEnabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();

        JSObject ret = new JSObject();
        ret.put("notificationsEnabled", notificationsEnabled);
        if (endTimeMs > now) {
            RestTimerNotificationHelper.startCountdownService(
                getContext(),
                endTimeMs,
                exerciseName,
                soundEnabled,
                true
            );
            ret.put("started", true);
            ret.put("endTimeMs", endTimeMs);
        } else {
            RestTimerNotificationHelper.cancelCountdown(getContext(), true);
            ret.put("started", false);
            ret.put("endTimeMs", 0L);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelCountdown(PluginCall call) {
        RestTimerNotificationHelper.cancelCountdown(getContext(), true);
        call.resolve();
    }

    @PluginMethod
    public void stopAlarm(PluginCall call) {
        RestTimerNotificationHelper.stopAlarmOnly(getContext());
        call.resolve();
    }

    @PluginMethod
    public void testSound(PluginCall call) {
        RestAlarmPlayer.startLoop(getContext(), true, 1200L, null);
        JSObject ret = new JSObject();
        ret.put("played", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getPendingState(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(
            RestTimerNotificationHelper.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        JSObject ret = new JSObject();
        ret.put("action", prefs.getString(RestTimerNotificationHelper.KEY_LAST_ACTION, ""));
        ret.put("endTimeMs", prefs.getLong(RestTimerNotificationHelper.KEY_END_TIME_MS, 0L));
        ret.put("updatedAtMs", prefs.getLong(RestTimerNotificationHelper.KEY_UPDATED_AT_MS, 0L));
        ret.put("active", prefs.getBoolean(RestTimerNotificationHelper.KEY_ACTIVE, false));
        ret.put("exerciseName", prefs.getString(RestTimerNotificationHelper.KEY_EXERCISE_NAME, ""));
        ret.put("alarmActive", RestAlarmPlayer.isPlaying());
        ret.put("notificationsEnabled", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(ret);
    }

    public static void emitAction(String action, long endTimeMs, long updatedAtMs, boolean alarmActive) {
        RestTimerPlugin plugin = instanceRef.get();
        if (plugin == null) return;
        JSObject ret = new JSObject();
        ret.put("action", action);
        ret.put("endTimeMs", endTimeMs);
        ret.put("updatedAtMs", updatedAtMs);
        ret.put("alarmActive", alarmActive);
        plugin.notifyListeners("restTimerAction", ret);
    }
}
