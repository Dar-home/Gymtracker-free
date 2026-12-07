package com.gymtracker.abc;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;

@CapacitorPlugin(name = "RestTimer")
public class RestTimerPlugin extends Plugin {

    private static final String DEFAULT_SOUND_LABEL = "Suono GymTracker (predefinito)";
    private static WeakReference<RestTimerPlugin> instanceRef = new WeakReference<>(null);
    private static volatile boolean processUiBootedOnce = false;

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
        JSObject ret = new JSObject();
        if (RestAlarmPlayer.isPlaying()) {
            RestAlarmPlayer.stop(getContext());
            ret.put("playing", false);
            call.resolve(ret);
            return;
        }
        RestAlarmPlayer.startLoop(getContext(), true, 4500L, null);
        ret.put("playing", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAlarmSoundInfo(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(
            RestTimerNotificationHelper.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String uri = prefs.getString(RestTimerNotificationHelper.KEY_CUSTOM_SOUND_URI, "");
        String title = prefs.getString(RestTimerNotificationHelper.KEY_CUSTOM_SOUND_TITLE, "");
        boolean isCustom = uri != null && !uri.trim().isEmpty();
        float volume = RestAlarmPlayer.getSavedVolume(getContext());

        JSObject ret = new JSObject();
        ret.put("mode", isCustom ? "custom" : "default");
        ret.put("uri", isCustom ? uri : "");
        ret.put("title", isCustom && title != null && !title.trim().isEmpty() ? title : DEFAULT_SOUND_LABEL);
        ret.put("volume", Math.round(volume * 100));
        call.resolve(ret);
    }

    @PluginMethod
    public void setAlarmVolume(PluginCall call) {
        double rawPct = 85.0;
        Object raw = call.getData() != null ? call.getData().opt("volume") : null;
        if (raw instanceof Number) {
            rawPct = ((Number) raw).doubleValue();
        } else if (raw instanceof String) {
            try {
                rawPct = Double.parseDouble(((String) raw).trim());
            } catch (NumberFormatException ignored) {}
        }
        float normalized = (float) (rawPct > 1.0 ? rawPct / 100.0 : rawPct);
        float clamped = Math.max(0.05f, Math.min(1.0f, normalized));

        getContext().getSharedPreferences(RestTimerNotificationHelper.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putFloat(RestTimerNotificationHelper.KEY_ALARM_VOLUME, clamped)
            .apply();
        RestAlarmPlayer.updateLiveVolume(getContext(), clamped);

        JSObject ret = new JSObject();
        ret.put("volume", Math.round(clamped * 100));
        call.resolve(ret);
    }

    @PluginMethod
    public void startSessionPill(PluginCall call) {
        String routineName = call.getString("routineName", "");
        long sessionStartMs = extractLong(call, "sessionStartMs");
        RestTimerNotificationHelper.startSessionPill(getContext(), routineName, sessionStartMs);
        JSObject ret = new JSObject();
        ret.put("active", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopSessionPill(PluginCall call) {
        RestTimerNotificationHelper.stopSessionPill(getContext());
        JSObject ret = new JSObject();
        ret.put("active", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void resetAlarmSound(PluginCall call) {
        getContext().getSharedPreferences(RestTimerNotificationHelper.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(RestTimerNotificationHelper.KEY_CUSTOM_SOUND_URI)
            .remove(RestTimerNotificationHelper.KEY_CUSTOM_SOUND_TITLE)
            .apply();
        JSObject ret = new JSObject();
        ret.put("mode", "default");
        ret.put("uri", "");
        ret.put("title", DEFAULT_SOUND_LABEL);
        call.resolve(ret);
    }

    @PluginMethod
    public void pickAlarmSound(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(
            RestTimerNotificationHelper.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String existingUriStr = prefs.getString(RestTimerNotificationHelper.KEY_CUSTOM_SOUND_URI, "");
        Uri existingUri = (existingUriStr != null && !existingUriStr.trim().isEmpty())
            ? Uri.parse(existingUriStr.trim())
            : RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);

        Intent intent = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALL);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Scegli suono fine recupero");
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false);
        if (existingUri != null) {
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, existingUri);
        }
        startActivityForResult(call, intent, "onPickAlarmSoundResult");
    }

    @ActivityCallback
    private void onPickAlarmSoundResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        Uri pickedUri;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pickedUri = result.getData().getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI, Uri.class);
        } else {
            @SuppressWarnings("deprecation")
            Uri legacyUri = result.getData().getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
            pickedUri = legacyUri;
        }

        if (pickedUri == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        String title = "Suoneria telefono";
        try {
            Ringtone r = RingtoneManager.getRingtone(getContext(), pickedUri);
            if (r != null) {
                String t = r.getTitle(getContext());
                if (t != null && !t.trim().isEmpty()) {
                    title = t.trim();
                }
            }
        } catch (Throwable ignored) {}

        getContext().getSharedPreferences(RestTimerNotificationHelper.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(RestTimerNotificationHelper.KEY_CUSTOM_SOUND_URI, pickedUri.toString())
            .putString(RestTimerNotificationHelper.KEY_CUSTOM_SOUND_TITLE, title)
            .apply();

        JSObject ret = new JSObject();
        ret.put("cancelled", false);
        ret.put("mode", "custom");
        ret.put("uri", pickedUri.toString());
        ret.put("title", title);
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
        boolean isCold = !processUiBootedOnce;
        ret.put("coldProcessStart", isCold);
        Boolean consumeCold = call.getBoolean("consumeColdLaunch", false);
        if (Boolean.TRUE.equals(consumeCold)) {
            processUiBootedOnce = true;
        }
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
