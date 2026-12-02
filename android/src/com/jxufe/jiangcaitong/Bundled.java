package com.jxufe.jiangcaitong;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

/**
 * 随包内置的第三方安装包（2026-11-30）。
 *
 * 干什么：把 `assets/bundled/<id>.apk` 解出来、交给系统安装器，装好之后
 * 从插件卡片一键拉起。用户装酱菜通的时候这个东西就跟着来了，不用再去找
 * 安装包、不用浏览器下载。
 *
 * 🔴 为什么不能「直接在酱菜通里跑」：这些包是**原生程序**（.so + 自己的
 *    Activity），WebView 只能跑网页。唯一能让它跑起来的办法就是装进系统 ——
 *    所以这里做的是「解包 + 拉起安装器」，装完是一个独立 App。别想着把
 *    dex 合进来：那要改它的 Application、资源 ID、so 加载路径，且它自己
 *    校验签名，改完大概率起不来。
 *
 * 🔴 为什么解到 ApkProvider 那个目录：安装器只认 content:// （Android 7 起
 *    file:// 直接抛 FileUriExposedException），而那个 provider 只肯借
 *    `bundled-*.apk` / `jiangcaitong-*.apk` 两种名字。放别处等于白解。
 *
 * 🔴 为什么用 `.part` 再 rename：解到一半被杀进程（用户切走、系统清后台）
 *    会留下半个文件，而「文件存在」是下次跳过的依据 —— 半个包装到一半报
 *    「解析软件包时出现问题」，用户只会以为包坏了。临时文件 + rename 保证
 *    「看见的就是完整的」。
 */
public final class Bundled {

    /** 一个内置包的全部已知信息。**只认这张表**，不接受网页传任意路径。 */
    public static final class Item {
        public final String id;      // 插件里用的短名（同时是文件名的一部分）
        public final String asset;   // assets/bundled/ 下的文件名
        public final String name;    // 给人看的名字
        public final String pkg;     // 装好之后的包名

        Item(String id, String asset, String name, String pkg) {
            this.id = id;
            this.asset = asset;
            this.name = name;
            this.pkg = pkg;
        }
    }

    /**
     * 内置清单。
     *
     * 🔴 加一条要同时改三处，少一处就是「点了没反应」：
     *    ① 这里；② AndroidManifest 的 &lt;queries&gt;（Android 11 起不声明就查不到装没装）；
     *    ③ NativeBridge.ALLOWED_APPS（openApp 的白名单）。
     *    插件那边用 `bundledInfo('<id>')` 拿状态，不需要改。
     */
    /* 2026-11-30 晚：千恋万花改成内置面板（协议搬进 CgSport），不再带第三方安装包。
       机制留着 —— 以后要带别的包，往这里加一行、把 apk 放回 android/bundled/ 就行。 */
    private static final Item[] ITEMS = {};

    private Bundled() { }

    public static Item find(String id) {
        if (id == null) return null;
        String s = id.trim();
        for (Item it : ITEMS) {
            if (it.id.equals(s)) return it;
        }
        return null;
    }

    /** 解出来的文件叫什么。必须在 ApkProvider 的白名单里（bundled-<id>.apk）。 */
    public static String fileName(Item it) {
        return "bundled-" + it.id + ".apk";
    }

    /** 解出来的文件放哪。和 ApkProvider 的目录是同一个方法算出来的。 */
    public static File target(Context c, Item it) {
        return new File(ApkProvider.dir(c), fileName(it));
    }

    /** 装没装。查不到（没装 / 包可见性没声明）都算没装。 */
    public static boolean installed(Context c, Item it) {
        if (c == null || it == null) return false;
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(it.pkg, 0);
            return pi != null;
        } catch (Throwable t) {
            return false;
        }
    }

    /** 装着的那个版本号；查不到给空串。 */
    public static String installedVer(Context c, Item it) {
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(it.pkg, 0);
            return pi == null ? "" : String.valueOf(pi.versionName);
        } catch (Throwable t) {
            return "";
        }
    }

    /**
     * assets 里那份有没有随包进来。**只看包里有不有**，不解压 ——
     * 公开仓库构建时没有 android/bundled/，插件要能分清「没带」和「没解」。
     *
     * 🔴 用 list() 而不是 open()：那个 apk 在包里是压缩存储的，open() 拿到的是
     *    一个解压流 —— 虽然不读就不真解压，但每 2.5 秒（卡片刷新）开一次
     *    12 MB 的流没有意义。列目录只读 asset 索引，几乎零开销。
     */
    public static boolean bundled(Context c, Item it) {
        if (c == null || it == null) return false;
        try {
            String[] names = c.getAssets().list("bundled");
            if (names == null) return false;
            for (String n : names) {
                if (it.asset.equals(n)) return true;
            }
            return false;
        } catch (Throwable t) {
            return false;
        }
    }

    /**
     * 把 assets 里的包解到私有目录。返回 `"ok"` 或 `"fail: …"`。
     *
     * 已经解过（文件存在且非空）就直接返回 ok：第二次点安装几乎是瞬间的，
     * 不会再读写 12 MB。
     */
    public static String extract(Context c, Item it) {
        if (c == null || it == null) return "fail:noctx";
        File dst = target(c, it);
        if (dst.isFile() && dst.length() > 0) return "ok";

        File tmp = new File(dst.getParentFile(), dst.getName() + ".part");
        InputStream in = null;
        FileOutputStream out = null;
        try {
            in = c.getAssets().open("bundled/" + it.asset);
            out = new FileOutputStream(tmp);
            byte[] buf = new byte[64 * 1024];
            int n;
            long total = 0;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                total += n;
            }
            out.flush();
            out.close();
            out = null;
            if (total <= 0) {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
                return "fail:empty";
            }
            if (dst.exists() && !dst.delete()) return "fail:busy";
            if (!tmp.renameTo(dst)) {
                // 极少数 ROM 上同目录 rename 也会失败：退回复制一次。
                if (!copy(tmp, dst)) return "fail:rename";
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
            return "ok";
        } catch (Throwable t) {
            return "fail:" + t.getClass().getSimpleName();
        } finally {
            close(in);
            close(out);
            // 只清自己的半成品；dst 可能已经被别的线程写好了，别动它。
            if (tmp.exists() && !dst.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
        }
    }

    private static boolean copy(File from, File to) {
        InputStream in = null;
        FileOutputStream out = null;
        try {
            in = new java.io.FileInputStream(from);
            out = new FileOutputStream(to);
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
            return true;
        } catch (Throwable t) {
            //noinspection ResultOfMethodCallIgnored
            to.delete();
            return false;
        } finally {
            close(in);
            close(out);
        }
    }

    /** 解包 + 拉起系统安装器。返回 `"ok"` / `"fail: …"`。 */
    public static String install(Context c, Item it) {
        if (c == null || it == null) return "fail:noctx";
        String r = extract(c, it);
        if (!"ok".equals(r)) return r;
        String name = fileName(it);
        File f = ApkProvider.fileOf(c, name);
        if (f == null || !f.isFile() || f.length() <= 0) return "fail:file";
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(ApkProvider.uriFor(name), ApkProvider.MIME);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(i);
            return "ok";
        } catch (Throwable t) {
            // Android 10 起后台不让起页面。调用方在前台（用户点了卡片），
            // 正常不会走到这儿；真走到了也没有更好的办法，如实回失败。
            return "fail:" + t.getClass().getSimpleName();
        }
    }

    /** 直接拉起已装好的那个 App。返回 `"ok"` / `"notinstalled"` / `"fail: …"`。 */
    public static String open(Context c, Item it) {
        if (c == null || it == null) return "fail:noctx";
        try {
            Intent i = c.getPackageManager().getLaunchIntentForPackage(it.pkg);
            if (i == null) return "notinstalled";
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            return "ok";
        } catch (Throwable t) {
            return "fail:" + t.getClass().getSimpleName();
        }
    }

    /**
     * 给插件看的状态。字段名固定，插件按它画卡片：
     * `bundled` 包里带没带 / `ready` 解出来没有 / `installed` 系统里装没装 /
     * `ver` 装着的版本 / `size` 解出来多大。
     *
     * 🔴 永远返回 JSON 对象（出错也是 `{}`），不返回 null：插件那边
     *    `JSON.parse(null)` 不抛但会得到 null，再取字段就是 TypeError。
     */
    public static String info(Context c, String id) {
        JSONObject o = new JSONObject();
        try {
            Item it = find(id);
            if (it == null) return o.toString();
            File f = target(c, it);
            o.put("id", it.id);
            o.put("name", it.name);
            o.put("pkg", it.pkg);
            o.put("bundled", bundled(c, it));
            o.put("ready", f.isFile() && f.length() > 0);
            o.put("size", f.isFile() ? f.length() : 0);
            o.put("installed", installed(c, it));
            o.put("ver", installedVer(c, it));
            o.put("sdk", Build.VERSION.SDK_INT);
        } catch (Throwable t) {
            // 上面的 put 只会抛 JSONException（键不为 null 时其实不会），吞掉。
        }
        return o.toString();
    }

    private static void close(java.io.Closeable c) {
        if (c == null) return;
        try {
            c.close();
        } catch (Throwable t) {
            // 关不上就算了
        }
    }
}
