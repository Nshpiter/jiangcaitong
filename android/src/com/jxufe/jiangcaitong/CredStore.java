package com.jxufe.jiangcaitong;

import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.security.KeyStore;
import java.security.SecureRandom;
import java.security.spec.KeySpec;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * 学号密码的落盘方式。
 *
 * 做法和 Windows 端的 DPAPI 一个思路：**密钥由系统保管，文件里只有密文**。
 * 这里用 Android Keystore 生成一把 AES-256 密钥（永不出 Keystore），
 * 每次加密现生成一个随机 IV，存成 base64(iv):base64(密文)。
 *
 * 效果：把 App 私有目录里的这个文件拷出来，在别的机器/别的应用里解不开。
 * 局限：root 过的机器、或者能在这个 App 进程里跑代码的攻击者，照样能解 ——
 *       所以它不是「绝对安全」，只是「拷走文件没用」。
 *
 * 🔴 2026-10-19 加了「备用方式」和「说清楚为什么没存上」。
 *    原因：用户反馈「每次打开都要重输密码」，而旧代码里 save() 失败只返回 false，
 *    界面上只有一句「密码没能加密保存」，既不知道是哪一步坏的，也没有任何补救。
 *    现在分两层：
 *      第一层  Keystore（最强，密钥由系统保管）
 *      第二层  ANDROID_ID + 随机盐 派生密钥（弱一档：拿到文件和这台机器的
 *              ANDROID_ID 就能解，但比「明文躺在 xml 里」好得多，
 *              更比「每次都让人重输」好得多）
 *    两层都失败时返回**具体原因**，界面必须原样告诉用户。
 *
 *    存下来的格式带前缀，读的时候按前缀选解密方式：
 *      k1:<iv>:<密文>                Keystore
 *      s1:<盐>:<iv>:<密文>           备用方式
 *      <iv>:<密文>（无前缀，旧版本）   当作 k1 处理
 */
public final class CredStore {

    private static final String PREFS = "jiangcaitong";
    private static final String FIELD = "cred";
    /** 门户密码单独一个字段。和教务那份是**两套账号**，混在一个 JSON 里必然串号。 */
    private static final String FIELD_PORTAL = "cred.portal";
    /**
     * 学习通存的是 **cookie**，不是密码。
     *
     * 为什么不存密码：学习通登录一次能管很久，存 cookie 就够用了；
     * 而且超星风控分级（首次警告 → 冻结 24 小时 → 灰名单人工申诉），
     * 少存一份密码就少一次「拿旧密码反复去撞」的机会。
     */
    private static final String FIELD_CX = "cx.cookies";
    /**
     * 学习通**多账号**：一个账号 = 一份 cookie 快照 + 身份（uid/name/fid）+ 备注。
     *
     * 🔴 jar 为什么不放 JS：插件跑在同一个 WebView 里，localStorage 对它全开。
     *    账号快照里是会话票据，放进 localStorage 等于让每个插件都能把用户的
     *    学习通登录态读走。所以元数据和 jar 都走原生加密存，JS 只拿得到
     *    「存了几个号、叫什么、uid 是谁」，永远拿不到 jar 内容。
     * 🔴 一个账号一格 pref：删账号只删自己那格，不会把别人的一起带走。
     * 🔴 同一时刻只有一个「活动账号」（java.net 的罐子是全局的）。切号 = 存当前 →
     *    清罐子 → 灌目标 → 校验；并发请求跨切换会串号，切换前必须等空闲。
     */
    private static final String FIELD_CX_ACCT = "cx.acct.meta";
    private static final String FIELD_CX_ACCT_ONE = "cx.acct.jar.";
    private static final String FIELD_CX_ACCT_CUR = "cx.acct.cur";
    /**
     * 江财教务的用户粘贴 cookie（真人浏览器登录后复制的 JSESSIONID 整串）。
     * 用同一套 Keystore 加密；服务端判失效时前端提示重贴，不自动拿旧值去撞。
     */
    private static final String FIELD_EAMS_COOKIE = "eams.cookie";
    /**
     * 学习通的**账号密码**（用户 2026-10-22 要求存的）。
     *
     * 为什么之前只存 cookie：登录一次能管很久，少存一份密码就少一次
     * 「拿旧密码反复去撞」触发风控的机会。但 cookie 会过期，一过期就得
     * 重新翻密码 —— 用户明确说不要这样。折中做法：
     *   · 密码加密存本机（和门户同一套 Keystore）
     *   · **只在用户点「重新连接」时用**，绝不后台自动去撞
     *   · 服务端明确说账号密码不对 ⇒ 立刻删掉这份，不拿错的密码反复试
     */
    private static final String FIELD_CX_PWD = "cx.pwd";
    /** 住理生活的账号密码（加密）。过期时静默续一次用，见文件尾部 saveZl。 */
    private static final String FIELD_ZL = "zl.cred";
    /**
     * 慧生活798（宿舍接水）：整段 JSON（token + 手机号 + 设备列表）。
     *
     * 🔴 和 cookie 一样走 {@link #savePlain} —— 只有一份加解密实现。
     *    另抄一份的话，两边的前缀（k1/s1）和备用方式迟早漂移。
     * 🔴 这里面有**登录凭据**（token 等同于一张长期门票），必须加密存。
     */
    private static final String FIELD_WATER = "water.state";
    /**
     * 财务处（校园统一支付平台）：整段 JSON（学号 + 密码 + 欠费快照 + 选过的房间）。
     *
     * 🔴 又是**独立一格**。教务 / 门户 / 饮水 / 财务处是四套账号，
     *    塞进同一个 JSON 必然串号 —— 门户那次已经踩过。
     * 🔴 密码必须留：这个平台的会话 cookie 是 ASP.NET 的，二十分钟不动就过期，
     *    只存 cookie 等于每次打开都要重输。登录没有验证码，重登很便宜。
     */
    private static final String FIELD_CW = "cw.state";
    private static final String SALT = "cred.salt";
    private static final String KEY_ALIAS = "jiangcaitong.cred.v1";
    private static final String TRANSFORM = "AES/GCM/NoPadding";
    private static final int TAG_BITS = 128;
    private static final int PBKDF2_ROUNDS = 20000;

    private CredStore() {}

    // ------------------------------------------------------------ 存取入口

    /**
     * 存。
     *
     * @return 空串 = 存好了（Keystore）；"soft" = 存好了但走的是备用方式；
     *         "fail: xxx" = **没存上**，xxx 是给人看的原因。
     */
    public static String save(String user, String pass) {
        return saveInto(FIELD, user, pass);
    }

    /** 门户密码。和教务那份**分开存**：两套账号，塞进同一个 JSON 必然串号。 */
    public static String savePortal(String user, String pass) {
        return saveInto(FIELD_PORTAL, user, pass);
    }

    /** 江财教务粘贴的 cookie（原文串）。空串 = 存好了。 */
    public static String saveEamsCookie(String raw) {
        if (raw == null || raw.isEmpty()) return "fail: 没有可存的 cookie";
        return savePlain(FIELD_EAMS_COOKIE, raw);
    }

    public static String loadEamsCookie() {
        return loadPlain(FIELD_EAMS_COOKIE);
    }

    public static String eamsCookieState() {
        if (readBlob(FIELD_EAMS_COOKIE).isEmpty()) return "none";
        return loadPlain(FIELD_EAMS_COOKIE).isEmpty() ? "broken" : "ok";
    }

    public static void clearEamsCookie() {
        clearField(FIELD_EAMS_COOKIE);
    }

    /** 学习通的 cookie 罐子（整段 JSON）。空串 = 存好了，其余同 save()。 */
    public static String saveCx(String cookiesJson) {
        if (cookiesJson == null || cookiesJson.isEmpty()) return "fail: 没有可存的 cookie";
        return savePlain(FIELD_CX, cookiesJson);
    }

    /** 取回 cookie JSON。解不开返回空串。 */
    public static String loadCx() {
        return loadPlain(FIELD_CX);
    }

    public static String cxState() {
        if (readBlob(FIELD_CX).isEmpty()) return "none";
        return loadPlain(FIELD_CX).isEmpty() ? "broken" : "ok";
    }

    public static void clearCx() {
        clearField(FIELD_CX);
    }

    // ------------------------------------------------------------ 学习通多账号

    /** 账号列表（只有元数据，永远不含 jar）。解不开当空列表。 */
    public static String cxAcctList() {
        String json = loadPlain(FIELD_CX_ACCT);
        if (json.isEmpty()) return "[]";
        try {
            return new JSONArray(json).toString();
        } catch (Throwable t) {
            return "[]";
        }
    }

    /**
     * 存一个账号（jar + 元数据），并把它设为当前账号。
     *
     * @param id        空串 = 新建；只允许字母数字下划线和连字符
     * @param metaJson  里有 label / uid / name / fid 就用，其余字段忽略
     * @return "" 成功（Keystore）/ "soft" 走了备用方式 / "fail: 原因"
     */
    public static String cxAcctSave(String id, String metaJson, String cookiesJson) {
        if (cookiesJson == null || cookiesJson.isEmpty() || "[]".equals(cookiesJson)) {
            return "fail: 没有可存的登录态";
        }
        String aid = id == null ? "" : id.trim();
        if (aid.isEmpty()) aid = "a" + System.currentTimeMillis();
        if (!aid.matches("[A-Za-z0-9_-]{1,32}")) return "fail: 账号标识不合法";

        JSONObject meta = new JSONObject();
        try {
            if (metaJson != null && !metaJson.isEmpty()) meta = new JSONObject(metaJson);
        } catch (Throwable ignored) {
            // 元数据写坏了不该拦住存 jar —— 顶多这个账号没名字
        }
        try {
            meta.put("id", aid);
            meta.put("at", System.currentTimeMillis());
        } catch (Throwable ignored) { }

        String r1 = savePlain(FIELD_CX_ACCT_ONE + aid, cookiesJson);
        if (r1.startsWith("fail")) return r1;

        JSONArray out = new JSONArray();
        boolean hit = false;
        try {
            JSONArray old = new JSONArray(cxAcctList());
            for (int i = 0; i < old.length(); i++) {
                JSONObject o = old.optJSONObject(i);
                if (o == null) continue;
                if (aid.equals(o.optString("id", ""))) {
                    out.put(meta);
                    hit = true;
                } else {
                    out.put(o);
                }
            }
        } catch (Throwable ignored) { }
        if (!hit) {
            if (out.length() >= 8) return "fail: 最多保存 8 个账号";
            out.put(meta);
        }
        String r2 = savePlain(FIELD_CX_ACCT, out.toString());
        if (r2.startsWith("fail")) {
            if (!hit) clearField(FIELD_CX_ACCT_ONE + aid);   // 别留一个没人认领的 jar
            return r2;
        }
        prefs().edit().putString(FIELD_CX_ACCT_CUR, aid).commit();
        return (r1.isEmpty() && r2.isEmpty()) ? "" : "soft";
    }

    /** 取某个账号的 jar（解密）。标识不合法或解不开返回空串。 */
    public static String cxAcctLoad(String id) {
        String aid = id == null ? "" : id.trim();
        if (!aid.matches("[A-Za-z0-9_-]{1,32}")) return "";
        return loadPlain(FIELD_CX_ACCT_ONE + aid);
    }

    /** 删一个账号：jar、元数据、当前指针一起清。 */
    public static void cxAcctDel(String id) {
        String aid = id == null ? "" : id.trim();
        if (!aid.matches("[A-Za-z0-9_-]{1,32}")) return;
        clearField(FIELD_CX_ACCT_ONE + aid);
        JSONArray out = new JSONArray();
        try {
            JSONArray old = new JSONArray(cxAcctList());
            for (int i = 0; i < old.length(); i++) {
                JSONObject o = old.optJSONObject(i);
                if (o == null || aid.equals(o.optString("id", ""))) continue;
                out.put(o);
            }
        } catch (Throwable ignored) { }
        if (out.length() == 0) clearField(FIELD_CX_ACCT);
        else savePlain(FIELD_CX_ACCT, out.toString());
        if (aid.equals(cxAcctCurrent())) clearField(FIELD_CX_ACCT_CUR);
    }

    public static String cxAcctCurrent() {
        try {
            return prefs().getString(FIELD_CX_ACCT_CUR, "");
        } catch (Throwable t) {
            return "";
        }
    }

    public static void cxAcctSetCurrent(String id) {
        String aid = id == null ? "" : id.trim();
        if (!aid.matches("[A-Za-z0-9_-]{1,32}")) return;
        try {
            prefs().edit().putString(FIELD_CX_ACCT_CUR, aid).commit();
        } catch (Throwable ignored) { }
    }

    /** 学习通账号密码。返回值和 save() 同构（'' 成功 / 'soft' / 'fail: 原因'）。 */
    public static String saveCxPwd(String user, String pass) {
        return saveInto(FIELD_CX_PWD, user, pass);
    }

    public static String loadCxPwd() {
        return loadFrom(FIELD_CX_PWD);
    }

    public static String cxPwdState() {
        return stateOf(FIELD_CX_PWD);
    }

    public static void clearCxPwd() {
        clearField(FIELD_CX_PWD);
    }

    // ---- 住理生活（洗澡热水）2026-11-24 U79 ----
    // 为什么也要存密码：住理的 session 会过期（真机报 login_timeout），
    // 过期后账单还有缓存能看、开水的业务接口却一步都走不动。
    // 存一份加密的账号密码，过期时**静默续一次**，人不必再翻密码。
    // 🔴 和学习通同样的纪律：只在服务端明确说会话过期时用，不后台反复撞。
    public static String saveZl(String user, String pass) {
        return saveInto(FIELD_ZL, user, pass);
    }

    public static String loadZl() {
        return loadFrom(FIELD_ZL);
    }

    public static String zlPwdState() {
        return stateOf(FIELD_ZL);
    }

    public static void clearZl() {
        clearField(FIELD_ZL);
    }

    // ---- 慧生活798（宿舍接水）----
    // 存的是整段 JSON：token、手机号、设备列表、上次同步时间。
    // 和 cookie 同一套（savePlain），不另起一份加解密。

    /** 空串 = 存好了，其余同 save()。 */
    public static String saveWater(String json) {
        if (json == null || json.isEmpty()) return "fail: 没有可存的数据";
        return savePlain(FIELD_WATER, json);
    }

    /** 取回 JSON。解不开返回空串（当作没登录），绝不把异常抛给 JS。 */
    public static String loadWater() {
        return loadPlain(FIELD_WATER);
    }

    /** "none" / "ok" / "broken"，给界面区分「没登录」和「存着但解不开」。 */
    public static String waterState() {
        if (readBlob(FIELD_WATER).isEmpty()) return "none";
        return loadPlain(FIELD_WATER).isEmpty() ? "broken" : "ok";
    }

    public static void clearWater() {
        clearField(FIELD_WATER);
    }

    // ---- 财务处（校园统一支付平台）----
    // 和慧生活一样存整段 JSON，走 savePlain，不另抄一份加解密。

    /** 空串 = 存好了，其余同 save()。 */
    public static String saveCw(String json) {
        if (json == null || json.isEmpty()) return "fail: 没有可存的数据";
        return savePlain(FIELD_CW, json);
    }

    /** 取回 JSON。解不开返回空串（当作没登录），绝不把异常抛给 JS。 */
    public static String loadCw() {
        return loadPlain(FIELD_CW);
    }

    public static String cwState() {
        if (readBlob(FIELD_CW).isEmpty()) return "none";
        return loadPlain(FIELD_CW).isEmpty() ? "broken" : "ok";
    }

    public static void clearCw() {
        clearField(FIELD_CW);
    }

    private static String saveInto(String field, String user, String pass) {
        String json;
        try {
            JSONObject o = new JSONObject();
            o.put("u", user);
            o.put("p", pass);
            json = o.toString();
        } catch (Throwable t) {
            return "fail: 组装数据出错（" + brief(t) + "）";
        }
        return savePlain(field, json);
    }

    /**
     * 存一段任意文本（自己保证里面是什么）。学习通那边存的是 cookie JSON。
     *
     * 抽出来是为了**只有一份加解密实现** —— 以前只有账号密码走这里，
     * 再抄一份给 cookie 的话，两边的前缀/备用方式迟早会漂移。
     */
    private static String savePlain(String field, String plain) {
        // 第一层：Keystore
        String whyKeystore = null;
        try {
            String blob = "k1:" + encryptWithKeystore(plain);
            if (prefs().edit().putString(field, blob).commit()) return "";
            whyKeystore = "写文件失败";
        } catch (Throwable t) {
            whyKeystore = brief(t);
        }

        // 第二层：软件密钥
        try {
            String blob = "s1:" + encryptWithSoftware(plain);
            if (prefs().edit().putString(field, blob).commit()) return "soft";
            return "fail: 写文件失败（Keystore：" + whyKeystore + "）";
        } catch (Throwable t) {
            return "fail: 系统密钥库不可用（" + whyKeystore + "），备用方式也失败（" + brief(t) + "）";
        }
    }

    /** 取。解不开一律返回空串（当作没绑），绝不把异常抛给 JS。 */
    public static String load() {
        return loadFrom(FIELD);
    }

    public static String loadPortal() {
        return loadFrom(FIELD_PORTAL);
    }

    private static String loadFrom(String field) {
        String json = loadPlain(field);
        if (json.isEmpty()) return "";
        try {
            JSONObject o = new JSONObject(json);
            String u = o.optString("u", "");
            String p = o.optString("p", "");
            if (u.isEmpty() || p.isEmpty()) return "";
            JSONObject out = new JSONObject();
            out.put("u", u);
            out.put("p", p);
            return out.toString();
        } catch (Throwable t) {
            return "";
        }
    }

    /** 解一段密文。解不开一律返回空串（当作没存），绝不把异常抛给 JS。 */
    private static String loadPlain(String field) {
        String blob = readBlob(field);
        if (blob.isEmpty()) return "";
        try {
            if (blob.startsWith("s1:")) return decryptWithSoftware(blob.substring(3));
            if (blob.startsWith("k1:")) return decryptWithKeystore(blob.substring(3));
            return decryptWithKeystore(blob);            // 旧版本没有前缀
        } catch (Throwable t) {
            return "";
        }
    }

    /**
     * 本机凭据的状态，给界面用来说人话。
     *
     *   "none"    从来没存上过（或者被清掉了）
     *   "ok"      存着，而且解得开
     *   "broken"  存着，但解不开 —— 系统密钥库被重置过（换机恢复、升级、
     *             清过「凭据存储」），旧密文就废了。这种情况必须让用户重输，
     *             而且不该说成「没保存」—— 那是两回事。
     */
    public static String state() {
        return stateOf(FIELD);
    }

    public static String portalState() {
        return stateOf(FIELD_PORTAL);
    }

    private static String stateOf(String field) {
        if (readBlob(field).isEmpty()) return "none";
        return loadFrom(field).isEmpty() ? "broken" : "ok";
    }

    public static void clear() {
        clearField(FIELD);
    }

    public static void clearPortal() {
        clearField(FIELD_PORTAL);
    }

    private static void clearField(String field) {
        try {
            prefs().edit().remove(field).commit();
        } catch (Throwable ignored) {
            // 清不掉也没别的办法；至少别让「解绑」按钮报错
        }
    }

    // ------------------------------------------------------------ Keystore

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return kg.generateKey();
    }

    private static String encryptWithKeystore(String plain) throws Exception {
        byte[] iv = newIv();
        Cipher c = Cipher.getInstance(TRANSFORM);
        c.init(Cipher.ENCRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, iv));
        byte[] ct = c.doFinal(plain.getBytes("UTF-8"));
        return b64(iv) + ":" + b64(ct);
    }

    private static String decryptWithKeystore(String body) throws Exception {
        int i = body.indexOf(':');
        if (i <= 0) throw new IllegalArgumentException("格式不对");
        byte[] iv = unB64(body.substring(0, i));
        byte[] ct = unB64(body.substring(i + 1));
        Cipher c = Cipher.getInstance(TRANSFORM);
        c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, iv));
        return new String(c.doFinal(ct), "UTF-8");
    }

    // ------------------------------------------------------------ 备用方式

    /**
     * 盐只在第一次生成，之后复用 —— 换了盐旧密文就解不开了。
     */
    private static byte[] salt() {
        SharedPreferences p = prefs();
        String s = p.getString(SALT, "");
        if (s != null && !s.isEmpty()) {
            try {
                return unB64(s);
            } catch (Throwable ignored) {
                // 盐坏了就只能换一个（旧密文随之作废，等于让用户重输一次）
            }
        }
        byte[] fresh = new byte[16];
        new SecureRandom().nextBytes(fresh);
        p.edit().putString(SALT, b64(fresh)).commit();
        return fresh;
    }

    private static SecretKey softwareKey(byte[] salt) throws Exception {
        Context ctx = App.ctx();
        if (ctx == null) throw new IllegalStateException("应用上下文为空");
        String id = Settings.Secure.getString(ctx.getContentResolver(), Settings.Secure.ANDROID_ID);
        if (id == null) id = "";
        KeySpec spec = new PBEKeySpec((id + "|jiangcaitong.cred").toCharArray(),
                salt, PBKDF2_ROUNDS, 256);
        SecretKeyFactory f = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA1");
        return new SecretKeySpec(f.generateSecret(spec).getEncoded(), "AES");
    }

    private static String encryptWithSoftware(String plain) throws Exception {
        byte[] s = salt();
        byte[] iv = newIv();
        Cipher c = Cipher.getInstance(TRANSFORM);
        c.init(Cipher.ENCRYPT_MODE, softwareKey(s), new GCMParameterSpec(TAG_BITS, iv));
        byte[] ct = c.doFinal(plain.getBytes("UTF-8"));
        return b64(s) + ":" + b64(iv) + ":" + b64(ct);
    }

    private static String decryptWithSoftware(String body) throws Exception {
        String[] parts = body.split(":");
        if (parts.length != 3) throw new IllegalArgumentException("格式不对");
        byte[] s = unB64(parts[0]);
        byte[] iv = unB64(parts[1]);
        byte[] ct = unB64(parts[2]);
        Cipher c = Cipher.getInstance(TRANSFORM);
        c.init(Cipher.DECRYPT_MODE, softwareKey(s), new GCMParameterSpec(TAG_BITS, iv));
        return new String(c.doFinal(ct), "UTF-8");
    }

    // ------------------------------------------------------------ 小工具

    private static SharedPreferences prefs() {
        Context ctx = App.ctx();
        if (ctx == null) throw new IllegalStateException("应用上下文为空");
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String readBlob(String field) {
        try {
            String b = prefs().getString(field, "");
            return b == null ? "" : b;
        } catch (Throwable t) {
            return "";
        }
    }

    private static byte[] newIv() {
        byte[] iv = new byte[12];
        new SecureRandom().nextBytes(iv);
        return iv;
    }

    private static String b64(byte[] b) {
        return Base64.encodeToString(b, Base64.NO_WRAP);
    }

    private static byte[] unB64(String s) {
        return Base64.decode(s, Base64.NO_WRAP);
    }

    /** 异常压成一行短话，别把整段堆栈塞进界面。也绝不带出密码。 */
    private static String brief(Throwable t) {
        String m = t.getMessage();
        String s = t.getClass().getSimpleName() + (m == null ? "" : ": " + m);
        return s.length() > 80 ? s.substring(0, 80) + "…" : s;
    }
}
