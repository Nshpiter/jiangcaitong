/* 签到页归宿主（2026-11-30）。以前这里是「签到助手」插件的用例，
 * 用户已经把这套插件废掉了 —— 现在签到直接在原生签到页上做，
 * 这一条盯的就是「别再被插件顶掉」：
 *   ① 插件接管位里没有 sign（装在手机上的旧签到插件顶不掉新界面）；
 *   ② 随包预装清单是空的（cx-sign 和千恋万花都不进包）；
 *   ③ 原生页画出来的是新形态（顶部扫码入口、下拉刷新、一颗「去签到」）。
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true,
  runScripts: 'outside-only' });
const w = dom.window;
w.matchMedia = w.matchMedia || (() => ({
  matches: false, media: '', addListener() {}, removeListener() {},
  addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; },
}));
w.scrollTo = () => {};
w.Android = new Proxy({
  openWeb() {},
  req: (id) => { setTimeout(() => w.__nativeDone(id, JSON.stringify({ status: 404, body: '' })), 0); },
  req2: (id) => { setTimeout(() => w.__nativeDone(id, JSON.stringify({ status: 404, body: '' })), 0); },
}, {
  get(t, k) {
    if (typeof k === 'symbol') return undefined;
    if (k === 'openWebEx') return undefined;
    if (k in t) return t[k];
    return () => '';
  },
});

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('[OK] ' + m); } else { fail++; console.log('[FAIL] ' + m); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 60));

w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8') + '\n' + [
  'window.__tcs = {',
  '  get CX() { return CX; },',
  '  get CFG() { return CFG; },',
  '  PLG_VIEW_SLOT: PLG_VIEW_SLOT,',
  '  signPaint: signPaint,',
  '};',
].join('\n'));
const A = w.__tcs;

(async () => {
  await wait(350);

  // ---- ① 接管位里没有 sign ----
  ok(!('sign' in A.PLG_VIEW_SLOT), '插件接管位里只剩学习通那一页（sign 已拆）');
  ok(A.PLG_VIEW_SLOT.cx === 'cxBody', '学习通那一页的接管位还在（没误伤别的）');

  // ---- ② 随包预装清单（2026-12-02 正式版：只带千恋万花 Java 接口，不预装插件本体） ----
  const builtin = fs.readFileSync(path.join(ROOT, 'web/builtin_plugins.js'), 'utf8');
  ok(!/game-qlwh/.test(builtin), '千恋万花插件本体不随包预装');
  ok(!/cx-sign/.test(builtin), '签到助手不在预装清单里');
  const embed = fs.readFileSync(path.join(ROOT, 'tools/embed_builtin.py'), 'utf8');
  ok(/BUILTIN\s*=\s*\[\]/.test(embed), '预装清单配置为空');

  // ---- ③ 原生签到页是新形态 ----
  const now = Math.floor(Date.now() / 1000);
  A.CFG.examView = 'sign';
  A.CX.state = 'ok';
  A.CX.data = {
    at: now, items: [],
    signs: [
      { course: '应用密码学', title: '签到', state: 'live',
        startAt: now - 60, endAt: now + 5 * 60, signed: false,
        url: 'https://mooc1.chaoxing.com/sign?courseId=1&classId=2&activeId=3' },
    ],
  };
  A.signPaint();
  await wait(30);
  const box = w.document.getElementById('cxSignBody');
  ok(!!box.querySelector('.sg-live'), '正在签的卡片是宿主自己画的');
  ok(!!box.querySelector('.sg-scanentry'), '顶部有「扫描签到二维码快速跳转」');
  ok(!!box.querySelector('.sg-rebtn[data-act="refresh"]'), '右边有一颗小刷新按钮');
  ok(!box.querySelector('#sgRefresh') && !/重新查一次/.test(box.textContent),
    '没有「重新查一次」了');
  const go = box.querySelector('.sg-live .sg-go');
  ok(!!go && go.textContent === '去签到', '那一场只有一颗「去签到」');

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();
