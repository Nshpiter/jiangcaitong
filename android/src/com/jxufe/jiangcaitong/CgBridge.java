package com.jxufe.jiangcaitong;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

/**
 * 网页那一面的「千恋万花」。
 *
 * 只做四件事：登录 / 开跑 / 报进度 / 读成绩。真正的协议在 {@link CgSport} 里。
 *
 * 🔴 开跑是**后台线程**：一次要 1~3 秒（要编号、预检、提交三次请求），
 *    同步做会把 WebView 卡住 —— 进度条就是它在转，卡住的话看起来像死机。
 *    所以 run() 立刻返回，界面靠 status() 轮询。
 */
public class CgBridge {

    private final Activity act;

    public CgBridge(Activity a) {
        act = a;
        // 和原包一样：读回上次留下的 token/secret，后台核对一次；服务端不认才重新登录。
        CgSport.restoreSession(a);
        CgSport.verifySession(a);
    }

    /** {has, state, pct, msg, km, sec, busy, at} */
    @JavascriptInterface
    public String status() {
        try {
            return CgSport.statusJson(act);
        } catch (Throwable t) {
            return "{\"has\":false,\"state\":\"error\",\"msg\":\"状态读不出来\"}";
        }
    }

    /** 打开学校认证页。空串 = 打开了；否则是原因。 */
    @JavascriptInterface
    public String login() {
        try {
            act.startActivity(new Intent(act, CgLoginActivity.class));
            return "";
        } catch (Throwable t) {
            return "打不开认证页：" + t.getMessage();
        }
    }

    /** 带可选账号/密码打开认证页；空串就让用户在学校页面自己填。 */
    @JavascriptInterface
    public String loginWith(String user, String pass) {
        try {
            Intent i = new Intent(act, CgLoginActivity.class);
            i.putExtra("cg_user", user == null ? "" : user);
            i.putExtra("cg_pass", pass == null ? "" : pass);
            act.startActivity(i);
            return "";
        } catch (Throwable t) {
            return "打不开认证页：" + t.getMessage();
        }
    }

    /** 点开组件时弹权限：通知 + 悬浮窗。空串 = 已拉起引导页。 */
    @JavascriptInterface
    public String perms() {
        try {
            act.startActivity(new Intent(act, CgPermActivity.class));
            return "";
        } catch (Throwable t) {
            return String.valueOf(t.getMessage());
        }
    }

    /** 悬浮球权限：1=已允许；0=没允许。 */
    @JavascriptInterface
    public String overlayStatus() {
        return CgFloatBall.canOverlay(act) ? "1" : "0";
    }

    /** 打开系统悬浮窗设置页。 */
    @JavascriptInterface
    public String overlay() {
        try {
            if (CgFloatBall.canOverlay(act)) return "1";
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + act.getPackageName()));
            act.startActivity(i);
            return "0";
        } catch (Throwable t) {
            return "0";
        }
    }

    /** 停止本轮（不提交）。 */
    @JavascriptInterface
    public String stop() {
        try {
            CgSport.requestStop(act);
            return "";
        } catch (Throwable t) {
            return String.valueOf(t.getMessage());
        }
    }

    /** 开跑。空串 = 已经排上；否则是原因。 */
    @JavascriptInterface
    public String run(String km) {
        try {
            double d = Double.parseDouble(km);
            if (d < 2.5 || d > 7.0) return "距离要在 2.5~7.0 公里之间";
            if (!CgSport.isAuthenticated(act)) return "先在学校认证里登录一次";
            CgSport.run(act, d, "");
            return "";
        } catch (Throwable t) {
            return String.valueOf(t.getMessage());
        }
    }

    /** 跑完是否把已选的打卡图一起交上去 —— 🔴 2026-12-02 废弃（E9）：
     *  原包主流程没有传图这一步，且旧开关是死的（uploadPicture 根本不读它）。
     *  保留空方法是为了老版本 JS 调用不炸，行为为「什么都不做」。 */
    @JavascriptInterface
    public void uploadImage(boolean on) { /* 废弃：无操作 */ }

    /** 跑步链路诊断日志（脱敏后）：给插件页拉走写进 appLog，真机复测带回。 */
    @JavascriptInterface
    public String diag() {
        try {
            return CgSport.diagDump();
        } catch (Throwable t) {
            return "";
        }
    }

    /** 学校有效成绩。kind: term=本学期 / month=本月。 */
    @JavascriptInterface
    public String stats(String kind) {
        try {
            return CgSport.stats(act, kind);
        } catch (Throwable t) {
            return "{\"ok\":false,\"err\":\"查不到\"}";
        }
    }

    /** 带路径开跑：pathJson 为 random / 预设 id / 自定义四角。 */
    @JavascriptInterface
    public String runPath(String km, String pathJson) {
        try {
            double d = Double.parseDouble(km);
            if (d < 2.5 || d > 7.0) return "距离要在 2.5~7.0 公里之间";
            if (!CgSport.isAuthenticated(act)) return "先在学校认证里登录一次";
            CgSport.run(act, d, pathJson);
            return "";
        } catch (Throwable t) {
            return String.valueOf(t.getMessage());
        }
    }

    /** 可选跑道清单，给界面列出来用。 */
    @JavascriptInterface
    public String paths() {
        StringBuilder sb = new StringBuilder("[");
        for (CgSport.Bounds p : CgSport.PATHS) {
            if (sb.length() > 1) sb.append(',');
            sb.append("{\"id\":\"").append(p.id).append("\",\"name\":\"").append(p.name)
              .append("\"}");
        }
        return sb.append(']').toString();
    }

    /** 打开系统相册挑一张路线示意图。空串 = 相册已经打开。 */
    @JavascriptInterface
    public String pickImage() {
        try {
            act.startActivity(new Intent(act, CgImageActivity.class));
            return "";
        } catch (Throwable t) {
            return "打不开相册：" + t.getMessage();
        }
    }

    /** 恢复默认打卡图：删掉用户存的那张；空串 = 已删。 */
    @JavascriptInterface
    public String clearImage() {
        try {
            CgImageActivity.clear(act);
            return "";
        } catch (Throwable t) {
            return String.valueOf(t.getMessage());
        }
    }

    /**
     * 取相册那张图（data URI，能直接塞进 img.src）。
     * mode='new' 只在新一轮挑图结束后才返回，供网页轮询；
     * mode='all' 每次都返回当前存着的图，供页面刚打开时加载。
     * 返回以 ERR: 开头表示挑图没成功（用户取消也算）。
     */
    @JavascriptInterface
    public String image(String mode) {
        try {
            boolean fresh = CgImageActivity.done;
            if (fresh) {
                CgImageActivity.done = false;
                if (!CgImageActivity.err.isEmpty()) return "ERR:" + CgImageActivity.err;
            }
            if ("new".equals(mode) && !fresh) return "";
            return CgImageActivity.dataUri(act);
        } catch (Throwable t) {
            return "";
        }
    }

    @JavascriptInterface
    public String logout() {
        try {
            CgSport.clearSession(act);
            return "";
        } catch (Throwable t) {
            return String.valueOf(t.getMessage());
        }
    }

    /** 只在调试时用：把签名那一段的输入输出吐出来，方便对服务端报错。 */
    @JavascriptInterface
    public String peek(String path) {
        try {
            String secret = CgSport.sessionSecret(act);
            if (secret.isEmpty()) return "{}";
            long ms = System.currentTimeMillis();
            return "{\"timestamp\":\"" + CgSport.obfuscateTimestamp(ms)
                    + "\",\"sign\":\"" + CgSport.computeSign(path, secret, ms, null) + "\"}";
        } catch (Throwable t) {
            return "{\"err\":\"" + t.getMessage() + "\"}";
        }
    }
}
