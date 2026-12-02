/* 组件面板回归（真实行为）：2026-11-29 改回**打勾显示 / 隐藏**。
 *
 * 历史：2026-11-28 U117 一度改成「下载 / 删除」，2026-11-29 用户看到界面后
 * 明确「下载删除改回原来打勾显示隐藏的」。数据层一直存「显示哪几张」，
 * 所以这里验的是勾选状态与生活页卡片的联动，以及取消勾选不碰记录。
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
w.Android = new Proxy({ req: () => {}, req2: () => {} }, {
  get(t, k) { if (typeof k === 'symbol') return undefined; if (k in t) return t[k]; return () => ''; }
});

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('[OK] ' + m); } else { fail++; console.log('[FAIL] ' + m); } };

w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/ai.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8') + '\n' + [
  'window.__t117 = {',
  '  get CFG() { return CFG; },',
  '  lifeOn: lifeOn,',
  '  lifeDefaults: lifeDefaults,',
  '  LIFE_WIDGETS: LIFE_WIDGETS,',
  '  openSheet: openLifeWidgetsSheet,',
  '  renderLifeWidgets: renderLifeWidgets',
  '};'
].join('\n'));

const $ = (id) => w.document.getElementById(id);

(async () => {
  await new Promise((r) => setTimeout(r, 250));
  const A = w.__t117;

  // 新装机：lifeWidgets 还没写过 —— 启动时按 pre 装好四张卡。
  ok(Array.isArray(A.CFG.lifeWidgets) && A.CFG.lifeWidgets.length === 4,
    '启动后本机记下的是「四张都装上了」：' + String(A.CFG.lifeWidgets));
  const d0 = A.lifeOn();
  ok(d0.length === 4 && ['hui', 'zl', 'jump', 'jf'].every((x) => d0.indexOf(x) >= 0),
    '四张老组件默认就是装上的：' + d0.join(','));

  // 以后新加的组件：pre:false —— 默认不装。
  A.LIFE_WIDGETS.push({ id: 'fake', name: '测试组件', tag: '测试', pre: false,
    desc: '以后新做的组件长这样', state: () => '● 未启用', manage: () => {} });
  ok(A.lifeOn().indexOf('fake') < 0, '以后新做的组件（默认不下载）不会自己冒出来');

  // 打开面板：勾选式（2026-11-29 改回打勾）。
  A.openSheet();
  const rows = $('sheetBody').querySelectorAll('.pickopt');
  ok(rows.length === A.LIFE_WIDGETS.length, '面板列出全部组件：' + rows.length);
  const optOf = (id) => $('sheetBody').querySelector('.pickopt[data-life="' + id + '"]');
  ok(optOf('jf').className.indexOf('on') >= 0, '已装的组件是打勾状态');
  ok(optOf('fake').className.indexOf('on') < 0, '没装的组件没打勾');
  ok(!$('sheetBody').querySelector('.wstore-row'), '面板里不再有「下载 / 删除」那种行');

  // 勾上一个没装的。
  optOf('fake').click();
  ok(A.lifeOn().indexOf('fake') >= 0, '勾上之后这个组件在生活页上了');
  ok(optOf('fake').className.indexOf('on') >= 0, '勾选框亮了');

  // 取消勾选智慧江财：卡片应当从生活页消失，记录不动。
  A.CFG.jfAcc = '2202500000';                 // 假装填过一卡通号（记录要留着）
  optOf('jf').click();
  ok(A.lifeOn().indexOf('jf') < 0, '取消勾选之后从生活页拿掉了');
  ok($('lifeJfWidget').hidden === true, '那张卡真的藏起来了');
  ok(A.CFG.jfAcc === '2202500000', '取消勾选不碰记录（一卡通号还在）');
  ok(optOf('jf').className.indexOf('on') < 0, '勾没了');

  // 再勾回来。
  optOf('jf').click();
  ok(A.lifeOn().indexOf('jf') >= 0 && $('lifeJfWidget').hidden === false, '再勾上，卡又回到生活页');

  // 全部勾掉：空状态卡出来。
  ['hui', 'zl', 'jump', 'jf', 'fake'].forEach((id) => {
    const b = optOf(id);
    if (b && b.className.indexOf('on') >= 0) b.click();
  });
  ok(A.lifeOn().length === 0, '全勾掉 = 一个组件都没有');
  ok($('lifeEmpty').hidden === false, '空状态卡出来了（不是一片空白）');

  // 重启一次（重新读配置）：勾选状态要留着。
  const saved = JSON.parse(w.localStorage.getItem('zt.settings') || '{}');
  ok(Array.isArray(saved.lifeWidgets) && saved.lifeWidgets.length === 0, '勾选状态存进了本机，重启不会自己长回来');

  // ---- 2026-12-02 回归：划掉后台重开，插件卡不能被 lifeOn 当成旧 id 清掉 ----
  // 场景：配置里有 plg:game-qlwh，但这一刻 pluginMountCards() 还没跑（40ms 的
  // setTimeout），LIFE_WIDGETS 里没有它。以前 lifeOn 会把它滤掉并写回存储，
  // 卡片就再也回不来了（插件却还显示已安装）。
  A.CFG.lifeWidgets = ['zl', 'plg:game-qlwh'];
  w.localStorage.setItem('zt.settings', JSON.stringify(A.CFG));
  const on = A.lifeOn();
  ok(on.indexOf('plg:game-qlwh') >= 0, '插件卡不在静态列表里时也要保留 id（启动时序）');
  const saved2 = JSON.parse(w.localStorage.getItem('zt.settings') || '{}');
  ok(saved2.lifeWidgets.indexOf('plg:game-qlwh') >= 0, '清洗后插件 id 仍写在本机，没被永久抹掉');
  ok(on.indexOf('zl') >= 0, '正常组件照常保留');

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();
