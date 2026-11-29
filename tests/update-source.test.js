/* 双源下载的选路与重试（2026-11-29）
 *
 * 只测两段纯逻辑，不搭 DOM、不需要 jsdom：
 *   updSourceOrder —— 清单地址 + probe 结果 → 实际尝试顺序
 *   updDownloadAll —— 按顺序试下载，第一个成功就停
 *
 * 做法和 update.test.js 抠 updNewer 一样：用正则从 web/app.js 里把函数抠出来，
 * 放进一个空的 vm 上下文里跑。这样测的是**真代码**，不是复制一份逻辑。
 *
 * 为什么非要抽成函数：这两段原来埋在 openUpdateSheet 的点击回调里，
 * 不点一下按钮就测不到 —— 「首选失败要自动换下一个」这种分支永远没人验。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'web', 'app.js'), 'utf8');

/** 从 app.js 里抠一个顶层函数（到行首的 `}` 为止）。 */
function pick(name) {
  const re = new RegExp('(?:async )?function ' + name + '[\\s\\S]*?\\n}');
  const m = re.exec(src);
  if (!m) throw new Error('web/app.js 里找不到 ' + name);
  return m[0];
}

const ctx = vm.createContext({});
vm.runInContext(pick('updSourceOrder') + '\n' + pick('updDownloadAll'), ctx);
if (typeof ctx.updSourceOrder !== 'function' || typeof ctx.updDownloadAll !== 'function') {
  console.error('抽出来的函数没挂到上下文上，检查 app.js 的函数名');
  process.exit(1);
}

const A = 'https://gitee.com/vesper-a11y/jiangcaitong/releases/download/v1.0.6/jiangcaitong-1.0.6.apk';
const B = 'https://github.com/Vesper-a11y/jiangcaitong/releases/latest/download/jiangcaitong-1.0.6.apk';

/* vm 里造出来的数组，原型属于另一个 realm，deepStrictEqual 会判「结构一样但不是同一个」。
 * 比较前先搬回本 realm。 */
const arr = (x) => Array.from(x || []);

let pass = 0;
let fail = 0;

async function t(name, fn) {
  try {
    await fn();
    console.log('[OK] ' + name);
    pass++;
  } catch (e) {
    console.log('[FAIL] ' + name + ' :: ' + (e && e.message));
    fail++;
  }
}

(async () => {
  /* ① 两条都通时按毫秒升序 —— 快的先试，慢的不该抢在前面。 */
  await t('probe 都通时按 ms 升序选源', () => {
    const order = ctx.updSourceOrder({ urls: [A, B] }, [
      { url: A, ok: true, ms: 820 },
      { url: B, ok: true, ms: 210 }
    ]);
    assert.deepStrictEqual(arr(order), [B, A]);
  });

  /* ② 首选失败要自动换下一个：下载器第一次返回 fail，第二次才 ok。 */
  await t('首选地址失败时自动换下一个', async () => {
    const tried = [];
    const dl = (u) => {
      tried.push(u);
      return u === B ? 'fail' : 'ok';
    };
    const used = await ctx.updDownloadAll([B, A], 'jiangcaitong-1.0.6.apk', dl);
    assert.strictEqual(used, A);
    assert.deepStrictEqual(arr(tried), [B, A]);
  });

  /* ② 的加强：下载器抛异常也算这条失败，不能把整个循环炸掉。 */
  await t('下载器抛异常时继续试下一条', async () => {
    const tried = [];
    const dl = (u) => {
      tried.push(u);
      if (u === B) throw new Error('存储满了');
      return 'ok';
    };
    const used = await ctx.updDownloadAll([B, A], 'x.apk', dl);
    assert.strictEqual(used, A);
    assert.deepStrictEqual(arr(tried), [B, A]);
  });

  /* ① 的补充：连不上的排最后，哪怕它的毫秒数更小（没连上时 ms 没有意义）。 */
  await t('不通的地址排在通的后面', () => {
    const order = ctx.updSourceOrder({ urls: [A, B] }, [
      { url: A, ok: false, ms: 12 },
      { url: B, ok: true, ms: 900 }
    ]);
    assert.deepStrictEqual(arr(order), [B, A]);
  });

  /* ③ 老清单只有 url、没有 urls，也不能报错。 */
  await t('info 没有 urls 字段时退回 info.url', () => {
    assert.deepStrictEqual(arr(ctx.updSourceOrder({ url: A }, null)), [A]);
    assert.deepStrictEqual(arr(ctx.updSourceOrder({ url: A }, [])), [A]);
  });

  /* ③ 的补充：probe 只覆盖了一部分地址，没探到的按原顺序补在后面。 */
  await t('probe 漏掉的地址按原顺序补在后面', () => {
    const order = ctx.updSourceOrder({ url: A, urls: [A, B] }, [
      { url: B, ok: true, ms: 100 }
    ]);
    assert.deepStrictEqual(arr(order), [B, A]);
  });

  /* 边界：一条地址都没有时返回空，调用方会走浏览器兜底。 */
  await t('一条地址都没有时不抛异常', async () => {
    assert.deepStrictEqual(arr(ctx.updSourceOrder({}, null)), []);
    assert.strictEqual(await ctx.updDownloadAll([], 'x.apk', () => 'ok'), '');
  });

  console.log('\n汇总：通过 ' + pass + '，失败 ' + fail);
  if (fail) process.exit(1);
})().catch((e) => {
  console.error('用例自身异常：' + ((e && e.stack) || e));
  process.exit(1);
});
