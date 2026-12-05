package com.gymtracker.abc;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

public final class RestAlarmPlayer {

    private static final long VIBRATE_INTERVAL_MS = 2200L;
    private static final long SHORT_CLIP_MAX_MS = 4000L;
    private static final long SHORT_CLIP_PAUSE_MS = 950L;

    private static final Object LOCK = new Object();
    private static volatile boolean playing = false;
    private static volatile int generation = 0;
    private static Thread workerThread = null;
    private static MediaPlayer activePlayer = null;
    private static Ringtone activeRingtone = null;
    private static AudioFocusRequest activeFocusRequest = null;

    private RestAlarmPlayer() {}

    public static boolean isPlaying() {
        return playing;
    }

    public static float getSavedVolume(Context ctx) {
        if (ctx == null) return 0.85f;
        try {
            SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(
                RestTimerNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            float v = prefs.getFloat(RestTimerNotificationHelper.KEY_ALARM_VOLUME, 0.85f);
            return Math.max(0.05f, Math.min(1.0f, v));
        } catch (Throwable ignored) {
            return 0.85f;
        }
    }

    private static float toPerceptualGain(float rawVol) {
        float clamped = Math.max(0.05f, Math.min(1.0f, rawVol));
        return (float) Math.pow(clamped, 1.5);
    }

    public static void updateLiveVolume(Context ctx, float rawVol) {
        float gain = toPerceptualGain(rawVol);
        synchronized (LOCK) {
            if (activePlayer != null) {
                try {
                    activePlayer.setVolume(gain, gain);
                } catch (Throwable ignored) {}
            }
            if (activeRingtone != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                try {
                    activeRingtone.setVolume(gain);
                } catch (Throwable ignored) {}
            }
        }
    }

    public static void startLoop(
        Context ctx,
        boolean playSound,
        long maxDurationMs,
        Runnable onFinished
    ) {
        final Context appCtx = ctx.getApplicationContext();
        stop(appCtx);

        final int myGen;
        synchronized (LOCK) {
            generation++;
            myGen = generation;
            playing = true;
        }

        final long totalLimitMs = Math.max(1200L, maxDurationMs);
        Thread t = new Thread(() -> {
            long startedAt = System.currentTimeMillis();
            boolean focusRequested = false;
            try {
                if (playSound) {
                    focusRequested = requestDuckFocus(appCtx);
                }

                PreparedSound sound = null;
                boolean usingFallbackRingtone = false;
                if (playSound && isCurrentGeneration(myGen)) {
                    sound = prepareSoundPlayer(appCtx, myGen);
                    if (sound == null && isCurrentGeneration(myGen)) {
                        usingFallbackRingtone = startFallbackRingtone(appCtx, myGen);
                    }
                }

                long nextVibrateAt = 0L;
                long shortClipRestartAt = 0L;

                if (sound != null && sound.player != null && isCurrentGeneration(myGen)) {
                    try {
                        sound.player.start();
                    } catch (Throwable ignored) {
                        sound = null;
                        usingFallbackRingtone = startFallbackRingtone(appCtx, myGen);
                    }
                }

                while (isCurrentGeneration(myGen)) {
                    long now = System.currentTimeMillis();
                    if (now - startedAt >= totalLimitMs) {
                        break;
                    }

                    if (now >= nextVibrateAt) {
                        triggerVibration(appCtx);
                        nextVibrateAt = now + VIBRATE_INTERVAL_MS;
                    }

                    if (sound != null && sound.player != null) {
                        if (sound.errored) {
                            stopActiveMedia();
                            sound = null;
                            if (isCurrentGeneration(myGen)) {
                                usingFallbackRingtone = startFallbackRingtone(appCtx, myGen);
                            }
                        } else if (sound.isShortClip) {
                            if (sound.completed) {
                                if (shortClipRestartAt == 0L) {
                                    shortClipRestartAt = now + SHORT_CLIP_PAUSE_MS;
                                } else if (now >= shortClipRestartAt) {
                                    shortClipRestartAt = 0L;
                                    sound.completed = false;
                                    try {
                                        sound.player.seekTo(0);
                                        sound.player.start();
                                    } catch (Throwable ignored) {
                                        sound.errored = true;
                                    }
                                }
                            }
                        }
                    } else if (playSound && usingFallbackRingtone) {
                        Ringtone r;
                        synchronized (LOCK) {
                            r = activeRingtone;
                        }
                        if (r != null) {
                            try {
                                if (!r.isPlaying() && isCurrentGeneration(myGen)) {
                                    r.play();
                                }
                            } catch (Throwable ignored) {}
                        }
                    }

                    long remaining = totalLimitMs - (System.currentTimeMillis() - startedAt);
                    if (remaining <= 0L) break;
                    try {
                        Thread.sleep(Math.min(120L, Math.max(15L, remaining)));
                    } catch (InterruptedException ignored) {
                        break;
                    }
                }
            } finally {
                stopActiveMedia();
                if (focusRequested) {
                    abandonDuckFocus(appCtx);
                }
                boolean shouldCallback = false;
                synchronized (LOCK) {
                    if (generation == myGen) {
                        playing = false;
                        workerThread = null;
                        shouldCallback = true;
                    }
                }
                if (shouldCallback && onFinished != null) {
                    try {
                        onFinished.run();
                    } catch (Throwable ignored) {}
                }
            }
        }, "GymTrackerAlarmPlayer");

        synchronized (LOCK) {
            workerThread = t;
        }
        t.start();
    }

    public static void stop(Context ctx) {
        final Context appCtx = ctx != null ? ctx.getApplicationContext() : null;
        Thread toInterrupt;
        synchronized (LOCK) {
            generation++;
            playing = false;
            toInterrupt = workerThread;
            workerThread = null;
        }
        if (toInterrupt != null) {
            try {
                toInterrupt.interrupt();
            } catch (Throwable ignored) {}
        }
        stopActiveMedia();
        if (appCtx != null) {
            cancelVibration(appCtx);
            abandonDuckFocus(appCtx);
        }
    }

    private static final class PreparedSound {
        final MediaPlayer player;
        final boolean isShortClip;
        volatile boolean completed = false;
        volatile boolean errored = false;

        PreparedSound(MediaPlayer player, boolean isShortClip) {
            this.player = player;
            this.isShortClip = isShortClip;
        }
    }

    private static PreparedSound prepareSoundPlayer(Context appCtx, int myGen) {
        SharedPreferences prefs = appCtx.getSharedPreferences(
            RestTimerNotificationHelper.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String customUriStr = prefs.getString(RestTimerNotificationHelper.KEY_CUSTOM_SOUND_URI, "");

        if (customUriStr != null && !customUriStr.trim().isEmpty()) {
            PreparedSound custom = buildMediaPlayerFromUri(appCtx, Uri.parse(customUriStr.trim()), myGen);
            if (custom != null) {
                return custom;
            }
        }
        return buildMediaPlayerFromRawDefault(appCtx, myGen);
    }

    private static PreparedSound buildMediaPlayerFromUri(Context appCtx, Uri uri, int myGen) {
        MediaPlayer mp = null;
        try {
            mp = new MediaPlayer();
            mp.setAudioAttributes(buildAudioAttributes(appCtx));
            mp.setWakeMode(appCtx, PowerManager.PARTIAL_WAKE_LOCK);
            mp.setDataSource(appCtx, uri);
            mp.prepare();
            float gain = toPerceptualGain(getSavedVolume(appCtx));
            mp.setVolume(gain, gain);

            int durationMs = mp.getDuration();
            boolean isShort = durationMs > 0 && durationMs <= SHORT_CLIP_MAX_MS;
            mp.setLooping(!isShort);

            PreparedSound ps = new PreparedSound(mp, isShort);
            if (isShort) {
                mp.setOnCompletionListener(p -> ps.completed = true);
            }
            mp.setOnErrorListener((p, what, extra) -> {
                ps.errored = true;
                return true;
            });

            synchronized (LOCK) {
                if (!playing || generation != myGen) {
                    mp.release();
                    return null;
                }
                activePlayer = mp;
            }
            return ps;
        } catch (Throwable ignored) {
            if (mp != null) {
                try { mp.release(); } catch (Throwable ignoredRel) {}
            }
            return null;
        }
    }

    private static PreparedSound buildMediaPlayerFromRawDefault(Context appCtx, int myGen) {
        MediaPlayer mp = null;
        AssetFileDescriptor afd = null;
        try {
            afd = appCtx.getResources().openRawResourceFd(R.raw.gymtracker_alarm);
            if (afd == null) return null;

            mp = new MediaPlayer();
            mp.setAudioAttributes(buildAudioAttributes(appCtx));
            mp.setWakeMode(appCtx, PowerManager.PARTIAL_WAKE_LOCK);
            mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            afd.close();
            afd = null;

            // Il WAV predefinito contiene già la melodia + pausa pulita (2.20s): loop nativo continuo
            mp.setLooping(true);
            mp.prepare();
            float gain = toPerceptualGain(getSavedVolume(appCtx));
            mp.setVolume(gain, gain);

            PreparedSound ps = new PreparedSound(mp, false);
            mp.setOnErrorListener((p, what, extra) -> {
                ps.errored = true;
                return true;
            });

            synchronized (LOCK) {
                if (!playing || generation != myGen) {
                    mp.release();
                    return null;
                }
                activePlayer = mp;
            }
            return ps;
        } catch (Throwable ignored) {
            if (afd != null) {
                try { afd.close(); } catch (Throwable ignoredAfd) {}
            }
            if (mp != null) {
                try { mp.release(); } catch (Throwable ignoredRel) {}
            }
            return null;
        }
    }

    private static boolean startFallbackRingtone(Context ctx, int myGen) {
        try {
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (uri == null) {
                uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            }
            if (uri == null) return false;

            Ringtone r = RingtoneManager.getRingtone(ctx, uri);
            if (r == null) return false;
            r.setAudioAttributes(buildAudioAttributes(ctx));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                r.setLooping(true);
                r.setVolume(toPerceptualGain(getSavedVolume(ctx)));
            }

            synchronized (LOCK) {
                if (!playing || generation != myGen) return false;
                activeRingtone = r;
            }
            r.play();
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static boolean isCurrentGeneration(int myGen) {
        synchronized (LOCK) {
            return playing && generation == myGen;
        }
    }

    private static AudioAttributes buildAudioAttributes(Context ctx) {
        return new AudioAttributes.Builder()
            .setUsage(chooseUsage(ctx))
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
    }

    private static int chooseUsage(Context ctx) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                int alarmVol = am.getStreamVolume(AudioManager.STREAM_ALARM);
                if (alarmVol > 0) return AudioAttributes.USAGE_ALARM;
                int musicVol = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                if (musicVol > 0) return AudioAttributes.USAGE_MEDIA;
                int ringVol = am.getStreamVolume(AudioManager.STREAM_RING);
                if (ringVol > 0) return AudioAttributes.USAGE_NOTIFICATION_RINGTONE;
            }
        } catch (Throwable ignored) {}
        return AudioAttributes.USAGE_ALARM;
    }

    private static boolean requestDuckFocus(Context ctx) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return false;
            AudioAttributes attrs = buildAudioAttributes(ctx);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioFocusRequest req = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .build();
                synchronized (LOCK) {
                    activeFocusRequest = req;
                }
                int res = am.requestAudioFocus(req);
                return res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            } else {
                @SuppressWarnings("deprecation")
                int res = am.requestAudioFocus(
                    null,
                    AudioManager.STREAM_ALARM,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                );
                return res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            }
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void abandonDuckFocus(Context ctx) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioFocusRequest req;
                synchronized (LOCK) {
                    req = activeFocusRequest;
                    activeFocusRequest = null;
                }
                if (req != null) {
                    am.abandonAudioFocusRequest(req);
                }
            } else {
                @SuppressWarnings("deprecation")
                int ignoredRes = am.abandonAudioFocus(null);
            }
        } catch (Throwable ignored) {}
    }

    private static void stopActiveMedia() {
        MediaPlayer mpToStop;
        Ringtone ringToStop;
        synchronized (LOCK) {
            mpToStop = activePlayer;
            activePlayer = null;
            ringToStop = activeRingtone;
            activeRingtone = null;
        }
        if (mpToStop != null) {
            try {
                if (mpToStop.isPlaying()) mpToStop.stop();
            } catch (Throwable ignored) {}
            try {
                mpToStop.reset();
            } catch (Throwable ignored) {}
            try {
                mpToStop.release();
            } catch (Throwable ignored) {}
        }
        if (ringToStop != null) {
            try {
                if (ringToStop.isPlaying()) ringToStop.stop();
            } catch (Throwable ignored) {}
        }
    }

    private static void triggerVibration(Context ctx) {
        try {
            long[] pattern = { 0L, 240L, 80L, 240L, 80L, 240L };
            Vibrator vib = getVibrator(ctx);
            if (vib == null || !vib.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = VibrationEffect.createWaveform(pattern, -1);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    vib.vibrate(effect);
                } else {
                    @SuppressWarnings("deprecation")
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                    vib.vibrate(effect, attrs);
                }
            } else {
                @SuppressWarnings("deprecation")
                long[] p = pattern;
                vib.vibrate(p, -1);
            }
        } catch (Throwable ignored) {}
    }

    private static void cancelVibration(Context ctx) {
        try {
            Vibrator vib = getVibrator(ctx);
            if (vib != null) vib.cancel();
        } catch (Throwable ignored) {}
    }

    private static Vibrator getVibrator(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return vm != null ? vm.getDefaultVibrator() : null;
        }
        @SuppressWarnings("deprecation")
        Vibrator v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
        return v;
    }
}
