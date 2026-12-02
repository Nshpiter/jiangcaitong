package com.jxufe.jiangcaitong;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * 跑步计时悬浮球 —— 按原包 FloatingBallController 还原：
 *   64dp 圆球、深灰底 + 绿色描边、应用图标 + 半透明遮罩、
 *   11sp 计时 / 10sp 阶段、默认右下角、可拖动、松手吸边、点一下回 App。
 *
 * 优先系统悬浮窗（TYPE_APPLICATION_OVERLAY），切到别的 App 也看得见；
 * 没给 SYSTEM_ALERT_WINDOW 时退回应用内悬浮。计时本身在前台服务里。
 */
public final class CgFloatBall {
    private static final int SIZE_DP = 64;
    private static final int EDGE_DP = 14;
    private static final int BG = 0xAA1F2937;       // 原包 -1440798409
    private static final int RING = 0xFF22C55E;     // 原包 StatusRing.RUNNING

    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static FrameLayout ball;
    private static TextView timeView;
    private static TextView stageView;
    private static WindowManager overlayWm;

    private CgFloatBall() {}

    private static int dp(Context c, int v) {
        return Math.round(v * c.getResources().getDisplayMetrics().density);
    }

    public static boolean canOverlay(Context c) {
        try {
            return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c);
        } catch (Throwable t) {
            return false;
        }
    }

    public static void show(final Activity a) {
        UI.post(new Runnable() {
            @Override public void run() {
                try {
                    remove();
                    if (a == null || a.isFinishing()) return;
                    Context app = a.getApplicationContext();
                    if (canOverlay(app) && showOverlay(app)) return;
                    showInApp(a);
                } catch (Throwable t) {
                    // 悬浮球是辅助显示，绝不能把跑步流程带崩
                }
            }
        });
    }

    /** 原包 show() 的球体：头像铺满整圆 + 白色小字计时 / 圈数，不加底色和遮罩。 */
    private static FrameLayout buildBall(Context c) {
        int size = dp(c, SIZE_DP);
        /* 备用底：头像加载失败时才看得到，正常状态完全被头像盖住。 */
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.OVAL);
        g.setColor(BG);
        FrameLayout v = new FrameLayout(c);
        v.setBackground(g);
        v.setClipToOutline(true);

        ImageView icon = new ImageView(c);
        /* 悬浮球头像用原包 ic_launcher（绿发角色），不是酱菜通自己的图标。 */
        icon.setImageResource(R.drawable.cg_ball_face);
        icon.setScaleType(ImageView.ScaleType.CENTER_CROP);
        v.addView(icon, new FrameLayout.LayoutParams(size, size));

        /* 参考图：字直接压在头像上，靠 shadow 保证可读，绝不用整块半透明遮罩盖脸。 */
        timeView = new TextView(c);
        timeView.setText("--:--");
        timeView.setTextColor(Color.WHITE);
        timeView.setTextSize(2, 11);
        timeView.setTypeface(Typeface.DEFAULT_BOLD);
        timeView.setGravity(Gravity.CENTER);
        timeView.setShadowLayer(5f, 0, 0, 0xDD000000);
        FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(-1, -2, Gravity.TOP);
        tp.topMargin = dp(c, 7);
        v.addView(timeView, tp);

        stageView = new TextView(c);
        stageView.setText("1/9");
        stageView.setTextColor(Color.WHITE);
        stageView.setTextSize(2, 11);
        stageView.setTypeface(Typeface.DEFAULT_BOLD);
        stageView.setGravity(Gravity.CENTER);
        stageView.setShadowLayer(5f, 0, 0, 0xDD000000);
        FrameLayout.LayoutParams sp = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        sp.bottomMargin = dp(c, 9);
        v.addView(stageView, sp);
        return v;
    }

    private static boolean showOverlay(Context c) {
        try {
            WindowManager wm = (WindowManager) c.getSystemService(Context.WINDOW_SERVICE);
            if (wm == null) return false;
            FrameLayout v = buildBall(c);
            int size = dp(c, SIZE_DP);
            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                    size, size,
                    Build.VERSION.SDK_INT >= 26
                            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                            : WindowManager.LayoutParams.TYPE_PHONE,
                    552,   // 原包 flags：NOT_FOCUSABLE | NOT_TOUCH_MODAL | LAYOUT_NO_LIMITS
                    PixelFormat.TRANSLUCENT);
            lp.gravity = Gravity.TOP | Gravity.START;
            lp.x = c.getResources().getDisplayMetrics().widthPixels - size - dp(c, EDGE_DP);
            lp.y = c.getResources().getDisplayMetrics().heightPixels - size - dp(c, EDGE_DP);
            attachOverlayDrag(c, v, lp, wm);
            wm.addView(v, lp);
            ball = v;
            overlayWm = wm;
            return true;
        } catch (Throwable t) {
            overlayWm = null;
            return false;
        }
    }

    private static void showInApp(Activity a) {
        FrameLayout v = buildBall(a);
        int size = dp(a, SIZE_DP);
        final FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(size, size);
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.leftMargin = a.getResources().getDisplayMetrics().widthPixels - size - dp(a, EDGE_DP);
        lp.topMargin = a.getResources().getDisplayMetrics().heightPixels - size - dp(a, EDGE_DP);
        attachInAppDrag(a, v, lp);
        a.addContentView(v, lp);
        ball = v;
    }

    private static void attachInAppDrag(final Activity a, final View v, final FrameLayout.LayoutParams lp) {
        final float slop = dp(a, 6);
        final float[] sx = new float[1], sy = new float[1];
        final int[] ox = new int[1], oy = new int[1];
        final boolean[] moved = new boolean[1];
        v.setOnTouchListener(new View.OnTouchListener() {
            @Override public boolean onTouch(View view, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        sx[0] = e.getRawX(); sy[0] = e.getRawY();
                        ox[0] = lp.leftMargin; oy[0] = lp.topMargin;
                        moved[0] = false;
                        v.animate().scaleX(0.94f).scaleY(0.94f).setDuration(90).start();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = e.getRawX() - sx[0], dy = e.getRawY() - sy[0];
                        if (!moved[0] && (Math.abs(dx) > slop || Math.abs(dy) > slop)) moved[0] = true;
                        if (moved[0]) {
                            lp.leftMargin = (int) (ox[0] + dx);
                            lp.topMargin = (int) (oy[0] + dy);
                            v.setLayoutParams(lp);
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        v.animate().scaleX(1f).scaleY(1f).setDuration(90).start();
                        if (!moved[0]) {
                            try {
                                Intent i = new Intent(a, MainActivity.class);
                                i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                                a.startActivity(i);
                            } catch (Throwable ignore) { }
                        } else {
                            int size = dp(a, SIZE_DP);
                            int w = a.getResources().getDisplayMetrics().widthPixels;
                            int cx = lp.leftMargin + size / 2;
                            lp.leftMargin = cx < w / 2 ? dp(a, EDGE_DP) : w - size - dp(a, EDGE_DP);
                            v.setLayoutParams(lp);
                        }
                        return true;
                    default:
                        return true;
                }
            }
        });
    }

    private static void attachOverlayDrag(final Context c, final View v,
                                          final WindowManager.LayoutParams lp,
                                          final WindowManager wm) {
        final float slop = dp(c, 6);
        final float[] sx = new float[1], sy = new float[1];
        final int[] ox = new int[1], oy = new int[1];
        final boolean[] moved = new boolean[1];
        v.setOnTouchListener(new View.OnTouchListener() {
            @Override public boolean onTouch(View view, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        sx[0] = e.getRawX(); sy[0] = e.getRawY();
                        ox[0] = lp.x; oy[0] = lp.y;
                        moved[0] = false;
                        v.animate().scaleX(0.94f).scaleY(0.94f).setDuration(90).start();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = e.getRawX() - sx[0], dy = e.getRawY() - sy[0];
                        if (!moved[0] && (Math.abs(dx) > slop || Math.abs(dy) > slop)) moved[0] = true;
                        if (moved[0]) {
                            lp.x = (int) (ox[0] + dx);
                            lp.y = (int) (oy[0] + dy);
                            try { wm.updateViewLayout(v, lp); } catch (Throwable ignore) { }
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        v.animate().scaleX(1f).scaleY(1f).setDuration(90).start();
                        if (!moved[0]) {
                            try {
                                Intent i = new Intent(c, MainActivity.class);
                                i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                                c.startActivity(i);
                            } catch (Throwable ignore) { }
                        } else {
                            int size = dp(c, SIZE_DP);
                            int w = c.getResources().getDisplayMetrics().widthPixels;
                            int cx = lp.x + size / 2;
                            lp.x = cx < w / 2 ? dp(c, EDGE_DP) : w - size - dp(c, EDGE_DP);
                            try { wm.updateViewLayout(v, lp); } catch (Throwable ignore) { }
                        }
                        return true;
                    default:
                        return true;
                }
            }
        });
    }

    public static void update(final String time, final String stage) {
        UI.post(new Runnable() {
            @Override public void run() {
                if (timeView != null) timeView.setText(time);
                if (stageView != null) stageView.setText(stage);
            }
        });
    }

    public static void hide() {
        UI.post(new Runnable() {
            @Override public void run() { remove(); }
        });
    }

    private static void remove() {
        if (ball != null && overlayWm != null) {
            try { overlayWm.removeView(ball); } catch (Throwable ignore) { }
        } else if (ball != null && ball.getParent() instanceof android.view.ViewGroup) {
            try { ((android.view.ViewGroup) ball.getParent()).removeView(ball); }
            catch (Throwable ignore) { }
        }
        ball = null;
        timeView = null;
        stageView = null;
        overlayWm = null;
    }
}
