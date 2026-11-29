/* 预装插件的「撤回」——换一个不再预装它的包，装上去要能自动消失。
 *
 * 场景：1.0.6 测试版把「学习界面」预装进去了，用户手机上已经装了；
 * 后来要回到没有它的版本。只清空 builtin_plugins.js 是不够的 ——
 * 手机上那条安装记录还在，界面变不回去。所以开机要按「包里没有它」撤掉。
 *
 * 这条测试盯四件事：
 *   ① 预装来的、包里已经没有 → 撤掉（记录 + 代码都清）；
 *   ② 用户自己从市场装的不动（它没有 builtin 标记）；
 *   ③ 撤回不写「卸载标记」（以后还想预装它，得能装回来）；
 *   ④ 没有 builtin_plugins.js 这份文件时也要走撤回，不能因为读不到清单就跳过。
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function boot(preload) {
  const dom = new JSDOM(fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8'),
    { url: 'http://localhost/', pretendToBeVisual: true, runScripts: 'outside-only' });
  const w = dom.window;
  w.matchMedia = () => ({
    matches: false, media: '', addListener() {}, removeListener() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; },
  });
  w.scrollTo = () => {};
  w.Android = new Proxy({ req() {}, req2() {} }, {
    get(t, k) {
      if (typeof k === 'symbol') return undefined;
      if (k === 'wake') return undefined;
      if (k in t) return t[k];
      return () => '';
    },
  });
  if (preload) preload(w);
  w.eval(fs.readFileSync(path.join(ROOT, 'web/native.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(ROOT, 'web/app.js'), 'utf8')
    + '\nwindow.__b={pluginInstalled:pluginInstalled,pluginBootBuiltin:pluginBootBuiltin};');
  return w;
}

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('[OK] ' + m); } else { fail++; console.log('[FAIL] ' + m); } };

const wait = (ms) => new Promise((r) => setTimeout(r, ms || 60));

(async () => {
  // ---- ① 预装过、新包里没有 → 撤掉；市场装的不动 ----
  const w1 = boot((w) => {
    w.localStorage.setItem('zt.plugins', JSON.stringify({
      'study-ui': { id: 'study-ui', name: '学习界面', ver: '1.0.0', size: 100, at: 1, builtin: true },
      'week-progress': { id: 'week-progress', name: '学期进度', ver: '1.0.0', size: 100, at: 1 },
    }));
    w.localStorage.setItem('zt.plugin.study-ui', 'plugin({name:"学习界面"});');
    w.localStorage.setItem('zt.plugin.week-progress', 'plugin({name:"学期进度"});');
  });
  await wait(300);
  w1.__b.pluginBootBuiltin();
  const inst1 = w1.__b.pluginInstalled();
  ok(!inst1['study-ui'], '预装过、包里没有的插件被撤掉');
  ok(!!inst1['week-progress'], '用户自己从市场装的不动');
  ok(w1.localStorage.getItem('zt.plugin.study-ui') === null, '它的代码也删了');
  ok(w1.localStorage.getItem('zt.plugin.week-progress') !== null, '市场的代码还在');
  ok(w1.localStorage.getItem('zt.plg.off.study-ui') === null,
    '撤回不写「卸载标记」—— 以后还想预装它得能装回来');

  // ---- ② 这份文件整个不存在时也要撤（老包 / 文件丢了）----
  const w2 = boot((w) => {
    w.localStorage.setItem('zt.plugins', JSON.stringify({
      'study-ui': { id: 'study-ui', name: '学习界面', ver: '1.0.0', size: 100, at: 1, builtin: true },
    }));
  });
  await wait(300);
  w2.__b.pluginBootBuiltin();
  ok(!w2.__b.pluginInstalled()['study-ui'],
    '没有 builtin_plugins.js 也照样撤（不能因为读不到清单就跳过）');

  // ---- ③ 空白清单 + 空记录：什么都不做，不报错 ----
  const w3 = boot((w) => { w.localStorage.setItem('zt.plugins', '{}'); });
  await wait(300);
  let threw = '';
  try { w3.__b.pluginBootBuiltin(); } catch (e) { threw = String((e && e.message) || e); }
  ok(!threw, '没有预装、没有记录时什么都不做：' + (threw || 'OK'));

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();
