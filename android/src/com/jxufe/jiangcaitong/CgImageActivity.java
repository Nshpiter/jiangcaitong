package com.jxufe.jiangcaitong;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

/**
 * 从相册挑一张图，当作「千恋万花」面板里的路线示意图。
 *
 * 这一页自己不显示任何东西 —— 起来就拉系统相册，选完（或取消）立刻关掉。
 * 结果放在 {@link #FILE}，网页那头用 {@link CgBridge#image(String)} 取回
 * data URI 显示。不申请读相册权限：ACTION_GET_CONTENT 拿的是用户当场选的
 * 那一张，系统授权的临时 Uri，用完即弃。
 *
 * 🔴 存的是缩放后的 JPEG，不是原图：相册里随手一张动辄 4000×3000，
 *    原样转 base64 过 JS 桥能把 WebView 卡住好几秒。
 */
public final class CgImageActivity extends Activity {

    static final String FILE = "cg_route_user.jpg";
    static volatile boolean done = false;   // 一轮选择结束了（成功或失败）
    static volatile String err = "";        // 空 = 成功

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        try {
            Intent i = new Intent(Intent.ACTION_GET_CONTENT);
            i.setType("image/*");
            i.addCategory(Intent.CATEGORY_OPENABLE);
            startActivityForResult(Intent.createChooser(i, "选一张路线图"), 1);
        } catch (Throwable t) {
            err = "打不开相册：" + t.getMessage();
            done = true;
            finish();
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        try {
            if (req != 1) return;
            if (res != RESULT_OK || data == null || data.getData() == null) {
                err = "没选图片";
                done = true;
                finish();
                return;
            }
            Uri uri = data.getData();
            InputStream in = getContentResolver().openInputStream(uri);
            if (in == null) throw new Exception("这张图读不出来");
            Bitmap bm = BitmapFactory.decodeStream(in);
            try { in.close(); } catch (Exception ignore) { }
            if (bm == null) throw new Exception("这张图解不开");

            int w = bm.getWidth(), h = bm.getHeight();
            float sc = Math.min(1f, 1200f / (float) Math.max(w, h));
            if (sc < 1f) {
                Bitmap small = Bitmap.createScaledBitmap(bm,
                        Math.max(1, (int) (w * sc)), Math.max(1, (int) (h * sc)), true);
                bm.recycle();
                bm = small;
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            if (!bm.compress(Bitmap.CompressFormat.JPEG, 82, bos)) {
                throw new Exception("这张图存不了");
            }
            FileOutputStream fos = new FileOutputStream(new File(getFilesDir(), FILE));
            try {
                fos.write(bos.toByteArray());
            } finally {
                fos.close();
            }
            bm.recycle();
            err = "";
        } catch (Throwable t) {
            err = String.valueOf(t.getMessage());
        }
        done = true;
        finish();
    }

    /** 恢复默认：删掉存着的那张图，下一次打卡改交随包默认图。 */
    static void clear(Context ctx) {
        try {
            File f = new File(ctx.getFilesDir(), FILE);
            if (f.exists()) f.delete();
        } catch (Throwable ignore) { }
        err = "";
        done = false;
    }

    /** 取当前存着的那张图，转成网页能直接塞进 img.src 的 data URI。 */
    static String dataUri(Activity act) {
        try {
            File f = new File(act.getFilesDir(), FILE);
            if (!f.exists() || f.length() <= 0) return "";
            byte[] raw = new byte[(int) f.length()];
            InputStream in = new java.io.FileInputStream(f);
            try {
                int off = 0, n;
                while (off < raw.length && (n = in.read(raw, off, raw.length - off)) > 0) off += n;
            } finally {
                in.close();
            }
            return "data:image/jpeg;base64,"
                    + android.util.Base64.encodeToString(raw, android.util.Base64.NO_WRAP);
        } catch (Throwable t) {
            return "";
        }
    }
}
