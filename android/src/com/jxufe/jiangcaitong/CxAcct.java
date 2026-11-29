package com.jxufe.jiangcaitong;

import org.json.JSONObject;

/**
 * 学习通多账号：把「当前罐子」和「存下来的账号」之间来回搬。
 *
 * ================================================================
 * 🔴 为什么要有这一层（2026-11-29）
 * ================================================================
 * 用户要「学习通能登多个号、cookie 互相隔离」。但 java.net 的 CookieHandler
 * 是**进程级唯一**的一份罐子 —— 两个账号同时在线是做不到的，除非自己实现
 * 按域匹配的 Cookie 头（那就是另一个 HTTP 客户端了）。
 *
 * 所以这里走「快照 + 切换」：
 *   · 每个账号存一份完整 jar（加密在 CredStore，JS 永远拿不到）
 *   · 切换 = 把当前罐子存回它自己的格子 → 清掉学习通域的 cookie →
 *     把目标账号的 jar 灌回去 → 校验 UID
 *   · 同一时刻只有**一个**活动账号；切换不是并发安全的，
 *     调用方必须在没有在途请求时切（界面上就是「先停下再换号」）
 *
 * 🔴 为什么不把 jar 交给 JS 保管：插件跑在同一个 WebView 里，localStorage
 *    对它是全开的。快照里是会话票据，放进 JS 等于每个插件都能读走登录态。
 */
public final class CxAcct {

    private CxAcct() {
    }

    /** 账号列表（元数据，不含 jar）。 */
    public static String list() {
        return CredStore.cxAcctList();
    }

    public static String current() {
        return CredStore.cxAcctCurrent();
    }

    /**
     * 把**当前罐子**存成一个账号。
     *
     * @param id       空串 = 新建；非空 = 覆盖那个账号（比如「更新这个号的登录态」）
     * @param metaJson label / uid / name / fid，由 JS 从 /api/cx/status 拿到后传进来
     * @return "" 成功 / "soft" 走了备用加密 / "fail: 原因"
     */
    public static String saveCurrent(String id, String metaJson) {
        if (!CxNet.hasLogin()) return "fail: 当前没有登录态";
        String jar = CxNet.dumpCookies();
        if (jar == null || jar.isEmpty() || "[]".equals(jar)) return "fail: 罐子是空的";
        return CredStore.cxAcctSave(id, metaJson, jar);
    }

    /**
     * 切到某个账号。
     *
     * 顺序不能反：**先**把当前罐子存回它自己的格子，**再**清罐子 ——
     * 反了的话当前账号这次的登录态就丢了（用户会看到「刚登的号又要重登」）。
     *
     * @return "ok" / "fail: 原因"
     */
    public static String switchTo(String id) {
        String aid = id == null ? "" : id.trim();
        if (aid.isEmpty()) return "fail: 没有指定账号";

        // 1) 当前账号（如果它在列表里）先落盘，别把这次的登录态丢掉
        String cur = CredStore.cxAcctCurrent();
        if (!cur.isEmpty() && CxNet.hasLogin()) {
            String jar = CxNet.dumpCookies();
            if (jar != null && !jar.isEmpty() && !"[]".equals(jar)) {
                // 元数据沿用原来的（这里不重新取，避免切换时多打一次网络）
                CredStore.cxAcctSave(cur, "{}", jar);
            }
        }

        // 2) 目标 jar 先读出来再清罐子：读失败就什么都别动
        String target = CredStore.cxAcctLoad(aid);
        if (target == null || target.isEmpty()) return "fail: 这个账号在本机没有登录态";

        CxNet.clearCookies();
        int n = CxNet.loadCookies(target);
        if (n <= 0) return "fail: 登录态还原失败，请重新登录";
        if (!CxNet.hasLogin()) return "fail: 这个账号的登录态已过期，请重新登录";

        CredStore.cxAcctSetCurrent(aid);
        return "ok";
    }

    /** 删账号。删的是当前账号时，罐子里的登录态也一起清掉（不然界面会显示「还登着」）。 */
    public static void remove(String id) {
        String aid = id == null ? "" : id.trim();
        if (aid.isEmpty()) return;
        boolean wasCurrent = aid.equals(CredStore.cxAcctCurrent());
        CredStore.cxAcctDel(aid);
        if (wasCurrent) CxNet.clearCookies();
    }

    /** 更新备注（不改 jar）。 */
    public static String rename(String id, String label) {
        String aid = id == null ? "" : id.trim();
        if (aid.isEmpty()) return "fail: 没有指定账号";
        String jar = CredStore.cxAcctLoad(aid);
        if (jar.isEmpty()) return "fail: 这个账号在本机没有登录态";
        JSONObject meta = new JSONObject();
        try {
            meta.put("label", label == null ? "" : label.trim());
        } catch (Throwable ignored) { }
        return CredStore.cxAcctSave(aid, meta.toString(), jar);
    }
}
