/* 崩溃留痕 + 复制诊断（2026-11-30，#7）。
 * 判据只看行为：
 *   · JS 未捕获错误 / Promise 拒绝会写进本机环形日志（ERR 前缀，带页面和行号）；
 *   · diagText 里有版本、原生崩溃堆栈（读 Android.crashLog）、最近日志；
 *   · 「关于」弹层里有「复制诊断信息」，点了整段进剪贴板。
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
  req: () => {}, req2: () => {},
  crashLog: () => 'java.lang.RuntimeException: boom\n  at MainActivity.java:88',
}, {
  get(t, k) {
    if (typeof k === 'symbol') return undefined;
    if (k in t) return t[k];
    return () => '';
  },
});

w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8') +
  '\n;window.__diagText = diagText; window.__appLogText = appLogText;');

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { console.log('[OK] ' + name); pass++; }
  else { console.log('[FAIL] ' + name + ' :: ' + (detail || '')); fail++; }
};

setTimeout(() => {
  // ① 未捕获错误进日志
  w.eval("window.dispatchEvent(new ErrorEvent('error', " +
    "{ message: '测试出错', filename: 'http://localhost/app.js', lineno: 123 }))");
  let log = w.__appLogText();
  check('JS 错误写进本机日志（ERR 前缀）', /ERR .*测试出错/.test(log), log.slice(-200));
  check('错误带页面和文件行号', /ERR schedule .*@app\.js:123/.test(log), log.slice(-200));

  // ② Promise 拒绝也留痕
  w.eval("var ev = new Event('unhandledrejection'); ev.reason = new Error('异步炸了'); " +
    'window.dispatchEvent(ev);');
  log = w.__appLogText();
  check('Promise 拒绝写进日志', /ERR .*Promise .*异步炸了/.test(log), log.slice(-200));

  // ③ 诊断全文：版本 + 原生崩溃 + 最近日志
  const diag = w.__diagText();
  check('诊断带版本号', /v\d+\.\d+\.\d+ \(code \d+\)/.test(diag), diag.slice(0, 80));
  check('诊断带原生崩溃堆栈', diag.indexOf('RuntimeException: boom') >= 0);
  check('诊断带最近日志', diag.indexOf('测试出错') >= 0);

  // ④ 关于弹层里的按钮：点了整段进剪贴板
  w.document.getElementById('rowFb').click();
  const btn = w.document.getElementById('aboutDiagBtn');
  check('关于里有「复制诊断信息」', !!btn);
  w.__copied = '';
  w.document.execCommand = function () {
    const ta = w.document.querySelector('textarea');
    w.__copied = ta ? ta.value : '';
    return true;
  };
  if (btn) btn.click();
  check('点按钮复制的就是诊断全文', w.__copied && w.__copied.indexOf('boom') >= 0 &&
    w.__copied.indexOf('测试出错') >= 0, String(w.__copied).slice(0, 80));

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
}, 450);