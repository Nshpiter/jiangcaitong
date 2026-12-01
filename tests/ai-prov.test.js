/* 学习助手 · 多平台 API（2026-11-30 用户：「可以改成添加多个平台的 api」）
 *
 * 判据只看行为，不看实现：
 *   · 默认有一家 DeepSeek，旧版单密钥能搬进来；
 *   · 能加第二家、能切、能删；两家的密钥各存各的，互不覆盖；
 *   · 请求打到**当前这家**的 url / key / model；
 *   · 当前这家挂了，自动换下一家（列表顺序就是备用顺序）；
 *   · 「测试」只测当前这家，不会被备用盖住。
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
global.window = dom.window;
global.document = dom.window.document;
window.eval(fs.readFileSync(path.join(__dirname, '..', 'web', 'ai.js'), 'utf8'));
const AI = window.AI;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('[OK] ' + m); } else { fail++; console.log('[FAIL] ' + m); } };

// 每次请求都记下来，供断言
const hits = [];
let failNext = 0;         // 让前 N 次请求失败，用来验降级
window.NativeApi = {
  handle: async (p, body) => {
    hits.push({ path: p, url: body.url, key: body.key, model: body.payload && body.payload.model });
    if (failNext > 0) { failNext--; return { ok: false, error: '网络不通' }; }
    return { ok: true, data: { choices: [{ message: { role: 'assistant', content: '好' } }] } };
  }
};

(async () => {
  // ① 旧版单密钥搬迁
  window.localStorage.setItem('zt.aikey', 'sk-old');
  window.localStorage.setItem('zt.aimodel', 'deepseek-chat');
  let list = AI.providers();
  ok(list.length === 1 && list[0].id === 'deepseek', '第一次用只有一家 DeepSeek：' + JSON.stringify(list.map((p) => p.id)));
  ok(AI.getKey() === 'sk-old', '旧版密钥搬进第一家：' + AI.getKey());
  ok(AI.getModel() === 'deepseek-chat', '旧版模型名一起搬过来：' + AI.getModel());
  ok(window.localStorage.getItem('zt.aikey') === null, '搬完把旧键删掉，不留两份事实');

  // ② 加一家自定义平台，密钥各存各的
  const p2 = AI.addProvider('自定义平台 1', 'https://api.example.com/v1/chat/completions');
  AI.setKey('sk-new');
  AI.setModel('my-model');
  list = AI.providers();
  ok(list.length === 2, '加完之后有两家');
  ok(AI.curProvider().id === p2.id, '加完就切到新这家');
  ok(list[0].key === 'sk-old', '第一家密钥没被覆盖：' + list[0].key);
  ok(list[1].key === 'sk-new', '第二家密钥单独存：' + list[1].key);

  // ③ 请求打到当前这家
  hits.length = 0;
  await AI.request({ model: 'ignored', messages: [{ role: 'user', content: 'hi' }] });
  ok(hits.length === 1, '只发一次请求');
  ok(hits[0].url === 'https://api.example.com/v1/chat/completions', '用的是当前这家的地址：' + hits[0].url);
  ok(hits[0].key === 'sk-new', '用的是当前这家的密钥');
  ok(hits[0].model === 'my-model', '模型名取当前这家的，不被调用方默认值盖掉：' + hits[0].model);

  // ④ 当前这家挂了 → 自动换下一家
  hits.length = 0;
  failNext = 1;
  await AI.request({ messages: [{ role: 'user', content: 'hi' }] });
  ok(hits.length === 2, '第一家失败后换了一家：' + hits.length);
  ok(hits[1].key === 'sk-old', '备用是已经填过密钥的那家');
  ok(hits[1].model === 'deepseek-chat', '备用那家用它自己的模型名');

  // ⑤ 切回第一家
  AI.useProvider('deepseek');
  ok(AI.curProvider().id === 'deepseek', '能切回第一家');
  ok(AI.getKey() === 'sk-old', '切回来拿到的还是它自己的密钥');

  // ⑥ 删除当前这家
  AI.useProvider(p2.id);
  ok(AI.delProvider(p2.id) === true, '能删掉一家');
  ok(AI.providers().length === 1, '删完只剩一家');
  ok(AI.curProvider().id === 'deepseek', '当前自动落到剩下那家');
  ok(AI.delProvider('deepseek') === false, '只剩一家时不许再删（表不能空）');

  // ⑦ 设置界面：下拉能展开、选项和预置一致；地址 / 模型仍可填
  AI.open();
  var sel = document.getElementById('aiProvSelect');
  ok(!!sel, '界面上有服务商下拉');
  var menu = document.getElementById('aiProvMenu');
  ok(!!menu && menu.querySelectorAll('.ai-menu-opt').length === 4,
    '下拉里有四个预置选项：' + (menu ? menu.querySelectorAll('.ai-menu-opt').length : 0));
  ok(!!document.getElementById('aiSetUrlInput'), '接口地址可以填');
  ok(!!document.getElementById('aiSetModel'), '模型可以自己填');
  ok(!!document.getElementById('aiEffortSeg'), '有思考程度分段');
  ok(!document.getElementById('aiVisionSw'), '识别图片开关已按要求去掉');

  // ⑧ 选「自定义」后停得住（2026-11-30 反馈：选完自动跳回 DeepSeek）。
  //    根因：自定义的地址还空着，被 readProvs 的 url 过滤丢掉 → 落回第一家。
  var customOpt = document.querySelector('#aiProvMenu .ai-menu-opt[data-prov="custom"]');
  ok(!!customOpt, '下拉里有「自定义」');
  customOpt.click();
  ok(AI.curProvider().id === 'custom', '选完自定义当前就是自定义：' + AI.curProvider().id);
  // 再走一遍读表（fillForm/curProv 都会重读），确认没被过滤掉
  ok(AI.curProvider().id === 'custom', '重读之后仍是自定义，没跳回 DeepSeek');
  var urlIn2 = document.getElementById('aiSetUrlInput');
  ok(urlIn2 && urlIn2.value === '', '自定义的地址是空的（显示占位提示）');
  ok(urlIn2 && urlIn2.placeholder === 'https://api.example.com/v1', '地址占位是示例链接：' + (urlIn2 && urlIn2.placeholder));
  ok(document.getElementById('aiProvName').textContent === '自定义', '下拉行显示「自定义」');

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();
