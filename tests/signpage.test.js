/* U122 回归（真实行为）：签到独立成一页，和学习通、中国大学 MOOC 并列。
 *
 * 用户原话：「把签到页和学习通还有中国大学 MOOC 并列」。
 *
 * 这条测试盯的是四件容易翻车的事：
 *   ① 一级导航真的有三颗，且「签到」点得进去（一页，不是弹层）；
 *   ② exOn() **不能**再把这个新视图删掉（U74 留过一句 `k !== 'sign'` 的清理，
 *      留着它等于每次进学习页都把签到从筛选表里抹掉，导航永远不出现）；
 *   ③ 老配置升级上来要补一次 sign，但用户自己取消之后不许再偷偷塞回去；
 *   ④ 正在签的要按「还剩多久」排，最急的在前；按钮文案只有一种「去签到」。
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

/* 「去签到」走 NativeApi.openWeb → Android.openWeb，这里记下来验地址。 */
const opened = [];
w.Android = new Proxy({
  openWeb(u, t) { opened.push(String(u)); },
  req: (id) => { setTimeout(() => w.__nativeDone(id, JSON.stringify({ status: 404, body: '' })), 0); },
  req2: (id) => { setTimeout(() => w.__nativeDone(id, JSON.stringify({ status: 404, body: '' })), 0); },
}, {
  get(t, k) {
    if (typeof k === 'symbol') return undefined;
    // 🔴 openWebEx 必须明确「没有」：兜底那句 return () => '' 会让它看起来存在，
    //    native.js 于是走 openWebEx 分支，测试就永远记不到 openWeb 被调过。
    if (k === 'openWebEx') return undefined;
    if (k in t) return t[k];
    return () => '';
  },
});

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('[OK] ' + m); } else { fail++; console.log('[FAIL] ' + m); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 60));
const $ = (s) => w.document.querySelector(s);

w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8') + '\n' + [
  'window.__t122 = {',
  '  get CFG() { return CFG; },',
  '  get CX() { return CX; },',
  '  KEY: KEY,',
  '  EX_VIEWS: EX_VIEWS,',
  '  EX_PRIMARY: EX_PRIMARY,',
  '  exOn: exOn,',
  '  setExamView: setExamView,',
  '  renderExamView: renderExamView,',
  '  signPaint: signPaint,',
  '  signAll: signAll,',
  '  renderCxSignBar: renderCxSignBar,',
  '  cxIsOldCourseName: cxIsOldCourseName,',
  '  cxCourseOff: cxCourseOff,',
  '  cxCourseOffCount: cxCourseOffCount,',
  '  get SG() { return SG; },',
  '  sgKeyOf: sgKeyOf,',
  '  sgLiveHtml: sgLiveHtml,',
  '  sgQuickRefresh: sgQuickRefresh,',
  '};',
].join('\n'));
const A = w.__t122;

/* 造一份签到数据：两场正在签（一场 9 分钟、一场 3 分钟）+ 两条历史（一签一漏）。 */
function mockSigns() {
  const now = Math.floor(Date.now() / 1000);
  return {
    at: now, items: [],
    signs: [
      { course: '应用密码学', title: '签到', state: 'live',
        startAt: now - 120, endAt: now + 9 * 60, signed: false, url: 'https://mooc1.chaoxing.com/sign' },
      { course: '马克思主义基本原理', title: '签退', state: 'live',
        startAt: now - 300, endAt: now + 3 * 60, signed: false, url: '' },
      { course: '数据结构', title: '签到', state: 'end',
        startAt: now - 3600 * 26, endAt: now - 3600 * 26 + 600, signed: true },
      { course: '大学英语', title: '签到', state: 'end',
        startAt: now - 3600 * 50, endAt: now - 3600 * 50 + 600, signed: false },
    ],
  };
}

(async () => {
  await wait(350);   // boot 的补画

  // ---- ① 视图表：签到是一级，不是二级、不是药丸 ----
  ok(A.EX_VIEWS.indexOf('sign') >= 0, 'EX_VIEWS 里有 sign');
  ok(A.EX_PRIMARY.join('|') === 'cx|mooc|sign',
    '一级并排的是 学习通 / 中国大学 MOOC / 签到：' + A.EX_PRIMARY.join('|'));

  // 老配置（没有 sign）升级上来：补一次，并记账
  A.CFG.exWidgets = ['cx', 'mooc', 'work', 'grade'];
  A.CFG.exMig = 0;
  let on = A.exOn();
  ok(on.indexOf('sign') >= 0, '老配置升级时自动补上「签到」，导航里才看得见');
  ok(A.CFG.exMig === 2, '迁移记了账（exMig=2），不会每次都补');
  // 用户自己取消之后，不许再偷偷塞回去
  A.CFG.exWidgets = ['cx', 'mooc'];
  ok(A.exOn().indexOf('sign') < 0, '用户取消勾选后不会被自动塞回来');
  // 🔴 回归线：U74 那句 `k !== 'sign'` 只要还在，这一条必然红
  A.CFG.exWidgets = ['cx', 'mooc', 'sign', 'work', 'grade'];
  ok(A.exOn().indexOf('sign') >= 0, 'exOn() 不再把 sign 删掉（U74 留下的清理已拆）');

  // ---- ② 导航三颗，点「签到」进整页 ----
  A.CFG.examView = 'cx';
  A.renderExamView();
  await wait(30);
  const nav = w.document.getElementById('exNav');
  const prime = Array.prototype.map.call(nav.querySelectorAll('.exnav-p'),
    (b) => b.textContent);
  ok(prime.join('|') === '学习通|中国大学 MOOC|签到', '导航上三颗并列：' + prime.join('|'));

  const signBtn = nav.querySelector('[data-view="sign"]');
  ok(!!signBtn, '导航里有「签到」这颗');
  signBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await wait(40);
  ok(A.CFG.examView === 'sign', '点了之后当前视图就是 sign');
  ok(w.document.getElementById('exViewSign').hidden === false,
    '签到有自己的整页（#exViewSign 显示出来）');
  ok(w.document.getElementById('exViewCx').hidden === true, '学习通那一块收起来了');
  // 导航是重画 innerHTML 的，点击前抓到的那个节点已经脱离文档 —— 重新查一次。
  const onBtn = nav.querySelector('[data-view="sign"]');
  ok(!!onBtn && onBtn.classList.contains('on'), '「签到」这颗是选中态（深底）');

  // ---- ③ 没连学习通时：只说一句话，给一颗按钮 ----
  A.CX.state = 'none';
  A.signPaint();
  await wait(20);
  const box = w.document.getElementById('cxSignBody');
  ok(/签到要连上学习通/.test(box.textContent), '没连学习通时写清「签到要连上学习通」');
  ok(!!w.document.getElementById('sgGoCx'), '给一颗「去连学习通」，不是一句干等的话');
  // 没连着的时候不该摆「现在没有要签的」—— 那是另一件事
  ok(!/现在没有要签的/.test(box.textContent), '没连上时不说「没有要签的」（会让人以为真没有）');

  // ---- ④ 有数据：两张正在签 + 历史 ----
  A.CX.state = 'ok';
  A.CX.data = mockSigns();
  A.signPaint();
  await wait(30);
  const cards = box.querySelectorAll('.sg-live');
  ok(cards.length === 2, '两场正在签各一张卡：' + cards.length);
  // 最急的排最前（剩 3 分钟的那场在 9 分钟前面）
  ok(/马克思主义基本原理/.test(cards[0].textContent),
    '最急的排最前：' + cards[0].querySelector('.sg-course').textContent);
  ok(/还剩 3 分钟/.test(cards[0].textContent), '卡上写了还剩多久：' + cards[0].textContent.slice(0, 40));
  ok(/签退/.test(cards[0].textContent), '标题不是「签到」时补上（签退要说清楚）');

  // 2026-12-01：下拉那一套撤掉，改成顶部右边一颗看得见的小刷新。
  ok(!/重新查一次/.test(box.textContent), '不再有「重新查一次」');
  const top = box.querySelector('.sg-toprow');
  ok(!!top && !!top.querySelector('.sg-scanentry'),
    '顶部一行：左边是「扫描签到二维码快速跳转」');
  const reb = top.querySelector('.sg-rebtn[data-act="refresh"]');
  ok(!!reb, '右边有一颗小刷新按钮');
  ok(!box.querySelector('#sgPtr'), '下拉那个圆盘没了（页面不再留一块空位）');
  ok(!box.querySelector('.sg-pull'), '不再有那行「下拉刷新」干字');

  const goAll = box.querySelectorAll('.sg-live .sg-go[data-act="meta"]');
  ok(goAll.length === 2 &&
     goAll[0].textContent === '去签到' && goAll[1].textContent === '去签到',
    '两场各一颗「去签到」，文案一致：' + goAll.length);

  // 点「去签到」：先问这一场是哪一种，再按类型决定签 / 扫码 / 开原页。
  // 这套 mock 的请求一律 404，所以走到「问不到详情就退回学习通」那条路。
  opened.length = 0;
  goAll[1].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await wait(80);
  ok(opened.length === 1 && /chaoxing\.com\/sign/.test(opened[0]),
    '问不到详情时退回那一场的原页，而不是停在原地：' + opened[0]);
  // 没有直达地址的那一场：落到学习通首页，也同样不停在原地。
  // （重画换过 DOM，节点要重新取 —— 老节点已经脱离文档）
  opened.length = 0;
  const goCx2 = box.querySelectorAll('.sg-live .sg-go[data-act="meta"]')[0];
  goCx2.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await wait(80);
  ok(opened.length === 1 && /chaoxing\.com/.test(opened[0]),
    '没地址的那场落到学习通：' + opened[0]);
  ok(A.CFG.examView === 'sign', '点完人仍留在签到这一页（不被拽走）');

  // ---- ⑦ 历史：签过的、漏掉的都在，漏的标出来 ----
  A.setExamView('sign');
  await wait(40);
  A.CX.data = mockSigns();
  A.signPaint();
  await wait(30);
  const hist = box.querySelector('.sg-hist');
  ok(!!hist, '有「最近的签到」那一块');
  ok(/数据结构/.test(hist.textContent) && /已签到/.test(hist.textContent),
    '签过的那条写着「已签到」');
  ok(/大学英语/.test(hist.textContent), '没签的那条也在（漏了哪次要看得见）');
  ok(!!hist.querySelector('.cx-sstate.miss'), '没签的那条用红字标出来（.miss）');
  // 收起：点一下头部，列表就收上去，再点回来。
  const fold = hist.querySelector('.sg-fold');
  ok(!!fold && /最近的签到/.test(fold.textContent), '「最近的签到」头部就是收起开关');
  fold.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await wait(30);
  const hist2 = box.querySelector('.sg-hist');
  ok(!!hist2.querySelector('.sg-fold[aria-expanded="false"]'), '点一下收起来了');
  ok(!hist2.querySelector('.cx-srows'), '收起后列表不画了');
  ok(/已收起/.test(hist2.textContent), '收起来时写了几条');
  hist2.querySelector('.sg-fold').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await wait(30);
  ok(!!box.querySelector('.sg-hist .cx-srows'), '再点一下又展开了');

  // ---- ⑧ 签到这一页不再重复挂学习页顶上那条 ----
  A.CFG.examView = 'sign';
  A.renderCxSignBar();
  ok(w.document.getElementById('cxSignBar').hidden === true,
    '签到整页里不再重复顶一条「正在签到」');

  // ---- ⑨ 学习通那一页里不再有「签到」这颗药丸（U122 用户：「把这个删了」）----
  A.CFG.cxKind = 'all';
  A.CFG.cxKindTouched = false;
  A.CX.state = 'ok';
  A.CX.data = {
    at: Math.floor(Date.now() / 1000),
    items: [{ kind: 'work', title: '作业一', course: '应用密码学' }],
    signs: mockSigns().signs,
  };
  A.setExamView('cx');
  await wait(40);
  const cats = w.document.getElementById('cxCats');
  ok(!!cats, '有待办时分类药丸行在');
  ok(!cats.querySelector('[data-kind="sign"]'),
    '分类药丸里没有「签到」了：' +
    Array.prototype.map.call(cats.querySelectorAll('.cx-cat'), (b) => b.textContent).join('/'));
  ok(!w.document.querySelector('#cxBody .cx-signcard'),
    '学习通页不再叠一张签到卡（签到就是那一页）');
  // 老配置里存过 cxKind='sign'：不能卡在一个再也点不出来的空视图上
  A.CFG.cxKind = 'sign';
  A.CFG.cxKindTouched = false;
  A.setExamView('cx');
  await wait(40);
  ok(!!w.document.getElementById('cxCats'), '老的 cxKind=sign 落回「全部」，不是空视图');

  // ---- ⑩ 全空：说清「现在没有要签的」，不给一张白页 ----
  A.CX.data = { at: Math.floor(Date.now() / 1000), items: [], signs: [] };
  A.signPaint();
  await wait(20);
  ok(/现在没有要签的/.test(box.textContent), '没有任何签到时说清「现在没有要签的」');
  ok(/还没有签到记录/.test(box.textContent), '一条记录都没有时也不留白');

  // ---- ⑪ 往届课默认不查：按课名学年前缀认，点开过的照常查 ----
  const nowY = new Date().getFullYear();
  const yy = String(nowY % 100 - 1).padStart(2, '0');
  const cur = String(nowY % 100).padStart(2, '0');
  ok(A.cxIsOldCourseName(yy + '-26-2 大学物理') === true, '「' + yy + '」开头的课算往届');
  ok(A.cxIsOldCourseName('20' + yy + '-26-2 大学物理') === true, '四位写法也认');
  ok(A.cxIsOldCourseName(cur + '1学期 线性代数(工)') === false, '今年开头的课不算往届');
  ok(A.cxIsOldCourseName('大学英语' + yy + '周年') === false, '只看开头，名字中间出现年份不算');
  A.CFG.cxSkip = [];
  A.CFG.cxAllowOld = [];
  ok(A.cxCourseOff('k1', yy + '-26-2 大学物理') === true, '往届课默认就是「不查」');
  A.CFG.cxAllowOld = ['k1'];
  ok(A.cxCourseOff('k1', yy + '-26-2 大学物理') === false, '在屏蔽课程里点开之后照常查');
  A.CFG.cxAllowOld = [];
  A.CFG.cxSkip = ['k2'];
  ok(A.cxCourseOff('k2', cur + '1学期 线性代数(工)') === true, '本学期的课手动屏蔽也生效');
  A.CFG.cxSkip = [];

  // ---- ⑫ App 内只留扫码签到；手势 / 签到码 / 位置 / 拍照全去学习通 ----
  // 2026-12-01 用户：「把手势签到删了，普通签到也不要，除了扫码签到，
  // 其他全都跳转学习通软件」。
  const now3 = Math.floor(Date.now() / 1000);
  const codeIt = { course: '应用密码学', title: '签到', state: 'live',
    startAt: now3 - 60, endAt: now3 + 3600, signed: false, url: '' };
  const ck = A.sgKeyOf(codeIt);
  A.SG.meta[ck] = { otherId: '5', activeId: '9001', courseId: 'c1', classId: 'k1', fid: '1' };
  const h5 = A.sgLiveHtml(codeIt);
  ok(!/data-f="code"/.test(h5) && !/data-act="signcode"/.test(h5),
    '签到码不再在 App 里输（输入框和按钮都撤了）');
  ok(/data-act="web"/.test(h5) && /去学习通/.test(h5), '签到码这一类去学习通');

  const gestIt = { course: '数据结构', title: '签到', state: 'live',
    startAt: now3 - 60, endAt: now3 + 3600, signed: false, url: '' };
  const gk = A.sgKeyOf(gestIt);
  A.SG.meta[gk] = { otherId: '3', activeId: '9002', courseId: 'c2', classId: 'k2', fid: '1' };
  const h3 = A.sgLiveHtml(gestIt);
  ok(!/sg-gdraw|sg-gpad|sg-gdot/.test(h3), '手势画板整套删掉了');
  ok(/去学习通/.test(h3) && /data-act="web"/.test(h3), '手势签到去学习通');
  const src = fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8');
  ok(src.indexOf('function sgGestPanel') < 0 && src.indexOf('sgGestHitPt') < 0,
    '源码里手势那套函数全删了');
  ok(/data-act="gsign"/.test(src) === false, '不再挂「手势签到」按钮');

  // 普通点击签到也不要了：这一类也去学习通。
  const plainIt = { course: '线性代数', title: '签到', state: 'live',
    startAt: now3 - 60, endAt: now3 + 3600, signed: false, url: '' };
  const pk = A.sgKeyOf(plainIt);
  A.SG.meta[pk] = { otherId: '1', activeId: '9004', courseId: 'c4', classId: 'k4', fid: '1' };
  const h1 = A.sgLiveHtml(plainIt);
  ok(/去学习通/.test(h1) && !/data-act="sign" /.test(h1), '普通签到也去学习通（卡上不再有直接签的按钮）');

  // 二维码仍然留在 App 里：扫 / 粘 / 签三步。
  const qrIt = { course: '大学物理', title: '签到', state: 'live',
    startAt: now3 - 60, endAt: now3 + 3600, signed: false, url: '' };
  const qk = A.sgKeyOf(qrIt);
  A.SG.meta[qk] = { otherId: '2', activeId: '9005', courseId: 'c5', classId: 'k5', fid: '1' };
  const hq = A.sgLiveHtml(qrIt);
  ok(/data-act="signqr"/.test(hq) && /data-act="scan"/.test(hq),
    '二维码这一支还在 App 里签（扫码 + 粘码 + 签到）');

  // 拍照 / 位置也去学习通 —— 但要说清为什么。
  const photoIt = { course: '大学英语', title: '签到', state: 'live',
    startAt: now3 - 60, endAt: now3 + 3600, signed: false, url: '' };
  const phk = A.sgKeyOf(photoIt);
  A.SG.meta[phk] = { otherId: '0', activeId: '9003', courseId: 'c3', classId: 'k3', fid: '1' };
  const h0 = A.sgLiveHtml(photoIt);
  ok(/去学习通/.test(h0) && /拍照/.test(h0), '拍照签到去学习通，并写明是拍照');

  // ---- ⑬ 已经签到的沉到「最近的签到」，不占顶上的位置 ----
  A.CX.data = { at: now3, items: [], signs: [
    { course: '应用密码学', title: '签到', state: 'live',
      startAt: now3 - 60, endAt: now3 + 600, signed: false, url: '' },
    { course: '高等数学', title: '签到', state: 'live',
      startAt: now3 - 60, endAt: now3 + 900, signed: true, url: '' },
  ] };
  A.signPaint();
  await wait(30);
  const liveNow = box.querySelectorAll('.sg-live');
  ok(liveNow.length === 1, '顶部只剩没签的那一场：' + liveNow.length);
  ok(/应用密码学/.test(liveNow[0].textContent), '留下的是没签的那一场');
  const histNow = box.querySelector('.sg-hist');
  ok(!!histNow && /高等数学/.test(histNow.textContent), '签完的那一场沉到「最近的签到」里');

  // ---- ⑭ 刷新按钮走「只看签到」的快扫，不再整轮拖作业 ----
  const nat = fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8');
  ok(/path === '\/api\/cx\/signscan'/.test(nat), '有「只看签到」那条快接口');
  ok(/async function cxSignFastScan/.test(nat), '快扫是单门课一个请求，不是四发');
  ok(/CX_SIGN_FAST_MAX/.test(nat), '快扫有门数上限，不会一次拖几十门');
  // 两段式：签到那一遍在 scanOne 之前跑
  const p1 = nat.indexOf('先看签到 · 第 ');
  const p2 = nat.indexOf('async function scanOne');
  ok(p1 > 0 && p2 > 0 && p1 < p2, '整轮扫描里签到那一段排在作业之前');
  ok(/var aRows = preAct\[ckey\]/.test(nat), '第二阶段复用第一段的活动列表，不重复发请求');

  // ---- ⑮ 顶上的「正在扫描」只在查签到时出现，扫完就收 ----
  A.CX.data = mockSigns();
  A.SG.refreshing = true;
  A.SG.qbusy = true;
  A.signPaint();
  await wait(20);
  ok(/正在扫描/.test(box.textContent), '查签到时顶上说「正在扫描」');
  const rebOn = box.querySelector('.sg-rebtn.on');
  ok(!!rebOn && rebOn.disabled, '右边那颗刷新这时转着、且点不动');
  A.SG.refreshing = false;
  A.SG.qbusy = false;
  A.signPaint();
  await wait(20);
  ok(!/正在扫描/.test(box.textContent), '扫完就不显示了');
  ok(!/正在看学习通/.test(box.textContent), '不再报「正在看学习通 · 第几门」（那一趟是学习通页的事）');

  // ---- ⑯ 屏蔽课程：按原顺序从新到旧，不再给往届贴标签 ----
  const appSrc = fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8');
  ok(!/cx-oldtag/.test(appSrc), '课程表里不再有「往届」小标签');
  ok(!/list\.sort\(\(a, b\) => \(b\.old/.test(appSrc), '不再把往届挑到最前面（保持新到旧的原排布）');

  // ---- ⑰ 更新日志：1.0.7 并进 1.0.8；1.0.9 测试版有自己的单独一条 ----
  ok(appSrc.indexOf("v: '1.0.9'") >= 0, '更新日志里有单独的 1.0.9 一条');
  ok(appSrc.indexOf("v: '1.0.7'") < 0, '1.0.7 那条已经并进 1.0.8，不再单列');
  ok((appSrc.match(/v: '1\.0\.8'/g) || []).length === 1, '1.0.8 只有一条：' +
    (appSrc.match(/v: '1\.0\.8'/g) || []).length);
  ok(/签到这一页只查签到/.test(appSrc), '速度那条把签到快查写进去了');

  // ---- ⑱ 签到通知：后台扫到正在签的那一场，单独弹一条 ----
  ok(/function bgSignLive/.test(appSrc), '后台那一轮会顺手看有没有正在签的');
  ok(/hyt_auto_sign/.test(appSrc), '同一场只提醒一次（记在本机）');
  ok(/signNew: sg\.signNew/.test(appSrc) && /signCourse: sg\.signCourse/.test(appSrc),
    '把「哪一门 / 还剩多久」一起交给原生');
  const autoJob = fs.readFileSync(path.join(ROOT, 'android/src/com/jxufe/jiangcaitong/AutoJob.java'), 'utf8');
  ok(/Notify\.show\(this, "sign", Notify\.ID_SIGN/.test(autoJob), '后台发现了就弹「有签到正在进行」');
  const notifyJava = fs.readFileSync(path.join(ROOT, 'android/src/com/jxufe/jiangcaitong/Notify.java'), 'utf8');
  ok(/CH_SIGN/.test(notifyJava) && /IMPORTANCE_HIGH/.test(notifyJava),
    '签到通知单独一档、重要性高（会响）');
  ok(/signNew: sg\.signNew \|\| 0, signCourse: sg\.signCourse/.test(appSrc),
    '本机第一次跑（还没记过任何项）也要报签到，不能被「第一次不报新的」吞掉');

  // ---- ⑲ 顶部不再留一块空白（那段空的原来就是下拉圆盘的占位） ----
  const cssSrc = fs.readFileSync(path.join(ROOT, 'web/app.css'), 'utf8');
  ok(!/\.sg-ptr/.test(cssSrc) && !/\.sg-ic\b/.test(cssSrc), '占位那块（.sg-ptr/.sg-ic）的样式删干净了');
  ok(/\.sg-toprow/.test(cssSrc) && /\.sg-rebtn/.test(cssSrc), '改成一行：扫码 + 小刷新');

  // ---- ⑳ 查签到要有进度条；补作业那一段不显示（2026-12-01） ----
  A.CX.state = 'ok';
  A.CX.data = mockSigns();
  A.CFG.examView = 'sign';
  // 整轮第一段：先看签到
  A.CX.scan = { state: 'scanning', phase: '先看签到 · 第 2/5 门', i: 1, n: 5, course: '高等数学' };
  A.signPaint();
  ok(!!$('#cxSignBody .sg-prog'), '整轮第一段「先看签到」时，签到页有进度条');
  ok(/第 2\/5 门/.test($('#cxSignBody').textContent), '进度写着第几门 / 一共几门');
  ok(/高等数学/.test($('#cxSignBody .sg-prog').textContent), '进度里写着正在查哪门课');
  // 整轮第二段：补作业 / 考试 ⇒ 签到页不显示进度
  A.CX.scan = { state: 'scanning', phase: '作业 · 考试 · 课堂活动', i: 1, n: 5, course: '高等数学' };
  A.signPaint();
  ok(!$('#cxSignBody .sg-prog'), '第二段查作业时，签到页没有进度条');
  // 快扫（点右边小刷新）：进度走 scan.sign
  A.CX.scan = { state: 'idle', sign: { i: 2, n: 6, course: '线性代数' } };
  A.SG.qbusy = true; A.SG.refreshing = true;
  A.signPaint();
  ok(!!$('#cxSignBody .sg-prog') && /第 3\/6 门/.test($('#cxSignBody').textContent),
    '快扫也有进度条（第几门 / 一共几门）');
  A.SG.qbusy = false; A.SG.refreshing = false;
  A.CX.scan = null;
  const nativeSrc = fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8');
  ok(/CX_SIGN_PROG/.test(nativeSrc) && /sign: CX_SIGN_PROG\.n/.test(nativeSrc),
    '快扫进度单独一份，随状态一起交给界面');

  // ---- ㉑ 查成了就收掉「登录态过期」横幅（2026-12-01） ----
  A.SG.msg = '学习通登录态过期了，去「学习通」那一页重连';
  A.SG.msgBad = true; A.SG.retry = 1;
  A.signPaint();
  ok(/登录态过期/.test($('#cxSignBody').textContent), '失败横幅先挂上（造场景）');
  const realHandle = w.NativeApi.handle;
  w.NativeApi.handle = async (p, b) => {
    if (p === '/api/cx/signscan') return { ok: true, at: Math.floor(Date.now() / 1000), signs: [] };
    return realHandle(p, b);
  };
  await A.sgQuickRefresh();
  w.NativeApi.handle = realHandle;
  ok(A.SG.msg === '' && !A.SG.msgBad && A.SG.retry === 0, '重新查成了，失败横幅收掉');
  ok(!/登录态过期/.test($('#cxSignBody').textContent), '页面上也不再显示过期');
  ok(/!\(SG\.msgBad && SG\.retry\)/.test(appSrc),
    '挂着过期横幅时进签到页必须真查一次，不吃 20 分钟缓存');
  ok(/整轮查成了 ⇒ 会话是活的/.test(appSrc), '整轮扫描查成也会收掉那条横幅');


  process.exit(fail ? 1 : 0);
})();
