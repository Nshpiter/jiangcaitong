/* 学习通扫描双工提速（2026-11-30）。
 * 判据只看行为：
 *   · 任意两发请求的间距 ≥ 全局节流（槽位预约，并发也不连发）；
 *   · 双工时两门课同时在飞（真的并行了），整轮明显快于串行，且每门课只扫一次；
 *   · cx.pipeOff=1 时退回单工（撞过风控的保守档）；
 *   · 撞 202 立刻整轮停手：记 15 分钟冷静期 + 降单工，冷静期内再点一个请求都不发。
 * 用缩小版常量（60/160/40）跑机制，不测真实秒数。
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'web/native.js'), 'utf8');
const HEX32 = 'abcdef0123456789abcdef0123456789';
const coursesJson = { channelList: Array.from({ length: 6 }, (_, i) => ({
  cpi: 'cpi' + i,
  content: { id: 'class' + i, cpi: 'cpi' + i,
    course: { data: [{ id: 'course' + i, name: '课程' + i, belongSchoolId: '100' }] } }
})) };

function makeEnv(opts) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>',
    { url: 'http://localhost/', pretendToBeVisual: true, runScripts: 'outside-only' });
  const w = dom.window;
  const rec = { starts: [], urls: [], inflight: 0, maxInflight: 0 };
  const RTT = opts.rtt || 150;
  function fire(id, url) {
    rec.starts.push(Date.now());
    rec.urls.push(url);
    rec.inflight++;
    rec.maxInflight = Math.max(rec.maxInflight, rec.inflight);
    let resp;
    if (url.indexOf('backclazzdata') >= 0) {
      resp = { status: 200, url, body: JSON.stringify(coursesJson) };
    } else if (url.indexOf('stucoursemiddle') >= 0) {
      resp = { status: 200, url: url + '&enc=' + HEX32,
               body: '<input id="workEnc" value="' + HEX32 + '">' };
    } else if (url.indexOf('/work/list') >= 0) {
      resp = { status: opts.busyWork ? 202 : 200, url, body: '<html></html>' };
    } else if (url.indexOf('exam-list') >= 0) {
      resp = { status: 200, url, body: '<html></html>' };
    } else if (url.indexOf('activelist') >= 0) {
      resp = { status: 200, url, body: JSON.stringify({ result: 1, data: { activeList: [] } }) };
    } else {
      resp = { status: 200, url, body: '{}' };
    }
    setTimeout(() => { rec.inflight--; w.__nativeDone(id, JSON.stringify(resp)); }, RTT);
  }
  const android = {
    req: (id, m, url) => fire(id, url),
    req2: (id, m, url) => fire(id, url),
    wake: (id, ms) => { setTimeout(() => w.__bgWake(id), ms); },
    cxHasLogin: () => true,
    cxLoad: () => '', cxLoadCookies: () => {}, cxSave: () => {}, cxDumpCookies: () => '[]',
  };
  w.Android = new Proxy(android, {
    get(t, k) {
      if (typeof k === 'symbol') return undefined;
      if (k in t) return t[k];
      return () => '';
    }
  });
  if (opts.pipeOff) w.localStorage.setItem('cx.pipeOff', '1');
  let src = SRC;
  if (opts.fast) {
    src = src.replace('var CX_REQ_GAP = 480;', 'var CX_REQ_GAP = 60;')
             .replace('var CX_GAP = 1300;', 'var CX_GAP = 160;')
             .replace('var CX_JITTER = 350;', 'var CX_JITTER = 40;');
  }
  w.eval(src);
  return { w, rec };
}

async function waitScan(w, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const st = await w.NativeApi.handle('/api/cx/status', {});
    const s = st && st.scan;
    if (s && s.state !== 'scanning') return s;
    await new Promise((r) => setTimeout(r, 60));
  }
  return null;
}
const minGap = (ts) => {
  let m = Infinity;
  for (let i = 1; i < ts.length; i++) m = Math.min(m, ts[i] - ts[i - 1]);
  return m;
};

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { console.log('[OK] ' + name); pass++; }
  else { console.log('[FAIL] ' + name + ' :: ' + (detail || '')); fail++; }
};

(async () => {
  // ① 双工：并行、不连发、每门只扫一次、整轮快于串行
  {
    const { w, rec } = makeEnv({ fast: true });
    const t0 = Date.now();
    const r = await w.NativeApi.handle('/api/cx/scan', {});
    check('扫描启动', r && r.ok && r.started);
    const s = await waitScan(w, 15000);
    const elapsed = Date.now() - t0;
    check('整轮跑完', s && s.state === 'done', JSON.stringify(s));
    check('6 门课都扫到', s && s.i === 6, JSON.stringify(s));
    const metas = rec.urls.filter((u) => u.indexOf('stucoursemiddle') >= 0).length;
    check('每门课只扫一次（不重领）', metas === 6, 'meta 请求 ' + metas);
    // 槽位间距 60ms；node 定时器有几毫秒抖动，真连发会是 ~0ms。
    // 生产间距是 480ms，这点抖动按比例可忽略 —— 这里抓的是「同一刻一起发」。
    check('任意两发间距 ≥ 节流（无连发）', minGap(rec.starts) >= 40,
      '最小间距 ' + minGap(rec.starts) + 'ms');
    check('两门课同时在飞（真并行）', rec.maxInflight >= 2, '峰值 ' + rec.maxInflight);
    // 串行约 6×(4×150+180)=4.7s；双工应明显更快
    check('整轮明显快于串行', elapsed < 3600, elapsed + 'ms');
  }

  // ② 撞过风控的保守档：单工，不再并行
  {
    const { w, rec } = makeEnv({ fast: true, pipeOff: true });
    await w.NativeApi.handle('/api/cx/scan', {});
    const s = await waitScan(w, 15000);
    check('单工档也能跑完', s && s.state === 'done', JSON.stringify(s));
    check('单工档不并行', rec.maxInflight === 1, '峰值 ' + rec.maxInflight);
  }

  // ③ 撞 202：立刻停手 + 冷静期 + 降单工；冷静期内再点不发请求
  {
    const { w, rec } = makeEnv({ fast: true, busyWork: true });
    await w.NativeApi.handle('/api/cx/scan', {});
    const s = await waitScan(w, 15000);
    check('撞 202 整轮报错停手', s && s.state === 'error' && s.kind === 'busy', JSON.stringify(s));
    check('没有挨个去撞墙（请求数很少）', rec.urls.length < 12, rec.urls.length + ' 发');
    const bu = Number(w.localStorage.getItem('cx.busyUntil') || 0);
    check('记了 15 分钟冷静期', bu > Date.now() / 1000 + 800, 'busyUntil=' + bu);
    check('降成单工档', w.localStorage.getItem('cx.pipeOff') === '1');
    const n0 = rec.urls.length;
    const r2 = await w.NativeApi.handle('/api/cx/scan', {});
    check('冷静期内再点：拒绝且一个请求不发', r2 && r2.ok === false && r2.kind === 'busy'
      && rec.urls.length === n0, JSON.stringify(r2));
  }

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();