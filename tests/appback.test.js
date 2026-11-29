/* 2026-11-29：学习助手按返回键 —— 先收设置、再收助手，不能直接退出 App。
 *
 * 用户 2026-11-28 截图：助手从课表页弹起，按安卓返回键直接退出软件，
 * 期望是「收起助手、回到课表」。根因是 appBack() 的浮层清单里漏了
 * #aiChatRoot / #aiSettingsRoot（它们不改 CUR_PAGE）。
 *
 * 顺带验一下对话页右上角那颗「撤销」按钮真的在（用户提过「不能撤销」）。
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
  get(t, k) { if (typeof k === 'symbol') return undefined; if (k in t) return t[k]; return () => ''; },
});

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('[OK] ' + m); } else { fail++; console.log('[FAIL] ' + m); } };
const $ = (id) => w.document.getElementById(id);

w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/ai.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8'));

(async () => {
  await new Promise((r) => setTimeout(r, 250));
  ok(typeof w.appBack === 'function', 'appBack 挂上了');

  // 课表页上打开学习助手（浮层，不改 CUR_PAGE）。
  w.AI.open();
  ok($('aiChatRoot').hidden === false, '助手打开了');
  ok(!!$('aiUndo'), '对话页右上角有「撤销」按钮');

  // 第一次返回：收助手，返回 true（原生不退出）。
  const r1 = w.appBack();
  ok(r1 === true, '按返回时 appBack 说自己处理了（返回 true）');
  ok($('aiChatRoot').hidden === true, '助手收起来了，回到课表');

  // 再开一次，进设置页：返回先收设置、助手还在。
  w.AI.open();
  $('aiSetBtn').click();
  ok($('aiSettingsRoot').hidden === false, '设置页打开了');
  const r2 = w.appBack();
  ok(r2 === true, '设置页按返回也由 appBack 接住');
  ok($('aiSettingsRoot').hidden === true, '设置页先收起来');
  ok($('aiChatRoot').hidden === false, '助手还在（不是一下全关）');
  const r3 = w.appBack();
  ok(r3 === true && $('aiChatRoot').hidden === true, '再按一次才收助手');

  // 都收完之后，课表页按返回才交回原生（false = 可以退出）。
  const r4 = w.appBack();
  ok(r4 === false, '没有浮层时才允许原生退出');

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();
