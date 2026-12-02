package com.jxufe.jiangcaitong;

import android.app.Activity;
import android.app.Dialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.net.http.SslError;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URLEncoder;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * 学校统一身份认证 —— 1:1 照搬原 APK 的 OfficialLoginActivity + OfficialLoginBridge。
 *
 * 原包链路（jadx 反编译，com.cgsport.forge.auth）：
 *   Flow.loginUrl = "https://ssl.jxufe.edu.cn/cas/login?service="
 *                 + Uri.encode("http://ggtypt.jxufe.cn/cgapp-server//cas/appLogin")
 *   WebView 里人自己输入账号密码/验证码
 *   → onPageStarted / shouldOverrideUrlLoading 命中 /cas/appLogin?ticket=ST-xxx
 *   → webView.stopLoading()（ticket 只能消费一次，不能让 WebView 先走）
 *   → CookieManager.getCookie(callbackUrl)
 *   → 新线程 OkHttp GET callbackUrl，clear interceptors，followRedirects(true)，
 *     头：User-Agent / X-Requested-With: net.crigh.cgsport / imei / version:2.9.8 / Cookie
 *   → AuthProtocol.parseReply(body) 取 token / secret
 *
 * 之前那版「让 WebView 自己走完回调再 evaluateJavascript 抠页面文本」是错的：
 * ticket 被 WebView 先消费，回调变成 302 或登录页，凭据自然拿不到。这里改回去。
 */
public class CgLoginActivity extends Activity {

    private static final String TAG = "CgLogin";
    private static final String APP = CgSport.APP;
    private static final String CAS = CgSport.CAS;

    private WebView mainWeb;
    private TextView tip;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final List<WebView> views = new ArrayList<WebView>();
    private final AtomicBoolean redeeming = new AtomicBoolean(false);
    private volatile boolean finished = false;
    private String preUser = "";
    private String prePass = "";

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        getWindow().setStatusBarColor(Color.rgb(22, 46, 59));
        if (Build.VERSION.SDK_INT >= 24) {
            WebView.setWebContentsDebuggingEnabled(false);
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);

        TextView title = new TextView(this);
        title.setText("学校账号认证");
        title.setTextSize(20);
        title.setTextColor(Color.rgb(22, 46, 59));
        title.setPadding(dp(16), dp(12), dp(16), dp(4));
        root.addView(title);

        TextView sub = new TextView(this);
        sub.setText("请在学校页面填写账号密码，并完成页面要求的安全验证。");
        sub.setTextSize(13);
        sub.setTextColor(0xFF666666);
        sub.setPadding(dp(16), 0, dp(16), dp(6));
        root.addView(sub);

        tip = new TextView(this);
        tip.setText("正在打开 ssl.jxufe.edu.cn…");
        tip.setTextSize(12);
        tip.setTextColor(0xFF8A8F99);
        tip.setPadding(dp(16), 0, dp(16), dp(8));
        root.addView(tip);

        mainWeb = makeWebView();
        root.addView(mainWeb, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout btns = new LinearLayout(this);
        android.widget.Button cancel = new android.widget.Button(this);
        cancel.setText("取消认证");
        cancel.setOnClickListener(new android.view.View.OnClickListener() {
            @Override public void onClick(android.view.View v) { cancel(); }
        });
        android.widget.Button again = new android.widget.Button(this);
        again.setText("重新打开认证页");
        again.setOnClickListener(new android.view.View.OnClickListener() {
            @Override public void onClick(android.view.View v) {
                if (redeeming.get()) return;
                clearAllCookies();
                mainWeb.loadUrl(loginUrl());
            }
        });
        btns.addView(cancel, new LinearLayout.LayoutParams(0, -2, 1f));
        btns.addView(again, new LinearLayout.LayoutParams(0, -2, 1f));
        root.addView(btns);

        setContentView(root);
        preUser = getIntent().getStringExtra("cg_user");
        prePass = getIntent().getStringExtra("cg_pass");
        if (preUser == null) preUser = "";
        if (prePass == null) prePass = "";
        /* 2026-11-30 21:10：改回和原包一样——保留 CAS 的 TGC cookie，
           token 没失效时根本不会进这个页面；真要重登时 CAS 能免密就免密，
           只有 TGC 也过期了才要重新输密码。主动重输请用「重新打开认证页」按钮。 */
        mainWeb.loadUrl(loginUrl());
        CgSport.reset("login", 0, "请在学校认证页登录");
    }

    private int dp(int v) {
        return Math.round(getResources().getDisplayMetrics().density * v);
    }

    /** 清空本 App WebView 的全部 cookie（含会话 cookie），强制每次重新登录。 */
    private void clearAllCookies() {
        try {
            final CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            if (Build.VERSION.SDK_INT >= 21) {
                /* removeAllCookies 的回调参数只在新 API 才有；老版本用无参版。 */
                cm.removeAllCookies(null);
                cm.removeSessionCookies(null);
            } else {
                cm.removeAllCookie();
                cm.removeSessionCookie();
            }
            cm.flush();
            Log.d(TAG, "cleared all WebView cookies for fresh login");
        } catch (Throwable t) {
            Log.w(TAG, "clear cookies failed: " + t.getMessage());
        }
    }

    private static String loginUrl() {
        try {
            // 🔴 原包是 appServer + "/cas/appLogin"，APP 已带尾斜杠 → 双斜杠。
            // CAS 注册的服务地址就是带双斜杠那个，少一个斜杠换票会被服务端 302 打回。
            return CAS + "/cas/login?service=" + URLEncoder.encode(APP + "/cas/appLogin", "UTF-8");
        } catch (Exception e) {
            return CAS + "/cas/login";
        }
    }

    /** 和原包 makeWebView() 完全一致的 WebSettings / Client 组合。 */
    private WebView makeWebView() {
        WebView w = new WebView(this);
        views.add(w);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(true);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(w, true);

        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                if (Build.VERSION.SDK_INT >= 21 && req.isForMainFrame()) {
                    return navigate(v, req.getUrl().toString());
                }
                return false;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return navigate(v, url);
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap favicon) {
                // 🔴 原包就是在 onPageStarted 拦：早于 WebView 消费 ticket
                if (isTicketCallback(url)) {
                    Log.d(TAG, "onPageStarted callback: " + url);
                    v.stopLoading();
                    acceptTicket(url);
                } else {
                    showWhere(url);
                }
            }

            @Override
            public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) {
                h.cancel();
                setTip("学校页面的安全证书验证失败，请检查手机时间或网络。");
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError e) {
                if (Build.VERSION.SDK_INT >= 21 && req.isForMainFrame()) {
                    setTip("认证页面加载失败，请检查网络后重新打开。");
                }
            }

            @Override
            public void onReceivedHttpError(WebView v, WebResourceRequest req, WebResourceResponse resp) {
                if (Build.VERSION.SDK_INT >= 21 && req.isForMainFrame()) {
                    setTip("学校页面返回 HTTP " + resp.getStatusCode() + "，请查看页面提示。");
                }
            }
        });

        // CAS 的二次验证可能开新窗口；原包用 Dialog + WebViewTransport 接住。
        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView v, boolean isDialog, boolean isUserGesture, Message msg) {
                if (!isUserGesture) return false;
                final WebView child = makeWebView();
                final Dialog d = new Dialog(CgLoginActivity.this);
                d.setContentView(child);
                d.setOnDismissListener(new DialogInterface.OnDismissListener() {
                    @Override public void onDismiss(android.content.DialogInterface di) {
                        child.stopLoading();
                    }
                });
                d.show();
                if (d.getWindow() != null) d.getWindow().setLayout(-1, -1);
                child.setTag(d);
                ((WebView.WebViewTransport) msg.obj).setWebView(child);
                msg.sendToTarget();
                return true;
            }

            @Override
            public void onCloseWindow(WebView v) {
                if (v.getTag() instanceof Dialog) ((Dialog) v.getTag()).dismiss();
            }
        });
        return w;
    }

    /** 原包 OfficialLoginActivity.navigate()：只放学校域名和几个验证 App 域名。 */
    private boolean navigate(WebView v, String url) {
        if (isTicketCallback(url)) {
            acceptTicket(url);
            return true;
        }
        Uri u = Uri.parse(url);
        String scheme = u.getScheme();
        String host = u.getHost();
        if ("https".equalsIgnoreCase(scheme)) {
            if (allowedHttpsHost(host)) return false;
            setTip("已阻止打开学校域名以外的页面。");
            return true;
        }
        if ("about:blank".equals(url)) return false;
        if ("intent".equalsIgnoreCase(scheme)) {
            try {
                Intent in = Intent.parseUri(url, 1);
                String fallback = in.getStringExtra("browser_fallback_url");
                Uri data = in.getData();
                if (data != null && verificationAppScheme(data.getScheme())) {
                    in.setComponent(null);
                    in.setSelector(null);
                    in.setAction(Intent.ACTION_VIEW);
                    in.addCategory(Intent.CATEGORY_BROWSABLE);
                    in.removeExtra("browser_fallback_url");
                    try {
                        startActivity(in);
                        return true;
                    } catch (Exception e) {
                        if (fallback != null && "https".equalsIgnoreCase(Uri.parse(fallback).getScheme())
                                && allowedHttpsHost(Uri.parse(fallback).getHost())) {
                            v.loadUrl(fallback);
                            return true;
                        }
                    }
                }
            } catch (Exception ignore) {
            }
            setTip("无法打开验证应用，请选择学校页面上的其他验证方式。");
            return true;
        }
        if ("weixin".equalsIgnoreCase(scheme) || "wxwork".equalsIgnoreCase(scheme)
                || "dingtalk".equalsIgnoreCase(scheme) || "alipays".equalsIgnoreCase(scheme)
                || "alipay".equalsIgnoreCase(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (Exception e) {
                setTip("手机上未找到对应的验证应用，请选择学校页面上的其他验证方式。");
            }
            return true;
        }
        setTip("此页面地址不受支持，请使用学校页面提供的验证方式。");
        return true;
    }

    private static boolean verificationAppScheme(String s) {
        return "weixin".equals(s) || "wxwork".equals(s) || "dingtalk".equals(s)
                || "alipays".equals(s) || "alipay".equals(s);
    }

    private static boolean allowedHttpsHost(String h) {
        return h != null && (h.equals("jxufe.edu.cn") || h.endsWith(".jxufe.edu.cn")
                || h.equals("jxufe.cn") || h.endsWith(".jxufe.cn")
                || h.equals("open.weixin.qq.com") || h.equals("open.work.weixin.qq.com")
                || h.equals("login.work.weixin.qq.com") || h.equals("work.weixin.qq.com")
                || h.equals("login.dingtalk.com") || h.equals("openauth.alipay.com"));
    }

    /** 严格对照 AuthProtocol.isTicketCallback()：scheme/host/port/path/query 全比。 */
    private static boolean isTicketCallback(String url) {
        try {
            URI u = new URI(url);
            URI app = new URI(APP);
            String p = u.getPath();
            if (p == null || app.getHost() == null || u.getHost() == null) return false;
            String a = p.replaceAll("/{2,}", "/");
            String want = (app.getPath() + "/cas/appLogin").replaceAll("/{2,}", "/");
            return app.getHost().equalsIgnoreCase(u.getHost())
                    && app.getScheme().equalsIgnoreCase(u.getScheme())
                    && app.getPort() == u.getPort()
                    && want.equals(a)
                    && u.getRawQuery() != null
                    && Pattern.compile("(?:^|&)ticket=[^&]+").matcher(u.getRawQuery()).find();
        } catch (Exception e) {
            return false;
        }
    }

    private void acceptTicket(String url) {
        setTip("学校认证通过，正在连接运动平台…");
        if (!redeeming.compareAndSet(false, true)) {
            Log.d(TAG, "already redeeming, ignore duplicate callback");
            return;
        }
        final String cb = url;
        // 原包在 UI 线程取 WebView cookie，再起后台线程发请求。
        final String cookie = CookieManager.getInstance().getCookie(cb);
        // 只用于这一次换票请求；不写日志、不持久化、不传给后续接口。
        Log.d(TAG, "callback cookie present: " + (cookie != null && !cookie.isEmpty()));
        new Thread(new Runnable() {
            @Override public void run() { redeem(cb, cookie); }
        }, "OfficialAuthHandoff").start();
    }

    /** 原包 OfficialLoginBridge.lambda$redeem$1() 的 HttpURLConnection 等价实现。 */
    private void redeem(String cb, String webCookie) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(cb).openConnection();
            c.setRequestMethod("GET");
            c.setInstanceFollowRedirects(true);
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            c.setRequestProperty("User-Agent", CgSport.userAgent());
            c.setRequestProperty("X-Requested-With", "net.crigh.cgsport");
            c.setRequestProperty("imei", CgSport.imei(this));
            c.setRequestProperty("version", "2.9.8");
            if (webCookie != null && !webCookie.isEmpty()) {
                c.setRequestProperty("Cookie", webCookie);
            }
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            String body = in == null ? "" : CgSport.readAll(in);
            Log.d(TAG, "redeem HTTP " + code + " body=" + body.substring(0, Math.min(240, body.length())));
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("学校认证后，运动平台返回 HTTP " + code + "。请稍后重试。");
            }
            String[] pair = parseReply(body);
            CgSport.saveSession(this, pair[0], pair[1]);
            CgSport.reset("idle", 100, "已认证");
            Log.d(TAG, "login ok");
            finished = true;
            ui.post(new Runnable() {
                @Override public void run() {
                    setResult(RESULT_OK, new Intent());
                    finish();
                }
            });
        } catch (final Exception e) {
            final String msg0 = e.getMessage();
            final String msg = (msg0 == null || msg0.isEmpty())
                    ? "学校认证已完成，但连接运动平台失败，请检查网络后重试。" : msg0;
            Log.e(TAG, "redeem failed: " + msg, e);
            // 换票失败就别留着上一次的凭据，否则面板会谎报「已认证」
            CgSport.clearSession(this);
            CgSport.reset("error", 0, msg);
            ui.post(new Runnable() {
                @Override public void run() {
                    redeeming.set(false);
                    Toast.makeText(CgLoginActivity.this, msg, Toast.LENGTH_LONG).show();
                }
            });
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** AuthProtocol.parseReply()：JSON 优先，再退 getUserName('学号','token.secret.x.y')。 */
    private static String[] parseReply(String text) throws Exception {
        try {
            JSONObject data = new JSONObject(text).optJSONObject("data");
            if (data != null) {
                String token = data.optString("token", "");
                String secret = data.optString("secret", "");
                if (!token.isEmpty() && !secret.isEmpty()) return new String[]{token, secret};
            }
        } catch (Exception ignore) {
        }
        java.util.regex.Matcher m = Pattern
                .compile("getUserName\\(\\s*['\"]\\d+['\"]\\s*,\\s*['\"]([^'\"]+)['\"]\\s*\\)")
                .matcher(text);
        if (m.find()) {
            String[] part = m.group(1).split("\\.", -1);
            if (part.length >= 4 && !part[0].isEmpty() && !part[1].isEmpty()
                    && !part[2].isEmpty() && !part[3].isEmpty()) {
                return new String[]{part[0] + "." + part[1] + "." + part[2], part[3]};
            }
        }
        throw new IllegalStateException("学校认证已返回，但运动平台未提供有效登录信息。请重试。");
    }

    private void showWhere(String url) {
        try {
            String host = new URI(url).getHost();
            final String text = "学校认证 · " + (host == null ? "加载中" : host);
            ui.post(new Runnable() {
                @Override public void run() { if (tip != null) tip.setText(text); }
            });
        } catch (Exception ignore) {
        }
    }

    private void setTip(final String text) {
        ui.post(new Runnable() {
            @Override public void run() { if (tip != null) tip.setText(text); }
        });
    }

    private void cancel() {
        if (!finished) CgSport.reset("error", 0, "已取消学校认证。");
        finish();
    }

    @Override
    public void onBackPressed() {
        if (mainWeb != null && mainWeb.canGoBack() && !redeeming.get()) {
            mainWeb.goBack();
            return;
        }
        cancel();
    }

    @Override
    protected void onDestroy() {
        for (WebView w : views) {
            if (w.getTag() instanceof Dialog) ((Dialog) w.getTag()).dismiss();
            if (w.getParent() instanceof ViewGroup) ((ViewGroup) w.getParent()).removeView(w);
            w.stopLoading();
            w.destroy();
        }
        views.clear();
        if (!finished) CgSport.reset("error", 0, "学校认证未完成，请重新认证。");
        super.onDestroy();
    }
}
