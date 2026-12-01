/* 2026-11-29 插件市场这一轮的回归：
 *   ① 上限放开 —— 清单 501 条只留 500，并把「还有 1 个没列出来」说出来；
 *   ② 装第 9 个不再被拦（以前到 8 个就提示「最多装 8 个」）；
 *   ③ 点卡片能看详情；点卡片上的按钮不会顺手弹详情；
 *   ④ 截图：仓库相对路径拼成 raw 地址，外链一律丢掉。
 *
 * 网络回放走 native.js 的真 http() 路径（和 plugins.test.js 一样），
 * 域名白名单是真在跑。
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true, runScripts: 'outside-only' });
const w = dom.window;
w.matchMedia = w.matchMedia || (() => ({ matches: false, media: '', addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }));
w.scrollTo = () => {};
try {
  w.crypto = require('crypto').webcrypto;
  w.TextEncoder = TextEncoder;
} catch (e) { /* 只靠 size 也够 */ }

const NET = {};
w.Android = new Proxy({
  openUrl() {},
  req2(id, method, url) {
    const body = NET[url];
    setTimeout(() => {
      if (body === undefined) w.__nativeDone(id, JSON.stringify({ status: 404, body: '' }));
      else w.__nativeDone(id, JSON.stringify({ status: 200, body: body }));
    }, 0);
  },
  req(id) {
    setTimeout(() => { w.__nativeDone(id, JSON.stringify({ status: 404, body: '' })); }, 0);
  },
}, {
  get(t, k) { if (typeof k === 'symbol') return undefined; if (k in t) return t[k]; return () => ''; },
});

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('[OK] ' + m); } else { fail++; console.log('[FAIL] ' + m); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 90));

w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/ai.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8') + '\n' + [
  'window.__t129 = {',
  '  get PLG() { return PLG; },',
  '  pluginLoadIndex: pluginLoadIndex,',
  '  pluginInstalled: pluginInstalled,',
  '  pluginShots: pluginShots,',
  '  pluginUpdates: pluginUpdates,',
  '  pluginNewer: pluginNewer,',
  '  openPluginMarket: openPluginMarket,',
  '  pluginPaintList: pluginPaintList,',
  '  pluginChanges: pluginChanges,',
  '  openPluginDetail: openPluginDetail,',
  '  store: store, KEY: KEY',
  '};'
].join('\n'));

const RAW = 'https://raw.githubusercontent.com/Vesper-a11y/jiangcaitong/main/';
const INDEX_URL = RAW + 'plugins/index.json';
const entry = (id, extra) => Object.assign({
  id: id, name: id.toUpperCase(), tag: '测试', desc: '一句话说明', ver: '1.0.0', code: 1,
  file: 'plugins/' + id + '/1.0.0.js', size: 40, sha256: '', by: 'alice', at: '2026-11-29'
}, extra || {});

(async () => {
  await wait(200);
  const A = w.__t129;
  ok(!!A, 'app.js 起来了');
  const $ = (id) => w.document.getElementById(id);

  // ---------------- ① 上限与「不静默」 ----------------
  const big = [];
  for (let i = 0; i < 501; i++) {
    const id = 'p' + i;
    const code = "plugin({ name:'P" + i + "', tag:'测试' });";
    NET[RAW + 'plugins/' + id + '/1.0.0.js'] = code;
    big.push(entry(id, { name: 'P' + i, size: code.length }));
  }
  NET[INDEX_URL] = JSON.stringify({ v: 1, plugins: big });
  const idx = await A.pluginLoadIndex(true);
  ok(idx.plugins.length === 500, '清单 501 条时只留 500 条（安全阀）：' + idx.plugins.length);
  ok(idx.over === 1, '被裁掉的那 1 条记在 over 里，不再静默：' + idx.over);

  // ---------------- ② 装第 9 个不再被拦 ----------------
  const small = [];
  for (let i = 0; i < 10; i++) {
    const id = 'q' + i;
    const code = "plugin({ name:'Q" + i + "', tag:'测试' });";
    NET[RAW + 'plugins/' + id + '/1.0.0.js'] = code;
    small.push(entry(id, { name: 'Q' + i, size: code.length }));
  }
  small[0].shots = ['plugins/q0/shot-1.png', 'https://evil.example/track.png'];
  NET[INDEX_URL] = JSON.stringify({ v: 1, plugins: small });

  A.openPluginMarket();
  await wait(300);
  ok(A.PLG.index && A.PLG.index.plugins.length === 10, '市场拿到 10 条');

  const btn8 = w.document.querySelector('#plgList [data-plg="q8"][data-act="in"]');
  ok(!!btn8, '第 9 个插件（q8）有下载按钮');
  if (btn8) {
    btn8.click();
    await wait(250);
    ok(!!A.pluginInstalled()['q8'], '第 9 个插件装上了（不再卡 8 个上限）');
  }

  // ---------------- ③ 详情：点卡片弹，点按钮不弹 ----------------
  $('sheetMask').hidden = true;
  const card = w.document.querySelector('#plgList [data-detail="q1"]');
  ok(!!card, '卡片带 data-detail');
  if (card) {
    card.click();
    await wait(80);
    ok($('sheetMask').hidden === false, '点卡片弹出详情层');
    ok(/Q1/.test($('sheetBody').textContent), '详情里写着插件名');
    ok(/标识/.test($('sheetBody').textContent) && /q1/.test($('sheetBody').textContent),
      '详情里有插件标识，反馈问题时报这个');
    $('sheetMask').hidden = true;
  }
  const btn2 = w.document.querySelector('#plgList [data-plg="q2"][data-act="in"]');
  if (btn2) {
    btn2.click();
    await wait(250);
    ok($('sheetMask').hidden === true, '点「下载」按钮不会顺手把详情弹出来');
  }

  // ---------------- ④ 截图 ----------------
  const shots = A.pluginShots(['plugins/q0/shot-1.png', 'https://evil.example/track.png',
    'plugins/q0/shot-2.jpg', 'plugins/q0/shot-3.png', 'plugins/q0/shot-4.png',
    'plugins/q0/shot-5.png', 'plugins/q0/shot-6.png']);
  ok(shots.length === 5, '最多 5 张，外链丢掉：' + shots.length);
  ok(shots[0] === RAW + 'plugins/q0/shot-1.png', '相对路径拼成 raw 地址');
  ok(!shots.some((u) => u.indexOf('evil.example') >= 0), '外链截图一个都没留');
  ok(A.PLG.index.plugins[0].shots.length === 1, '清单里的 shots 透传进 market 数据');
  ok(!!w.document.querySelector('#plgList .plg-shot img'), '卡片上露出第一张截图');

  // ---------------- ⑤ 未安装的不算「可更新」（B1 回归） ----------------
  A.store.set(A.KEY.plugins, { q0: { ver: '1.0.0', code: 1 } });
  A.PLG.index = { plugins: [
    entry('q0', { code: 1 }),
    entry('q1', { code: 1 })
  ] };
  ok(A.pluginUpdates() === 0, '已装同版本 + 未装插件：可更新数为 0（未装不计入）');
  A.PLG.index.plugins[0] = entry('q0', { code: 2 });
  ok(A.pluginUpdates() === 1, '只有已装且更高版本的算可更新：' + A.pluginUpdates());
  ok(A.pluginNewer(A.PLG.index.plugins[1], null) === false, '未安装的条目 pluginNewer 返回 false');

  // ---------------- ⑥ 「我的插件」/ 不联网也能删 / 更新介绍 ----------------
  // 带换行、带「-」前缀的写法都要能读成一条条，空行和超长的要掐掉。
  const chg = A.pluginChanges('- 新增导出\n\n• 修了崩溃提醒\n* 第三条\n第四条\n第五条');
  ok(chg.length === 4, '更新说明最多 4 条：' + chg.length);
  ok(chg[0] === '新增导出' && chg[1] === '修了崩溃提醒', '前缀符号和空行都清掉：' + chg.join('|'));
  ok(A.pluginChanges('').length === 0 && A.pluginChanges(null).length === 0, '作者没写更新说明就是空数组');

  A.store.set(A.KEY.plugins, {
    q1: { ver: '1.0.0', code: 1, name: 'Q1', desc: '本机存着的说明', changes: ['装的时候存的更新说明'] }
  });
  NET[INDEX_URL] = JSON.stringify({ v: 1, plugins: [entry('q1', { changes: ['新增导出', '修了崩溃提醒'] })] });
  A.PLG.index = null;
  A.openPluginMarket();
  await wait(300);
  const mine = w.document.querySelector('#plgList .plg-mine');
  ok(!!mine, '市场顶部有「我的插件」这一块');
  ok(/我的插件/.test(mine ? mine.textContent : ''), '标题写着「我的插件」');
  ok(!!w.document.querySelector('#plgList .plg-mine [data-plg="q1"][data-act="rm"]'),
    '「我的插件」里每个装着的有删除按钮');
  ok(/新增导出/.test(mine ? mine.textContent : ''), '「我的插件」卡片上写着作者写的这次更新');

  // 详情里也要有「这次更新了什么」
  $('sheetMask').hidden = true;
  A.openPluginDetail('q1');
  await wait(60);
  ok(/这次更新了什么/.test($('sheetBody').textContent), '详情里有「这次更新了什么」');
  ok(/新增导出/.test($('sheetBody').textContent), '详情里列出新增内容');
  $('sheetMask').hidden = true;

  // 断网：清单读不到，只剩本机记录 —— 照样要能看见、能删
  delete NET[INDEX_URL];
  A.PLG.index = null;
  await A.pluginPaintList(true);
  ok(!!w.document.querySelector('#plgList .plg-mine [data-plg="q1"][data-act="rm"]'),
    '断网时「我的插件」仍在，删除按钮还在');
  ok(/装的时候存的更新说明/.test(w.document.querySelector('#plgList .plg-mine').textContent),
    '断网时用本机存下来的更新说明');
  ok(!/还没装插件/.test(w.document.getElementById('plgList').textContent), '装着的不算空');

  // ---------------- ⑦ 「我的插件」不等 GitHub：进页面立刻可见 ----------------
  // 上一段把网断了（NET 里没有清单地址）。这时重画市场，
  // **同步**那一刻（还没 await 网络）「我的插件」就必须已经画出来。
  const p0 = A.pluginPaintList(true);
  const mineNow = w.document.querySelector('#plgList .plg-mine');
  ok(!!mineNow, '还没连 GitHub，「我的插件」已经画出来了（不等网络）');
  ok(!!w.document.querySelector('#plgList .plg-mine [data-plg="q1"][data-act="rm"]'),
    '这一刻删除按钮就能点');
  await p0;

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();
