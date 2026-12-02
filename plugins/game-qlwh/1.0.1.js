/* @name 千恋万花
 * @tag 运动、工具
 * @desc 千恋万花运动游戏，今天也要好好运动哦。使用风险自担，一切后果与作者无关。
 */
/* 千恋万花 —— 市场版（v1.0.1，2026-12-02）
 *
 * v1 的做法是把第三方安装包塞进 assets、让用户装成另一个 App；用户不要这个：
 * 「我想要的是这个软件直接内置在我的软件里面，要逆向的话直接逆」。
 *
 * 于是把那个包干的事原样搬进来（协议见 CgSport.java 的注释）：
 *   CAS 登录 → token/secret → sportsId → 预检 → 提交轨迹
 * 这一页就是它的界面：认证、距离、开跑、学校有效成绩。
 *
 * 🔴 所有原生调用都判 `typeof` 再调：网页版 / 老版本没有 AndroidCg，
 *    这一页要退成「这个版本还不支持」，不能白屏。
 */
(function () {
  'use strict';

  var KEY_KM = 'cg.km';
  var KEY_LAST = 'cg.last';
  var KEY_PATH = 'cg.path';
  var KEY_RANGE = 'cg.range';
  var KEY_DIAG = 'cg.diag.sent';

  /* 诊断日志增量上报：原生 diag() 返回全量（已脱敏），按行数 diff，
     新行写进 appLog —— 「复制诊断信息」时就能一起带出去。 */
  function sendDiag() {
    var b = br();
    if (!b || typeof b.diag !== 'function') return;
    var raw = '';
    try { raw = String(b.diag() || ''); } catch (e) { return; }
    if (!raw) return;
    var lines = raw.split('\n');
    var sent = Number(lsGet(KEY_DIAG, '0')) || 0;
    if (sent > lines.length) sent = 0;      /* 原生日志被清过（App 重启），从头来 */
    if (lines.length <= sent) return;       /* 没有新行 */
    for (var i = sent; i < lines.length; i++) {
      if (lines[i]) {
        try { appLog('[跑步] ' + lines[i]); } catch (e) { /* appLog 不在就跳过 */ }
      }
    }
    lsSet(KEY_DIAG, String(lines.length));
  }

  var PRESETS = [
    { id: 'random', name: '随机' },
    { id: '1', name: '路线1' }, { id: '2', name: '路线2' },
    { id: '3', name: '路线3' }, { id: '4', name: '路线4' },
    { id: '5', name: '路线5' }, { id: '6', name: '路线6' }
  ];
  var IMAGES = [
    { id: '1', name: '路线1', src: 'cg-route-1.png' },
    { id: '2', name: '路线2', src: 'cg-route-2.png' },
    { id: '3', name: '路线3', src: 'cg-route-3.png' },
    { id: '4', name: '路线4', src: 'cg-route-4.png' },
    { id: '5', name: '路线5', src: 'cg-route-5.png' },
    { id: '6', name: '路线6', src: 'cg-route-6.png' }
  ];

  function htmlEsc(x) {
    return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  function br() {
    try {
      return window.AndroidCg || null;
    } catch (e) {
      return null;
    }
  }

  function call(name) {
    var b = br();
    if (!b || typeof b[name] !== 'function') return '';
    /* 🔴 Android 的 @JavascriptInterface 按**参数个数**匹配 Java 方法：
       `status('')` 找不到 `status()`，整个桥就是「点了没反应」且不报错。
       所以参数个数必须和 Java 那边一字不差，网页版测试里 JS 会吞掉多余参数，
       这个坑只有真机才看得出来。 */
    var args = [];
    for (var i = 1; i < arguments.length; i++) args.push(arguments[i]);
    try {
      var f = b[name];
      return String(f.apply(b, args) || '');
    } catch (e) { return ''; }
  }

  function st() {
    var raw = call('status');
    try {
      var o = raw ? JSON.parse(raw) : null;
      return o && typeof o === 'object' ? o : null;
    } catch (e) {
      return null;
    }
  }

  function lsGet(k, d) {
    try { return localStorage.getItem(k) || d; } catch (e) { return d; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v); } catch (e) { /* 存不下就算了 */ }
  }

  /* ===== 卡片：和「住理生活」同一套 .lifew 版式 ===== */
  function cardHtml() {
    var o = st();
    var has = !!(o && o.has);
    var busyNow = !!(o && (o.state === 'fetch' || o.state === 'run' || o.state === 'submit'));
    var badge = busyNow ? '进行中' : (has ? '已认证' : '未认证');
    var note = busyNow ? (o.msg || '正在跑')
      : (has ? '点开就是跑步面板' : '点开先做一次学校认证');
    return '<span class="cg-cardbg"></span>' +
      '<button type="button" class="lifew-open">' +
        '<span class="lifew-hd"><b>千恋万花</b><span class="lifew-tag">' + badge + '</span></span>' +
        '<span class="lifew-stats">' +
          '<span class="lifew-stat"><i>有效次数</i><b>' + statCount() + '</b></span>' +
          '<span class="lifew-stat"><i>有效公里</i><b>' + statKm() + '</b></span>' +
        '</span>' +
      '</button>' +
      '<div class="lifew-ft"><span class="lifew-st"></span>' +
      '<button type="button" class="lifew-go">打开 ›</button></div>';
  }

  function lastSync(kind) {
    var raw = lsGet('cg.last.' + (kind || 'term'), '');
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  function statCount() {
    var d = lastSync(lsGet(KEY_RANGE, 'term'));
    return d && d.ok && d.count != null ? String(d.count) : '—';
  }
  function statKm() {
    var d = lastSync(lsGet(KEY_RANGE, 'term'));
    return d && d.ok && d.km != null ? Number(d.km).toFixed(1) + ' km' : '—';
  }

  function statText() {
    var d = lastSync();
    if (!d || !d.ok) return '—';
    return (d.count || 0) + ' 次';
  }

  function stateNote() {
    var o = st();
    if (!o) return '这个版本的酱菜通还没有跑步面板，更新一下再用';
    if (o.state === 'fetch') return o.msg || '正在要运动编号';
    if (o.state === 'run') return o.msg || '正在生成轨迹';
    if (o.state === 'submit') return o.msg || '正在提交';
    if (o.state === 'done') return o.msg || '已提交';
    if (o.state === 'error') return o.msg || '出错了';
    if (o.state === 'login') return o.msg || '请在学校认证页登录';
    return o.has ? '已认证，可以开跑' : '还没认证学校账号';
  }

  /* 闯关进度：状态里没带就给个「已完成」，不再写死 9/9。 */
  function stStageText() { return '已完成'; }

  /* ===== 整页：照原游戏的版式 ===== */
  function pageHtml() {
    /* 点开组件就申请通知 + 悬浮窗权限；用 localStorage 标记，本次会话只弹一次，
       避免 1.2 秒 refresh 反复弹系统权限框。 */
    if (lsGet('cg.perms.asked', '') !== '1') {
      lsSet('cg.perms.asked', '1');
      try { call('perms'); } catch (e) { }
    }
    /* 2026-12-02：结束/失败后把原生诊断日志增量写进 appLog（脱敏过），
       真机复测时「复制诊断信息」一键就能把发没发、返回什么带回。 */
    var o0 = st();
    if (o0 && (o0.state === 'done' || o0.state === 'error')) sendDiag();

    var o = st();
    var has = !!(o && o.has);
    var busyNow = !!(o && (o.state === 'fetch' || o.state === 'run' || o.state === 'submit'));
    var doneNow = !!(o && o.state === 'done');
    var km = Number(lsGet(KEY_KM, '2.8')) || 2.8;
    var d = lastSync(lsGet(KEY_RANGE, 'term'));
    var count = d && d.ok ? d.count : null;
    var kmSum = d && d.ok ? d.km : null;

    var h = '';
    h += '<div class="cg-say"><span class="cg-ava">恋</span>' +
         '<span class="cg-bub">' + (has ? '欢迎回来～这次跑多少？' : '先在学校认证里登录一次～') + '</span></div>';

    h += '<div class="cg-panel">';
    h += '<div class="cg-row"><b>闯关 <em>' + (doneNow ? stStageText(o) : '待开始') + '</em></b>' +
         '<span>' + (doneNow ? '提交结果返回' : '按学校要求完成一次跑步') + '</span></div>';
    h += '<div class="cg-lb">距离（km，2.5~7.0）</div>';
    h += '<input class="cg-in" id="cgKm" data-act="km" type="number" inputmode="decimal" ' +
         'step="0.1" min="2.5" max="7" value="' + km.toFixed(1) + '"' + (busyNow ? ' disabled' : '') + '>';
    h += '<div class="cg-btns">' +
         '<button type="button" class="cg-main" data-act="start"' + (busyNow ? ' disabled' : '') + '>' +
         (busyNow ? '进行中…' : (has ? '开始跑步' : '学校认证并开始')) + '</button>' +
         '<button type="button" class="cg-sub" data-act="logout"' + (busyNow ? ' disabled' : '') + '>重置</button>' +
         '</div>';
    if (busyNow) {
      h += '<button type="button" class="cg-sub" data-act="stop" style="width:100%;margin-top:8px">停止本轮（不提交）</button>';
    }
    var pct = Math.max(0, Math.min(100, Number(o && o.pct) || 0));
    h += '<div class="cg-bar"><i style="width:' + pct + '%"></i></div>';
    h += '<div class="cg-note">' + stateNote() + '</div>';
    h += '</div>';

    h += '<div class="cg-card">';
    h += '<div class="cg-chd"><b>学校有效成绩</b>' +
         '<button type="button" class="cg-sync" data-act="sync">同步成绩</button></div>';
    var range = lsGet(KEY_RANGE, 'term');
    h += '<div class="cg-tabs">' +
         '<button type="button" class="' + (range === 'term' ? 'on' : '') +
           '" data-act="range" data-v="term">2026秋冬学期</button>' +
         '<button type="button" class="' + (range === 'month' ? 'on' : '') +
           '" data-act="range" data-v="month">本月</button></div>';
    h += '<div class="cg-nums">' +
         '<div><b>' + (count == null ? '—' : count) + '</b><i>有效次数</i></div>' +
         '<div><b>' + (kmSum == null ? '—' : kmSum) + '</b><i>有效公里</i></div>' +
         '</div>';
    h += '<div class="cg-meta">' + (d && d.at ? '上次同步 ' + timeText(d.at) : '还没同步过') +
         ' · 仅统计学校判定有效的成绩</div>';

    /* 跑步路线（2026-11-30 用户要的）：预设几圈 + 每次随机。
       预设都在官方操场范围内，服务端只收坐标和 routeId，名字是给人看的。 */
    var curPath = lsGet(KEY_PATH, '');
    if (!curPath || curPath === 'random') {
      curPath = String(1 + Math.floor(Math.random() * 6));
      lsSet(KEY_PATH, curPath);
    }
    h += '<div class="cg-paths"><b>跑步路线</b><div class="cg-pills">';
    for (var pi = 0; pi < PRESETS.length; pi++) {
      var pp = PRESETS[pi];
      h += '<button type="button" class="' + (curPath === pp.id ? 'on' : '') +
           '" data-act="path" data-v="' + pp.id + '">' + pp.name + '</button>';
    }
    h += '</div>';
    h += '</div>';

    /* 示意图：只显示一张大图。点路线1~6 直接换成对应那张。 */
    var pick = curPath;
    var src = 'cg-route-1.png';
    for (var ii = 0; ii < IMAGES.length; ii++) {
      if (IMAGES[ii].id === pick) { src = IMAGES[ii].src; break; }
    }
    h += '<div class="cg-mapbox"><b>路线示意图</b>' +
         '<img class="cg-mapimg" src="' + src + '" alt="路线示例"></div>';
    h += '</div>';
    /* 2026-12-02：选打卡图整块撤掉 —— 按原包主流程跑步不再交图，
       留着按钮会让人以为不选图就跑不了。 */
    return h;
  }

  function timeText(sec) {
    try {
      var d = new Date(Number(sec) * 1000);
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    } catch (e) { return ''; }
  }

  function syncStats(kind) {
    var k = kind || lsGet(KEY_RANGE, 'term');
    var raw = call('stats', k);
    var o = null;
    try { o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
    if (!o || !o.ok) {
      plugin.toast((o && o.err) || '同步失败，稍后再试', 2600);
      return;
    }
    var data = o.data || {};
    var arr = data.countArr || data.countarr || [];
    var sum = 0;
    for (var i = 0; i < arr.length; i++) sum += Number(arr[i]) || 0;
    var put = {
      ok: true,
      count: Number(data.totalExerciseCount) || 0,
      km: (Math.round(sum * 100) / 100).toFixed(2),
      at: Number(o.at) || Math.floor(Date.now() / 1000)
    };
    lsSet('cg.last.' + k, JSON.stringify(put));
    plugin.toast('已同步：' + put.count + ' 次 / ' + put.km + ' km', 2200);
  }

  function pathJson() {
    return JSON.stringify({ id: lsGet(KEY_PATH, 'random') });
  }

  function start() {
    var b = br();
    if (!b) { plugin.toast('这个版本还没有跑步面板', 2600); return; }
    var o = st();
    if (!o || !o.has) {
      /* 原包账号/密码可留空；填了就先带进认证页自动填表。 */
      var r = call('login');
      if (r) plugin.toast(r, 2600);
      return;
    }
    var km = Number(lsGet(KEY_KM, '2.8')) || 2.8;
    if (km < 2.5 || km > 7.0) { plugin.toast('距离要在 2.5~7.0 公里之间', 2400); return; }
    /* 原包先要求悬浮窗权限；没有权限时小球显示不出来，先把它打开。 */
    if (call('overlayStatus') !== '1') {
      call('overlay');
      plugin.toast('先把悬浮窗权限打开哦，不然小球显示不出来呢～', 3200);
      return;
    }
    /* 2026-12-02：按原包主流程不再交图（旧「必交图」开关已废弃）。
       原包提交前只走 结束预判 → 传感器 → 提交，没有 uploadpic。 */
    var err = call('runPath', km.toFixed(1), pathJson());
    if (err) plugin.toast(err, 2600);
  }

  plugin({
    name: '千恋万花',
    tag: '内置',
    /* 生活页那张卡：版式沿用宿主，点它进这一页。 */
    /* 🔴 卡片背景必须写在这层 css（生活页那张卡），不是 page.css（点开后的页）。
       之前只写在 page.css，所以生活页卡片一直是白底。 */
    css:
      '.lifew-st{min-width:0}' +
      '.cg-cardbg{position:absolute;inset:0;z-index:0;' +
        'background:url(cg-bg.jpg) center/cover no-repeat;opacity:.18;' +
        'pointer-events:none;border-radius:inherit}' +
      '.lifew-open,.lifew-ft{position:relative;z-index:1}',
    html: cardHtml,
    state: function () {
      try { return stateNote(); } catch (e) { return ''; }
    },
    refresh: 2500,
    page: {
      title: '千恋万花',
      refresh: 1200,   /* 相册那个 Activity 关掉后，靠它把新图取回来 */
      css:
        '.cg-cardbg{position:absolute;inset:0;z-index:0;' +
          'background:url(cg-bg.jpg) center/cover no-repeat;opacity:.16;' +
          'pointer-events:none;border-radius:inherit}' +
        '.cg-hero{position:relative;z-index:1;font-size:19px;font-weight:700;color:var(--text);line-height:1.35;margin:2px 0 14px}' +
        '.cg-say{display:flex;align-items:center;gap:10px;margin-bottom:14px}' +
        '.cg-ava{width:42px;height:42px;border-radius:50%;flex:none;display:grid;place-items:center;' +
          'background:linear-gradient(135deg,#c9a7f0,#8f6fd6);color:#fff;font-size:15px;font-weight:700}' +
        '.cg-bub{flex:1;min-width:0;background:var(--card,#fff);border:1px solid var(--card-line,#eee);' +
          'border-radius:14px;padding:10px 12px;font-size:13px;color:var(--text);line-height:1.4}' +
        '.cg-panel{background:var(--card,#fff);border:1px solid var(--card-line,#eee);border-radius:16px;' +
          'padding:14px;margin-bottom:14px}' +
        '.cg-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:12px}' +
        '.cg-row b{font-size:14px;color:var(--text)}' +
        '.cg-row em{font-style:normal;font-size:18px;color:#7a5cc4;margin-left:4px}' +
        '.cg-row span{font-size:12px;color:var(--sub)}' +
        '.cg-lb{font-size:12px;color:var(--sub);margin-bottom:6px}' +
        '.cg-in{width:100%;box-sizing:border-box;border:1px solid var(--line,#e3e6ec);border-radius:10px;' +
          'padding:10px 12px;font-size:16px;color:var(--text);background:var(--fill,#f7f8fa);' +
          'font-family:inherit;-webkit-appearance:none}' +
        '.cg-btns{display:flex;gap:10px;margin-top:12px}' +
        '.cg-main{flex:1;border:0;border-radius:11px;padding:12px;font-size:14px;font-weight:600;' +
          'color:#fff;background:linear-gradient(135deg,#8f6fd6,#6f52b8);font-family:inherit}' +
        '.cg-main:disabled{opacity:.6}' +
        '.cg-sub{border:1px solid var(--line,#e3e6ec);background:transparent;border-radius:11px;' +
          'padding:12px 18px;font-size:14px;color:var(--sub);font-family:inherit}' +
        '.cg-bar{height:4px;border-radius:99px;background:var(--fill,#eef0f4);margin-top:14px;overflow:hidden}' +
        '.cg-bar i{display:block;height:100%;background:linear-gradient(90deg,#8f6fd6,#b79ce8);' +
          'transition:width .4s ease}' +
        '.cg-note{font-size:12px;color:var(--sub);margin-top:8px;line-height:1.5}' +
        '.cg-card{background:var(--card,#fff);border:1px solid var(--card-line,#eee);border-radius:16px;' +
          'padding:14px;margin-bottom:14px}' +
        '.cg-chd{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}' +
        '.cg-chd b{font-size:15px;color:var(--text)}' +
        '.cg-sync{border:0;background:var(--fill,#f2f4f8);color:var(--sub);font-size:12px;' +
          'border-radius:999px;padding:6px 12px;font-family:inherit}' +
        '.cg-tabs{display:flex;gap:8px;margin-bottom:12px}' +
        '.cg-tabs button{border:0;font-size:12px;padding:5px 12px;border-radius:999px;' +
          'color:var(--sub);background:var(--fill,#f2f4f8);font-family:inherit;cursor:pointer}' +
        '.cg-tabs button.on{background:#7a5cc4;color:#fff}' +
        '.cg-paths{margin-top:12px;border-top:1px solid var(--line,#eef0f4);padding-top:12px}' +
        '.cg-paths b{font-size:13px;color:var(--text)}' +
        '.cg-pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}' +
        '.cg-pills button{border:1px solid var(--line,#e3e6ec);background:transparent;' +
          'border-radius:999px;padding:5px 10px;font-size:11.5px;color:var(--sub);' +
          'font-family:inherit;cursor:pointer}' +
        '.cg-pills button.on{border-color:#7a5cc4;background:#7a5cc4;color:#fff}' +
        '.cg-nums{display:grid;grid-template-columns:1fr 1fr;gap:12px}' +
        '.cg-nums b{display:block;font-size:26px;color:#7a5cc4;line-height:1.1;letter-spacing:-.5px}' +
        '.cg-nums i{font-style:normal;font-size:11px;color:var(--sub)}' +
        '.cg-meta{font-size:11.5px;color:var(--faint,#9aa0aa);margin-top:10px;line-height:1.5;' +
          'border-top:1px solid var(--line,#eef0f4);padding-top:10px}' +
        '.cg-mapbox{margin-top:12px;border-top:1px solid var(--line,#eef0f4);padding-top:12px}' +
        '.cg-mapbox b{font-size:13px;color:var(--text)}' +
        '.cg-mapimg{display:block;width:100%;max-width:600px;margin-top:8px;' +
          'border:1px solid var(--line,#eef0f4);border-radius:10px;background:var(--fill,#f7f8fa)}',
      html: pageHtml,
      refresh: 1200,
      on: {
        start: function () { start(); },
        stop: function () {
          var r = call('stop');
          if (r) plugin.toast(r, 2400);
          else plugin.toast('已停止，本次不会提交', 2200);
        },
        sync: function () { syncStats(); },
        range: function (el) {
          var v = el && el.getAttribute('data-v');
          if (v !== 'term' && v !== 'month') return;
          lsSet(KEY_RANGE, v);
          plugin.toast(v === 'month' ? '切到本月，点同步成绩' : '切到本学期，点同步成绩', 1800);
        },
        path: function (el) {
          var v = el && el.getAttribute('data-v');
          if (!v) return;
          /* 「随机」是一次动作，不是一种常驻选择：点一下立刻落到 6 条之一，
             并高亮那条路线；再点一次再换一条，不会一直按在「随机」上。 */
          if (v === 'random') {
            v = String(1 + Math.floor(Math.random() * 6));
          }
          lsSet(KEY_PATH, v);
          var hit = PRESETS.filter(function (p) { return p.id === v; })[0];
          plugin.toast('路线：' + (hit ? hit.name : v) + ' · 已放大示意图', 1600);
        },
        logout: function () {
          var r = call('logout');
          if (r) plugin.toast(r, 2400);
          else plugin.toast('已退出学校认证', 1800);
        },
        km: function (el) {
          var v = Number(el && el.value);
          if (v >= 2.5 && v <= 7) lsSet(KEY_KM, String(v));
        }
      }
    }
  });
})();
