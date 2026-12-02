/* @name 插件中心 Pro
 * @tag 前置
 * @desc 多源插件市场：GitHub 镜像加速、更新日志、插件启停、整页详情逐级返回 */
/* 插件中心 Pro v1.0.2　宿主 api >= 2（App 1.0.6+）
 * 多源 / 更新日志 / 修正计数 / 启停 / 整页详情 / 前置依赖；外带 JCTKit 前置层。
 * 不写 App 源码；通过本插件装的插件用全局 store 落盘，卸掉 Pro 不会连带清掉。 */
(function () {
  'use strict';

  var H = plugin.host;
  var W = H.win;
  // 宿主在装/卸任何插件时都会把已装插件的代码重跑一遍；Pro 没往生活页挂卡片，
  // 也就不会登记进 PLG_W，于是每次都被当成「还没挂过」。定时器、路由、入口都只该来一次。
  if (W.__JCTMKT_PRO__) return;
  W.__JCTMKT_PRO__ = true;
  var D = H.doc;
  var $ = function (s, r) { return (r || D).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || D).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };

  /* ------------------------------ 配置区 ------------------------------ */
  var CONFIG = {
    selfId: 'jct-market-pro',
    version: '1.0.2',
    owner: 'Vesper-a11y',        // 仓库作者：只有他戴「作者」标
    pageList: 'jctmkt',          // 列表页路由名
    pageDetail: 'jctmdt',        // 详情页路由名
    kSource: 'zt.jctmkt.source', // auto | mirror | direct
    kGood: 'zt.jctmkt.good',     // 上次跑赢的源，自动模式下让它先跑
    kDisabled: 'zt.jctmkt.disabled',
    kGone: 'zt.jctmkt.gone',    // 清单里挂着、文件却已删库的幽灵插件：记下来，别再显示
    kDev: 'zt.jctmkt.did',       // 本机设备号（首次生成，卸载插件不清）
    kMine: 'zt.jctmkt.mine',     // 这台设备装过哪些插件：删了重装不重复计
    kSelf: 'zt.jctmkt.self',     // 'off' = 用户关掉了 Pro（休眠），缺省/其它 = 正常
    gh: 'https://raw.githubusercontent.com/Vesper-a11y/jiangcaitong/main/',
    // 加速镜像只有这一条（ghfast），取的就是上面那份 raw 文件，内容不会滞后。
    // 删掉的两类源：
    //  - jsDelivr(fastly/cdn)：按分支缓存清单，作者下架插件后还返回旧清单 —— 幽灵卡片的来源；
    //  - github.com/.../raw：302 到同一份文件，白多一跳；
    //  - gh-proxy：和 ghfast 取同一份文件，纯冗余，多一条就多一个会失败的请求。
    // 延迟只在「自动」里生效：GitHub 通的时候它压根不发。
    mirrors: [
      ['ghfast', 'https://ghfast.top/https://raw.githubusercontent.com/Vesper-a11y/jiangcaitong/main/', 1200]
    ],
    // 原生桥的连接超时 15s、读超时 30s，它自己取插件用的是 8s；我们原来 4s 太短，慢网会被误判成「连不上」
    timeout: 8000,
    apiGh: 'https://api.github.com/repos/Vesper-a11y/jiangcaitong'
  };

  /* ------------------------------ 小工具 ------------------------------ */
  function curSource() {
    try {
      var v = store.get(CONFIG.kSource, 'auto');
      // 老版本存的是 github / gitee（gitee 源已废），一律归到自动
      if (v !== 'mirror' && v !== 'direct') v = 'auto';
      return v;
    } catch (e) { return 'auto'; }
  }
  function setSource(v) { store.set(CONFIG.kSource, v); }
  var SRC_CYCLE = ['auto', 'mirror', 'direct'];
  function srcBases() {
    return srcPlan().map(function (x) { return x.base; });
  }
  /** 当前源模式下要试的清单地址。三种模式的区别只有一处——试哪些源：
   *  - 直连：只连 raw.githubusercontent.com，不偷偷换源
   *  - 加速镜像：只走 ghfast 反代，不碰 GitHub
   *  - 自动：raw 先跑，反代 1.2s 补位；上次跑赢的源提到最前面、不等延迟 */
  function srcPlan() {
    var s = curSource();
    // 带时间戳：作者下架插件或发新版后，点一下刷新就该看到，不被中间层缓存顶回来
    var q = 'plugins/index.json?_=' + Date.now();
    var gh = [{ url: CONFIG.gh + q, base: CONFIG.gh, delay: 0, name: 'GitHub' }];
    if (s === 'direct') return gh;
    var mir = CONFIG.mirrors.map(function (x) {
      return { url: x[1] + q, base: x[1], delay: s === 'mirror' ? 0 : (x[2] || 0), name: x[0] };
    });
    if (s === 'mirror') return mir;
    var plan = gh.concat(mir);
    // 上次谁跑赢了就在自动模式里让它排第一、不再等延迟。
    // 国内很多时候 raw 要卡满一次连接超时才通（IPv6 先试），反代反而是唯一能秒回的。
    var good = '';
    try { good = String(store.get(CONFIG.kGood, '') || ''); } catch (e) { good = ''; }
    if (good) {
      for (var i = 0; i < plan.length; i++) {
        if (plan[i].base === good) {
          plan[i].delay = 0;
          plan.splice(0, 0, plan.splice(i, 1)[0]);
          break;
        }
      }
    }
    return plan;
  }
  function baseLabel(base) {
    var b = String(base || '');
    // 先比反代：反代地址里也含 raw.githubusercontent.com，顺序反了会全报成 GitHub
    for (var i = 0; i < CONFIG.mirrors.length; i++) {
      if (b.indexOf(CONFIG.mirrors[i][1]) === 0) return CONFIG.mirrors[i][0];
    }
    if (/github\.com|githubusercontent/.test(b)) return 'GitHub';
    return '镜像';
  }
  function srcLabel(v) {
    if (v === 'mirror') return '加速镜像';
    if (v === 'direct') return 'GitHub 直连';
    return '自动';
  }
  function installed() {
    try { return typeof pluginInstalled === 'function' ? pluginInstalled() : {}; }
    catch (e) { return {}; }
  }
  function vkey(v) {
    return String(v || '').split(/[.\-]/).map(function (n) { return parseInt(n, 10) || 0; });
  }
  function vcmp(a, b) {
    var x = vkey(a), y = vkey(b);
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }
  function fmtDate(s) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || ''));
    if (!m) return '—';
    return Number(m[1]) + '.' + Number(m[2]) + '.' + Number(m[3]);
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    return n ? Math.max(1, Math.round(n / 1024)) + ' KB' : '—';
  }
  function dateKey(s) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || ''));
    return m ? (Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3])) : 0;
  }
  function fmtCount(n) {
    n = Number(n);
    if (!isFinite(n) || n < 0) return '';
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(n);
  }

  /** 清单里的 shots 相对路径 → 当前源的绝对地址。外链一律丢。 */
  function shotURL(s, base) {
    var p = String(s || '').trim();
    if (!p || /^https?:\/\//i.test(p)) return '';
    return (base || CONFIG.gh) + p.replace(/^\/+/, '');
  }
  function shotsOf(p, base) {
    var a = (p && Array.isArray(p.shots)) ? p.shots : [];
    return a.slice(0, 5).map(function (s) { return shotURL(s, base); }).filter(Boolean);
  }

  /* ------------------------------ 网络层 ------------------------------ */
  /* 🔴 别用 host.http。1.0.6 的宿主把 `plgHttp` 的请求号写成 `'plg' + 序号`（字符串），
   *    而原生那侧是 `req2(int id, ...)`（dexdump 出来的原型：
   *    `(ILjava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V`）。
   *    桥接转不了类型，调用当场抛错、或者回调 id 对不上 → Promise 永远在等 → 8 秒后判超时。
   *    现象就是「原生市场能列插件、Pro 一直转圈、开代理也没用」—— 请求根本没发出去。
   *    原生市场能连，是因为它走的是 native.js 里那条 `http()`（数字 id）／
   *    `NativeApi.handle('/api/plugin/fetch')`。这两条我们照着走。
   */
  var GH_ONLY = /^https:\/\/(raw\.githubusercontent\.com|github\.com|objects\.githubusercontent\.com)\//i;

  /** 原生市场那条：域名白名单 + 8s 超时 + 同一套请求组装，返回 {ok, body}。 */
  function nativeFetch(url) {
    var NA = W.NativeApi;
    if (!NA || typeof NA.handle !== 'function') return null;
    try {
      return Promise.resolve(NA.handle('/api/plugin/fetch', { url: url })).then(function (r) {
        return (r && r.ok && r.body) ? String(r.body) : null;
      }, function () { return null; });
    } catch (e) { return null; }
  }

  /** 镜像是外域，进不了上面的白名单：自己发 req2，但**用数字 id**。
   *  id 从 900000 起跳，避开 native.js 与宿主 plgHttp 各自的序号，免得回调串台。 */
  var NET_SEQ = 0, NET_WAIT = {}, NET_HOOK = false;
  function rawGet(url, headers) {
    var A = W.Android;
    if (!A || typeof A.req2 !== 'function') return null;
    if (!NET_HOOK) {
      var prev = W.__nativeDone;
      W.__nativeDone = function (id, text) {
        var p = NET_WAIT[id];
        if (p) { delete NET_WAIT[id]; p(text); return; }
        if (typeof prev === 'function') return prev(id, text);
      };
      NET_HOOK = true;
    }
    return new Promise(function (resolve) {
      var id = 900000 + (++NET_SEQ);
      NET_WAIT[id] = function (text) {
        var r = null;
        try { r = JSON.parse(text); } catch (e) { r = null; }
        resolve((r && Number(r.status) === 200) ? String(r.body || '') : null);
      };
      // 竞速可能早就不等了；这条只是把没人认领的回执名额收掉，别一直挂着一张表
      setTimeout(function () {
        if (NET_WAIT[id]) { delete NET_WAIT[id]; resolve(null); }
      }, 20000);
      try {
        A.req2(id, 'GET', url, '', '', JSON.stringify(headers || {}));
      } catch (e) {
        delete NET_WAIT[id];
        resolve(null);
      }
    });
  }

  function net(url) {
    // 头跟原生 pluginFetch 完全一致（只给 Cache-Control）：原生桥自己会填 UA，
    // 多塞一个 UA 反而和「原生市场能拿到、我们拿不到」的情况对不上，别自找变量。
    var h = { 'Cache-Control': 'no-cache' };
    var viaNative = (GH_ONLY.test(url) && nativeFetch(url)) || null;
    var p = viaNative || rawGet(url, h);
    if (p) return p;
    // 网页版 / 测试 mock / 更老的壳：退回宿主给的通道
    return H.http('GET', url, '', '', h).then(function (r) {
      if (!r || Number(r.status) !== 200) return null;
      return String(r.body || '');
    }).catch(function () { return null; });
  }
  function netJSON(url) {
    return net(url).then(function (t) {
      if (!t) return null;
      try { return JSON.parse(t); } catch (e) { return null; }
    });
  }
  /** 单次请求加超时。host.http 最慢要等 15s 连接超时，竞速时不能这么耗。 */
  function netOnce(url, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; resolve(null); } }, ms || 9000);
      net(url).then(function (txt) {
        if (done) return;
        done = true; clearTimeout(t); resolve(txt);
      }, function () {
        if (done) return;
        done = true; clearTimeout(t); resolve(null);
      });
    });
  }
  /** 多源并发竞速：谁先返回「能解析成清单」的响应就用谁，其它结果丢掉。
   *  有源失败就把还没启动的延迟源立刻放出去，别傻等。 */
  function raceIndex(plan, ms) {
    return new Promise(function (resolve) {
      var left = plan.length, done = false, pending = [];
      if (!left) { resolve(null); return; }
      var flush = function () {
        var q = pending; pending = [];
        q.forEach(function (fire) { fire(); });
      };
      plan.forEach(function (item) {
        var fire = function () {
          if (done) return;
          netOnce(item.url, ms).then(function (txt) {
            if (done) return;
            var j = null;
            if (txt) { try { j = JSON.parse(txt); } catch (e) { j = null; } }
            if (j && Array.isArray(j.plugins)) {
              done = true; resolve({ data: j, url: item.url, base: item.base || item.url }); return;
            }
            flush();
            if (--left === 0) resolve(null);
          });
        };
        if (item.delay) {
          var t = setTimeout(fire, item.delay);
          pending.push(function () { clearTimeout(t); fire(); });
        } else fire();
      });
    });
  }
  function sha256(text) {
    try {
      if (!W.crypto || !W.crypto.subtle || !W.TextEncoder) return null;
      var buf = new W.TextEncoder().encode(text);
      return W.crypto.subtle.digest('SHA-256', buf).then(function (d) {
        return Array.prototype.map.call(new Uint8Array(d), function (b) {
          return ('0' + b.toString(16)).slice(-2);
        }).join('');
      }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  /* ------------------------------ 数据层 ------------------------------ */
  /** 幽灵插件：CDN 缓存了旧清单，条目还在、代码文件已被作者删库。
   *  拉下来后显示「下载」，点了必然 404。按文件指纹记下来，刷新 / 重启都不再显示；
   *  指纹带 file+sha256，作者哪天用同一 id 重新上架换了文件，会自动放行。 */
  function goneMap() {
    try {
      var v = store.get(CONFIG.kGone, {});
      return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    } catch (e) { return {}; }
  }
  function ghostKey(p) {
    return String(p.file || '') + '|' + String(p.sha256 || '');
  }
  function markGone(p) {
    var g = goneMap(), k = ghostKey(p);
    if (g[p.id] === k) return;
    g[p.id] = k;
    try { store.set(CONFIG.kGone, g); } catch (e) {}
  }
  function dropGhosts(list) {
    var g = goneMap();
    return (list || []).filter(function (p) {
      return !g[p.id] || g[p.id] !== ghostKey(p);
    });
  }

  /** 拉清单：多个源并发竞速，谁先给出合法清单用谁（含 deps.json）。 */
  function loadIndex() {
    var plan = srcPlan();
    var tried = plan.map(function (x) { return x.name; });
    return raceIndex(plan, CONFIG.timeout).then(function (hit) {
      if (!hit) return null;
      // 代码 / 截图都按 base 拼地址；releases 那条只有清单，base 已经指回 raw
      var base = hit.base;
      try { store.set(CONFIG.kGood, base); } catch (e) {}
      return loadDeps(base).then(function () {
        return { plugins: dropGhosts(hit.data.plugins), base: base, tried: tried };
      });
    });
  }

  /** CDN 会把下架插件的旧清单缓存很久（实测 week-progress 已删库，镜像还挂着），
   *  竞速又是谁快用谁 —— 结果就是一个「只显示下载、点了 404」的幽灵卡片。
   *  落地后后台拿一次 raw 权威清单对账：它那边没有的条目当场剔除并记住。
   *  raw 连不上就跳过，不挡主流程（用户当初就是因为这个才用镜像）。 */
  function reconcileWithRaw(d, seq, onlyId) {
    if (!d || !d.plugins || !d.plugins.length) return;
    if (GH_ONLY.test(d.base || '')) return;   // 本来就是 raw，没必要对账
    netOnce(CONFIG.gh + 'plugins/index.json?_=' + Date.now(), 4000).then(function (txt) {
      var j = null;
      if (txt) { try { j = JSON.parse(txt); } catch (e) {} }
      if (!j || !Array.isArray(j.plugins)) return;
      if (seq !== LIST_STATE.seq || LIST_STATE.data !== d) return;
      var ids = {}, changed = false;
      j.plugins.forEach(function (p) { ids[p.id] = true; });
      var kept = d.plugins.filter(function (p) {
        if (ids[p.id] || (onlyId && p.id !== onlyId)) return true;
        markGone(p); changed = true; return false;
      });
      if (!changed) return;
      d.plugins = kept;
      paintList(d);
      fixCounter();
    }).catch(function () {});
  }

  /** 清单里作者写的「这次更新了什么」：1.0.8 起的标准字段 `changes`（数组或换行字符串，
   *  一行一条、最多 4 条）。老清单里的 `notes` 也认，已经写好的文案不用重写。 */
  function changesOf(p) {
    if (!p) return [];
    var v = p.changes;
    if (v == null || v === '' ||
      (Object.prototype.toString.call(v) === '[object Array]' && !v.length)) v = p.notes;
    if (v == null || v === '') return [];
    var arr = Object.prototype.toString.call(v) === '[object Array]' ? v : String(v).split(/\r?\n/);
    return arr.map(function (x) {
      return mdPlain(String(x == null ? '' : x).replace(/^[\s\-*•·]+/, ''));
    }).filter(function (x) { return !!x; }).slice(0, 4);
  }

  var LOG_HEAD = /^(feat|fix|chore|docs|style|refactor|perf|test|build|ci|revert)\s*(\([^)]*\))?!?\s*[:：]\s*/i;
  var LOG_MERGE = /^(自动合并|自动合并来自\S+|Merge pull request #\d+ from \S+|Merge branch '[^']*')\s*/i;
  var LOG_BULLET = /^\s*(?:[-*+•·]|\d{1,2}[.)、])\s+/;
  var LOG_INNER = /(^|\s)(PR\s*#\d+|main\b|master\b)|自动合并|Merge (pull request|branch)/i;

  /** markdown 只做减法：去标记留文字。提交说明是别人写的，不渲染 HTML。 */
  function mdPlain(s) {
    return String(s == null ? '' : s)
      .replace(/^\s{0,3}#{1,6}\s*/, '')
      .replace(/^\s{0,3}>\s?/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .trim();
  }

  /** 一行洗成人话：剥掉 feat:/fix(插件): 与列表符号；带函数调用 / 源码路径的返回空。 */
  function cleanLine(line) {
    var s = mdPlain(line).replace(LOG_BULLET, '').trim();
    for (var i = 0; i < 5; i++) {          // 合并提交会一层套一层前缀
      var t = s.replace(LOG_MERGE, '').replace(LOG_HEAD, '');
      if (t === s) break;
      s = t;
    }
    s = s.replace(/^(插件|plugin)\s*[:：]\s*/i, '').trim();
    if (!s) return '';
    if (/[A-Za-z_$][\w$.]*\s*\(/.test(s)) return '';                   // DayView.update()
    if (/(^|\s)(plugins?|src|web|tools|android)\//i.test(s)) return ''; // plugin/jct-beautify
    if (/^[\x20-\x7e]*$/.test(s) && /[{};=]|=>|->/.test(s)) return '';  // 纯英文还带代码符号
    return s;
  }

  /** 太长就在断句处收尾，别把一整段糊成一行。 */
  function clipText(s, max) {
    var t = String(s || '').trim().replace(/[，,；;、]\s*$/, '');
    max = max || 34;
    if (t.length <= max) return t;
    var m = t.slice(0, max + 12).match(/^(.{6,}?)[，。；：,;!?！？、]\s*/);
    if (m) return m[1] + '…';
    return t.slice(0, max) + '…';
  }

  /** commit message → {title, lines}：第一行当标题（详情页就显示到这儿），
   *  正文以 - / * / 1. 开头的当要点。提到 PR 号、分支名的行只有开发者关心，整行丢掉。 */
  function parseLog(msg) {
    var title = '', lines = [];
    String(msg || '').split(/\r?\n/).forEach(function (row) {
      var t = cleanLine(row);
      if (!t) return;
      if (LOG_INNER.test(t)) return;      // 洗过再看：前缀里的「自动合并」不算正文
      if (!title) { title = clipText(t); return; }
      if (lines.length < 3) lines.push(clipText(t, 46));
    });
    if (!title) return null;
    return { title: title, lines: lines };
  }

  /** 某个版本的提交记录（没有 notes 时兜底）。 */
  function changelogOf(id, ver) {
    var u = CONFIG.apiGh + '/commits?path=plugins/' + id + '/' + ver + '.js&per_page=8';
    return netJSON(u).then(function (j) {
      if (!Array.isArray(j)) return [];
      var out = [];
      j.forEach(function (c) {
        var cm = c.commit || {};
        var au = cm.author || {};
        var got = parseLog(cm.message);
        if (!got) return;
        out.push({
          title: got.title,
          lines: got.lines,
          date: String(au.date || '').slice(0, 10),
          by: String((c.author && c.author.login) || au.name || '')
        });
      });
      return out;
    });
  }

  /* ------------------------------ 安装计数 ------------------------------ */
  function deviceId() {
    var d = store.get(CONFIG.kDev, '');
    if (d) return d;
    try {
      var a = new Uint8Array(16), s = '';
      W.crypto.getRandomValues(a);
      for (var i = 0; i < 16; i++) s += ('0' + a[i].toString(16)).slice(-2);
      d = s;
    } catch (e) {
      d = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
    store.set(CONFIG.kDev, d);
    return d;
  }

  /** 本机只记第一次：删了重装、换版本重装都不重复计。纯本地，不联网。 */
  function recordInstall(id, ver) {
    try {
      var mine = store.get(CONFIG.kMine, {});
      if (!mine || typeof mine !== 'object' || Array.isArray(mine)) mine = {};
      if (mine[id]) return;
      mine[id] = { v: String(ver || ''), at: Math.floor(Date.now() / 1000), did: deviceId() };
      store.set(CONFIG.kMine, mine);
    } catch (e) {}
  }

  /* ------------------------------ 前置依赖 ------------------------------ */
  // 声明方式二选一：清单条目 p.need（数组或逗号分隔），或仓库里的 plugins/deps.json。
  var DEPS = null;

  function needOf(p) {
    var v = p && (p.need || p.requires || p.req);
    if (!v && p && DEPS) v = DEPS[p.id];
    if (typeof v === 'string') v = v.split(/[,\s]+/);
    if (!Array.isArray(v)) return [];
    return v.map(function (x) { return String(x).trim(); }).filter(Boolean);
  }

  function loadDeps(base) {
    if (DEPS) return Promise.resolve(DEPS);
    return netJSON((base || CONFIG.gh) + 'plugins/deps.json').then(function (j) {
      DEPS = (j && typeof j === 'object' && !Array.isArray(j)) ? j : {};
      return DEPS;
    });
  }

  /** 被别的插件依赖的（或自己标了 @tag 前置 的）都算前置，列表里红色显示。 */
  function prereqSet() {
    var set = {};
    ((LIST_STATE.data && LIST_STATE.data.plugins) || []).forEach(function (p) {
      if (String(p.tag || '') === '前置') set[p.id] = 1;
      needOf(p).forEach(function (id) { set[id] = 1; });
    });
    return set;
  }

  /** 递归查缺：装 A 需要 B，B 又需要 C，一并列出来。 */
  function missingNeeds(p) {
    var has = installed(), dm = disabledMap(), out = [], seen = {};
    var list = (LIST_STATE.data && LIST_STATE.data.plugins) || [];
    function pick(id) {
      return list.filter(function (x) { return x.id === id; })[0] ||
        { id: id, name: (dm[id] && dm[id].rec && dm[id].rec.name) || id, desc: '' };
    }
    function walk(item, depth) {
      if (!item || depth > 3) return;
      needOf(item).forEach(function (id) {
        if (!id || id === p.id || seen[id]) return;
        seen[id] = 1;
        if (has[id] && !dm[id]) return;
        var rec = pick(id);
        out.push({ id: id, name: rec.name || id, desc: rec.desc || '', off: !!dm[id] });
        walk(rec, depth + 1);
      });
    }
    walk(p, 0);
    return out;
  }

  function gotoDownload(id, retried) {
    var list = (LIST_STATE.data && LIST_STATE.data.plugins) || [];
    if (list.some(function (x) { return x.id === id; })) { openDetail(id); return; }
    if (retried) { H.toast('市场里没有「' + id + '」这个前置插件', 2600); return; }
    refreshList().then(function () { gotoDownload(id, true); });
  }

  function showNeedModal(missing, target) {
    stageCss();
    var mask = D.createElement('div');
    mask.className = 'pmx-modal';
    mask.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:10000;' +
      'display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45)';
    var rows = missing.map(function (m) {
      return '<div class="pmx-need"><div><b>' + esc(m.name || m.id) + '</b><span>' +
        esc(m.off ? '已装但停用了，去启用' : (m.desc || '前置插件')) + '</span></div>' +
        '<button class="pmx-btn" data-act="goneed" data-id="' + esc(m.id) + '">去下载</button></div>';
    }).join('');
    mask.innerHTML = '<div class="pmx-dlg">' +
      '<div class="pmx-dlg-t">缺少前置插件</div>' +
      '<p class="pmx-dlg-s">「' + esc(target.name || target.id) +
      '」要先装好下面这些才能正常用。</p>' + rows +
      '<button class="pmx-btn d pmx-dlg-x" data-act="closemodal">知道了</button></div>';
    function close() { if (mask.parentNode) mask.parentNode.removeChild(mask); }
    mask.addEventListener('click', function (ev) {
      var t = ev.target;
      var b = t && t.closest ? t.closest('[data-act]') : null;
      if (b && b.dataset.act === 'goneed') { close(); gotoDownload(b.dataset.id); return; }
      if (b && b.dataset.act === 'closemodal') { close(); return; }
      if (t === mask) close();
    });
    D.body.appendChild(mask);
  }

  /* ------------------------------ 安装 ------------------------------ */
  function mountAfterInstall(id, p) {
    // 和宿主 pluginInstall 后半段一致：撤旧登记、重挂卡片、自动摆到生活页。
    try {
      var wid = 'plg:' + id;
      if (PLG_W[wid]) {
        delete PLG_W[wid];
        var host0 = D.getElementById('lifeWidgets');
        var el = host0 && host0.querySelector('[data-life="' + wid + '"]');
        if (el && el.parentNode) el.parentNode.removeChild(el);
        var i = LIFE_WIDGETS.findIndex(function (w) { return w.id === wid; });
        if (i >= 0) LIFE_WIDGETS.splice(i, 1);
      }
      pluginMountCards();
      var dNew = PLG_W[wid];
      var hasCard = !!(dNew && (dNew.custom || dNew.page || dNew.stats || dNew.state || dNew.action));
      var on = lifeOn();
      if (hasCard && on.indexOf(wid) < 0) {
        on.push(wid);
        CFG.lifeWidgets = on;
        store.set('zt.settings', CFG);
      }
      renderLifeWidgets();
      if (typeof pluginPaintEntry === 'function') pluginPaintEntry();
    } catch (e) { /* 挂不上不影响已经落盘 */ }
  }

  /** 装一个版本。p: {id,name,tag,ver,code,file,size,sha256}；base 用来拼相对路径。 */
  function installOne(p, base, silent) {
    var raw = String(p.file || '');
    var url = String(p.url || '') || (/^https?:\/\//i.test(raw)
      ? raw : (base || CONFIG.gh) + raw.replace(/^\/+/, ''));
    return net(url).then(function (text) {
      if (text == null) throw new Error('下载失败，换一个源试试');
      if (p.size && text.length !== Number(p.size)) {
        // 清单写的大小和实际文件对不上，直接拦下来，别装个半截的。
        throw new Error('文件大小对不上（清单与文件不一致）');
      }
      // sha256 在没 crypto.subtle 的环境（如 file:// 的 WebView）返回 null，不能直接 .then
      return Promise.resolve(sha256(text)).then(function (got) {
        if (p.sha256 && got && got !== String(p.sha256).toLowerCase()) {
          throw new Error('文件校验没通过');
        }
        var def = null;
        try {
          def = pluginParse(text, {
            id: p.id, name: p.name || p.id, tag: p.tag || '插件', ver: p.ver
          });
        } catch (e) { def = null; }
        if (!def) throw new Error('这份插件代码打不开，没装');
        // 用全局 store：卸掉 Pro 不该把用户装的其他插件一起还原。
        if (!store.set('zt.plugin.' + p.id, text)) throw new Error('本机存不下，先清缓存');
        var has = installed();
        has[p.id] = {
          ver: String(p.ver || ''), code: Number(p.code) || 0,
          size: text.length, name: String(p.name || p.id),
          at: Math.floor(Date.now() / 1000)
        };
        store.set('zt.plugins', has);
        recordInstall(p.id, p.ver);
        try { kitEmit('install', p.id); } catch (e) {}
        // 批量更新时最后统一 reload，不逐个重挂；更新 Pro 自己也不重挂（它马上要重载）
        if (!silent && p.id !== CONFIG.selfId) mountAfterInstall(p.id, p);
        return true;
      });
    });
  }

  /* ------------------------------ 启停 ------------------------------ */
  function disabledMap() {
    try {
      var v = store.get(CONFIG.kDisabled, {});
      return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    } catch (e) { return {}; }
  }
  /** 停用 = 装着但不跑。没装的即便残留一条备份也不算停用。 */
  function isDisabled(id) { return !!disabledMap()[id] && !!installed()[id]; }

  /** 撤掉插件在页面上留下的东西：卡片、样式、生活页那张、它接管的页。 */
  function dropRuntime(id) {
    var wid = 'plg:' + id;
    // 外观插件自己往 head 塞的 <style>、加在 <html> 上的主题属性，宿主那份撤不到，
    // 只能请它自己收（美化的 window.JCTBeautify.off 就是干这个的）。
    try {
      var C = W.JCTBeautify;
      if (id === 'jct-beautify' && C && typeof C.off === 'function') C.off();
    } catch (e) {}
    try {
      var hook = W.PLG_CLEANUP && W.PLG_CLEANUP[id];
      if (typeof hook === 'function') hook();
    } catch (e) {}
    try { plgViewDropPid(id); } catch (e) {}
    try { pluginStyleApply(wid, ''); } catch (e) {}
    try {
      var d = PLG_W[wid];
      if (d && d.timer) clearInterval(d.timer);
      delete PLG_W[wid];
    } catch (e) {}
    try {
      var host = D.getElementById('lifeWidgets');
      var el = host && host.querySelector('[data-life="' + wid + '"]');
      if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (e) {}
    try {
      var j = LIFE_WIDGETS.findIndex(function (w) { return w.id === wid; });
      if (j >= 0) LIFE_WIDGETS.splice(j, 1);
    } catch (e) {}
    try {
      var on = lifeOn(), i = on.indexOf(wid);
      if (i >= 0) { on.splice(i, 1); CFG.lifeWidgets = on; store.set('zt.settings', CFG); }
    } catch (e) {}
  }

  /** 停用：账本留着（还是「已装」），代码搬进备份并摘掉运行时的痕迹。
   *  宿主只认得「装/卸」两种状态，代码没了它就不会再挂 —— 这才是真停用。 */
  function stopPlugin(id) {
    var has = installed();
    if (!has[id] || isDisabled(id)) return false;
    var dm = disabledMap();
    dm[id] = { code: store.get('zt.plugin.' + id, ''), at: Math.floor(Date.now() / 1000) };
    store.set(CONFIG.kDisabled, dm);
    store.del('zt.plugin.' + id);
    store.set('zt.plg.off.' + id, true);      // 重启后也不复活（预装的尤其要）
    dropRuntime(id);
    H.toast('已停用「' + (has[id].name || id) + '」');
    try { kitEmit('stop', id); } catch (e) {}
    refreshAfterChange();
    return true;
  }

  /** 关自己 = 休眠：只写自己的开关，**不删代码、不写宿主的 zt.plg.off**。
   *  旧版这两件事都做了，等于把唯一的恢复入口（本页面板）一起删掉 ——
   *  原生市场只有装/卸两态，没有「启用」，于是只能清数据才能回来。 */
  function sleepSelf() {
    store.set(CONFIG.kSelf, 'off');
    var dm = disabledMap();
    if (dm[CONFIG.selfId]) { delete dm[CONFIG.selfId]; store.set(CONFIG.kDisabled, dm); }
    try { kitEmit('stop', CONFIG.selfId); } catch (e) {}
    H.toast('已关闭 Pro，插件市场恢复原生页面', 1800);
    // 页面上的东西（路由、样式、计数覆盖）收干净还是得重来一次
    setTimeout(function () { location.reload(); }, 260);
  }

  /** 休眠态：不接管「我的 → 插件市场」那一行（点了还是原生市场），
   *  只在行尾挂一颗金色「Pro 已关闭」——点它才问要不要启用，点整行不打扰。 */
  function bindSleepEntry() {
    sleepCss();
    var tries = 0;
    function paint() {
      var row = D.getElementById('rowPlugin');
      if (!row) { if (tries++ < 60) setTimeout(paint, 150); return; }
      if ($('.pmx-sleep', row)) return;
      var tag = D.createElement('i');
      tag.className = 'pmx-sleep';
      tag.textContent = 'Pro 已关闭';
      tag.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();          // 别让这一下顺手把原生市场也点开
        askSelfOn();
      });
      // 挂在箭头前、顶掉原来那行「已装 N 个」——两个灰字并排会挤
      var end = $('.rowend', row) || row;
      var cnt = D.getElementById('mePlugin');
      if (cnt) { cnt.style.display = 'none'; }
      var ico = $('.rowico', end);
      if (ico && ico.parentNode === end) end.insertBefore(tag, ico);
      else end.appendChild(tag);
    }
    paint();
    // 「我的」页重绘（换账号、切主题）会把这颗标签冲掉，补挂一次
    setInterval(function () { paint(); }, 1500);
  }

  function sleepCss() {
    if (D.getElementById('pmx-sleep-css')) return;
    var st = D.createElement('style');
    st.id = 'pmx-sleep-css';
    st.textContent = '.pmx-sleep{display:inline-block;margin-left:8px;padding:2px 9px;' +
      'border-radius:999px;background:#fff4e0;color:#8a5a00;border:1px solid #f0dcb4;' +
      'font-size:11px;font-weight:600;font-style:normal;line-height:1.7;vertical-align:1px}';
    (D.head || D.documentElement).appendChild(st);
  }

  /** 「要不要重新启用」：只有点那颗金色标签才会走到这里。 */
  function askSelfOn() {
    askBox('启用插件中心 Pro', '当前插件中心 Pro 已关闭，是否重新启用？', '启用', function () {
      store.del(CONFIG.kSelf);
      H.toast('已启用插件中心 Pro', 1600);
      setTimeout(function () { location.reload(); }, 260);
    });
  }

  /** 关闭前的二次确认：一次点错就自锁，代价太大。 */
  function askSelfOff() {
    confirmBox('关闭插件中心 Pro？', '关闭后会恢复原生市场，可在「我的」页面重新启用。',
      '关闭', sleepSelf);
  }

  /** 旧版的「关闭 Pro」把自己写进停用表、又写了宿主的 zt.plg.off，
   *  两个键没有任何代码会清 —— 重装也起不来。能跑起来就说明不该在这个表里，
   *  顺手把这两处残留清掉（只在确有残留时提示一次）。 */
  function healSelfLock() {
    var dm = disabledMap();
    var stale = !!dm[CONFIG.selfId];
    var off = false;
    try { off = !!store.get('zt.plg.off.' + CONFIG.selfId, false); } catch (e) {}
    if (!stale && !off) return;
    if (stale) { delete dm[CONFIG.selfId]; store.set(CONFIG.kDisabled, dm); }
    if (off) { try { store.del('zt.plg.off.' + CONFIG.selfId); } catch (e) {} }
    H.toast('已修复 Pro 无法重新启用的问题', 2600);
  }

  function startPlugin(id) {
    var dm = disabledMap();
    var item = dm[id];
    var has = installed();
    if (!item || !has[id]) return false;     // 账本里没有就不是停用，别凭空装上
    if (item.code) store.set('zt.plugin.' + id, item.code);
    store.del('zt.plg.off.' + id);
    delete dm[id];
    store.set(CONFIG.kDisabled, dm);
    try { mountAfterInstall(id, {}); } catch (e) {}
    H.toast('已启用「' + (has[id].name || id) + '」');
    try { kitEmit('start', id); } catch (e) {}
    refreshAfterChange();
    return true;
  }

  /* ------------------------------ 删除 ------------------------------ */
  /** 删除插件。宿主 pluginRemove 会 reload（跳回课表），这里照它的清理步骤自己做一遍，
   *  但留在当前页。停用的也能删：账本里本来就没有，清掉备份即可。 */
  function removePlugin(id) {
    var has = installed();
    var dm = disabledMap();
    // 本机安装计数一起清掉：删了再装按「首次」算
    try {
      var mine = store.get(CONFIG.kMine, {});
      if (mine && mine[id]) { delete mine[id]; store.set(CONFIG.kMine, mine); }
    } catch (e) {}
    var nh = {};
    Object.keys(has).forEach(function (k) { if (k !== id) nh[k] = has[k]; });
    store.set('zt.plugins', nh);
    store.del('zt.plugin.' + id);
    store.set('zt.plg.off.' + id, true);      // 预装的别在重启后复活
    if (dm[id]) { delete dm[id]; store.set(CONFIG.kDisabled, dm); }
    try { plgViewDropPid(id); } catch (e) {}
    try { pluginStyleApply('plg:' + id, ''); } catch (e) {}
    try {
      var on = lifeOn();
      var i = on.indexOf('plg:' + id);
      if (i >= 0) { on.splice(i, 1); CFG.lifeWidgets = on; store.set('zt.settings', CFG); }
    } catch (e) {}
    try { pluginMountCards(); renderLifeWidgets(); } catch (e) {}
    try { plgUndoKeys(id); } catch (e) {}   // 还账放最后：上面 store.set(settings) 会覆盖内存配置
    refreshAfterChange();
  }

  /** 启停 / 删除之后就地收尾：撤卡片、重绘列表与详情、修入口计数。
   *  不 reload —— reload 会跳回课表页，用户要的是「当前页不动，状态变掉」。 */
  function refreshAfterChange() {
    try { pluginMountCards(); } catch (e) {}
    try { renderLifeWidgets(); } catch (e) {}
    try { if (typeof pluginPaintEntry === 'function') pluginPaintEntry(); } catch (e) {}
    if (LIST_STATE.data) paintList(LIST_STATE.data);
    paintDetail();
    fixCounter();
  }

  /* ------------------------------ 修正原生计数 ------------------------------ */
  // pluginNewer(p, undefined) 恒为 true，原版把「没装」也算成可更新。
  function fixCounter() {
    try {
      if (typeof W.pluginEntryText === 'function') {
        W.pluginEntryText = function () {
          // Pro 自己是预装进 zt.plugins 的，不能算进「你已经装了 N 个」
          var raw = installed(), has = {};
          Object.keys(raw).forEach(function (k) {
            if (k !== CONFIG.selfId) has[k] = raw[k];
          });
          var up = 0, down = 0, dm = disabledMap();
          try {
            var idx = (typeof PLG !== 'undefined' && PLG.index) || null;
            var list = (idx && idx.plugins) || [];
            list.forEach(function (p) {
              if (p.id === CONFIG.selfId) return;      // 清单里自己那条也不参与计数
              if (!has[p.id]) { down++; return; }
              if (!dm[p.id] && typeof pluginNewer === 'function' && pluginNewer(p, has[p.id])) up++;
            });
          } catch (e) {}
          if (up) return up + ' 个可更新';
          if (down) return down + ' 个可下载';
          var n = Object.keys(has).length;
          return n ? ('已装 ' + n + ' 个') : '还没装插件';
        };
      }
      if (typeof W.pluginPaintEntry === 'function') W.pluginPaintEntry();
    } catch (e) {}
  }

  /* ------------------------------ JCTKit ------------------------------ */
  // 宿主按 id 字典序加载，Pro 不一定先跑，所以用全局队列交接；Pro 没装时靠超时降级。
  var REG_KEY = 'zt.jctmkt.registry';
  var KIT_LISTENERS = [];

  function registry() {
    try {
      var v = store.get(REG_KEY, {});
      return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    } catch (e) { return {}; }
  }

  function kitLog(msg) {
    try { if (typeof appLog === 'function') appLog('[JCTKit] ' + String(msg).slice(0, 160)); }
    catch (e) {}
  }

  function makeKit() {
    var K = {
      version: CONFIG.version,
      api: 2,
      host: H,
      win: W,
      doc: D,
      /** Pro 已就绪时立即执行；后到的插件经队列也会立刻执行。 */
      ready: function (cb) {
        if (typeof cb !== 'function') return;
        try { cb(K); } catch (e) { kitLog('ready 回调出错：' + ((e && e.message) || e)); }
      },
      require: function (min) { return vcmp(CONFIG.version, min) >= 0; },
      net: {
        text: function (u) { return net(u); },
        json: function (u) { return netJSON(u); }
      },
      source: {
        get: curSource,
        set: function (v) { setSource(v); },
        base: function () { return srcBases()[0]; },
        list: srcBases
      },
      /** 命名空间存储：各插件互不撞键，卸载 Pro 时不连带清掉业务数据。 */
      store: {
        ns: function (id) {
          var pre = 'zt.kit.' + String(id || 'anon') + '.';
          return {
            get: function (k, d) { return store.get(pre + k, d === undefined ? null : d); },
            set: function (k, v) { return store.set(pre + k, v); },
            del: function (k) { return store.del(pre + k); },
            keys: function () {
              try {
                return (H.store.keys ? H.store.keys() : []).filter(function (x) {
                  return x.indexOf(pre) === 0;
                }).map(function (x) { return x.slice(pre.length); });
              } catch (e) { return []; }
            }
          };
        }
      },
      ui: {
        esc: esc,
        toast: function (m, ms) { H.toast(String(m || ''), ms || 2000); },
        css: CSS,
        /** 注册整页，自动带上 Pro 的组件样式。 */
        page: function (name, o) {
          var d = o || {};
          d.name = name;
          d.css = CSS + '\n' + String(d.css || '');
          return H.route.add(d);
        }
      },
      plugins: {
        all: function () { return installed(); },
        disabled: function () { return disabledMap(); },
        isDisabled: isDisabled,
        on: function (cb) { if (typeof cb === 'function') KIT_LISTENERS.push(cb); },
        /** 后续插件自查缺哪些前置，返回缺的 id 数组。 */
        missing: function (need) {
          var has = installed(), dm = disabledMap(), out = [];
          (Array.isArray(need) ? need : [need]).forEach(function (x) {
            var k = String(x || '').trim();
            if (k && (!has[k] || dm[k])) out.push(k);
          });
          return out;
        },
        prereq: function (id) { return !!prereqSet()[id]; },
        /** 后续插件登记自己，Pro 列表页就能统一显示「生态插件」。 */
        register: function (meta) {
          var d = meta || {};
          var id = String(d.id || '').trim();
          if (!id) return false;
          var r = registry();
          r[id] = {
            name: String(d.name || id).slice(0, 20),
            ver: String(d.ver || '1.0.0').slice(0, 20),
            need: String(d.need || '').slice(0, 20),
            pre: !!d.prereq,
            at: String(d.at || new Date().toISOString().slice(0, 10)).slice(0, 20)
          };
          store.set(REG_KEY, r);
          return true;
        },
        registered: registry
      },
      log: kitLog
    };
    return K;
  }

  function installKit() {
    var K = makeKit();
    W.JCTKit = K;
    var q = W.__JCTKIT_READY__;
    W.__JCTKIT_READY__ = {
      push: function (cb) { K.ready(cb); }   // 后到的插件当场执行
    };
    if (Array.isArray(q)) {
      q.forEach(function (cb) { K.ready(cb); });  // 先到的排队等 Pro
    }
    kitLog('JCTKit ' + CONFIG.version + ' 就绪');
    return K;
  }

  /** 通知订阅者（启停 / 安装后调用）。 */
  function kitEmit(evt, id) {
    KIT_LISTENERS.forEach(function (cb) {
      try { cb(evt, id); } catch (e) { kitLog('监听回调出错：' + ((e && e.message) || e)); }
    });
  }

  /* ------------------------------ 页面样式 ------------------------------ */
  var CSS = [
    /* 页头：原生 34px 大标题放在这一页太占地方，缩到接近列表卡片的层级，返回箭头也往左收一点 */
    '.pagehead{padding-left:10px;padding-bottom:6px}',
    '.pagehead h1{font-size:20px;letter-spacing:0}',
    '.pagehead .back{margin-right:0}',
    '.pmx{padding:8px 0 20px}',
    '.pmx-bar{display:flex;align-items:center;gap:8px;margin:2px 0 12px;flex-wrap:wrap}',
    '.pmx-bar b{font-size:17px;color:var(--text)}',
    '.pmx-sp{flex:1}',
    '.pmx-chip{display:inline-block;padding:5px 10px;border-radius:999px;border:1px solid var(--line);',
    ' background:var(--card);font-size:12px;color:var(--sub)}',
    '.pmx-chip.on{background:var(--accent-soft);color:var(--accent);border-color:var(--accent)}',
    '.pmx-sum{display:flex;gap:8px;margin:0 0 14px}',
    '.pmx-sum div{flex:1;padding:11px;border-radius:14px;background:var(--card);text-align:center}',
    '.pmx-sum b{display:block;font-size:20px;color:var(--accent);line-height:1.2}',
    '.pmx-sum span{font-size:11px;color:var(--sub)}',
    '.pmx-item{display:block;width:100%;text-align:left;margin:0 0 10px;padding:14px;',
    ' border:0;border-radius:16px;background:var(--card);box-shadow:var(--shadow-card);',
    ' color:var(--text);font-size:15px}',
    '.pmx-item:active{opacity:.7}',
    '.pmx-hd{display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap}',
    '.pmx-hd b{font-size:16px}',
    '.pmx-tag{font-size:11px;color:var(--accent);background:var(--accent-soft);',
    ' padding:2px 7px;border-radius:999px}',
    '.pmx-mark{font-size:11px;color:var(--sub);border:1px solid var(--line);',
    ' padding:2px 7px;border-radius:999px}',
    '.pmx-mark.up{color:#c62828;border-color:#c62828}',
    '.pmx-mark.off{color:#888}',
    '.pmx-role{margin-left:4px;padding:1px 5px;border-radius:999px;background:var(--accent);',
    ' color:#fff;font-size:9px;line-height:1.4;vertical-align:1px}',
    '.pmx-desc{font-size:12px;color:var(--sub);line-height:1.5;margin:2px 0 8px}',
    /* 列表缩略图：只有一张时铺，限高小图、按原比例完整显示（不裁不拉伸） */
    '.pmx-thumbs{display:flex;margin:0 0 10px;min-height:96px}',
    // 高度先占住：图片后到 / 加载失败都不该让列表整块跳一下
    '.pmx-thumb{width:72%;height:96px;border-radius:10px;overflow:hidden;',
    ' background:var(--accent-soft)}',
    '.pmx-thumb img{display:block;width:100%;height:100%;object-fit:contain;pointer-events:none}',
    '.pmx-ft{display:flex;align-items:center;gap:10px;font-size:11px;color:var(--sub)}',
    '.pmx-acts{display:flex;gap:6px;margin-left:auto}',
    '.pmx-btn{display:inline-flex;align-items:center;justify-content:center;padding:5px 10px;',
    ' min-height:28px;border:1px solid transparent;border-radius:9px;box-sizing:border-box;',
    ' background:var(--accent-soft);color:var(--accent);font-size:12px;line-height:1.45;font-weight:500}',
    '.pmx-btn.d{background:transparent;color:var(--sub);border-color:var(--line)}',
    '.pmx-btn.danger{background:transparent;color:#c62828;border-color:rgba(198,40,40,.35)}',
    '.pmx-dacts{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 2px}',
    '.pmx-wait,.pmx-err{padding:26px 10px;text-align:center;color:var(--sub);font-size:13px}',
    /* 断网：只留「源 / 刷新」，正文区整块居中报错（高度由 fitFail() 实测，vh 在 WebView 里不等于可用区） */
    '.pmx-fail{display:flex;flex-direction:column;align-items:center;justify-content:center;',
    ' min-height:260px;padding:0 24px;text-align:center}',
    '.pmx-fail-ico{width:48px;height:48px;border-radius:50%;background:var(--accent-soft);',
    ' display:flex;align-items:center;justify-content:center;color:var(--accent)}',
    '.pmx-fail b{font-size:15px;color:var(--text);margin:12px 0 6px}',
    '.pmx-fail p{margin:0;font-size:12px;color:var(--sub);line-height:1.7}',
    /* 加载态：同一块居中区，只有一句话，用呼吸感代替转圈图标 */
    '.pmx-load b{margin:0;font-weight:400;color:var(--sub);',
    ' animation:pmx-breathe 1.4s ease-in-out infinite}',
    '@keyframes pmx-breathe{0%,100%{opacity:.5}50%{opacity:1}}',
    '.pmx-sec{margin:18px 0 8px;font-size:13px;color:var(--sub);font-weight:600}',
    '.pmx-kv{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0}',
    '.pmx-kv div{padding:10px;border-radius:12px;background:var(--card)}',
    '.pmx-kv span{display:block;font-size:11px;color:var(--sub)}',
    '.pmx-kv b{font-size:13px;color:var(--text);word-break:break-all}',
    '.pmx-log{padding:10px 12px;border-left:2px solid var(--accent);margin:0 0 8px;',
    ' background:var(--card);border-radius:0 10px 10px 0}',
    '.pmx-log b{display:block;font-size:12px;color:var(--text);line-height:1.5}',
    '.pmx-log-l{display:block;margin:4px 0 0}',
    '.pmx-log-l span{display:block;position:relative;padding-left:9px;font-size:12px;',
    ' color:var(--sub);line-height:1.65}',
    '.pmx-log-l span:before{content:"·";position:absolute;left:0}',
    '.pmx-log-m{display:block;margin-top:4px;font-size:11px;color:var(--sub)}',
    '.pmx-dl{color:var(--sub)}',
    '.pmx-upd{margin:0 0 8px}',
    '.pmx-tag.pre{color:#c62828;background:rgba(198,40,40,.12)}',
    /* 详情截图：一屏一张、居中、两侧留空；高度只封顶不写死，竖长图也能看清 */
    '.pmx-shotwrap{position:relative;margin:10px 0 2px}',
    '.pmx-shotbox{position:relative;min-height:120px}',
    '.pmx-shots{display:flex;overflow-x:auto;overflow-y:hidden;margin:0;padding:0;',
    ' touch-action:pan-y;scrollbar-width:none}',
    '.pmx-shots::-webkit-scrollbar{width:0;height:0;display:none}',
    '.pmx-shot{position:relative;flex:0 0 100%;width:100%;min-height:120px;',
    ' display:flex;align-items:center;justify-content:center}',
    '.pmx-shot[data-err]:after{content:"图片加载失败";position:absolute;left:0;right:0;',
    ' top:50%;transform:translateY(-50%);text-align:center;font-size:12px;color:var(--sub)}',
    /* 宽度给死、高度按比例：老 WebView 里 flex 子项的 img 只写 max-width 会塌成 0 高，
       表现就是「截图看不见，只剩一个 1/4 的黑条」。max-height 也避开 min()。 */
    '.pmx-shot img{width:100%;max-width:100%;height:auto;max-height:400px;',
    ' object-fit:contain;border-radius:12px;display:block;',
    ' user-select:none;-webkit-user-select:none;-webkit-user-drag:none}',
    '.pmx-shots-idx{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);',
    ' padding:2px 9px;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;',
    ' font-size:11px;line-height:1.5;font-variant-numeric:tabular-nums;letter-spacing:.04em;',
    ' pointer-events:none}',
    /* 搜索 / 筛选 / 排序 */
    '.pmx-ctrl{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px;align-items:center}',
    '.pmx-search{flex:1 1 100%;min-width:0;padding:9px 12px;border:1px solid var(--line);',
    ' border-radius:10px;background:var(--card);color:var(--text);font-size:14px}',
    '.pmx-filter{padding:5px 11px;border:1px solid var(--line);border-radius:999px;',
    ' background:transparent;color:var(--sub);font-size:12px}',
    '.pmx-filter.on{background:var(--accent-soft);color:var(--accent);border-color:var(--accent)}',
    '.pmx-row{display:flex;align-items:center;gap:8px;margin:0 0 10px}',
    '.pmx-row .pmx-upd{margin:0}',
    '.pmx-sort{margin-left:auto;display:inline-flex;align-items:center;gap:4px;padding:6px 10px;',
    ' border-radius:999px;border:1px solid var(--line);background:var(--card);',
    ' font-size:12px;color:var(--sub)}',
    '.pmx-caret{width:0;height:0;border-left:3px solid transparent;border-right:3px solid transparent;',
    ' border-top:4px solid currentColor;opacity:.65}'
  ].join('\n');

  /** 挂在 body 上的浮层单独一份样式。
   *
   *  🔴 宿主的 route.add() 会把插件交的 CSS 前缀成 [data-plgpage="plg:<id>:<page>"]，
   *     只对这一页里的元素生效。选择面板 / 前置弹窗 / 看大图都是 document.body 的子节点，
   *     落在作用域外面 —— 样式一条都不命中，面板等于一团没有定位的裸 button，
   *     表现就是「点源没反应、切不了」。所以这几条必须另注入到 head，不加作用域。
   *     绕开 inset 简写：老 WebView 不认，浮层会变成 0×0。 */
  var STAGE_CSS = [
    /* 看大图：纯黑全屏、无任何控件，点一下退出，左右滑动翻页 */
    '.pmx-lb{position:fixed;top:0;left:0;right:0;bottom:0;z-index:9999;background:#000;',
    ' overflow:hidden;-webkit-tap-highlight-color:transparent}',
    '.pmx-lb-track{display:flex;width:100%;height:100%;overflow-x:auto;overflow-y:hidden;',
    ' touch-action:none;scrollbar-width:none}',
    '.pmx-lb-track::-webkit-scrollbar{width:0;height:0;display:none}',
    '.pmx-lb-slide{position:relative;flex:0 0 100%;width:100%;height:100%;',
    ' display:flex;align-items:center;justify-content:center}',
    '.pmx-lb-slide[data-err]:after{content:"图片加载失败";position:absolute;left:0;right:0;',
    ' top:50%;transform:translateY(-50%);text-align:center;font-size:13px;color:#aaa}',
    '.pmx-lb-slide img{width:100%;height:100%;max-width:100%;max-height:100%;',
    ' object-fit:contain;display:block;pointer-events:none;user-select:none;',
    ' -webkit-user-select:none;-webkit-touch-callout:none;-webkit-user-drag:none;',
    ' transform-origin:50% 50%;will-change:transform}',
    /* 缺少前置的居中提示 */
    '.pmx-modal{position:fixed;top:0;left:0;right:0;bottom:0;z-index:10000;display:flex;',
    ' align-items:center;justify-content:center;background:rgba(0,0,0,.45);padding:24px}',
    '.pmx-dlg{width:100%;max-width:320px;background:var(--card);border-radius:18px;padding:18px;',
    ' box-shadow:0 12px 40px rgba(0,0,0,.28)}',
    '.pmx-dlg-t{font-size:16px;font-weight:600;color:var(--text);margin-bottom:6px}',
    '.pmx-dlg-s{font-size:12px;color:var(--sub);line-height:1.6;margin:0 0 12px}',
    '.pmx-need{display:flex;align-items:center;gap:10px;padding:10px 12px;margin:0 0 8px;',
    ' border-radius:12px;background:var(--accent-soft)}',
    '.pmx-need div{flex:1;min-width:0}',
    '.pmx-need b{display:block;font-size:13px;color:var(--text)}',
    '.pmx-need span{font-size:11px;color:var(--sub)}',
    '.pmx-dlg-x{width:100%;margin-top:4px;padding:9px}',
    /* 弹窗里的按钮借的是页内 .pmx-btn，页内那份带作用域，这里补一份给弹窗用 */
    '.pmx-modal .pmx-btn{padding:5px 10px;border:0;border-radius:9px;background:var(--accent-soft);',
    ' color:var(--accent);font-size:12px}',
    '.pmx-modal .pmx-btn.d{background:transparent;color:var(--sub);border:1px solid var(--line)}',
    '.pmx-modal .pmx-btn.danger{background:#fdecea;color:#c62828}',
    '.pmx-dlg-b{display:flex;gap:8px;margin-top:12px}',
    '.pmx-dlg-b .pmx-btn{flex:1;padding:9px}',
    /* 底部选择面板：替掉系统 select 那个居中大白框，样式跟 Pro 的卡片保持一致 */
    '.pmx-sheet-mask{position:fixed;top:0;left:0;right:0;bottom:0;z-index:10001;display:flex;',
    ' align-items:flex-end;background:rgba(0,0,0,.38);opacity:0;transition:opacity .2s}',
    '.pmx-sheet-mask.in{opacity:1}',
    '.pmx-sheet{width:100%;background:var(--card);border-radius:20px 20px 0 0;',
    ' padding:2px 12px calc(12px + env(safe-area-inset-bottom,0px));',
    ' transform:translateY(100%);transition:transform .26s cubic-bezier(.22,.8,.3,1);',
    ' box-shadow:0 -10px 30px rgba(0,0,0,.18)}',
    '.pmx-sheet-mask.in .pmx-sheet{transform:translateY(0)}',
    '.pmx-sheet-t{font-size:12px;color:var(--sub);text-align:center;padding:12px 0 6px}',
    '.pmx-sheet-i{display:flex;align-items:center;width:100%;padding:13px 10px;border:0;',
    ' background:transparent;color:var(--text);font-size:15px;text-align:left;border-radius:12px}',
    '.pmx-sheet-i:active{background:rgba(128,138,153,.07)}',
    /* 选中用灰底，不用圆勾：一眼看出是哪一项，也不会跟主题色抢注意力 */
    '.pmx-sheet-i.on{background:rgba(128,138,153,.16);font-weight:600}',
    '.pmx-sheet-x{width:100%;margin:8px 0 0;padding:13px;border:0;border-radius:12px;',
    ' background:var(--accent-soft);color:var(--accent);font-size:15px;font-weight:500}'
  ].join('\n');

  function stageCss() {
    if (D.getElementById('pmx-stage-css')) return;
    var st = D.createElement('style');
    st.id = 'pmx-stage-css';
    st.setAttribute('data-plg', CONFIG.selfId);
    st.textContent = STAGE_CSS;
    (D.head || D.documentElement).appendChild(st);
  }

  /* ------------------------------ 底部选择面板 ------------------------------ */
  /** 确认框：删除这种不可回退的操作必须问一句。样式在 STAGE_CSS。 */
  function confirmBox(title, text, okText, onOk) {
    stageCss();
    var mask = D.createElement('div');
    mask.className = 'pmx-modal';
    mask.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:10002;' +
      'display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);padding:24px';
    mask.innerHTML = '<div class="pmx-dlg">' +
      '<div class="pmx-dlg-t">' + esc(title) + '</div>' +
      (text ? '<p class="pmx-dlg-s">' + esc(text) + '</p>' : '') +
      '<div class="pmx-dlg-b">' +
        '<button class="pmx-btn d" data-act="cfno">取消</button>' +
        '<button class="pmx-btn danger" data-act="cfyes">' + esc(okText) + '</button>' +
      '</div></div>';
    function close() { if (mask.parentNode) mask.parentNode.removeChild(mask); }
    mask.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (!b) { if (ev.target === mask) close(); return; }
      var a = b.getAttribute('data-act');
      if (a === 'cfno') { close(); return; }
      if (a === 'cfyes') { close(); onOk(); }
    });
    D.body.appendChild(mask);
  }

  /** 和 confirmBox 一样，但确认键是正常主色 —— 启用 / 关闭不是危险操作。 */
  function askBox(title, text, okText, onOk) {
    stageCss();
    var mask = D.createElement('div');
    mask.className = 'pmx-modal';
    mask.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:10002;' +
      'display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);padding:24px';
    mask.innerHTML = '<div class="pmx-dlg">' +
      '<div class="pmx-dlg-t">' + esc(title) + '</div>' +
      (text ? '<p class="pmx-dlg-s">' + esc(text) + '</p>' : '') +
      '<div class="pmx-dlg-b">' +
        '<button class="pmx-btn d" data-act="abno">取消</button>' +
        '<button class="pmx-btn" data-act="abyes">' + esc(okText) + '</button>' +
      '</div></div>';
    function close() { if (mask.parentNode) mask.parentNode.removeChild(mask); }
    mask.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (!b) { if (ev.target === mask) close(); return; }
      var a = b.getAttribute('data-act');
      if (a === 'abno') { close(); return; }
      if (a === 'abyes') { close(); onOk(); }
    });
    D.body.appendChild(mask);
  }

  var SHEET = null;
  function closeSheet() {
    var m = SHEET;
    SHEET = null;
    if (!m) return;
    m.classList.remove('in');
    setTimeout(function () { if (m.parentNode) m.parentNode.removeChild(m); }, 240);
  }
  function openSheet(title, items, cur, onPick) {
    closeSheet();
    stageCss();
    var m = D.createElement('div');
    m.className = 'pmx-sheet-mask';
    // 定位也用内联写一遍：万一 head 里那份样式没进去（宿主换实现 / 被清掉），
    // 面板至少还是铺满屏、压在最上面的一个可点的层，而不是页面流里一串裸按钮。
    m.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:10001;' +
      'display:flex;align-items:flex-end;background:rgba(0,0,0,.38)';
    m.innerHTML = '<div class="pmx-sheet">' +
      '<div class="pmx-sheet-t">' + esc(title) + '</div>' +
      items.map(function (x) {
        return '<button class="pmx-sheet-i' + (x[0] === cur ? ' on' : '') +
          '" data-v="' + esc(x[0]) + '">' + esc(x[1]) + '</button>';
      }).join('') +
      '<button class="pmx-sheet-x" data-v="">取消</button></div>';
    D.body.appendChild(m);
    SHEET = m;
    // 部分精简 WebView / 测试环境没有 rAF，用 setTimeout 兜底，别让动画把面板搞成死的
    var raf = W.requestAnimationFrame || function (f) { setTimeout(f, 16); };
    raf(function () { m.classList.add('in'); });
    m.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-v]') : null;
      if (!b) { if (ev.target === m) closeSheet(); return; }   // 点遮罩关掉
      var v = b.getAttribute('data-v');
      closeSheet();
      if (v) onPick(v);
    });
  }

  /* ------------------------------ 列表页 ------------------------------ */
  var LIST_STATE = { data: null, detail: null, q: '', filter: 'all', sort: 'date', seq: 0, loading: false };

  function listShell(inner) {
    return '<div class="pmx">' +
      // 标题由宿主页头负责，这里只放操作。
      '<div class="pmx-bar"><span class="pmx-sp"></span>' +
        '<button class="pmx-chip" data-act="source">源：' + esc(srcLabel(curSource())) + '</button>' +
        '<button class="pmx-chip" data-act="reload">刷新</button>' +
      '</div>' + inner + '</div>';
  }

  /** 列表上半部分。和 .pmx-list 分开，搜索时只重绘列表，输入框不失焦。 */
  function headHTML(data) {
    var has = installed(), dm = disabledMap();
    var up = 0, down = 0, on = 0;
    ((data && data.plugins) || []).forEach(function (p) {
      if (p.id === CONFIG.selfId) return;      // 自己那条在列表里标「本插件」，不算已装数
      if (!has[p.id]) { down++; return; }
      on++;                                    // 停用的也还算「已装」，只是不跑
      if (!dm[p.id] && typeof pluginNewer === 'function' && pluginNewer(p, has[p.id])) up++;
    });
    var s = '<div class="pmx-sum">' +
      '<div><b>' + up + '</b><span>可更新</span></div>' +
      '<div><b>' + down + '</b><span>可下载</span></div>' +
      '<div><b>' + on + '</b><span>已装/停用</span></div>' +
      '</div>';
    s += '<div class="pmx-row">' +
      '<button class="pmx-btn pmx-upd" data-act="updateall"' + (up ? '' : ' disabled') +
      '>一键更新（' + up + '）</button>' +
      '<button class="pmx-sort" data-act="sortsheet">' + esc(sortLabel()) +
        '<i class="pmx-caret"></i></button></div>';
    var f = LIST_STATE.filter;
    s += '<div class="pmx-ctrl">' +
      '<input class="pmx-search" data-act="search" placeholder="搜名字 / 标签 / 作者 / id" value="' +
        esc(LIST_STATE.q) + '">' +
      [['all', '全部'], ['up', '可更新'], ['new', '未安装'], ['installed', '已装'], ['off', '停用']]
        .map(function (x) {
          return '<button class="pmx-filter' + (f === x[0] ? ' on' : '') +
            '" data-act="filter" data-v="' + x[0] + '">' + x[1] + '</button>';
        }).join('') + '</div>';
    return s;
  }

  /** 排序项；没有安装数数据源时不列「最多安装」，免得排出一列全 0 的假榜单。 */
  function sortOptions() {
    var hasCount = ((LIST_STATE.data && LIST_STATE.data.plugins) || []).some(function (p) {
      return typeof p.installs === 'number';
    });
    var a = [['date', '更新时间']];
    if (hasCount) a.push(['installs', '最多安装']);
    a.push(['name', '名称'], ['size', '体积']);
    return a;
  }
  function sortLabel() {
    var out = '排序';
    sortOptions().forEach(function (x) { if (x[0] === LIST_STATE.sort) out = x[1]; });
    return out;
  }

  /** 按搜索 / 筛选 / 排序过一遍清单。 */
  function filteredPlugins(data) {
    // 自己那条不算「已装」：它一直在账本里（预装），算进来会让筛选数量对不上
    var raw = installed(), has = {}, dm = disabledMap();
    Object.keys(raw).forEach(function (k) { if (k !== CONFIG.selfId) has[k] = raw[k]; });
    var list = ((data && data.plugins) || []).slice();
    var q = String(LIST_STATE.q || '').trim().toLowerCase();
    if (q) {
      list = list.filter(function (p) {
        return [p.name, p.tag, p.desc, p.by, p.id].join(' ').toLowerCase().indexOf(q) >= 0;
      });
    }
    var f = LIST_STATE.filter;
    if (f === 'up') {
      list = list.filter(function (p) {
        return has[p.id] && !dm[p.id] &&
          typeof pluginNewer === 'function' && pluginNewer(p, has[p.id]);
      });
    } else if (f === 'new') {
      list = list.filter(function (p) { return !has[p.id]; });
    } else if (f === 'installed') {
      list = list.filter(function (p) { return !!has[p.id]; });
    } else if (f === 'off') {
      list = list.filter(function (p) { return !!has[p.id] && !!dm[p.id]; });
    }
    if (LIST_STATE.sort === 'name') {
      list.sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
    } else if (LIST_STATE.sort === 'installs') {
      list.sort(function (a, b) {
        return (Number(b.installs) || 0) - (Number(a.installs) || 0);
      });
    } else if (LIST_STATE.sort === 'size') {
      list.sort(function (a, b) { return (Number(b.size) || 0) - (Number(a.size) || 0); });
    } else {
      list.sort(function (a, b) { return dateKey(b.at) - dateKey(a.at); });
    }
    return list;
  }

  function itemHTML(p) {
    var has = installed(), dm = disabledMap();
    var cur = has[p.id];
    var isSelf = p.id === CONFIG.selfId;   // 认自己：它是入口本身，不给自己「下载」，停用要能回到原生
    var off = !!cur && !!dm[p.id];         // 停用还在账本里，所以不能拿 dm 单独判断
    var newer = cur && !off && typeof pluginNewer === 'function' && pluginNewer(p, cur);
    var mark = isSelf ? '<span class="pmx-mark">本插件</span>'
      : off ? '<span class="pmx-mark off">已停用</span>'
      : (cur ? '<span class="pmx-mark' + (newer ? ' up' : '') + '">' +
          (newer ? '可更新' : '已装') + '</span>' : '');
    var acts = '';
    if (!cur) {
      acts += '<button class="pmx-btn" data-act="install" data-id="' + esc(p.id) + '">下载</button>';
    }
    if (cur && newer) {
      acts += '<button class="pmx-btn" data-act="install" data-id="' + esc(p.id) + '">更新</button>';
    }
    if (cur && !off) {
      acts += '<button class="pmx-btn d" data-act="stop" data-id="' + esc(p.id) + '">' +
        (isSelf ? '关闭 Pro' : '停用') + '</button>';
    }
    if (off) {
      acts += '<button class="pmx-btn d" data-act="start" data-id="' + esc(p.id) + '">启用</button>';
    }
    var dl = typeof p.installs === 'number'
      ? '<span class="pmx-dl">↓ ' + esc(fmtCount(p.installs)) + '</span>' : '';
    // 被判为前置的统一显示「前置」并标红，作者漏写 tag 也不会漏标。
    var isPre = !!prereqSet()[p.id];
    // 原作者名照旧显示在页脚，只多一个 @ 前缀和本人徽标
    var by = p.by || '社区提交';
    var owner = by.toLowerCase() === String(CONFIG.owner).toLowerCase();
    var byHTML = (/^[\u4e00-\u9fa5]/.test(by) ? '' : '@') + esc(by) +
      (owner ? '<span class="pmx-role">' + esc(p.role || '作者') + '</span>' : '');
    // 列表只在「有且仅有一张小图」时铺缩略图；多张、或图本身大，都留到详情看
    var shots = shotsOf(p, (LIST_STATE.data && LIST_STATE.data.base) || CONFIG.gh);
    var thumbs = shots.length === 1
      ? '<span class="pmx-thumbs"><span class="pmx-thumb" data-act="shot" data-id="' +
        esc(p.id) + '" data-idx="0"><img src="' + esc(shots[0]) +
        '" alt="" draggable="false"></span></span>'
      : '';
    // article 不能换 button：里面还嵌着下载/停用按钮。
    return '<article class="pmx-item" data-act="detail" data-id="' + esc(p.id) + '">' +
      '<span class="pmx-hd"><b>' + esc(p.name || p.id) + '</b>' +
        '<span class="pmx-tag' + (isPre ? ' pre' : '') + '">' +
        esc(isPre ? '前置' : (p.tag || '插件')) + '</span>' + mark + '</span>' +
      '<span class="pmx-desc">' + esc(p.desc || '这个插件没写简介。') + '</span>' +
      thumbs +
      '<span class="pmx-ft"><span>v' + esc(p.ver || '?') + '</span><span>' + byHTML +
        '</span><span>' + fmtDate(p.at) + '</span>' + dl +
        '<span class="pmx-acts">' + acts + '</span></span>' +
      '</article>';
  }

  /** 缩略图挂了就把整块撤掉，别留一个灰底空壳。 */
  function trimMini(root) {
    $$('.pmx-thumb img', root).forEach(function (im) {
      if (im.dataset.chk) return;
      im.dataset.chk = '1';
      im.addEventListener('error', function () {
        var wrap = im.parentNode && im.parentNode.parentNode;
        if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
      });
    });
  }

  function itemsHTML(data) {
    if (!data) return '<div class="pmx-wait">正在连接</div>';
    var body = '';
    if (!data.plugins || !data.plugins.length) {
      body = '<div class="pmx-wait">清单里还没有插件</div>';
    } else {
      var list = filteredPlugins(data);
      if (!list.length) body = '<div class="pmx-wait">没有符合条件的插件</div>';
      list.forEach(function (p) { body += itemHTML(p); });
    }
    // 装了但作者下架（清单里没这条）的也列出来：能启用，也能就地删掉
    var inList = {};
    ((data && data.plugins) || []).forEach(function (p) { inList[p.id] = true; });
    var has = installed(), dm = disabledMap();
    Object.keys(has).forEach(function (id) {
      if (id === CONFIG.selfId || inList[id]) return;
      body += offMarketHTML(id, has[id], !!dm[id]);
    });
    Object.keys(dm).forEach(function (id) {
      if (inList[id] || has[id]) return;       // 账本里有的上面已经列过
      body += offMarketHTML(id, dm[id].rec || {}, true);
    });
    return body;
  }

  /** 下架插件（清单里已经没有这条）：删除在左、启用（停用的才给）在右，尺寸跟别处一致。 */
  function offMarketHTML(id, rec, off) {
    var acts = '<button class="pmx-btn d danger" data-act="remove" data-id="' + esc(id) +
      '">删除</button>';
    if (off) {
      acts += '<button class="pmx-btn d" data-act="start" data-id="' + esc(id) + '">启用</button>';
    }
    return '<div class="pmx-item" data-id="' + esc(id) + '">' +
      '<span class="pmx-hd"><b>' + esc((rec && rec.name) || id) + '</b>' +
        '<span class="pmx-mark off">' + (off ? '已停用 · 已下架' : '已装 · 已下架') +
        '</span></span>' +
      '<span class="pmx-ft">v' + esc((rec && rec.ver) || '?') +
      '<span class="pmx-acts">' + acts + '</span></span></div>';
  }

  function listHTML(data) {
    return listShell(headHTML(data) + '<div class="pmx-list">' + itemsHTML(data) + '</div>');
  }

  /** 加载中：跟断网页同一块居中区域，只换一句话，不带图标（别让人以为已经失败了）。 */
  function waitHTML() {
    return listShell('<div class="pmx-fail pmx-load"><b>正在连接</b></div>');
  }

  /** 连不上源：统计、搜索、筛选、排序全部收起，只留「源 / 刷新」，正文居中一句人话。 */
  function failHTML() {
    return listShell('<div class="pmx-fail">' +
      '<span class="pmx-fail-ico"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" ' +
        'stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
        '<path d="M4 8.5a12 12 0 0 1 16 0M7.5 12.2a7.5 7.5 0 0 1 9 0M10.4 15.6a3.2 3.2 0 0 1 3.2 0"/>' +
        '<circle cx="12" cy="19" r="1.1" fill="currentColor" stroke="none"/></svg></span>' +
      '<b>连接不上插件源</b>' +
      '<p>请检查网络或切换源</p>' +
      '</div>');
  }

  /** 断网页剩余高度只能实测：WebView 的 vh 含状态栏和底部栏，用 vh 会整体偏上或偏下。 */
  var FAIL_FIT_ON = false;
  function fitFail() {
    var sec = D.getElementById('page-' + CONFIG.pageList);
    var host = sec && $('.plgpg-in', sec);
    var box = sec && $('.pmx-fail', sec);
    if (!host || !box) return;
    // .plgpg-in 高度跟着内容走，必须量它的滚动父级（.scroll）才算得出可视底边
    var wrap = host.parentNode;
    if (!wrap || !wrap.getBoundingClientRect) return;
    var sc = wrap.getBoundingClientRect();
    var top = box.getBoundingClientRect().top;
    // 让内容中心压在整个可视区的中心上，再受底边限制
    var h = Math.min(sc.bottom - top - 12, 2 * ((sc.top + sc.bottom) / 2 - top));
    if (h > 200) box.style.minHeight = Math.round(h) + 'px';
    if (!FAIL_FIT_ON) {
      FAIL_FIT_ON = true;
      window.addEventListener('resize', fitFail);
    }
  }

  /** 批量更新：全部落盘后再重载一次，而不是装一个刷一次。 */
  function updateAll() {
    var d = LIST_STATE.data;
    if (!d) return;
    var has = installed();
    var ups = d.plugins.filter(function (p) {
      return has[p.id] && typeof pluginNewer === 'function' && pluginNewer(p, has[p.id]);
    });
    if (!ups.length) { H.toast('没有可更新的插件'); return; }
    var btn = D.querySelector('#page-' + CONFIG.pageList + ' [data-act="updateall"]');
    if (btn) { btn.disabled = true; btn.textContent = '更新中…'; }
    var chain = Promise.resolve(), done = 0;
    ups.forEach(function (p) {
      chain = chain.then(function () {
        return installOne(p, d.base, true).then(function () { done++; })
          .catch(function (e) { kitLog('批量更新 ' + p.id + ' 失败：' + ((e && e.message) || e)); });
      });
    });
    chain.then(function () {
      H.toast('更新了 ' + done + ' 个插件，正在重载', 2200);
      setTimeout(function () { location.reload(); }, 400);
    });
  }

  function paintList(data, onlyItems) {
    var sec = D.getElementById('page-' + CONFIG.pageList);
    if (!sec) return;
    var box = $('.plgpg-in', sec);
    if (!box) return;
    var d = data === undefined ? LIST_STATE.data : data;
    if (onlyItems && d) {
      var lb = $('.pmx-list', box);
      if (lb) { lb.innerHTML = itemsHTML(d); trimMini(lb); return; }
    }
    box.innerHTML = listHTML(d);
    trimMini(box);
  }

  /** 进页 / 刷新 / 切源：先摆居中的「正在连接」，别先闪一下统计卡再变成失败页。 */
  function showWait() {
    var sec = D.getElementById('page-' + CONFIG.pageList);
    var box = sec && $('.plgpg-in', sec);
    if (box) box.innerHTML = waitHTML();
    fitFail();
  }

  function refreshList(force) {
    // 点入口时「立刻拉」和 600ms 轮询会同时触发；不拦住就渲染两次，列表高度也会跳一下。
    // 手动切源要插队：seq 会让上一轮请求的结果作废。
    if (LIST_STATE.loading && !force) return Promise.resolve();
    var seq = ++LIST_STATE.seq;
    LIST_STATE.loading = true;
    showWait();
    return loadIndex().then(function (d) {
      if (seq !== LIST_STATE.seq) return;
      LIST_STATE.data = d;
      if (!d) {
        var sec = D.getElementById('page-' + CONFIG.pageList);
        var box = sec && $('.plgpg-in', sec);
        if (box) { box.innerHTML = failHTML(); fitFail(); }
        return;
      }
      paintList(d);
      fixCounter();
      reconcileWithRaw(d, seq);
    }).catch(function () {
      if (seq !== LIST_STATE.seq) return;
      var sec = D.getElementById('page-' + CONFIG.pageList);
      var box = sec && $('.plgpg-in', sec);
      if (box) { box.innerHTML = failHTML(); fitFail(); }
    }).then(function () {
      if (seq === LIST_STATE.seq) LIST_STATE.loading = false;
    });
  }

  /* ------------------------------ 详情页 ------------------------------ */
  function detailShell(inner, title) {
    return '<div class="pmx">' +
      '<div class="pmx-bar"><span class="pmx-sp"></span>' +
      '<button class="pmx-chip" data-act="backlist">返回列表</button></div>' +
      inner + '</div>';
  }

  function detailHTML(p, data) {
    var has = installed();
    var cur = has[p.id];
    var off = !!cur && isDisabled(p.id);       // 停用的还在账本里，只是不跑
    var newer = cur && !off && typeof pluginNewer === 'function' && pluginNewer(p, cur);
    var base = (LIST_STATE.data && LIST_STATE.data.base) || CONFIG.gh;
    var shots = shotsOf(p, base);
    var s = '';
    if (shots.length) {
      s += '<div class="pmx-shotwrap"><div class="pmx-shotbox">' +
        '<div class="pmx-shots" data-n="' + shots.length + '">' +
        shots.map(function (u, i) {
          return '<div class="pmx-shot"><img src="' + esc(u) + '" alt="' +
            esc(p.name || p.id) + ' 的截图 ' + (i + 1) + '" data-idx="' + i +
            '" draggable="false"></div>';
        }).join('') + '</div>' +
        '<div class="pmx-shots-idx">1/' + shots.length + '</div></div></div>';
    }
    s += '<div class="pmx-kv">' +
      '<div><span>作者</span><b>' + esc(p.by || '社区提交') + '</b></div>' +
      '<div><span>当前版本</span><b>v' + esc(p.ver || '?') + '</b></div>' +
      '<div><span>更新时间</span><b>' + fmtDate(p.at) + '</b></div>' +
      '<div><span>大小</span><b>' + fmtSize(p.size) + '</b></div>' +
      (typeof p.installs === 'number'
        ? '<div><span>安装次数</span><b>' + esc(fmtCount(p.installs)) + ' 次</b></div>' : '') +
      '<div><span>本机状态</span><b>' + (off ? '已停用' :
        (cur ? (newer ? '可更新' : '已安装') : '未安装')) + '</b></div>' +
      '<div><span>标识</span><b>' + esc(p.id) + '</b></div>' +
      '</div>';
    s += '<p class="pmx-desc">' + esc(p.desc || '这个插件没写简介。') + '</p>';
    var acts = '';
    if (!off) {
      acts += '<button class="pmx-btn" data-act="install" data-id="' + esc(p.id) + '">' +
        (!cur ? '下载最新版' : (newer ? '更新到最新版' : '重装最新版')) + '</button>';
      if (cur) {
        acts += '<button class="pmx-btn d" data-act="stop" data-id="' + esc(p.id) + '">停用</button>';
      }
    } else {
      acts += '<button class="pmx-btn" data-act="start" data-id="' + esc(p.id) + '">启用</button>';
    }
    // 删除只放在详情页：列表上点错代价太大；Pro 自己那条不给（要走「关闭 Pro」）
    if (cur && p.id !== CONFIG.selfId) {
      acts += '<button class="pmx-btn d danger" data-act="remove" data-id="' +
        esc(p.id) + '">删除</button>';
    }
    s += '<div class="pmx-dacts">' + acts + '</div>';
    // 更新内容：清单里作者写死的对外文案优先，其次才是清洗过的提交说明；
    // 两者都没有就整块不出现（别拿 commit 标题凑数）。
    var lines = changesOf(p).map(function (m) { return { title: m, lines: [] }; });
    if (!lines.length) lines = (data && data.logs) || [];
    if (lines.length) {
      s += '<div class="pmx-sec">更新内容</div>';
      lines.forEach(function (l) {
        var title = (l && (l.title || l.msg)) || '';
        if (!title) return;
        var sub = (l.lines && l.lines.length)
          ? '<div class="pmx-log-l">' + l.lines.map(function (x) {
              return '<span>' + esc(x) + '</span>';
            }).join('') + '</div>'
          : '';
        var meta = l.date ? esc(l.date) + (l.by ? ' · ' + esc(l.by) : '') : '';
        s += '<div class="pmx-log"><b>' + esc(title) + '</b>' + sub +
          (meta ? '<span class="pmx-log-m">' + meta + '</span>' : '') + '</div>';
      });
    }
    return detailShell(s, p.name || p.id);
  }

  /* 全屏看图：纯黑铺满、无任何控件。点一下退出，左右滑翻页，手机返回键也退出。 */
  var LB = null;

  function closeShot(byPop) {
    if (!LB) return;
    var lb = LB;
    LB = null;
    if (lb.el.parentNode) lb.el.parentNode.removeChild(lb.el);
    if (lb.onResize && W.removeEventListener) W.removeEventListener('resize', lb.onResize);
    D.body.style.overflow = '';
    // 手动关闭要自己消耗掉那条历史，否则返回键得按两次。
    if (!byPop && lb.pushed) { try { W.history.back(); } catch (e) {} }
  }

  /** 翻页自己接管：不靠原生惯性（会一把甩到最后一页），也不用 transform 搬页
   *  （老 WebView 里被裁掉的层不画，第二张黑屏）。仍是原生滚动容器，自己写 scrollLeft。 */
  function bindPager(el, onPage, canDrag) {
    var total = Math.max(1, el.children.length);
    var page = 0, sx = 0, sy = 0, base = 0, at = 0, drag = false, cancelTween = null;
    var raf = W.requestAnimationFrame, caf = W.cancelAnimationFrame;
    // 一帧里多个 touchmove 只写一次 scrollLeft，否则同步布局会攒成微卡
    if (!raf) { raf = function (f) { return setTimeout(f, 16); }; caf = clearTimeout; }
    var pending = null, frame = 0;

    function width() { return el.clientWidth || 1; }
    function stopTween() {
      if (cancelTween) { cancelTween(); cancelTween = null; }
      if (frame) { caf(frame); frame = 0; }
      pending = null;
    }
    function go(i, animate) {
      page = Math.min(total - 1, Math.max(0, i));
      var to = page * width(), from = el.scrollLeft;
      stopTween();
      if (!animate || Math.abs(to - from) < 2) {
        el.scrollLeft = to;
      } else {
        var t0 = Date.now(), tid = 0, dead = false;
        cancelTween = function () { dead = true; if (tid) caf(tid); };
        (function step() {
          if (dead) return;
          var k = Math.min(1, (Date.now() - t0) / 220);
          el.scrollLeft = from + (to - from) * (1 - Math.pow(1 - k, 3));
          if (k >= 1) cancelTween = null;
          else tid = raf(step);
        })();
      }
      if (onPage) onPage(page);
    }
    el.addEventListener('touchstart', function (e) {
      drag = false;
      if (e.touches.length !== 1 || (canDrag && !canDrag())) return;
      stopTween();
      var t = e.touches[0];
      sx = t.clientX; sy = t.clientY; at = Date.now();
      base = el.scrollLeft;
      drag = true;
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (!drag || e.touches.length !== 1) return;
      var t = e.touches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dy) > Math.abs(dx) * 1.4) { drag = false; return; }
      e.preventDefault();                       // 别让原生再叠一份惯性
      var x = base - dx, max = (total - 1) * width();
      if (x < 0) x *= .3;
      if (x > max) x = max + (x - max) * .3;
      pending = x;
      if (!frame) frame = raf(function () {
        frame = 0;
        if (pending != null) { el.scrollLeft = pending; pending = null; }
      });
    }, { passive: false });
    function end(e) {
      if (!drag) return;
      drag = false;
      if (frame) { caf(frame); frame = 0; }
      if (pending != null) { el.scrollLeft = pending; pending = null; }
      var t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
      var dx = t ? t.clientX - sx : 0;
      var dt = Math.max(1, Date.now() - at);
      el.__pmxDragged = Math.abs(dx) > 8;
      var step = (Math.abs(dx) > width() * .16 || Math.abs(dx) / dt > .35)
        ? (dx < 0 ? 1 : -1) : 0;
      go(page + step, true);
      setTimeout(function () { el.__pmxDragged = false; }, 80);
    }
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
    return {
      go: go,
      page: function () { return page; },
      setTotal: function (n) { total = Math.max(1, n); go(page, false); }
    };
  }

  function openShot(urls, start) {
    if (!urls || !urls.length) return;
    closeShot(true);
    stageCss();
    var el = D.createElement('div');
    el.className = 'pmx-lb';
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:9999;' +
      'background:#000;overflow:hidden';
    el.innerHTML = '<div class="pmx-lb-track">' + urls.map(function (u, i) {
      return '<div class="pmx-lb-slide"><img src="' + esc(u) + '" alt="截图 ' + (i + 1) + '"></div>';
    }).join('') + '</div>';
    $$('.pmx-lb-slide img', el).forEach(function (im) {
      im.addEventListener('error', function () {
        if (im.parentNode) im.parentNode.setAttribute('data-err', '1');
      });
    });
    var track = el.firstChild;
    var total = urls.length;
    var page = Math.min(Math.max(0, start || 0), total - 1);
    var ZMAX = 3;                              // 放大上限，再大就只剩马赛克
    // 每页一份缩放：翻走时收回去，回来还是原样
    var ZS = urls.map(function () { return { s: 1, x: 0, y: 0 }; });

    function imgAt(i) {
      var sl = track.children[i];
      return sl ? sl.firstChild : null;
    }
    function paint(i) {
      var img = imgAt(i), z = ZS[i];
      if (!img || !z) return;
      img.style.transform = (z.s === 1 && !z.x && !z.y) ? ''
        : 'translate3d(' + z.x + 'px,' + z.y + 'px,0) scale(' + z.s + ')';
      if (z.s > 1) el.setAttribute('data-zoom', '1');
      else el.removeAttribute('data-zoom');
    }
    /** 只有图片比屏大才允许拖，而且拖不出黑边 */
    function clampPan(i) {
      var img = imgAt(i), z = ZS[i];
      if (!img || !z) return;
      var rx = Math.max(0, (img.offsetWidth * z.s - track.clientWidth) / 2);
      var ry = Math.max(0, (img.offsetHeight * z.s - track.clientHeight) / 2);
      z.x = Math.min(rx, Math.max(-rx, z.x));
      z.y = Math.min(ry, Math.max(-ry, z.y));
    }
    function reset(i) {
      var z = ZS[i];
      if (!z) return;
      z.s = 1; z.x = 0; z.y = 0;
      paint(i);
    }
    function span(t) {
      var dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY;
      return Math.sqrt(dx * dx + dy * dy) || 1;
    }

    var sx = 0, sy = 0, moved = false, touched = false;
    var pinch = null, pan = null, tapAt = 0, tapTimer = 0;

    el.addEventListener('touchstart', function (e) {
      touched = true;
      if (e.touches.length >= 2) {
        var z = ZS[page];
        pinch = { d: span(e.touches), s: z.s, x: z.x, y: z.y };
        pan = null; moved = true;
        return;
      }
      var t = e.touches[0];
      if (!t) return;
      sx = t.clientX; sy = t.clientY; moved = false;
      if (ZS[page].s > 1) pan = { x: ZS[page].x, y: ZS[page].y, px: t.clientX, py: t.clientY };
    }, { passive: true });

    el.addEventListener('touchmove', function (e) {
      if (pinch && e.touches.length >= 2) {
        e.preventDefault();                       // 两指时不许翻页
        var z = ZS[page];
        z.s = Math.min(ZMAX, Math.max(1, pinch.s * span(e.touches) / pinch.d));
        clampPan(page); paint(page);
        return;
      }
      var t = e.touches[0];
      if (!t) return;
      if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) moved = true;
      if (pan && ZS[page].s > 1) {
        e.preventDefault();
        var z2 = ZS[page];
        z2.x = pan.x + (t.clientX - pan.px);
        z2.y = pan.y + (t.clientY - pan.py);
        clampPan(page); paint(page);
      }
    }, { passive: false });

    el.addEventListener('touchend', function (e) {
      if (e.touches.length >= 2) return;
      if (pinch) {
        if (e.touches.length === 0) {
          var z = ZS[page];
          if (z.s < 1.06) { z.s = 1; z.x = 0; z.y = 0; paint(page); }   // 捏回原样别留半截
          else { clampPan(page); paint(page); }
          pinch = null;
        }
        return;
      }
      pan = null;
      if (e.touches.length || moved) return;
      if (ZS[page].s > 1) { reset(page); return; }  // 放大时单击 = 缩回去，不关大图
      var now = Date.now();
      if (now - tapAt < 280) {                      // 双击放大
        clearTimeout(tapTimer); tapAt = 0;
        var zz = ZS[page];
        zz.s = 2.5; zz.x = 0; zz.y = 0;
        clampPan(page); paint(page);
        return;
      }
      tapAt = now;
      tapTimer = setTimeout(function () {
        if (tapAt === now) closeShot(false);        // 单击退出；留 280ms 等第二下
      }, 280);
    }, { passive: true });

    el.addEventListener('click', function (e) {
      if (touched) { e.preventDefault(); return; }  // 手机上交给 touchend
      closeShot(false);
    });

    var pager = bindPager(track, function (p) {
      if (p !== page) { reset(page); page = p; paint(page); }
    }, function () { return !pinch && (!ZS[page] || ZS[page].s === 1); });

    function onResize() {
      if (LB && LB.el === el) pager.go(page, false);
    }

    LB = { el: el, pushed: false, onResize: onResize };
    D.body.appendChild(el);
    D.body.style.overflow = 'hidden';
    pager.go(page, false);   // 插入后定位，否则宽度是 0
    if (W.addEventListener) W.addEventListener('resize', onResize);

    try { W.history.pushState({ pmxLb: 1 }, ''); LB.pushed = true; } catch (e) {}
  }

  if (W.addEventListener) {
    W.addEventListener('popstate', function () {
      if (LB) closeShot(true);   // 返回键只退大图，不退出页面
    });
  }

  /** 详情里的横滑页码、断图隐藏、点图看大图。 */
  function wireDetailShots(box) {
    var strip = $('.pmx-shots', box);
    var idx = $('.pmx-shots-idx', box);
    if (!strip) return;
    var total = Number(strip.dataset.n) || 0;
    var pager = bindPager(strip, function (p) {
      if (idx) idx.textContent = (p + 1) + '/' + total;
    });
    function urlsNow() {
      return $$('.pmx-shot img', strip).map(function (im) { return im.getAttribute('src') || ''; })
        .filter(Boolean);
    }
    $$('.pmx-shot img', strip).forEach(function (im) {
      im.addEventListener('error', function () {
        // 断图只占位，不摘 DOM：摘了总页数就变，页码和第三张再也对不上
        var sl = im.parentNode;
        if (sl) sl.setAttribute('data-err', '1');
      });
      im.addEventListener('click', function () {
        if (strip.__pmxDragged) return;   // 是滑动，不是点图
        // 按当前存活的图算位置：坏图被摘掉后 data-idx 会错位
        var alive = $$('.pmx-shot img', strip);
        var pos = alive.indexOf(im);
        openShot(urlsNow(), pos < 0 ? 0 : pos);
      });
    });
  }

  function openDetail(id) {
    var list = (LIST_STATE.data && LIST_STATE.data.plugins) || [];
    var p = list.filter(function (x) { return x.id === id; })[0] || null;
    if (!p) {
      var has = installed();
      p = { id: id, name: (has[id] && has[id].name) || id, ver: (has[id] && has[id].ver) || '?',
            tag: '插件', desc: '', by: '', at: '', size: 0 };
    }
    var sec = D.getElementById('page-' + CONFIG.pageDetail);
    if (sec) {
      var h = $('h1', sec);
      if (h) h.textContent = String(p.name || id).slice(0, 20);
      var box = $('.plgpg-in', sec);
      if (box) box.innerHTML = detailShell('<div class="pmx-wait">正在读更新日志…</div>', p.name);
    }
    H.route.go(CONFIG.pageDetail);
    var pre = changesOf(p);
    if (pre.length) {
      LIST_STATE.detail = { p: p, logs: [] };   // 有对外文案就不去翻提交记录
      paintDetail();
      return;
    }
    changelogOf(id, p.ver).then(function (logs) {
      LIST_STATE.detail = { p: p, logs: logs || [] };
      paintDetail();
    });
  }

  /** 重绘详情页（异步日志回来、或刚装完插件都要用）。 */
  function paintDetail() {
    var d = LIST_STATE.detail;
    if (!d) return;
    var sec = D.getElementById('page-' + CONFIG.pageDetail);
    if (!sec || H.route.cur() !== CONFIG.pageDetail) return;
    var box = $('.plgpg-in', sec);
    if (!box) return;
    box.innerHTML = detailHTML(d.p, d);
    wireDetailShots(box);
  }

  /* ------------------------------ 事件 ------------------------------ */
  function wire(name) {
    var sec = D.getElementById('page-' + name);
    if (!sec || sec.dataset.pmxWired) return;
    sec.dataset.pmxWired = '1';
    // 搜索 / 排序只重绘 .pmx-list，输入框和 select 本身不动，光标不跳。
    sec.addEventListener('input', function (ev) {
      var t = ev.target;
      if (t && t.dataset && t.dataset.act === 'search') {
        LIST_STATE.q = t.value || '';
        paintList(LIST_STATE.data, true);
      }
    });
    sec.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t && t.dataset && t.dataset.act === 'sort') {   // 旧版 <select> 的残留，留着兼容缓存页
        LIST_STATE.sort = t.value || 'date';
        paintList(LIST_STATE.data, true);
      }
    });
    sec.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (!b) return;
      var act = b.dataset.act;
      var id = b.dataset.id;
      if (act === 'source') {
        // 点一下轮换：自动 → 加速镜像 → GitHub 直连 → 自动。不再弹面板。
        var nx = SRC_CYCLE[(SRC_CYCLE.indexOf(curSource()) + 1) % SRC_CYCLE.length];
        setSource(nx);
        // 先把按钮上的字改掉：切源要重新拉清单，万一这轮超时/失败，
        // 按钮还停在旧模式，看着就像「点了没切」。
        var sb0 = sec.querySelector('[data-act="source"]');
        if (sb0) sb0.textContent = '源：' + srcLabel(nx);
        H.toast('已切到 ' + srcLabel(nx), 1500);
        refreshList(true);
        return;
      }
      if (act === 'sortsheet') {
        openSheet('排序方式', sortOptions(), LIST_STATE.sort, function (v) {
          LIST_STATE.sort = v;
          var sb = sec.querySelector('[data-act="sortsheet"]');
          if (sb) sb.innerHTML = esc(sortLabel()) + '<i class="pmx-caret"></i>';
          paintList(LIST_STATE.data, true);
        });
        return;
      }
      if (act === 'reload') { refreshList(); return; }
      if (act === 'updateall') { updateAll(); return; }
      if (act === 'filter') {
        LIST_STATE.filter = b.dataset.v || 'all';
        paintList(LIST_STATE.data);
        return;
      }
      if (act === 'backlist') { pageGo(CONFIG.pageList, 'out'); return; }
      if (act === 'detail') { openDetail(id); return; }
      if (act === 'shot') {
        // 列表小图直接全屏看，不必为了看一张图点进详情
        var sp = (LIST_STATE.data && LIST_STATE.data.plugins || []).filter(function (x) {
          return x.id === id;
        })[0];
        if (!sp) return;
        openShot(shotsOf(sp, (LIST_STATE.data && LIST_STATE.data.base) || CONFIG.gh),
          Number(b.dataset.idx) || 0);
        return;
      }
      if (act === 'stop') {
        if (id === CONFIG.selfId) askSelfOff(); else stopPlugin(id);
        return;
      }
      if (act === 'start') { startPlugin(id); return; }
      if (act === 'remove') {
        var pn = ((LIST_STATE.data && LIST_STATE.data.plugins) || []).filter(function (x) {
          return x.id === id;
        })[0];
        var dm2 = disabledMap()[id];
        var nm = (pn && pn.name) || (installed()[id] && installed()[id].name) ||
          (dm2 && dm2.rec && dm2.rec.name) || id;
        confirmBox('删除「' + nm + '」？', '', '删除', function () {
            removePlugin(id);
            H.toast('已删除「' + nm + '」');
          });
        return;
      }
      if (act === 'install') {
        var base = (LIST_STATE.data && LIST_STATE.data.base) || CONFIG.gh;
        var p = (LIST_STATE.data && LIST_STATE.data.plugins || []).filter(function (x) {
          return x.id === id;
        })[0];
        if (!p) return;
        var miss = missingNeeds(p);
        if (miss.length) { showNeedModal(miss, p); return; }
        b.disabled = true;
        var old = b.textContent;
        b.textContent = '安装中';
        installOne(p, base).then(function () {
          if (id === CONFIG.selfId) {          // 自己更新自己：页面里跑的还是旧代码，只能重载
            H.toast('Pro 已更新到 v' + p.ver + '，正在重启…', 2000);
            setTimeout(function () { location.reload(); }, 520);
            return;
          }
          H.toast('「' + (p.name || id) + '」v' + p.ver + ' 装好了', 2200);
          // 装完立刻重绘：详情页换成「重装最新版 / 停用」，列表页把「下载」换成已装标记。
          // 以前只弹 toast 不重绘，按钮就一直停在「装…」，列表还得手动刷新。
          if (LIST_STATE.detail && LIST_STATE.detail.p && LIST_STATE.detail.p.id === id) {
            paintDetail();
          }
          if (LIST_STATE.data) paintList(LIST_STATE.data);
          fixCounter();
        }).catch(function (e) {
          H.toast('装不上：' + ((e && e.message) || e), 3200);
          b.disabled = false;
          b.textContent = old;
          // 下载失败可能是幽灵条目（CDN 旧清单挂着、文件已删）；按 raw 复核，
          // 确认它真的不在权威清单里就从列表剔除并记住，免得反复点反复失败。
          reconcileWithRaw(LIST_STATE.data, LIST_STATE.seq, id);
        });
      }
    });
  }

  /* ------------------------------ 入口与注册 ------------------------------ */
  /** 自己还在启用状态吗：被停用就什么都不接管，原生行为自动回来。 */
  function selfOn() {
    try { return String(store.get(CONFIG.kSelf, 'on')) !== 'off'; } catch (e) { return true; }
  }

  /* 唯一入口：原生「我的 → 插件市场」那一行。
     原生那条监听是绑在节点上的箭头函数（不是全局函数），覆写不管用。
     换一个克隆节点就够：监听随旧节点一起消失，这里绑自己的。
     停用插件后页面重载，index.html 里那行还是原样 —— 没留任何补丁。 */
  function bindMarket() {
    if (!selfOn()) return false;
    var row = D.getElementById('rowPlugin');
    // 预装时插件可能在 DOM 就绪之前就跑了一遍，这一行还不在
    if (!row) {
      if (BIND_TRIES++ < 40) setTimeout(bindMarket, 150);
      return false;
    }
    if (row.getAttribute('data-pmx') === '1') return true;   // 已经换过了
    var fresh = row.cloneNode(true);
    fresh.setAttribute('data-pmx', '1');
    fresh.addEventListener('click', function (e) {
      e.preventDefault();
      pageGo(CONFIG.pageList, 'in');
      if (!LIST_STATE.data && !LIST_STATE.loading) refreshList();   // 别等那 600ms 轮询，点开就先拉
    });
    if (row.parentNode) row.parentNode.replaceChild(fresh, row);
    else return false;
    return true;
  }
  var BIND_TRIES = 0;

  /** 整页切换 + 翻页动画。宿主只给 TABS / SUBPAGES 里的页做动画，插件页得自己补，
      不然点进来、退回去都是硬切。 */
  function pageGo(name, dir) {
    var el = D.getElementById('page-' + name);
    H.route.go(name);
    if (!el || typeof el.animate !== 'function') return;
    try {
      el.animate(dir === 'in' ? ['translateX(100%)', 'none'] : ['translateX(-28%)', 'none'],
        { duration: 300, easing: 'cubic-bezier(.32,.72,0,1)' });
    } catch (e) { /* 老 WebView 不动也行 */ }
  }

  /** 当前可见页。CUR_PAGE 关在宿主作用域里，只能从 DOM 认。 */
  function curPage() {
    var el = D.querySelector('#app .page:not([hidden])');
    return el ? el.id.replace(/^page-/, '') : '';
  }

  /* 返回键：详情 → 列表 → 我的，两级都带动画。宿主那份只认 TABS/SUBPAGES，
     不认识插件页时一律回课表 —— 入口在「我的」，退回去也该是「我的」。 */
  function hookBack() {
    if (W.__JCTMKT_BACK__) return;
    W.__JCTMKT_BACK__ = true;
    var raw = W.appBack;
    W.appBack = function () {
      if (LB) { closeShot(false); return true; }   // 大图盖在最上面，先退它
      var cur = curPage();
      if (cur === CONFIG.pageDetail) { pageGo(CONFIG.pageList, 'out'); return true; }
      if (cur === CONFIG.pageList) { pageGo('me', 'out'); return true; }
      return typeof raw === 'function' ? raw.apply(this, arguments) : false;
    };
  }

  /** 页头左上角那颗返回：宿主绑的是 switchTab(back)，直接克隆掉换成带方向的。 */
  function wireBack(name, target) {
    var sec = D.getElementById('page-' + name);
    var b = sec && $('.pagehead .back', sec);
    if (!b || b.getAttribute('data-pmx') === '1') return;
    var fresh = b.cloneNode(true);
    fresh.setAttribute('data-pmx', '1');
    fresh.addEventListener('click', function (e) { e.preventDefault(); pageGo(target, 'out'); });
    b.parentNode.replaceChild(fresh, b);
  }

  /* 宿主 route.add 把新页 append 到 <main>，这一版 App 没有 <main>，于是落在 body 下。
     .page 的高度来自 #app 的 flex，挂在 body 上就是一整屏白（只剩底栏）。 */
  var ADOPT_TRIES = 0;
  function adoptPage(name) {
    var app = D.getElementById('app');
    var sec = D.getElementById('page-' + name);
    if (!app || !sec) return false;
    if (sec.parentNode !== app) {
      var bar = app.querySelector('.tabbar');
      app.insertBefore(sec, bar || null);
    }
    return true;
  }
  function adoptPages() {
    var a = adoptPage(CONFIG.pageList), b = adoptPage(CONFIG.pageDetail);
    if (a) wireBack(CONFIG.pageList, 'me');
    if (b) wireBack(CONFIG.pageDetail, CONFIG.pageList);
    // 预装时可能还没解析出 #app，等几轮再搬
    if ((!a || !b) && ADOPT_TRIES++ < 20) setTimeout(adoptPages, 200);
  }

  // 自己那两个键（停用表 / 宿主 off）只有这里能清，先做一次再决定要不要接管界面
  healSelfLock();
  // 休眠：不注册整页、不拉清单、不改原生计数，只留「我的」那一行上的开关
  if (!selfOn()) { bindSleepEntry(); return; }

  // 两个整页：详情页的 back 指回列表页，列表页的 back 回「我的」。
  stageCss();   // 浮层样式走独立的 head <style>，不受 route.add 的作用域限制
  H.route.add({
    name: CONFIG.pageList,
    title: '插件中心 Pro',
    back: 'me',
    html: waitHTML(),
    css: CSS
  });
  H.route.add({
    name: CONFIG.pageDetail,
    title: '插件详情',
    back: CONFIG.pageList,
    html: detailShell('<div class="pmx-wait">加载中…</div>'),
    css: CSS
  });
  adoptPages();
  hookBack();
  wire(CONFIG.pageList);
  wire(CONFIG.pageDetail);
  bindMarket();   // 唯一入口：「我的 → 插件市场」点进来就是这页
  fixCounter();
  installKit();   // 必须放在最后：把「先到的插件」排队等着的 ready 回调一次性 flush
  // Pro 自己也登记进生态表，列表页能看到它。
  W.__JCTKIT_READY__.push(function (K) {
    K.plugins.register({ id: CONFIG.selfId, name: '插件中心 Pro', ver: CONFIG.version });
  });

  // 首次进页面时拉一次清单（宿主路由没有事件，用轻量轮询认 hidden 变化）。
  var lastHidden = true;
  setInterval(function () {
    var sec = D.getElementById('page-' + CONFIG.pageList);
    if (!sec) return;
    var hidden = !!sec.hidden;
    if (lastHidden && !hidden && !LIST_STATE.data && !LIST_STATE.loading) refreshList();
    lastHidden = hidden;
  }, 600);

})();
