/* AI 查作业（2026-11-30）：学习通待办接给 get_homework。
 * 判据只看行为：默认只列没交的（含过点未交）、按截止排序、可按课过滤、
 * include_done 才带已完成；没绑定 / 没扫过时给人话，不装查过。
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
w.Android = new Proxy({ req: () => {}, req2: () => {} }, {
  get(t, k) {
    if (typeof k === 'symbol') return undefined;
    if (k in t) return t[k];
    return () => '';
  },
});

w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/ai.js'), 'utf8'));
// 接住 app.js 注册进来的工具表，直接调实现，不走模型。
w.eval('window.__origReg = AI.registerTools;' +
  'AI.registerTools = function (t) { window.__aiTools = t; return window.__origReg(t); };');
w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8') +
  '\n;window.__setCX = function (st, data) { CX.state = st; CX.data = data; };');

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { console.log('[OK] ' + name); pass++; }
  else { console.log('[FAIL] ' + name + ' :: ' + (detail || '')); fail++; }
};

setTimeout(async () => {
  const T = w.__aiTools || {};
  check('get_homework 注册进了工具表', typeof T.get_homework === 'function');
  const get = T.get_homework;

  // ① 没绑定 / 没扫过：给人话
  w.__setCX('none', null);
  let r = await get({});
  check('没绑定说去登录', /绑定|登录/.test(r.text), r.text);
  w.__setCX('ok', null);
  r = await get({});
  check('没扫过说去学习页查一遍', /还没扫过/.test(r.text), r.text);

  // ② 正常数据
  const now = Date.now() / 1000;
  w.__setCX('ok', { at: now - 600, items: [
    { kind: 'work', course: '密码学', title: 'RSA大作业', endAt: now + 2 * 86400, state: 'todo' },
    { kind: 'work', course: '线性代数', title: '第五章习题', endAt: now + 86400, state: 'todo' },
    { kind: 'work', course: '密码学', title: '过期那份', endAt: now - 86400, state: 'todo' },
    { kind: 'work', course: '大学物理', title: '已交报告', endAt: now - 3600, state: 'done' },
    { kind: 'sign', course: '密码学', title: '课堂签到', state: 'live' },
    { kind: 'quiz', course: '线性代数', title: '随堂练', leftMin: 30, state: 'todo' },
  ] });
  r = await get({});
  check('列出了没交的作业', r.text.indexOf('RSA大作业') >= 0 && r.text.indexOf('第五章习题') >= 0, r.text);
  check('过点未交单独标出来', /过期那份.*已截止还没交/.test(r.text), r.text);
  check('已完成的不掺进来', r.text.indexOf('已交报告') < 0, r.text);
  check('签到不掺进来', r.text.indexOf('课堂签到') < 0, r.text);
  check('按截止时间排序', r.text.indexOf('第五章习题') < r.text.indexOf('RSA大作业'), r.text);
  check('带数据时效', /10 分钟前/.test(r.text), r.text);

  // ③ include_done / 按课过滤 / 空列表
  r = await get({ include_done: true });
  check('include_done 才带已完成', /已交报告.*已完成/.test(r.text), r.text);
  r = await get({ course: '密码学' });
  check('按课过滤', r.text.indexOf('RSA大作业') >= 0 && r.text.indexOf('第五章习题') < 0, r.text);
  w.__setCX('ok', { items: [] });
  r = await get({});
  check('空列表说都交完了', /没有要交/.test(r.text), r.text);

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
}, 450);