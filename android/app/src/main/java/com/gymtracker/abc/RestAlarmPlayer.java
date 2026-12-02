package com.gymtracker.abc;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

public final class RestAlarmPlayer {

    private static final int SAMPLE_RATE = 44100;
    private static final long REPEAT_INTERVAL_MS = 2400L;

    private static final Object LOCK = new Object();
    private static volatile boolean playing = false;
    private static volatile int generation = 0;
    private static Thread workerThread = null;
    private static AudioTrack activeTrack = null;
    private static Ringtone activeRingtone = null;
    private static AudioFocusRequest activeFocusRequest = null;

    private RestAlarmPlayer() {}

    public static boolean isPlaying() {
        return playing;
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
                short[] melodyPcm = playSound ? synthesizeMelodyPcm() : null;

                while (isCurrentGeneration(myGen)) {
                    triggerVibration(appCtx);
                    if (playSound) {
                        boolean playedTrack = playPcmOnce(appCtx, melodyPcm, myGen);
                        if (!playedTrack && isCurrentGeneration(myGen)) {
                            playFallbackRingtone(appCtx);
                        }
                    }

                    long elapsed = System.currentTimeMillis() - startedAt;
                    if (elapsed >= totalLimitMs || !isCurrentGeneration(myGen)) {
                        break;
                    }

                    long stepWait = playSound ? REPEAT_INTERVAL_MS : Math.min(1200L, totalLimitMs);
                    long sleepEnd = System.currentTimeMillis() + stepWait;
                    while (isCurrentGeneration(myGen) && System.currentTimeMillis() < sleepEnd) {
                        if (System.currentTimeMillis() - startedAt >= totalLimitMs) {
                            break;
                        }
                        try {
                            Thread.sleep(Math.min(120L, Math.max(10L, sleepEnd - System.currentTimeMillis())));
                        } catch (InterruptedException ignored) {
                            break;
                        }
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

    private static boolean isCurrentGeneration(int myGen) {
        synchronized (LOCK) {
            return playing && generation == myGen;
        }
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
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(chooseUsage(ctx))
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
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

    private static short[] synthesizeMelodyPcm() {
        double[] freqs = { 1174.66, 1396.91, 1174.66, 1760.00 };
        double[] starts = { 0.00, 0.12, 0.24, 0.36 };
        double[] durs = { 0.10, 0.10, 0.10, 0.17 };

        double totalSec = 0.58;
        int totalSamples = (int) Math.ceil(totalSec * SAMPLE_RATE);
        double[] mix = new double[totalSamples];

        for (int n = 0; n < freqs.length; n++) {
            double f = freqs[n];
            double fSub = f * 0.5;
            int sStart = Math.max(0, (int) (starts[n] * SAMPLE_RATE));
            int sDur = Math.max(1, (int) (durs[n] * SAMPLE_RATE));
            int attackSamples = Math.max(1, (int) (0.010 * SAMPLE_RATE));
            int releaseStart = Math.max(attackSamples, sDur - (int) (0.030 * SAMPLE_RATE));

            for (int i = 0; i < sDur && (sStart + i) < totalSamples; i++) {
                double t = (double) i / SAMPLE_RATE;
                double env;
                if (i < attackSamples) {
                    env = (double) i / attackSamples;
                } else if (i >= releaseStart) {
                    env = Math.max(0.0, (double) (sDur - i) / Math.max(1, sDur - releaseStart));
                } else {
                    env = 1.0;
                }
                double phase = (t * f) % 1.0;
                double tri = 1.0 - 4.0 * Math.abs(phase - 0.5);
                double sub = Math.sin(2.0 * Math.PI * fSub * t);
                double sample = (tri * 0.65 + sub * 0.35) * env * 0.68;
                mix[sStart + i] += sample;
            }
        }

        // Filtro passabasso a 1 polo (~2600 Hz) per rendere il tono caldo e morbido
        double dt = 1.0 / SAMPLE_RATE;
        double rc = 1.0 / (2.0 * Math.PI * 2600.0);
        double alpha = dt / (rc + dt);
        double prev = 0.0;
        short[] pcm = new short[totalSamples];
        for (int i = 0; i < totalSamples; i++) {
            prev = prev + alpha * (mix[i] - prev);
            double clamped = Math.max(-0.95, Math.min(0.95, prev));
            pcm[i] = (short) (clamped * 32767.0);
        }
        return pcm;
    }

    private static boolean playPcmOnce(Context ctx, short[] pcm, int myGen) {
        if (pcm == null || pcm.length == 0 || !isCurrentGeneration(myGen)) return false;
        AudioTrack track = null;
        try {
            int usage = chooseUsage(ctx);
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(usage)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            AudioFormat format = new AudioFormat.Builder()
                .setSampleRate(SAMPLE_RATE)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build();

            int bufferBytes = pcm.length * 2;
            track = new AudioTrack.Builder()
                .setAudioAttributes(attrs)
                .setAudioFormat(format)
                .setBufferSizeInBytes(bufferBytes)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build();

            if (track.getState() != AudioTrack.STATE_INITIALIZED) {
                track.release();
                return false;
            }

            synchronized (LOCK) {
                if (!playing || generation != myGen) {
                    track.release();
                    return false;
                }
                activeTrack = track;
            }

            int written = track.write(pcm, 0, pcm.length);
            if (written <= 0) {
                return false;
            }
            track.play();
            if (track.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) {
                return false;
            }

            long waitMs = Math.round((pcm.length * 1000.0) / SAMPLE_RATE) + 40L;
            long endWait = System.currentTimeMillis() + waitMs;
            while (isCurrentGeneration(myGen) && System.currentTimeMillis() < endWait) {
                try {
                    Thread.sleep(Math.min(50L, Math.max(5L, endWait - System.currentTimeMillis())));
                } catch (InterruptedException ignored) {
                    break;
                }
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        } finally {
            if (track != null) {
                synchronized (LOCK) {
                    if (activeTrack == track) {
                        activeTrack = null;
                    }
                }
                try {
                    if (track.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                        track.stop();
                    }
                } catch (Throwable ignored) {}
                try {
                    track.release();
                } catch (Throwable ignored) {}
            }
        }
    }

    private static void playFallbackRingtone(Context ctx) {
        try {
            Ringtone prevRing;
            synchronized (LOCK) {
                prevRing = activeRingtone;
                activeRingtone = null;
            }
            if (prevRing != null) {
                try {
                    if (prevRing.isPlaying()) prevRing.stop();
                } catch (Throwable ignored) {}
            }

            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (uri == null) {
                uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            }
            if (uri == null) return;
            Ringtone r = RingtoneManager.getRingtone(ctx, uri);
            if (r == null) return;
            r.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(chooseUsage(ctx))
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            synchronized (LOCK) {
                if (!playing) return;
                activeRingtone = r;
            }
            r.play();
        } catch (Throwable ignored) {}
    }

    private static void stopActiveMedia() {
        AudioTrack trackToStop;
        Ringtone ringToStop;
        synchronized (LOCK) {
            trackToStop = activeTrack;
            activeTrack = null;
            ringToStop = activeRingtone;
            activeRingtone = null;
        }
        if (trackToStop != null) {
            try {
                if (trackToStop.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                    trackToStop.stop();
                }
            } catch (Throwable ignored) {}
            try {
                trackToStop.release();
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
