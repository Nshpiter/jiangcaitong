package com.jxufe.jiangcaitong;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import org.json.JSONObject;

/**
 * 跑步前台服务（对照原包 SportService）：
 *  - startForeground + 常驻通知，App 切后台/锁屏不被系统当普通后台线程收掉；
 *  - PARTIAL_WAKE_LOCK，屏幕熄灭后 CPU 仍能走计时；
 *  - 真正的计时和上传在 CgSport.executeRun()，和原来的逻辑完全一样。
 *
 * 2026-11-30 19:21 用户要求补：原包是前台 Service + WakeLock，
 * 我们之前只有应用内线程，切后台久了会被杀。
 */
public class CgRunService extends Service {
    static final String EXTRA_KM = "km";
    static final String EXTRA_PATH = "path";
    private static final String CHANNEL = "cg_run";
    private static final int NOTIF_ID = 7301;

    private PowerManager.WakeLock wake;
    private volatile boolean running = false;

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "跑步计时", NotificationManager.IMPORTANCE_MIN);
                ch.setDescription("跑步时的计时和上传进度");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        final double km = intent.getDoubleExtra(EXTRA_KM, 2.8);
        final String path = intent.getStringExtra(EXTRA_PATH);
        startForeground(NOTIF_ID, note("准备开始", 0, km));
        acquireWake();
        running = true;

        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    CgSport.executeRun(getApplicationContext(), km, path);
                } finally {
                    running = false;
                    releaseWake();
                    stopForeground(true);
                    stopSelf();
                }
            }
        }, "cg-run-service").start();

        /* 每秒把 CgSport 的进度同步到通知栏。 */
        new Thread(new Runnable() {
            @Override public void run() {
                while (running) {
                    try { Thread.sleep(1000); } catch (InterruptedException e) { break; }
                    if (!running) break;
                    try {
                        JSONObject o = new JSONObject(CgSport.statusJson(getApplicationContext()));
                        String msg = o.optString("msg", "正在跑步");
                        int pct = o.optInt("pct", 0);
                        updateNote(msg, pct, km);
                    } catch (Throwable ignore) { }
                }
            }
        }, "cg-run-note").start();
        return START_NOT_STICKY;
    }

    private void acquireWake() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm == null) return;
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "JiangCaiTong:CgRun");
            wake.setReferenceCounted(false);
            wake.acquire(2 * 60 * 60 * 1000L);   // 最多两小时，跑完主动释放
        } catch (Throwable ignore) { }
    }

    private void releaseWake() {
        try {
            if (wake != null && wake.isHeld()) wake.release();
        } catch (Throwable ignore) { }
        wake = null;
    }

    private Notification note(String text, int pct, double km) {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) b = new Notification.Builder(this, CHANNEL);
        else b = new Notification.Builder(this);
        b.setSmallIcon(android.R.drawable.ic_popup_sync)
                .setContentTitle("千恋万花 · 正在跑步")
                .setContentText(text + " · " + String.format(java.util.Locale.US, "%.1f", km) + " km")
                .setContentIntent(pi)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setProgress(100, Math.max(0, Math.min(100, pct)), false);
        return b.build();
    }

    private void updateNote(String text, int pct, double km) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, note(text, pct, km));
        } catch (Throwable ignore) { }
    }

    /** 原包 SportService：从任务栏划掉 App 就停止，避免进度永远卡在“跑步中”。 */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        CgSport.requestStop(getApplicationContext());
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running = false;
        releaseWake();
        CgSport.onServiceDestroyed();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
