package com.jxufe.jiangcaitong;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Log;

/**
 * 权限引导 —— 点开「千恋万花」组件时自动起来，依次申请：
 *   1) Android 13+ 的通知权限（POST_NOTIFICATIONS），跑步前台服务的常驻通知要靠它；
 *   2) 悬浮窗权限（SYSTEM_ALERT_WINDOW），计时小球要切到别的 App 也能看。
 *
 * 两个权限不能同时弹（系统会把后一个吞掉）：先走运行时权限对话框，
 * 它的回调里再跳系统设置页开悬浮窗；都授权了就直接 finish，用户无感。
 */
public final class CgPermActivity extends Activity {
    private static final String TAG = "CgPerm";
    private static final int REQ_NOTIFY = 41;
    private static final int REQ_OVERLAY = 42;

    private boolean needOverlay = false;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        try {
            needOverlay = !canOverlay();
            boolean needNotify = Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED;
            Log.d(TAG, "needNotify=" + needNotify + " needOverlay=" + needOverlay);
            if (needNotify) {
                requestPermissions(
                        new String[]{android.Manifest.permission.POST_NOTIFICATIONS},
                        REQ_NOTIFY);
            } else {
                gotoOverlay();
            }
        } catch (Throwable t) {
            Log.w(TAG, "onCreate: " + t.getMessage());
            finish();
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] grant) {
        super.onRequestPermissionsResult(req, perms, grant);
        gotoOverlay();
    }

    private void gotoOverlay() {
        if (!needOverlay) { finish(); return; }
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getPackageName()));
            startActivityForResult(i, REQ_OVERLAY);
        } catch (Throwable t) {
            Log.w(TAG, "overlay settings: " + t.getMessage());
            finish();
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_OVERLAY) finish();
    }

    private boolean canOverlay() {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(this);
    }
}
