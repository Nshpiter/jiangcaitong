/* 学习助手 · 快捷问句（2026-11-30，#1）。
 * 判据：输入框上方有三颗胶囊；点一下等于手打这句话（进对话、发请求）；
 * 没填密钥时点胶囊先去设置页，不发请求。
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

const hits = [];
window.NativeApi = {
  handle: async (p, body) => {
    hits.push(body);
    return { ok: true, data: { choices: [{ message: { role: 'assistant', content: '好' } }] } };
  }
};

(async () => {
  AI.open();
  const quick = document.getElementById('aiQuick');
  const opts = quick ? quick.querySelectorAll('.ai-quick-opt') : [];
  ok(opts.length === 3, '输入框上方有三颗快捷问句：' + opts.length);

  // ① 没密钥：点胶囊去设置，不发请求
  opts[0].click();
  await new Promise((r) => setTimeout(r, 30));
  ok(hits.length === 0, '没密钥时不发请求');
  ok(!document.getElementById('aiSettingsRoot').hidden, '没密钥时先打开设置页');
  AI.closeSettings();

  // ② 有密钥：点一下等于手打这句话
  AI.setKey('sk-test');
  opts[0].click();
  await new Promise((r) => setTimeout(r, 60));
  ok(hits.length === 1, '点胶囊发了一次请求：' + hits.length);
  const hist = window.localStorage.getItem('zt.aichat') || '';
  ok(hist.indexOf('今天有什么课') >= 0, '胶囊文字作为用户消息进了对话');
  const msgs = hits[0] && hits[0].payload && hits[0].payload.messages || [];
  ok(msgs.some((m) => m.role === 'user' && m.content === '今天有什么课'),
    '请求里带的就是这句话');

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  process.exit(fail ? 1 : 0);
})();