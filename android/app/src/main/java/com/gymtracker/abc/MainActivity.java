package com.gymtracker.abc;

import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "GymTrackerMain";
    private static final int BG_COLOR = Color.parseColor("#050a14");
    private static final long RECOVERY_COOLDOWN_MS = 6000L;
    private static long lastRecoveryAtMs = 0L;

    private final Handler resumeHandler = new Handler(Looper.getMainLooper());
    private boolean isActivityResumed = false;
    private boolean renderProcessLost = false;
    private boolean hasCompletedInitialLoad = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(RestTimerPlugin.class);
        registerPlugin(ExternalBackupPlugin.class);
        super.onCreate(savedInstanceState);
        if (getWindow() != null && getWindow().getDecorView() != null) {
            getWindow().getDecorView().setBackgroundColor(BG_COLOR);
        }
        configureWebViewResilience();
        handleNotificationActionIntent(getIntent());
    }

    private void configureWebViewResilience() {
        Bridge b = getBridge();
        if (b == null) return;
        WebView wv = b.getWebView();
        if (wv != null) {
            wv.setBackgroundColor(BG_COLOR);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try {
                    wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
                } catch (Exception e) {
                    Log.w(TAG, "setRendererPriorityPolicy failed: " + e.getMessage());
                }
            }
        }
        b.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView webView) {
                hasCompletedInitialLoad = true;
            }

            @Override
            public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                Log.w(TAG, "WebView render process gone (didCrash="
                    + (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail != null ? detail.didCrash() : "unknown")
                    + ")");
                renderProcessLost = true;
                if (isActivityResumed) {
                    triggerCleanRecovery("render_process_gone");
                }
                return true;
            }
        });
    }

    private void triggerCleanRecovery(String reason) {
        long now = System.currentTimeMillis();
        if (now - lastRecoveryAtMs < RECOVERY_COOLDOWN_MS) {
            Log.w(TAG, "Skipping recovery (" + reason + ") due to cooldown");
            return;
        }
        lastRecoveryAtMs = now;
        Log.w(TAG, "Recovering WebView cleanly (" + reason + ")");
        resumeHandler.removeCallbacksAndMessages(null);
        runOnUiThread(() -> {
            if (!isFinishing() && !isDestroyed()) {
                recreate();
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        isActivityResumed = true;
        if (renderProcessLost) {
            renderProcessLost = false;
            triggerCleanRecovery("resume_after_render_gone");
            return;
        }
        Bridge b = getBridge();
        WebView wv = b != null ? b.getWebView() : null;
        if (wv != null) {
            wv.setBackgroundColor(BG_COLOR);
            try {
                wv.onResume();
                wv.resumeTimers();
            } catch (Exception e) {
                Log.w(TAG, "WebView resume warning: " + e.getMessage());
            }
            if (hasCompletedInitialLoad) {
                scheduleDomHealthWatchdog(wv);
            }
        }
    }

    private void scheduleDomHealthWatchdog(WebView wv) {
        resumeHandler.removeCallbacksAndMessages(null);
        resumeHandler.postDelayed(() -> {
            if (!isActivityResumed || isFinishing() || isDestroyed()) return;
            final boolean[] responded = { false };
            Runnable timeoutGuard = () -> {
                if (!responded[0] && isActivityResumed && !isFinishing() && !isDestroyed()) {
                    triggerCleanRecovery("js_watchdog_timeout");
                }
            };
            resumeHandler.postDelayed(timeoutGuard, 3500L);
            try {
                wv.evaluateJavascript(
                    "(function(){try{return Boolean(document.getElementById('view-train') && document.body && document.body.children.length > 0 && window.GymApp);}catch(e){return false;}})()",
                    value -> {
                        responded[0] = true;
                        resumeHandler.removeCallbacks(timeoutGuard);
                        if (!isActivityResumed || isFinishing() || isDestroyed()) return;
                        if (!"true".equals(value) && wv.getProgress() >= 100) {
                            triggerCleanRecovery("blank_dom_detected");
                        }
                    }
                );
            } catch (Exception e) {
                responded[0] = true;
                resumeHandler.removeCallbacks(timeoutGuard);
                triggerCleanRecovery("eval_js_exception");
            }
        }, 650L);
    }

    @Override
    public void onPause() {
        isActivityResumed = false;
        resumeHandler.removeCallbacksAndMessages(null);
        super.onPause();
    }

    @Override
    public void onDestroy() {
        resumeHandler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationActionIntent(intent);
    }

    private void handleNotificationActionIntent(Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        long now = System.currentTimeMillis();

        if (RestTimerNotificationHelper.ACTION_STOP_ALARM.equals(action)) {
            RestTimerNotificationHelper.stopAlarmOnly(this);
            RestTimerPlugin.emitAction("alarm_ended", 0L, now, false);
            intent.setAction(Intent.ACTION_MAIN);
            return;
        }

        if (RestTimerNotificationHelper.ACTION_STOP.equals(action)
            || RestTimerNotificationHelper.ACTION_STOP_OPEN.equals(action)) {
            getSharedPreferences(RestTimerNotificationHelper.PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putString(RestTimerNotificationHelper.KEY_LAST_ACTION, "stop")
                .putLong(RestTimerNotificationHelper.KEY_UPDATED_AT_MS, now)
                .apply();
            RestTimerNotificationHelper.cancelCountdown(this, false);
            RestTimerPlugin.emitAction("stop", 0L, now, false);
            intent.setAction(Intent.ACTION_MAIN);
        }
    }
}
