/* 内置跑步面板「千恋万花」v2（2026-11-30）。
 *
 * 这一版不再装第二个 App：卡片点开是一整页，认证 / 开跑 / 同步成绩都走
 * AndroidCg 这个原生对象。坏掉的表现都在真机上、都不报错：
 *   · 卡片点开是空白页（page.html 抛了）
 *   · 点了「学校认证并开始」什么都不发生（方法名写错）
 *   · 老版本没有 AndroidCg 时整页白掉（没判 nullptr）
 *   · 距离输入被每秒重画清掉（没把值存下来）
 *
 * 所以这里用 jsdom 把 app.js 整份跑起来，装一个假 AndroidCg，盯这四件事。
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

/* 千恋万花插件文件 → 一份「随包预装」清单的等价物。
 * 不读 web/builtin_plugins.js 了：那一版按用户要求清空，插件不进包；
 * 但插件代码本身还得测，所以直接从 plugins/game-qlwh/1.0.1.js 拼。
 * 🔴 src 要原样塞进去：pluginParse 吃的是 code 字段里的源码。 */
function qlwhManifest() {
  const src = fs.readFileSync(path.join(ROOT, 'plugins/game-qlwh/1.0.1.js'), 'utf8');
  return 'window.__BUILTIN_PLUGINS__ = ' + JSON.stringify({
    'game-qlwh': { name: '千恋万花', tag: '打卡', ver: '1.0.1', code: 1, src: src },
  }) + ';';
}

function boot(fake) {
  const dom = new JSDOM(fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8'),
    { url: 'http://localhost/', pretendToBeVisual: true, runScripts: 'outside-only' });
  const w = dom.window;
  w.matchMedia = () => ({
    matches: false, media: '', addListener() {}, removeListener() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; },
  });
  w.scrollTo = () => {};

  const calls = [];
  if (fake !== null) {
    w.AndroidCg = {
      status() {
        calls.push(['status']);
        return JSON.stringify(fake.status || { has: false, state: 'idle', pct: 0, msg: '' });
      },
      login() { calls.push(['login']); return ''; },
      perms() { calls.push(['perms']); return ''; },
      overlayStatus() { return '1'; },
      overlay() { calls.push(['overlay']); return '1'; },
      stop() { calls.push(['stop']); return ''; },
      run(km) { calls.push(['run', km]); return ''; },
      runPath(km, path) { calls.push(['runPath', km, path]); return ''; },
      stats(kind) {
        calls.push(['stats', kind]);
        return JSON.stringify(fake.stats || {
          ok: true, at: 1764500000,
          data: { totalExerciseCount: 18, countArr: [2.8, 3.2, 2.6] },
        });
      },
      logout() { calls.push(['logout']); return ''; },
      pickImage() { calls.push(['pickImage']); return ''; },
      clearImage() { calls.push(['clearImage']); w.__imgCleared = true; return ''; },
      image(mode) {
        calls.push(['image', mode]);
        if (w.__imgCleared) return '';
        return mode === 'new' ? '' : (fake.image || '');
      },
    };
  }

  w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
  // 2026-11-30：千恋万花不再随包预装（web/builtin_plugins.js 是空的），
  // 但插件文件还在仓库里 —— 测试自己按源码拼一份清单喂进去，验的还是插件本身。
  w.eval(qlwhManifest());
  w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8') + '\n' + [
    'window.__q = {',
    '  boot: pluginBootBuiltin,',
    '  mount: pluginMountCards,',
    '  render: renderLifeWidgets,',
    '  openPage: openPluginPage,',
    '  parse: pluginParse,',
    '  cfg: () => CFG',
    '};'
  ].join('\n'));
  return { w, calls };
}

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('[OK] ' + m); } else { fail++; console.log('[FAIL] ' + m); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 80));

(async () => {
  // ---- ① 卡片：没认证时写「未认证」，点开进面板 ----
  {
    const { w } = boot({ status: { has: false, state: 'idle', pct: 0, msg: '' } });
    w.__q.boot();
    w.__q.mount();
    try { w.__q.render(); } catch (e) { /* 生活页别的卡数据源不全 */ }
    await wait(60);
    const card = w.document.querySelector('[data-life="plg:game-qlwh"]');
    ok(!!card, '卡片挂出来了');
    const html = card ? card.innerHTML : '';
    ok(/千恋万花/.test(html), '卡片写着名字');
    ok(/未认证/.test(html), '没登录时标签是「未认证」');
    ok(/有效次数/.test(html) && /有效公里/.test(html), '卡片左边次数右边公里');
    const cardCss = card && card.querySelector('style[data-plg]');
    ok(!!cardCss && /cg-bg\.jpg/.test(cardCss.textContent),
       '生活页卡片本身带二次元背景（不是只写在点开后的页面里）');
  }

  // ---- ② 面板：点卡片进整页，页上有认证按钮和成绩卡 ----
  {
    const { w, calls } = boot({ status: { has: false, state: 'idle', pct: 0, msg: '' } });
    w.__q.boot();
    w.__q.mount();
    w.__q.openPage('plg:game-qlwh');
    await wait(120);
    const body = w.document.querySelector('#plgPageBody');
    const html = body ? body.innerHTML : '';
    ok(calls.some((c) => c[0] === 'perms'), '点开组件就申请通知 / 悬浮窗权限');
    ok(!body.querySelector('#cgUser') && !body.querySelector('#cgPass'), '没有账号密码输入框（跳学校页填）');
    ok(!/千恋万花：这次要好好跑步喔/.test(html), '顶部那句「这次要好好跑步喔」已删掉');
    ok(/学校认证并开始/.test(html), '没登录时主按钮是「学校认证并开始」');
    var logoutBtn = body.querySelector('[data-act="logout"]');
    ok(!!logoutBtn && /重置/.test(logoutBtn.textContent), '主按钮旁边写着「重置」');
    ok(!body.querySelector('[data-act="reset"]'), '没有 data-act=reset（那颗重置实际是退出登录）');
    ok(!body.querySelector('[data-act="overlay"]'), '没有单独的「悬浮球权限」按钮（点开组件/开跑自动跳权限）');
    ok(!/退出学校认证<\/button>/.test(html), '页面下面那颗独立的「退出学校认证」已删掉');
    ok(/学校有效成绩/.test(html), '页上有成绩卡');
    ok(/距离（km，2\.5~7\.0）/.test(html), '页上有距离输入');
    ok(!!body.querySelector('#cgKm'), '距离输入框有 id，重画时能找回来');
  }

  // ---- ③ 点「学校认证并开始」→ 真的调 login ----
  {
    const { w, calls } = boot({ status: { has: false, state: 'idle', pct: 0, msg: '' } });
    w.__q.boot();
    w.__q.mount();
    w.__q.openPage('plg:game-qlwh');
    await wait(100);
    const btn = w.document.querySelector('#plgPageBody [data-act="start"]');
    ok(!!btn, '主按钮带 data-act="start"');
    if (btn) btn.click();
    await wait(80);
    ok(calls.some((c) => c[0] === 'login'), '点下去调到了 login()');
    ok(!calls.some((c) => c[0] === 'run'), '没登录不会直接开跑');
  }

  // ---- ④ 已认证：按钮变「开始跑步」，点了把距离传给原生 ----
  {
    const { w, calls } = boot({ status: { has: true, state: 'idle', pct: 0, msg: '' } });
    w.__q.boot();
    w.__q.mount();
    w.__q.openPage('plg:game-qlwh');
    await wait(100);
    const body = w.document.querySelector('#plgPageBody');
    const html = body ? body.innerHTML : '';
    ok(/开始跑步/.test(html), '已认证时按钮是「开始跑步」');
    ok(!/学校认证并开始/.test(html), '已认证时不再劝人去认证');
    const btn = body && body.querySelector('[data-act="start"]');
    if (btn) btn.click();
    await wait(100);
    const hit = calls.filter((c) => c[0] === 'runPath');
    ok(hit.length === 1, '点一次只开一次跑');
    ok(hit.length === 1 && /^\d+\.\d$/.test(hit[0][1]), '距离按一位小数传过去：' + (hit[0] && hit[0][1]));
    ok(hit.length === 1 && hit[0][2] && /^[1-6]$/.test(JSON.parse(hit[0][2]).id),
       '默认就落在 6 条具体路线之一（不是一直按在「随机」上）');
  }

  // ---- ⑤ 同步成绩：把次数/公里写进页面 ----
  {
    const { w, calls } = boot({ status: { has: true, state: 'idle', pct: 0, msg: '' } });
    w.__q.boot();
    w.__q.mount();
    w.__q.openPage('plg:game-qlwh');
    await wait(100);
    const btn = w.document.querySelector('#plgPageBody [data-act="sync"]');
    ok(!!btn, '成绩卡上有「同步成绩」');
    if (btn) btn.click();
    await wait(150);
    ok(calls.some((c) => c[0] === 'stats'), '点下去调到了 stats()');
    const html = w.document.querySelector('#plgPageBody').innerHTML;
    ok(/18/.test(html), '次数显示成 18');
    ok(/8\.60/.test(html), '公里是三段之和 8.60');
  }

  // ---- ⑥ 跑着的时候：按钮禁用、显示进度 ----
  {
    const { w } = boot({ status: { has: true, state: 'run', pct: 45, msg: '轨迹 900 个点', km: 2.8, sec: 61 } });
    w.__q.boot();
    w.__q.mount();
    w.__q.openPage('plg:game-qlwh');
    await wait(100);
    const body = w.document.querySelector('#plgPageBody');
    const btn = body && body.querySelector('[data-act="start"]');
    ok(!!btn && btn.disabled, '跑的时候主按钮禁用');
    ok(/轨迹 900 个点/.test(body.innerHTML), '进度文案来自原生');
    ok(!/本轮进度/.test(body.innerHTML) && !body.querySelector('.cg-prog'),
       '「本轮进度 / 估算」那一块已删掉');
  }

  // ---- ⑥b 路线：预设 / 自定义 / 每次随机，参数真的传下去 ----
  {
    const { w, calls } = boot({ status: { has: true, state: 'idle', pct: 0, msg: '' } });
    w.__q.boot();
    w.__q.mount();
    w.__q.openPage('plg:game-qlwh');
    await wait(100);
    const body = w.document.querySelector('#plgPageBody');
    ok(/跑步路线/.test(body.innerHTML), '页上有路线选择');
    ok(!!body.querySelector('[data-act="path"][data-v="random"]'), '有「随机」按钮');
    const onPath = body.querySelector('[data-act="path"].on');
    ok(onPath && onPath.getAttribute('data-v') !== 'random',
       '随机按钮不会常亮，当前高亮的是一条具体路线');

    /* 点「随机」= 立刻跳到 6 条之一；再点一次再换。 */
    const rnd = body.querySelector('[data-act="path"][data-v="random"]');
    if (rnd) rnd.click();
    await wait(60);
    const rndVal = w.localStorage.getItem('cg.path');
    ok(/^[1-6]$/.test(rndVal || ''), '点随机后落到一条具体路线：' + rndVal);
    ok(!/cg-route-random/.test(body.innerHTML), '示意图跟着换成那条路线的大图');

    const inner = body.querySelector('[data-act="path"][data-v="2"]');
    if (inner) inner.click();
    await wait(40);
    let go = body.querySelector('[data-act="start"]');
    if (go) go.click();
    await wait(80);
    let hit = calls.filter((c) => c[0] === 'runPath');
    ok(hit.length === 1 && JSON.parse(hit[0][2]).id === '2', '选路线2后按路线2传下去');

  }

  // ---- ⑥c 本月 tab：切过去再同步，传的是 month ----
  {
    const { w, calls } = boot({ status: { has: true, state: 'idle', pct: 0, msg: '' } });
    w.__q.boot();
    w.__q.mount();
    w.__q.openPage('plg:game-qlwh');
    await wait(100);
    const body = w.document.querySelector('#plgPageBody');
    const tab = body.querySelector('[data-act="range"][data-v="month"]');
    ok(!!tab, '本月是个能点的按钮，不是死字');
    if (tab) tab.click();
    await wait(100);
    const sync = body.querySelector('[data-act="sync"]');
    if (sync) sync.click();
    await wait(100);
    ok(calls.some((c) => c[0] === 'stats' && c[1] === 'month'), '同步传的是 month');
  }

  // ---- ⑦ 升级装：老版本把卡删了/勾掉了，新版必须让它回来（一次性迁移） ----
  {
    const dom = new JSDOM(fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8'),
      { url: 'http://localhost/', pretendToBeVisual: true, runScripts: 'outside-only' });
    const w = dom.window;
    w.matchMedia = () => ({ matches:false, media:'', addListener(){}, removeListener(){},
      addEventListener(){}, removeEventListener(){}, dispatchEvent(){return false;} });
    w.scrollTo = () => {};
    w.AndroidCg = { status:()=>JSON.stringify({has:false,state:'idle'}), login:()=>'', run:()=>'', stats:()=>'{}', logout:()=>'' };
    w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
    w.eval(qlwhManifest());
    w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8') + '\n' +
      'window.__q={boot:pluginBootBuiltin,cfg:()=>CFG,store:store};');
    // 模拟老版本用户：删过插件 + 组件列表里没有这张卡
    w.__q.store.set('zt.plg.off.game-qlwh', true);
    w.__q.cfg().lifeWidgets = w.__q.cfg().lifeWidgets.filter((x) => x !== 'plg:game-qlwh');
    w.__q.boot();
    await wait(60);
    ok(w.__q.store.get('zt.plg.off.game-qlwh', false) === false, '删除标记被清掉');
    ok((w.__q.cfg().lifeWidgets || []).indexOf('plg:game-qlwh') >= 0, '升级后卡片重新摆回生活页');
  }

  // ---- ⑥d 内置面板被误删：即使迁移跑过，下次开机也要恢复 ----
  {
    const { w } = boot({ status: { has: false, state: 'idle', pct: 0, msg: '' } });
    w.__q.boot(); w.__q.mount();
    await wait(60);
    w.localStorage.setItem('zt.cg2.migrated', 'true');
    w.localStorage.setItem('zt.plg.off.game-qlwh', 'true');
    w.__q.cfg().lifeWidgets = w.__q.cfg().lifeWidgets.filter((x) => x !== 'plg:game-qlwh');
    w.__q.boot(); w.__q.mount();
    await wait(80);
    ok(w.localStorage.getItem('zt.plg.off.game-qlwh') === null, '再删一次也会清掉');
    ok((w.__q.cfg().lifeWidgets || []).indexOf('plg:game-qlwh') >= 0, '卡片回到生活页');
    ok(!!w.document.querySelector('[data-life="plg:game-qlwh"]'), 'DOM 上重新出现入口');
  }

  // ---- ⑦ 老版本没有 AndroidCg：不白屏、不抛 ----
  {
    const { w } = boot(null);
    let threw = '';
    let card = null;
    try {
      w.__q.boot();
      w.__q.mount();
      await wait(60);
      card = w.document.querySelector('[data-life="plg:game-qlwh"]');
      w.__q.openPage('plg:game-qlwh');
      await wait(80);
    } catch (e) {
      threw = String((e && e.message) || e);
    }
    ok(!threw, '没有原生桥时不抛：' + (threw || 'OK'));
    const html = w.document.querySelector('#plgPageBody').innerHTML;
    ok(html.length > 0, '页面照样画出来');
    ok(/还没有跑步面板|更新一下/.test(html), '说明这个版本不支持');
    ok(!/AndroidCg is not defined/.test(html), '没有把 JS 异常漏到界面上');
  }

  // ---- ⑨ 示意图：内置可挑；选打卡图整块撤掉（2026-12-02 按原包主流程不交图） ----
  {
    const { w, calls } = boot({ status: { has: true, state: 'idle', pct: 0, msg: '' } });
    w.__q.boot(); w.__q.mount(); w.__q.openPage('plg:game-qlwh');
    await wait(100);
    const body = w.document.querySelector('#plgPageBody');
    const map0 = body.querySelector('.cg-mapimg');
    ok(!!map0, '页上有路线示意图');
    ok(/cg-route-[1-6]\.png/.test(map0 && map0.getAttribute('src') || ''),
       '默认显示 6 张内置路线图中的一张');
    ok(!body.querySelector('[data-act="zoomNext"]'), '没有「点图放大」按钮');
    ok(!body.querySelector('.cg-mapbar'), '没有缩略图切换条');
    ok(body.querySelectorAll('[data-act="img"]').length === 0, '路线选择只剩上面一组');
    ok(!body.querySelector('[data-act="path"][data-v="custom"]'), '没有自定义经纬度');
    /* E3/E9：按原包主流程跑步不再交图，选图入口整体撤掉 */
    ok(!body.querySelector('[data-act="pickimg"]'), '不再有「选打卡图片」按钮（原包主流程不交图）');
    ok(!body.querySelector('.cg-picsrc'), '不再有打卡图小预览位');
    ok(!body.querySelector('[data-act="resetimg"]'), '不再有「恢复默认图片」按钮');
    ok(!body.innerHTML.includes('pickImage'), '不再调原生相册');

    const p3 = body.querySelector('[data-act="path"][data-v="3"]');
    if (p3) p3.click();
    await wait(80);
    ok(w.localStorage.getItem('cg.path') === '3', '点路线3记住了选择');
    const map2 = w.document.querySelector('.cg-mapimg');
    ok(map2 && (map2.getAttribute('src') || '').indexOf('cg-route-3.png') >= 0,
       '路线3对应的图已放大显示');
  }

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();
