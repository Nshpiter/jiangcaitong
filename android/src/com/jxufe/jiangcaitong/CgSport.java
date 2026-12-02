package com.jxufe.jiangcaitong;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.TreeMap;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * 「千恋万花」那套跑步接口的本地实现（2026-11-30 逆向还原）。
 *
 * 由来：那个包是 Jetpack Compose 原生程序，WebView 装不进去，两个 APK 也合不了
 * （资源表按包名编译，合并后 ID 全错位）。所以把它干的事原样搬到酱菜通里：
 *
 *   CAS 登录（WebView 里点，人来做验证码）
 *     → GET  /cgapp-server/cas/appLogin  拿 token / secret
 *     → GET  /api/l/v7/sportsId          要一个本次运动 id
 *     → POST /api/l/v6.1/prejudgment     预检（去掉轨迹）
 *     → POST /api/l/v7/savesports        提交（轨迹 + 各项指标，AES 加密 + 签名）
 *
 * 协议细节全部来自反编译（CryptoUtils / CGSportClient / RingTrajectory），
 * 对应关系写在每个方法头上。**所有请求都是读自己的成绩、交自己的跑步**，
 * 不碰别人数据。
 *
 * 🔴 三处容易抄错、抄错就 100% 被服务端拒：
 *   ① 签名材料是「派生密钥 + 路径 + 参数/密文 + 8 字节毫秒(大端) + 反向派生密钥」；
 *   ② 表单提交时参数不是 URL 编码后的串，而是 "jsonsports" + 密文（+ 号换成空格）；
 *   ③ 签名算完还要往固定位置插 5 个字（199st），插完 69 位。
 */
public final class CgSport {

    static final String APP = "http://ggtypt.jxufe.cn/cgapp-server/";
    static final String CAS = "https://ssl.jxufe.edu.cn";
    static final String PREFS = "jct_cgsport";

    /** 官方默认操场范围（反编译 TrajectoryGenerator.DEFAULT_BOUNDS）。 */
    static final double MIN_LAT = 28.7285, MAX_LAT = 28.7298;
    static final double MIN_LNG = 115.8185, MAX_LNG = 115.8195;
    private static final String ROUTE_ID = "81";
    private static final String ROUTE_NAME = "麦庐园校区操场";

    /** 可选跑道：六条都绕**整个操场一整圈**，差别在外圈/内圈和整圈轻轻偏移。
     *  2026-11-30 18:26 按用户要求退回「上上版」：
     *  去掉 twist 往内交叉（六条看着一样），恢复 scale + shiftLat/shiftLng。
     *  服务端只收坐标与 routeId，名字是给人看的。 */
    static final class Bounds {
        final String id, name;
        final double minLat, maxLat, minLng, maxLng;
        final double scale;                 // 占可跑范围的比例：0.47 外圈，0.36 内圈
        final double shiftLat, shiftLng;    // 整圈中心偏移（度）：偏北/南/西/东
        final double phase;                 // 起跑/终点沿圈的位置（0~1 圈），六条各不相同
        Bounds(String id, String name, double a, double b, double c, double d) {
            this(id, name, a, b, c, d, 0.47, 0, 0, 0);
        }
        Bounds(String id, String name, double a, double b, double c, double d,
               double scale, double shiftLat, double shiftLng, double phase) {
            this.id = id; this.name = name;
            minLat = a; maxLat = b; minLng = c; maxLng = d;
            this.scale = scale; this.shiftLat = shiftLat; this.shiftLng = shiftLng;
            this.phase = phase;
        }
    }
    static final Bounds[] PATHS = {
        new Bounds("1", "路线1", MIN_LAT, MAX_LAT, MIN_LNG, MAX_LNG, 0.47, 0, 0, 0.00),
        new Bounds("2", "路线2", MIN_LAT, MAX_LAT, MIN_LNG, MAX_LNG, 0.36, 0, 0, 0.17),
        new Bounds("3", "路线3", MIN_LAT, MAX_LAT, MIN_LNG, MAX_LNG, 0.40, 0.00003, 0, 0.34),
        new Bounds("4", "路线4", MIN_LAT, MAX_LAT, MIN_LNG, MAX_LNG, 0.40, -0.00003, 0, 0.50),
        new Bounds("5", "路线5", MIN_LAT, MAX_LAT, MIN_LNG, MAX_LNG, 0.40, 0, -0.00002, 0.67),
        new Bounds("6", "路线6", MIN_LAT, MAX_LAT, MIN_LNG, MAX_LNG, 0.40, 0, 0.00002, 0.83)
    };

    private static final byte[] AES_KEY = {
            (byte) 0xad, (byte) 0x8d, (byte) 0xad, 0x28, 0x69, (byte) 0xc5, (byte) 0xe0, 0x17,
            0x30, 0x3e, 0x5f, 0x48, (byte) 0x85, (byte) 0x8d, (byte) 0xb3, 0x12,
            (byte) 0x9b, (byte) 0xf4, (byte) 0xd0, 0x7a, 0x47, (byte) 0xd8, 0x5b, (byte) 0xea,
            (byte) 0xaa, (byte) 0xa9, (byte) 0xd2, 0x6f, 0x43, 0x6d, 0x23, 0x2a};
    private static final String DIRTY = "199st";
    private static final int[] DIRTY_POS = {12, 28, 36, 38, 58};

    /* ===== 进度：JS 每秒来问一次，全放静态字段 ===== */
    private static volatile String stState = "idle";   // idle/login/fetch/run/submit/done/error
    private static volatile int stPct = 0;
    private static volatile String stMsg = "";
    private static volatile long stStart = 0;
    private static volatile int stSec = 0;
    private static volatile double stKm = 0;
    private static volatile boolean busy = false;

    private CgSport() {
    }

    /* ===== 诊断日志（2026-12-02 安全闸门配套）=====
     * 🔴 只记：请求 path（不含 query 里的敏感值）、HTTP code、耗时、发没发、失败原因。
     *    绝不记 token / secret / Cookie / 学号 / 返回里的个人信息。
     *    真机复测靠它回答「每个写请求到底发出去没有、返回了什么」。 */
    private static final java.util.concurrent.ConcurrentLinkedDeque<String> DIAG =
            new java.util.concurrent.ConcurrentLinkedDeque<>();

    static void diag(String line) {
        try {
            String t = new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date());
            DIAG.add(t + " " + line);
            while (DIAG.size() > 60) DIAG.poll();
        } catch (Throwable ignore) { }
    }

    /** 给 CgBridge.diag() 用：全量倒出来（JS 侧按行增量写进 appLog）。 */
    static String diagDump() {
        StringBuilder sb = new StringBuilder();
        for (String s : DIAG) {
            if (sb.length() > 0) sb.append('\n');
            sb.append(s);
        }
        return sb.toString();
    }

    /* ===================== 密码学（对照 CryptoUtils） ===================== */

    /** CryptoUtils.deriveSecret：64 位十六进制直接当 32 字节，否则 base64 → [4:20]=iv、[20:]=密文。 */
    static byte[] deriveSecret(String s) throws Exception {
        String str = String.valueOf(s);
        if (str.length() == 64) {
            boolean hex = true;
            for (int i = 0; i < str.length(); i++) {
                char c = str.charAt(i);
                if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))) {
                    hex = false;
                    break;
                }
            }
            if (hex) {
                byte[] out = new byte[32];
                for (int i = 0; i < 32; i++) {
                    out[i] = (byte) Integer.parseInt(str.substring(i * 2, i * 2 + 2), 16);
                }
                return out;
            }
        }
        byte[] raw = Base64.decode(str, Base64.DEFAULT);
        if (raw.length < 20) throw new Exception("secret too short: " + raw.length);
        byte[] iv = new byte[16];
        System.arraycopy(raw, 4, iv, 0, 16);
        byte[] ct = new byte[raw.length - 20];
        System.arraycopy(raw, 20, ct, 0, ct.length);
        Cipher c = Cipher.getInstance("AES/CBC/NoPadding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(AES_KEY, "AES"), new IvParameterSpec(iv));
        return c.doFinal(ct);
    }

    /** CryptoUtils.encryptAES：key = secret 前 16 个**字符**的 UTF-8，AES/ECB/PKCS5。 */
    static String encryptAES(String plain, String secret) throws Exception {
        byte[] key = secret.substring(0, Math.min(16, secret.length())).getBytes(StandardCharsets.UTF_8);
        Cipher c = Cipher.getInstance("AES/ECB/PKCS5Padding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"));
        return Base64.encodeToString(c.doFinal(plain.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
    }

    /** CryptoUtils.insertDirty：往固定位置依次插 5 个字（每次插入都会把后面的下标推后）。 */
    static String insertDirty(String hash) {
        StringBuilder sb = new StringBuilder(hash);
        for (int i = 0; i < DIRTY_POS.length && i < DIRTY.length(); i++) {
            sb.insert(DIRTY_POS[i], DIRTY.charAt(i));
        }
        return sb.toString();
    }

    /** 查询串材料：按 key 排序后「key+value」直接拼，值要先 URL 解码。 */
    static byte[] queryMaterial(String path) throws Exception {
        int q = path.indexOf('?');
        if (q < 0 || q == path.length() - 1) return new byte[0];
        String query = path.substring(q + 1);
        TreeMap<String, String> kv = new TreeMap<>();
        for (String part : query.split("&")) {
            if (part.isEmpty()) continue;
            int e = part.indexOf('=');
            String k = e < 0 ? part : part.substring(0, e);
            String v = e < 0 ? "" : part.substring(e + 1);
            kv.put(URLDecoder.decode(k, "UTF-8"), URLDecoder.decode(v, "UTF-8"));
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (Map.Entry<String, String> en : kv.entrySet()) {
            out.write(en.getKey().getBytes(StandardCharsets.UTF_8));
            out.write(en.getValue().getBytes(StandardCharsets.UTF_8));
        }
        return out.toByteArray();
    }

    /** CryptoUtils.computeSign。 */
    static String computeSign(String path, String secret, long ms, String encrypted) throws Exception {
        byte[] derived = deriveSecret(secret);
        byte[] rev = new byte[derived.length];
        for (int i = 0; i < derived.length; i++) rev[i] = derived[derived.length - 1 - i];
        String pathOnly = path;
        int q = pathOnly.indexOf('?');
        if (q >= 0) pathOnly = pathOnly.substring(0, q);
        byte[] body = null;
        if (encrypted != null) {
            body = ("jsonsports" + encrypted.replace("+", " ")).getBytes(StandardCharsets.UTF_8);
        }
        byte[] material = encrypted == null ? queryMaterial(path) : body;
        ByteBuffer buf = ByteBuffer.allocate(derived.length + pathOnly.getBytes(StandardCharsets.UTF_8).length
                + material.length + 8 + rev.length);
        buf.put(derived);
        buf.put(pathOnly.getBytes(StandardCharsets.UTF_8));
        buf.put(material);
        buf.putLong(ms);
        buf.put(rev);
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(buf.array());
        StringBuilder hex = new StringBuilder();
        for (byte b : digest) hex.append(String.format(Locale.US, "%02x", b));
        return insertDirty(hex.toString());
    }

    /** splitMix64 finalizer，返回十进制（时间戳不再明文出现在 header 里）。 */
    static String obfuscateTimestamp(long v) {
        long z = v;
        z = (z ^ (z >>> 30)) * 0xbf58476d1ce4e5b9L;
        z = (z ^ (z >>> 27)) * 0x94d049bb133111ebL;
        z = z ^ (z >>> 31);
        // 🔴 不能用 Long.toUnsignedString：那是 API 26 才有的，minSdk 23 上会
        //    NoSuchMethodError（而且崩在后台线程，界面只看到「跑不动」）。
        if (z >= 0) return Long.toString(z);
        return java.math.BigInteger.valueOf(z)
                .add(java.math.BigInteger.ONE.shiftLeft(64)).toString();
    }

    /** CryptoUtils.computeV1：**无参、内部自己取当前毫秒**（2026-12-02 E4 对齐——
     *  参考包里 timestamp/sign/client 用同一个 ms，v1 独立看表，四个头不严格同源）。 */
    static String v1() throws Exception {
        long ms = System.currentTimeMillis();
        byte[] d = MessageDigest.getInstance("MD5").digest(String.valueOf(ms).getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder();
        for (byte b : d) hex.append(String.format(Locale.US, "%02x", b));
        return hex.toString();
    }

    static String clientHeader(String secret, long ms) throws Exception {
        return encryptAES("{\"heap\":\"0\",\"root\":\"1\",\"t\":\"" + ms + "\"}", secret);
    }

    /* ===================== 设备信息（对照 DeviceInfo） ===================== */

    static String imei(Context c) {
        String id;
        try {
            id = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.ANDROID_ID);
        } catch (Throwable t) {
            id = null;
        }
        if (id == null || id.length() < 12) id = "0123456789abcdef";
        return "00000000-" + id.substring(0, 4) + "-" + id.substring(4, 8) + "-"
                + id.substring(8, 12) + "-" + padEnd(id.substring(12), 12);
    }

    private static String padEnd(String s, int n) {
        StringBuilder sb = new StringBuilder(s);
        while (sb.length() < n) sb.append('0');
        return sb.substring(0, n);
    }

    static String userAgent() {
        return "cgapp/2.9.8(Linux;Android " + Build.VERSION.SDK_INT + ";" + Build.MANUFACTURER + "/" + Build.MODEL + ")";
    }

    static String phoneVersion() {
        return Build.MODEL + "," + Build.VERSION.SDK_INT + ",9|2.9.8";
    }

    /* ===================== HTTP ===================== */

    private static final Map<String, String> COOKIES = new HashMap<>();

    static synchronized void putCookies(Map<String, List<String>> headers) {
        if (headers == null) return;
        for (Map.Entry<String, List<String>> en : headers.entrySet()) {
            if (en.getKey() == null || !"set-cookie".equalsIgnoreCase(en.getKey())) continue;
            for (String raw : en.getValue()) {
                if (raw == null) continue;
                int semi = raw.indexOf(';');
                String pair = semi > 0 ? raw.substring(0, semi) : raw;
                int eq = pair.indexOf('=');
                if (eq > 0) COOKIES.put(pair.substring(0, eq).trim(), pair.substring(eq + 1).trim());
            }
        }
    }

    static synchronized String cookieHeader() {
        if (COOKIES.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> en : COOKIES.entrySet()) {
            if (sb.length() > 0) sb.append("; ");
            sb.append(en.getKey()).append('=').append(en.getValue());
        }
        return sb.toString();
    }

    static synchronized void setCookieHeader(String raw) {
        if (raw == null) return;
        for (String part : raw.split(";")) {
            int eq = part.indexOf('=');
            if (eq > 0) COOKIES.put(part.substring(0, eq).trim(), part.substring(eq + 1).trim());
        }
    }

    static String http(String url, String method, Map<String, String> headers, String body) throws Exception {
        return httpRaw(url, method, headers, body == null ? null : body.getBytes(StandardCharsets.UTF_8));
    }

    /** 二进制 body：上传图片用（multipart 里有 JPEG 字节，不能被 UTF-8 转坏）。 */
    static String httpRaw(String url, String method, Map<String, String> headers, byte[] body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", userAgent());
        String ck = cookieHeader();
        if (!ck.isEmpty()) c.setRequestProperty("Cookie", ck);
        if (headers != null) {
            for (Map.Entry<String, String> en : headers.entrySet()) {
                if (en.getValue() != null) c.setRequestProperty(en.getKey(), en.getValue());
            }
        }
        if (body != null) {
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(body.length);
            OutputStream os = c.getOutputStream();
            os.write(body);
            os.close();
        }
        int code = c.getResponseCode();
        putCookies(c.getHeaderFields());
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        String text = in == null ? "" : readAll(in);
        c.disconnect();
        if (text == null || text.trim().isEmpty()) {
            String loc = c.getHeaderField("Location");
            if (code >= 300 && code < 400 && loc != null && !loc.isEmpty()) {
                throw new Exception("服务端跳转到 " + loc + "（HTTP " + code + "）");
            }
            throw new Exception("服务端返回空（HTTP " + code + "）");
        }
        return text;
    }

    static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    /** 带签名的 API 调用：header 那 6 个字段一个都不能少。 */
    static String api(String pathWithQuery, String method, String secret, String token,
                      String formBody, String encrypted) throws Exception {
        long ms = System.currentTimeMillis();
        Map<String, String> h = new HashMap<>();
        h.put("imei", imeiCache);
        h.put("cgAuthorization", token);
        h.put("timestamp", obfuscateTimestamp(ms));
        h.put("sign", computeSign(pathWithQuery, secret, ms, encrypted));
        h.put("v1", v1());
        h.put("client", clientHeader(secret, ms));
        if (formBody != null) h.put("Content-Type", "application/x-www-form-urlencoded");
        else h.put("Content-Type", "application/json;charset=UTF-8");
        return http(APP + pathWithQuery.substring(1), method, h, formBody);
    }

    /**
     * 只读接口重试（2026-12-02 E6 收窄版）：仅 GET / 轮询这类**不产生记录**的请求允许
     * 重试；写操作（prejudgment / uploadSensor / uploadPicture / submit）一律**不重试**
     * —— 失败就停，避免重复记录（安全约束对「照抄原包 submit 重试 3 次」的显式覆盖）。
     */
    static String apiRetryRead(String pathWithQuery, String secret, String token) throws Exception {
        Exception last = null;
        for (int i = 0; i < 3; i++) {
            try {
                return api(pathWithQuery, "GET", secret, token, null, null);
            } catch (Exception e) {
                last = e;
                diag("sportsId 重试 " + (i + 1) + "/3 失败：" + e.getMessage());
                if (i < 2) Thread.sleep(5000);
            }
        }
        throw last;
    }

    private static String imeiCache = "";
    /* 2026-12-02 E9：uploadImage 开关废弃。之前定义了变量和 JS 接口，但
       uploadPicture() 根本不读它 —— 界面以为关了、代码照样传。现在按原包
       主流程整个移除图片步骤（见 executeRun），开关也随之删掉。 */
    private static volatile boolean stopRequested = false;
    /** 逐关进度（主线程轮询更新，倒计时线读）。 */
    private static volatile int stStage = 0;
    private static volatile int stStageTotal = 0;
    /** 上一次成功提交的编号：同号再交 = 重复记录，闸门直接拦。 */
    private static volatile String lastSubmittedId = "";

    static boolean hasNetwork(Context c) {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager)
                    c.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            android.net.Network n = cm.getActiveNetwork();
            return n != null;
        } catch (Throwable t) {
            return true;
        }
    }

    /** 用户点「停止」：不再等到点提交，服务立即收尾。 */
    static void requestStop(Context c) {
        if (!busy) return;
        stopRequested = true;
        reset("idle", 0, "已停止，本次没有提交");
        try { c.stopService(new Intent(c, CgRunService.class)); } catch (Throwable ignore) { }
    }

    /* ===================== 轨迹（对照 RingTrajectory） ===================== */

    static final class Pt {
        double lat, lng, dist, acc;
        long ts;
        Pt(double a, double o, long t, double d, double da) { lat = a; lng = o; ts = t; dist = d; acc = da; }
    }

    static double meters(double lat1, double lng1, double lat2, double lng2) {
        double p = Math.pow(Math.sin(Math.toRadians(lat2 - lat1) / 2), 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.pow(Math.sin(Math.toRadians(lng2 - lng1) / 2), 2);
        return Math.atan2(Math.sqrt(Math.max(0, p)), Math.sqrt(Math.max(0, 1 - p))) * 1.2742E7;
    }

    /** 圆角矩形跑道 + 真实感扰动：整体绕满整圈，中途有停顿、前后走和细微左右偏。 */
    static List<Pt> ring(double km, long startMs, long durationMs, Bounds box) throws Exception {
        double d14 = km * 1000.0;
        double midLat = (box.minLat + box.maxLat) / 2 + box.shiftLat;
        double midLng = (box.minLng + box.maxLng) / 2 + box.shiftLng;
        double cosLat = Math.cos(Math.toRadians(midLat)) * 111194.92664455873;
        /* 留 10% 余量：轨迹几何贴边时，左右晃动会越界 → 服务端直接拒。 */
        double a = (box.maxLat - box.minLat) * 111194.92664455873 * box.scale * 0.90;
        double b = (box.maxLng - box.minLng) * cosLat * box.scale * 0.90;
        double min = Math.min(a, b), max = Math.max(a, b) - min;
        double straight = 4 * max, arc = Math.PI * min, c = straight + 2 * arc;
        int laps = Math.max(1, (int) Math.ceil(d14 / c));
        int samplesPerLap = Math.max(96, (int) Math.ceil(Math.max(800, durationMs / 1800.0) / laps));
        int total = laps * samplesPerLap;
        long step = durationMs / total;

        /* 每一拍在跑道周长上推进多少：1=正常，0=站着不动，-0.8=往回走几步，
           0.8~1.2=快慢不一。按累计权重归一化，首尾正好绕满 laps 圈。
           停顿/折返的位置每次随机，所以同样距离也不会画出两条一样的轨迹。 */
        Random rnd = new Random();
        double[] w = new double[total + 1];
        int p = 1;
        while (p < total) {
            int roll = rnd.nextInt(100);
            if (roll < 1) {                       // 停顿 3~7 拍（约 2~6 秒）
                int len = 3 + rnd.nextInt(5);
                while (len-- > 0 && p < total) { w[p++] = 0; }
            } else if (roll < 2) {               // 前后走：退 4~6 拍，再追回来
                int len = 4 + rnd.nextInt(3);
                while (len-- > 0 && p < total) { w[p++] = -0.8; }
            } else {
                w[p++] = 0.8 + rnd.nextDouble() * 0.4;
            }
        }
        double sum = 0;
        for (p = 1; p <= total; p++) sum += w[p];
        if (sum <= 0) sum = 1;
        double[] prog = new double[total + 1];
        double cum = 0;
        for (p = 1; p <= total; p++) {
            cum += w[p];
            prog[p] = laps * c * cum / sum;
        }

        /* 左右晃：平滑随机游走，幅度按跑道尺寸收敛，绝不越出边界。
           停顿那几拍把偏移冻结 —— 人站着不动时不会还在左右跳。 */
        double jmax = Math.min(1.6, Math.min(a, b) * 0.10);
        double[] jn = new double[total + 1], je = new double[total + 1];
        double xn = 0, xe = 0;
        for (p = 1; p <= total; p++) {
            if (w[p] != 0) {
                xn = xn * 0.82 + (rnd.nextDouble() - 0.5) * jmax * 0.9;
                xe = xe * 0.82 + (rnd.nextDouble() - 0.5) * jmax * 0.9;
                if (xn > jmax) xn = jmax;
                if (xn < -jmax) xn = -jmax;
                if (xe > jmax) xe = jmax;
                if (xe < -jmax) xe = -jmax;
            }
            jn[p] = xn; je[p] = xe;
        }

        List<Pt> out = new ArrayList<>(total + 1);
        double ratio = d14 / (laps * c);
        for (int round = 0; round < 6; round++) {
            out.clear();
            double acc = 0;
            for (int i = 0; i <= total; i++) {
                /* phase 把整圈沿跑道挪一段：六条路线起跑/终点落在不同位置。 */
                double s = (prog[i] + box.phase * c) % c;
                if (s < 0) s += c;
                double dy, dx;
                if (s < 2 * max) {
                    dy = -max + s;
                    dx = min;
                } else if (s < 2 * max + arc) {
                    double t = (s - 2 * max) / min;
                    dy = max + Math.sin(t) * min;
                    dx = Math.cos(t) * min;
                } else if (s < straight + arc) {
                    dy = max - ((s - 2 * max) - arc);
                    dx = -min;
                } else {
                    double t = (s - straight - arc) / min;
                    dy = -max - Math.sin(t) * min;
                    dx = -min * Math.cos(t);
                }
                /* 上上版：不再往内交叉收拢；差别靠 scale（外圈/内圈）
                   和 shiftLat/shiftLng（整圈偏北/南/西/东），六条一眼能分开。 */
                double north = (a >= b ? dy : dx) * ratio + jn[i];
                double east = (a >= b ? dx : dy) * ratio + je[i];
                double lat = midLat + north / 111194.92664455873;
                double lng = midLng + east / cosLat;
                if (lat < box.minLat || lat > box.maxLat || lng < box.minLng || lng > box.maxLng) {
                    throw new Exception("轨迹超出你选的范围");
                }
                double d = 0;
                if (i > 0) {
                    Pt prev = out.get(i - 1);
                    d = meters(prev.lat, prev.lng, lat, lng);
                }
                acc += d;
                out.add(new Pt(lat, lng, startMs + step * i, d, acc));
            }
            if (Math.abs(acc - d14) < 0.05) break;
            ratio *= d14 / acc;
        }
        return out;
    }

    /* ===================== 提交 ===================== */

    /* 2026-11-30 21:10：会话恢复到「和原包一样」——token/secret 落盘留存，
       App 重启后先拿上次的凭据直接进；只有服务端不认（或用户点「重置」）才清掉重登。
       账号密码从不落盘；CAS 免密靠 WebView 里的 TGC cookie，和原包一致。 */
    private static volatile String tokenCache = "";
    private static volatile String secretCache = "";
    private static volatile long atCache = 0;
    private static volatile boolean verifiedCache = false;
    /* 只挡「太久没用」的僵尸会话；真正是否有效以服务端校验为准。 */
    private static final long SESSION_TTL_SEC = 30L * 24 * 3600;
    private static volatile boolean verifyStarted = false;

    static String sessionToken(Context c) { return tokenCache; }
    static String sessionSecret(Context c) { return secretCache; }
    static boolean verified(Context c) { return verifiedCache; }

    static void markVerified(Context c, boolean yes) {
        verifiedCache = yes;
        try { prefs(c).edit().putBoolean("verified", yes).apply(); } catch (Throwable ignore) { }
    }

    static boolean hasSession(Context c) {
        return !tokenCache.isEmpty() && !secretCache.isEmpty();
    }

    static boolean isAuthenticated(Context c) { return hasSession(c) && verifiedCache; }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, 0); }

    /** 启动时把上次的凭据读回内存；过期/缺字段就当没登录。 */
    static void restoreSession(Context c) {
        try {
            SharedPreferences p = prefs(c);
            String t = p.getString("token", "");
            String s = p.getString("secret", "");
            long at = p.getLong("at", 0);
            long now = System.currentTimeMillis() / 1000;
            if (t.isEmpty() || s.isEmpty() || at <= 0 || (now - at) > SESSION_TTL_SEC) {
                clearSession(c);
                return;
            }
            tokenCache = t;
            secretCache = s;
            atCache = at;
            verifiedCache = p.getBoolean("verified", false);
        } catch (Throwable ignore) { }
    }

    /** 后台核对一次旧凭据：服务端认就继续用，明确失效才清掉回登录页。 */
    static void verifySession(final Context c) {
        if (verifyStarted || !hasSession(c)) return;
        verifyStarted = true;
        final String token = tokenCache;
        final String secret = secretCache;
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    String xh = account(token);
                    if (xh.isEmpty()) throw new IllegalStateException("no account");
                    imeiCache = imei(c);
                    String q = "xh=" + urlEncode(xh) + "&beginTime=1788192000000"
                            + "&endTime=1801411199000&type=TERM&validStatus=1";
                    String r = api("/api/l/v6/statistics?" + q, "GET", secret, token, null, null);
                    JSONObject j = new JSONObject(r);
                    int code = j.optInt("code");
                    if (code == 200) {
                        markVerified(c, true);
                    } else if (code == 401 || code == 403 || code == 2002) {
                        clearSession(c);
                        reset("login", 0, "登录已过期，请重新做一次学校认证");
                    }
                } catch (Throwable ignore) {
                    /* 网络暂时不通就按上次的 verified 继续，不因为断网把人踢下线。 */
                }
            }
        }, "CgVerifySession").start();
    }

    static void saveSession(Context c, String token, String secret) {
        tokenCache = token == null ? "" : token;
        secretCache = secret == null ? "" : secret;
        atCache = System.currentTimeMillis() / 1000;
        verifiedCache = true;
        try {
            prefs(c).edit().putString("token", tokenCache)
                    .putString("secret", secretCache).putLong("at", atCache)
                    .putBoolean("verified", true).apply();
        } catch (Throwable ignore) { }
    }

    static void clearSession(Context c) {
        tokenCache = "";
        secretCache = "";
        atCache = 0;
        verifiedCache = false;
        try { prefs(c).edit().clear().apply(); } catch (Throwable ignore) { }
        synchronized (COOKIES) { COOKIES.clear(); }
    }

    static String statusJson(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("has", isAuthenticated(c));
            o.put("state", stState);
            o.put("pct", stPct);
            o.put("msg", stMsg);
            o.put("km", stKm);
            o.put("sec", stSec);
            o.put("busy", busy);
            long at = atCache;
            o.put("at", at);
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    static void reset(String state, int pct, String msg) {
        stState = state;
        stPct = pct;
        stMsg = msg == null ? "" : msg;
    }

    /** 前台服务被系统/用户停掉时收尾；正常跑完 busy 已经 false，不会误报。 */
    static void onServiceDestroyed() {
        if (busy) {
            busy = false;
            if (stopRequested) reset("idle", 0, "已停止，本次没有提交");
            else if (!"done".equals(stState)) reset("error", 0, "跑步服务被系统停止了，成绩没提交");
        }
    }

    /**
     * 跑一轮：要 id → 造轨迹 → 预检 → 提交。
     *
     * @param km 目标距离（2.5~7.0 由界面挡）
     */
    static void run(final Context ctx, final double km, final String pathJson) {
        if (busy) return;
        if (!isAuthenticated(ctx)) {
            reset("error", 0, "先在学校认证里登录一次");
            return;
        }
        /* 原包 MainActivityKt：游戏只在 8:00 - 21:00 开放。 */
        java.util.Calendar cal = java.util.Calendar.getInstance(
                java.util.TimeZone.getTimeZone("Asia/Shanghai"));
        int hour = cal.get(java.util.Calendar.HOUR_OF_DAY);
        if (hour < 8 || hour >= 21) {
            reset("error", 0, "现在还不是游戏开放时间 (8:00 - 21:00) 哟~");
            return;
        }
        if (!hasNetwork(ctx)) {
            reset("error", 0, "网络好像连不上呢，快检查一下吧！");
            return;
        }
        stopRequested = false;
        busy = true;
        stKm = km;
        stStart = System.currentTimeMillis();
        stSec = 0;
        reset("fetch", 5, "正在向学校要本次运动编号");
        imeiCache = imei(ctx);

        /* 应用内悬浮球：服务里没有 Activity，球由这里挂到当前页面；
           服务只负责计时/上传，页面关了球就没了，但计时继续。 */
        if (ctx instanceof Activity) CgFloatBall.show((Activity) ctx);

        try {
            Intent i = new Intent(ctx, CgRunService.class)
                    .putExtra(CgRunService.EXTRA_KM, km)
                    .putExtra(CgRunService.EXTRA_PATH, pathJson == null ? "" : pathJson);
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Throwable t) {
            busy = false;
            CgFloatBall.hide();
            reset("error", 0, "启动跑步服务失败：" + (t.getMessage() == null ? t : t.getMessage()));
        }
    }

    /** 真正跑一轮：由 CgRunService 在带 WakeLock 的前台服务线程里调用。
     *
     *  2026-12-02 按参考包 runSportLogic 完整流程重排（照抄原包，顺序不可改）：
     *    要编号（只读可重试）→ 造轨迹 → stage 计划 → 开始预判
     *    → 并行倒计时线（只管球和通知） + 主线逐关轮询 fetchSportId
     *    → 结束预判 → 传感器 → 提交 → 结果三态（isValid/inValidReason）。
     *  🔴 安全闸门：任何写操作之前跑 preflight；写操作失败即停、不重试、
     *    不补发；图片不再作为提交门槛（原包主流程本就没有这一步，E3）。 */
    static void executeRun(final Context ctx, final double km, final String pathJson) {
        Thread ui = null;
        try {
            final String token = sessionToken(ctx);
            final String secret = sessionSecret(ctx);
            diag("=== 新一轮 km=" + km + " ===");

            /* ① 要运动编号（只读，允许 3 次 × 5s 重试） */
            String r1 = apiRetryRead("/api/l/v7/sportsId", secret, token);
            JSONObject j1 = new JSONObject(r1);
            if (j1.optInt("code") != 200) throw new Exception(msgOf(j1, "拿不到运动编号"));
            final String sportId = String.valueOf(j1.opt("data"));
            diag("① sportsId 取得 code=200");

            /* ② 造轨迹 + 数据（原包：先造轨迹，再开始预判） */
            Bounds box = pickPath(pathJson);
            final long duration = (long) (km * (330000 + new Random().nextInt(90001))); // 5.5~7 分/公里
            final long startMs = System.currentTimeMillis();
            reset("run", 20, "编号 " + sportId + " · " + box.name + " · 已生成轨迹");
            List<Pt> pts = ring(km, startMs, duration, box);
            JSONObject data = buildSportData(sportId, km, pts, ctx);

            /* ③ 闯关计划（对照原包 stage_plan：间隔 80~180s 随机；轮询数=时长/间隔） */
            long intervalMs = 80000L + new Random().nextInt(100001);
            int pollCount = (int) Math.max(1, duration / intervalMs);
            stStageTotal = pollCount + 3;
            stStage = 0;
            diag("③ stage_plan 间隔=" + (intervalMs / 1000) + "s 轮询=" + pollCount
                    + " 闯关总数=" + stStageTotal + " 计划时长=" + clock(duration));
            CgFloatBall.update(clock(duration), "0/" + stStageTotal);

            /* ④ 自检（第一道：开始预判前。此时轨迹含计划内的未来时间戳，
                 是原包「先造轨迹再预判」的原样行为，strict 关掉这项检查） */
            String gate = preflight(ctx, token, secret, sportId, data, pts, box, startMs, duration, false);
            if (gate != null) {
                diag("闸门拦截：" + gate);
                reset("idle", 0, "已停止，没有向学校提交任何数据（" + gate + "）");
                return;
            }

            /* ⑤ 开始预判（写操作，失败即停） */
            JSONObject pre1 = new JSONObject(data.toString());
            pre1.remove("coordinate");
            String preEnc1 = encryptAES(pre1.toString(), secret);
            reset("submit", 30, "开始预判中");
            long t0 = System.currentTimeMillis();
            String r2 = api("/api/l/v6.1/prejudgment", "POST", secret, token,
                    "jsonsports=" + urlEncode(preEnc1), preEnc1);
            diag("⑤ prejudgment#1 " + (System.currentTimeMillis() - t0) + "ms 返回=" + brief(r2));
            JSONObject j2 = new JSONObject(r2);
            if (j2.optInt("code") != 200) throw new Exception(msgOf(j2, "开始预判没通过"));
            diag("⑤ 开始预判成功");

            /* ⑥ 并行倒计时线：只管悬浮球和通知栏文案；业务在主线程继续。
                 原包 startRealtimeCountdown 是独立协程 —— 两条并行线，不能揉在一个循环里。 */
            ui = new Thread(new Runnable() {
                @Override public void run() {
                    long deadline = startMs + duration;
                    while (!stopRequested) {
                        long now = System.currentTimeMillis();
                        if (now >= deadline) break;
                        long remaining = deadline - now;
                        stSec = (int) ((now - startMs) / 1000);
                        double doneKm = km * (now - startMs) / (double) duration;
                        CgFloatBall.update(clock(remaining), stStage + "/" + stStageTotal);
                        reset("run", 30 + (int) (55L * (now - startMs) / duration),
                                "游戏还在进行中，还剩 " + clock(remaining) + " 呢~ · "
                                        + String.format(Locale.US, "%.2f", doneKm) + "/" + km + " km");
                        try { Thread.sleep(1000); } catch (InterruptedException e) { break; }
                    }
                }
            }, "cg-countdown");
            ui.start();

            /* ⑦ 主线：逐关轮询 fetchSportId（只读，失败只记录不终止，不产生任何记录） */
            long deadline = startMs + duration;
            while (!stopRequested) {
                long now = System.currentTimeMillis();
                if (now >= deadline) break;
                long remaining = deadline - now;
                try { Thread.sleep(Math.min(intervalMs, remaining)); } catch (InterruptedException e) { break; }
                if (stopRequested) break;
                now = System.currentTimeMillis();
                if (now >= deadline) break;
                stStage++;
                try {
                    String rp = apiRetryRead("/api/l/v7/sportsId", secret, token);
                    diag("⑦ 轮询第 " + stStage + " 关 code=" + new JSONObject(rp).optInt("code"));
                } catch (Throwable te) {
                    diag("⑦ 轮询第 " + stStage + " 关失败（只读，继续）：" + te.getMessage());
                }
            }
            try { ui.join(2000); } catch (InterruptedException ignore) { }
            if (stopRequested) {
                diag("⑦ 用户停止，未提交");
                reset("idle", 0, "已停止，本次没有提交");
                return;
            }
            CgFloatBall.update(clock(0), stStageTotal + "/" + stStageTotal);

            /* ⑧ 结束预判（写操作，失败即停） */
            JSONObject pre2 = new JSONObject(data.toString());
            pre2.remove("coordinate");
            String preEnc2 = encryptAES(pre2.toString(), secret);
            reset("submit", 88, "结束预判中");
            t0 = System.currentTimeMillis();
            String r4 = api("/api/l/v6.1/prejudgment", "POST", secret, token,
                    "jsonsports=" + urlEncode(preEnc2), preEnc2);
            diag("⑧ prejudgment#2 " + (System.currentTimeMillis() - t0) + "ms 返回=" + brief(r4));
            JSONObject j4 = new JSONObject(r4);
            if (j4.optInt("code") != 200) throw new Exception(msgOf(j4, "结束预判没通过"));
            diag("⑧ 结束预判成功");

            /* ⑨ 传感器（写操作；包内自检不过就不发送，失败即停） */
            int durS = (int) Math.max(1, (pts.get(pts.size() - 1).ts - pts.get(0).ts) / 1000);
            String sensor = uploadSensor(ctx, sportId, token, secret, durS);
            if (!"ok".equals(sensor)) throw new Exception("传感器数据没交上：" + sensor);
            diag("⑨ 传感器上传成功");

            /* ⑩ 提交前严格自检（第二道：此时真实等待已结束，未来时间戳会被拦） */
            gate = preflight(ctx, token, secret, sportId, data, pts, box, startMs, duration, true);
            if (gate != null) {
                diag("闸门拦截：" + gate);
                reset("idle", 0, "已停止，没有向学校提交任何数据（" + gate + "）");
                return;
            }

            /* ⑪ 提交（写操作，不重试 —— 失败就停，绝不补发） */
            String finalEnc = encryptAES(data.toString(), secret);
            reset("submit", 95, "正在提交成绩");
            t0 = System.currentTimeMillis();
            String r3 = api("/api/l/v7/savesports", "POST", secret, token,
                    "jsonsports=" + urlEncode(finalEnc), finalEnc);
            diag("⑪ savesports " + (System.currentTimeMillis() - t0) + "ms 返回=" + brief(r3));
            JSONObject j3 = new JSONObject(r3);
            if (j3.optInt("code") != 200) throw new Exception(msgOf(j3, "提交没通过"));

            /* ⑫ 结果三态（E8）：如实读 isValid / inValidReason，判无效也如实显示，不补发 */
            lastSubmittedId = sportId;
            JSONObject d3 = j3.optJSONObject("data");
            String isValid = d3 == null ? String.valueOf(j3.opt("isValid")) : String.valueOf(d3.opt("isValid"));
            String reason = d3 == null ? String.valueOf(j3.opt("inValidReason")) : String.valueOf(d3.opt("inValidReason"));
            if ("1".equals(isValid)) {
                diag("⑫ 学校判定有效");
                reset("done", 100, "✅ 已提交，学校判定有效");
            } else {
                diag("⑫ 学校判定无效 isValid=" + isValid + " 原因=" + reason);
                reset("done", 100, "⚠️ 成绩被判无效（原因: " + reason + "）");
            }
        } catch (Throwable t) {
            diag("整轮失败：" + (t.getMessage() == null ? t.toString() : t.getMessage()));
            reset("error", 0, String.valueOf(t.getMessage() == null ? t : t.getMessage()));
        } finally {
            CgFloatBall.hide();
            busy = false;
        }
    }

    /* ===================== 安全闸门（2026-12-02，fail-closed） ===================== */

    /**
     * 上传前自检：返回 null = 全过；否则返回原因，调用方必须整轮停止，
     * 一个写请求都不发。strict=true 用于 savesports 之前 —— 此时真实等待已结束，
     * 轨迹里不许再有未来时间戳；开始预判前 strict=false（原包先造轨迹再预判，
     * 数据里带计划内未来时间戳是原样行为）。
     */
    static String preflight(Context ctx, String token, String secret, String sportId, JSONObject data,
                            List<Pt> pts, Bounds box, long startMs, long durationMs, boolean strict) {
        /* 1 会话 */
        if (token == null || token.trim().isEmpty()) return "闸门1 会话 token 为空";
        if (secret == null || secret.trim().isEmpty()) return "闸门1 会话 secret 为空";
        if (imeiCache == null || imeiCache.trim().isEmpty()) return "闸门1 设备号 imei 为空";
        /* 2 编号 */
        if (sportId == null || sportId.trim().isEmpty() || "null".equals(sportId))
            return "闸门2 运动编号为空";
        if (sportId.equals(lastSubmittedId))
            return "闸门2 编号 " + sportId + " 已经提交过，拒绝重复提交";
        /* 3 轨迹：点数、坐标在路线框内、时间戳单调递增 */
        if (pts == null || pts.isEmpty()) return "闸门3 轨迹没有点";
        final double tol = 1e-9;
        for (int i = 0; i < pts.size(); i++) {
            Pt p = pts.get(i);
            if (p.lat < box.minLat - tol || p.lat > box.maxLat + tol
                    || p.lng < box.minLng - tol || p.lng > box.maxLng + tol)
                return "闸门3 第 " + i + " 点越出路线范围";
            if (i > 0 && p.ts <= pts.get(i - 1).ts) return "闸门3 时间戳不单调递增（第 " + i + " 点）";
        }
        if (strict) {
            long now = System.currentTimeMillis();
            if (pts.get(pts.size() - 1).ts > now) return "闸门3 轨迹末点在当前时刻之后（未来时间戳）";
            if (pts.get(0).ts < startMs - 1000) return "闸门3 轨迹起点早于本轮开始时刻";
        }
        /* 4 时长一致 */
        long spanS = (pts.get(pts.size() - 1).ts - pts.get(0).ts) / 1000;
        long wantS = durationMs / 1000;
        if (Math.abs(spanS - wantS) > 2) return "闸门4 轨迹时长 " + spanS + "s 与计划 " + wantS + "s 不一致";
        /* 6 数据字段（31 字段里挑提交必需的核；有 null/空就停，不写死骗过） */
        String[] need = {"sportId", "xh", "name", "calorie", "odometer", "avgSpeed", "avgPace",
                "activeTime", "beginTime", "endTime", "routeId", "planRouteName",
                "phoneVersion", "beganPoint", "endPoint"};
        for (String k : need) {
            Object v = data.opt(k);
            if (v == null || String.valueOf(v).trim().isEmpty() || "null".equals(String.valueOf(v)))
                return "闸门6 字段 " + k + " 为空";
        }
        if (data.optJSONArray("coordinate") == null
                || data.optJSONArray("coordinate").length() != pts.size())
            return "闸门6 coordinate 点数与轨迹不一致";
        if (data.optJSONArray("minuteSpeed") == null || data.optJSONArray("pace") == null)
            return "闸门6 minuteSpeed / pace 数组缺失";
        /* 7 签名备料：secret 必须能派生出密钥（提交时才现算，这里先验料齐） */
        try {
            if (deriveSecret(secret) == null) return "闸门7 secret 无法派生密钥";
        } catch (Throwable t) {
            return "闸门7 secret 无法派生密钥：" + t.getMessage();
        }
        /* 8 网络与目标域名 */
        if (!hasNetwork(ctx)) return "闸门8 网络不可用";
        try {
            String host = new URL(APP).getHost();
            if (host == null || !(host.equals("jxufe.cn") || host.endsWith(".jxufe.cn")))
                return "闸门8 目标域名 " + host + " 不在允许范围内";
        } catch (Throwable t) {
            return "闸门8 目标地址解析失败：" + t.getMessage();
        }
        /* 9 图片：原包主流程没有这一步，不作为提交门槛（E3 一并落地） */
        return null;
    }

    /** 传感器包自检：行数、300ms 步长、末点不许超过当前时刻。不过就不发送。 */
    private static String sensorGate(byte[] gz, int durationS) {
        try {
            java.io.ByteArrayInputStream bin = new java.io.ByteArrayInputStream(gz);
            java.util.zip.GZIPInputStream gzin = new java.util.zip.GZIPInputStream(bin);
            String csv = readAll(gzin);
            String[] lines = csv.trim().split("\n");
            int expect = (durationS / 3) * 10;
            if (lines.length != expect)
                return "闸门5 传感器行数 " + lines.length + " 与计划 " + expect + " 不一致";
            long first = Long.parseLong(lines[0].split(",")[0]);
            long last = Long.parseLong(lines[lines.length - 1].split(",")[0]);
            if (lines.length > 1 && (last - first) / (lines.length - 1) != 300)
                return "闸门5 传感器步长不是 300ms";
            if (last > System.currentTimeMillis())
                return "闸门5 传感器末点时间在当前时刻之后";
            return null;
        } catch (Throwable t) {
            return "闸门5 传感器数据无法校验：" + t.getMessage();
        }
    }

    /** 原始返回进日志前脱敏 + 截断：学号/名字/token 类字段打码。 */
    private static String brief(String raw) {
        if (raw == null) return "";
        String s = raw
                .replaceAll("(\"xh\"\\s*:\\s*\")[^\"]*([\"])", "$1***$2")
                .replaceAll("(\"name\"\\s*:\\s*\")[^\"]*([\"])", "$1***$2")
                .replaceAll("(?i)(\"(?:token|secret|cookie|authorization)\"\\s*:\\s*\")[^\"]*([\"])",
                        "$1***$2");
        return s.length() > 200 ? s.substring(0, 200) + "…" : s;
    }

    private static String clock(long ms) {
        long s = Math.max(0, ms / 1000);
        long h = s / 3600, m = (s % 3600) / 60, r = s % 60;
        if (h > 0) return h + ":" + (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
        return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
    }

    /**
     * 跑完步上交的那张图（对照 CGSportClient.uploadPicture）：
     *   POST /api/l/v6/uploadpic?sportId=xxx
     *   multipart: name="sportFile"; filename="sport.jpg"; Content-Type: image/jpeg
     *   六个签名头一样；sign 里算带 query 的 path（buildQueryMaterial 取 sportId）。
     *   用户没选图时用随包默认图，保证每次都有配图。
     * @return ok / 错误说明
     */
    static String uploadPicture(Context ctx, String sportId, String token, String secret) {
        try {
            java.io.File f = new java.io.File(ctx.getFilesDir(), CgImageActivity.FILE);
            byte[] img;
            if (f.exists() && f.length() > 0) {
                int len = (int) f.length();
                img = new byte[len];
                InputStream in = new java.io.FileInputStream(f);
                try {
                    int off = 0, n;
                    while (off < len && (n = in.read(img, off, len - off)) > 0) off += n;
                } finally { in.close(); }
            } else {
                /* 用户没选图也必须交图：用随包的默认打卡图兜底（原包详情页也有「配图」位）。 */
                InputStream in = ctx.getAssets().open("web/cg-checkin.jpg");
                try {
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
                    img = bos.toByteArray();
                } finally { in.close(); }
            }

            String path = "/api/l/v6/uploadpic?sportId=" + sportId;
            String boundary = java.util.UUID.randomUUID().toString().replace("-", "");
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            bos.write(("--" + boundary + "\r\n" +
                    "Content-Disposition: form-data; name=\"sportFile\"; filename=\"sport.jpg\"\r\n" +
                    "Content-Type: image/jpeg\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            bos.write(img);
            bos.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));

            long ms = System.currentTimeMillis();
            Map<String, String> h = new HashMap<>();
            h.put("imei", imeiCache);
            h.put("cgAuthorization", token);
            h.put("timestamp", obfuscateTimestamp(ms));
            h.put("sign", computeSign(path, secret, ms, null));
            h.put("v1", v1());
            h.put("client", clientHeader(secret, ms));
            h.put("User-Agent", userAgent());
            h.put("Content-Type", "multipart/form-data; boundary=" + boundary);
            String r = httpRaw(APP + "api/l/v6/uploadpic?sportId=" + urlEncode(sportId),
                    "POST", h, bos.toByteArray());
            JSONObject j = new JSONObject(r);
            if (j.optInt("code") != 200) return msgOf(j, "服务端没接收图片");
            return "ok";
        } catch (Throwable t) {
            return String.valueOf(t.getMessage() == null ? t : t.getMessage());
        }
    }

    /** 对照 CGSportClient.generateSensorData：gzip 的 CSV，3 秒 10 个采样点。
     *  🔴 2026-12-02 E1 修正：采样步长是 300ms（原包 smali `const/16 v2, #int 300`），
     *  之前写成 1000 会让整条数据被拉长 3.33 倍、末点时间戳跑到未来。 */
    static byte[] generateSensorData(int durationS) throws Exception {
        Random rnd = new Random();
        double amplitude = 0.3 + rnd.nextDouble() * 0.5;
        double frequency = 50 + rnd.nextDouble() * 20;
        double phase = rnd.nextDouble() * Math.PI * 2;
        double baseCadence = 1.8 + rnd.nextDouble() * 0.4;
        int total = (durationS / 3) * 10;
        long ts = System.currentTimeMillis() - durationS * 1000L;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < total; i++) {
            double v = Math.sin((i * Math.PI * 2) / frequency + phase) * amplitude + baseCadence;
            if (i > 0) sb.append('\n');
            sb.append(ts).append(",0,").append(v).append(",0.0");
            ts += 300;
        }
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        java.util.zip.GZIPOutputStream gz = new java.util.zip.GZIPOutputStream(bos);
        gz.write(sb.toString().getBytes(StandardCharsets.UTF_8));
        gz.close();
        return bos.toByteArray();
    }

    /** 对照 CGSportClient.uploadSensor：POST /api/l/v7/upload/sensorZipFile?sportId=&sensorZipFile=。 */
    static String uploadSensor(Context ctx, String sportId, String token, String secret, int durationS) {
        try {
            String filename = sportId + ".txt";
            String path = "/api/l/v7/upload/sensorZipFile?sportId=" + sportId
                    + "&sensorZipFile=" + filename;
            byte[] gz = generateSensorData(durationS);
            /* 安全闸门第 5 道：包生成后先自检（行数 / 300ms 步长 / 末点不越当前时刻），
               不过就不发送 —— 一个异常的传感器包也不往上交。 */
            String g = sensorGate(gz, durationS);
            if (g != null) {
                diag("⑨ 传感器自检拦截：" + g);
                return g;
            }
            String b64 = Base64.encodeToString(gz, Base64.NO_WRAP);
            StringBuilder wrapped = new StringBuilder();
            for (int i = 0; i < b64.length(); i += 76) {
                if (i > 0) wrapped.append('\n');
                wrapped.append(b64, i, Math.min(b64.length(), i + 76));
            }
            String boundary = java.util.UUID.randomUUID().toString();
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            bos.write(("--" + boundary + "\r\n" +
                    "Content-Disposition: form-data; name=\"" + filename + "\"; filename=\"" + filename + "\"\r\n" +
                    "Content-Type: application/octet-stream\r\n" +
                    "Content-Length: " + b64.length() + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            bos.write(wrapped.toString().getBytes(StandardCharsets.UTF_8));
            bos.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));

            long ms = System.currentTimeMillis();
            Map<String, String> h = new HashMap<>();
            h.put("imei", imeiCache);
            h.put("cgAuthorization", token);
            h.put("timestamp", obfuscateTimestamp(ms));
            h.put("sign", computeSign(path, secret, ms, null));
            h.put("v1", v1());
            h.put("client", clientHeader(secret, ms));
            h.put("User-Agent", userAgent());
            h.put("Content-Type", "multipart/form-data; boundary=" + boundary);
            String url = APP + "api/l/v7/upload/sensorZipFile?sportId=" + urlEncode(sportId)
                    + "&sensorZipFile=" + urlEncode(filename);
            String r = httpRaw(url, "POST", h, bos.toByteArray());
            JSONObject j = new JSONObject(r);
            if (j.optInt("code") != 200) {
                String why = msgOf(j, "传感器数据没交上");
                diag("⑨ sensorZipFile 失败：" + why);
                return why;
            }
            return "ok";
        } catch (Throwable t) {
            diag("⑨ sensorZipFile 异常：" + t.getMessage());
            return String.valueOf(t.getMessage() == null ? t : t.getMessage());
        }
    }

    /** 路径选择：random=每次随机一条；id=1~6 预设。不收自定义经纬度：
     *  用户要的是「就几条路线挑一条」，填坐标既看不懂也容易填错越界。 */
    static Bounds pickPath(String json) throws Exception {
        String raw = json == null || json.trim().isEmpty() ? "{\"id\":\"random\"}" : json.trim();
        JSONObject o = new JSONObject(raw);
        String id = o.optString("id", "random");
        if ("random".equals(id)) return PATHS[new Random().nextInt(PATHS.length)];
        for (Bounds p : PATHS) if (p.id.equals(id)) return p;
        return PATHS[0];
    }

    static String urlEncode(String s) {
        try {
            return java.net.URLEncoder.encode(s, "UTF-8");
        } catch (Exception e) {
            return s;
        }
    }

    static String msgOf(JSONObject o, String fallback) {
        String m = o.optString("message", "");
        int code = o.optInt("code", 0);
        return (m.isEmpty() ? fallback : m) + (code == 0 ? "" : "（code " + code + "）");
    }

    /** 对照 CGSportClient.generateSportData：字段一个不多一个不少。 */
    static JSONObject buildSportData(String sportId, double km, List<Pt> pts, Context ctx) throws Exception {
        long durS = (pts.get(pts.size() - 1).ts - pts.get(0).ts) / 1000;
        double distM = km * 1000;
        double speedKmh = distM / Math.max(1, durS) * 3.6;
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.getDefault());
        String begin = fmt.format(new Date(pts.get(0).ts));
        String end = fmt.format(new Date(pts.get(pts.size() - 1).ts));
        String active = String.format(Locale.US, "%02d:%02d:%02d", durS / 3600, (durS % 3600) / 60, durS % 60);
        double paceMpk = 60.0 / speedKmh;
        String pace = String.format(Locale.US, "%02d'%02d''", (int) paceMpk, (int) ((paceMpk - (int) paceMpk) * 60));

        Random rnd = new Random();
        String xh = account(sessionToken(ctx));   // 原包 generateSportData 把 xh/name 都填学号
        JSONArray minuteSpeed = new JSONArray();
        for (int m = 1; m <= durS / 60; m++) {
            JSONObject o = new JSONObject();
            o.put("min", String.valueOf(m));
            o.put("v", String.format(Locale.US, "%.2f", 8 + rnd.nextDouble() * 7));
            minuteSpeed.put(o);
        }
        JSONArray paceArr = new JSONArray();
        for (int i = 1; i <= (int) km; i++) {
            double p = paceMpk + (rnd.nextDouble() - 0.5) * 0.4;
            JSONObject o = new JSONObject();
            o.put("km", String.valueOf(i));
            o.put("t", String.format(Locale.US, "%02d'%02d''", (int) p, (int) ((p - (int) p) * 60)));
            paceArr.put(o);
        }
        JSONArray coord = new JSONArray();
        for (int i = 0; i < pts.size(); i++) {
            Pt p = pts.get(i);
            JSONObject o = new JSONObject();
            o.put("a", p.lat);
            o.put("o", p.lng);
            o.put("t", p.ts);
            o.put("d", p.dist);
            o.put("da", p.acc);
            // 严格照 RingTrajectory：speed=(distance*3600)/时间戳差(ms)，accuracy=0.0
            o.put("s", i == 0 ? 0.0 : (p.dist * 3600.0) / Math.max(1, p.ts - pts.get(i - 1).ts));
            o.put("ac", 0.0);
            o.put("v", i == 0 ? 0 : 1);
            o.put("st", 0);
            o.put("sta", 0);
            coord.put(o);
        }

        int odoS = 120 + rnd.nextInt(60);
        JSONObject o = new JSONObject();
        o.put("sportId", sportId);
        o.put("xh", xh);
        o.put("name", xh);
        o.put("calorie", Math.rint(0.07 * distM * 100) / 100.0);
        o.put("indoor", 0);
        o.put("odometer", String.format(Locale.US, "%.2f", km));
        o.put("avgSpeed", String.format(Locale.US, "%.2f", speedKmh));
        o.put("avgPace", pace);
        o.put("activeTime", active);
        o.put("beginTime", begin);
        o.put("endTime", end);
        o.put("lastOdometerTime", String.format(Locale.US, "00:%02d:%02d", odoS / 60, odoS % 60));
        o.put("maxSpeedPerHour", "17");
        o.put("minSpeedPerHour", String.format(Locale.US, "%.1f", 3 + rnd.nextDouble()));
        o.put("isValid", 1);
        o.put("isValidReason", "");
        o.put("needPassPointCount", "0");
        o.put("alreadyPassPoint", "");
        o.put("alreadyPassPointResult", "");
        o.put("routeId", ROUTE_ID);
        o.put("planRouteName", ROUTE_NAME);
        o.put("modementMode", "2");
        o.put("stepCount", 0);
        o.put("stepMinute", "0.0");
        o.put("phoneVersion", phoneVersion());
        o.put("beganPoint", pts.get(0).lat + "|" + pts.get(0).lng);
        o.put("endPoint", pts.get(pts.size() - 1).lat + "|" + pts.get(pts.size() - 1).lng);
        o.put("coordinate", coord);
        o.put("minuteSpeed", minuteSpeed);
        o.put("pace", paceArr);
        o.put("sportImages", "1");
        return o;
    }

    /** 学校有效成绩：按原包 SchoolStatsProtocol 带 xh / beginTime / endTime / type。 */
    static String stats(Context ctx, String kind) {
        try {
            if (!isAuthenticated(ctx)) return "{\"ok\":false,\"err\":\"no session\"}";
            String token = sessionToken(ctx);
            String xh = account(token);
            if (xh.isEmpty()) return "{\"ok\":false,\"err\":\"认证里没有学号，请重新认证\"}";

            String type, begin, end;
            if ("month".equals(kind)) {
                java.util.Calendar cal = java.util.Calendar.getInstance(
                        java.util.TimeZone.getTimeZone("Asia/Shanghai"));
                cal.set(java.util.Calendar.DAY_OF_MONTH, 1);
                cal.set(java.util.Calendar.HOUR_OF_DAY, 0);
                cal.set(java.util.Calendar.MINUTE, 0);
                cal.set(java.util.Calendar.SECOND, 0);
                cal.set(java.util.Calendar.MILLISECOND, 0);
                long b = cal.getTimeInMillis();
                cal.add(java.util.Calendar.MONTH, 1);
                type = "MONTH"; begin = String.valueOf(b); end = String.valueOf(cal.getTimeInMillis() - 1000);
            } else {
                type = "TERM"; begin = "1788192000000"; end = "1801411199000";
            }
            String q = "xh=" + urlEncode(xh) + "&beginTime=" + begin + "&endTime=" + end
                    + "&type=" + type + "&validStatus=1";
            imeiCache = imei(ctx);
            String r = api("/api/l/v6/statistics?" + q, "GET", sessionSecret(ctx), token, null, null);
            JSONObject j = new JSONObject(r);
            if (j.optInt("code") != 200) {
                int c = j.optInt("code");
                if (c == 401 || c == 403 || c == 2002) markVerified(ctx, false);
                return "{\"ok\":false,\"err\":" + JSONObject.quote(msgOf(j, "查不到成绩")) + "}";
            }
            markVerified(ctx, true);   // 服务端认了这套 token，才敢显示「已认证」
            JSONObject out = new JSONObject();
            out.put("ok", true);
            out.put("data", j.opt("data"));
            out.put("at", System.currentTimeMillis() / 1000);
            return out.toString();
        } catch (Throwable t) {
            try {
                return "{\"ok\":false,\"err\":" + JSONObject.quote(String.valueOf(t.getMessage())) + "}";
            } catch (Exception e) {
                return "{\"ok\":false}";
            }
        }
    }

    /** token 中段是 base64url 的 JWT claims，学号在 sub 里（对照 AuthProtocol.accountFromClaims）。 */
    static String account(String token) {
        try {
            String[] part = String.valueOf(token).split("\\.");
            if (part.length < 2) return "";
            byte[] raw = Base64.decode(part[1], Base64.URL_SAFE | Base64.NO_WRAP);
            String sub = new JSONObject(new String(raw, StandardCharsets.UTF_8)).optString("sub", "");
            return sub.matches("[0-9]{6,20}") ? sub : "";
        } catch (Throwable t) {
            return "";
        }
    }

}
