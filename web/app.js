/* 江财课表 · 手机端逻辑
   纯原生 JS，无框架、无构建步骤。
   数据来源：同源的本地服务（bridge.py），由它去登录教务系统。 */

'use strict';

// ------------------------------------------------------------------ 常量

/* 本地缓存键。
   zt.data / zt.settings 是课表那一套（早就有）；后面三个是「不需要强即时性」的数据，
   存本机是为了**打开软件就有东西看**，而不是每次都去问学校服务器。
   🔴 只有一卡通**余额**必须联网 —— 它随时会变，缓存下来的数字会骗人。
      消费记录、办事入口、公告都属于「几小时前的也一样有用」。 */
const KEY = {
  token: 'zt.token', data: 'zt.data', settings: 'zt.settings',
  card: 'zt.card', apps: 'zt.apps', notice: 'zt.notice',
  /* 作业/考试的截止时间**精简后**存一份（0.47.8）。
     🔴 为什么必须落盘：TODO 原来只在内存里，用户不点「学习通」就永远是空的 ——
        而作业提醒是按「未来几天的截止点」排的，没有这份数据就一条都排不出来。
        存的是算完提醒要用的四个字段，不是整份扫描结果（那有几百 KB）。
        可能过期：隔一天再打开，里面的截止时间还是上次那份。这是**故意**的，
        过期数据比「什么都没有」有用，而且下次查到会整体覆盖。 */
  due: 'zt.due',
  /* 今天已经做完的积分任务（0.49.0）。
     🔴 为什么必须落盘：`WT.run` 只在内存里，关掉 App 就没了。用户做完八个任务，
        下次打开看到的还是「待做 8 个」—— 他会以为白做了，然后再点一遍。
        平台那边的「已做次数」有时不跟着变（缓存 / 平台自己没刷），
        只信服务端就等于每次都要重做一遍。
     格式 `{d:"2026-11-07", done:{refId:1,...}, total:8}`，日期不是今天就整体作废。
     `total` 是上次读到的任务条数，给桌面小组件算进度用。 */
  wtDone: 'zt.wtdone',
  /* 2026-11-23：原来这里还有一对「今天有几台设备」的临时标识（devDay/devSent），
     跟着每日一枪的日活请求一起删了 —— 那一枪打给原作者服务器，自用版没有意义。 */
  /* 上次登录慧生活用的手机号（0.49.0 v10）。
     🔴 它**跟着账号走，但不跟着退出走**：退出登录只清 token，手机号留着 ——
        用户 2026-11-08：「退出登录后应该能默认记忆手机号」。
        存明文手机号没有额外风险：它本来就在账号卡上以「138****5678」露着，
        而且这台手机的主人知道自己号码；省下的是一次翻通讯录。
        只存一个号（两个账号是同一个号），不存验证码、不存 token。 */
  wtPhone: 'zt.wtphone',
  /* 手动标了「我交过了」的作业（2026-11-13）。
     格式 `{"课程|标题": 标记那一刻的截止秒}`，只存没交的那几条，做完就删。

     🔴 为什么需要它：我们判「交没交」只能看学习通自己翻没翻状态。实测有
        「在小程序里交了、网页状态还是未交」的作业 —— 那条会一直挂在列表上、
        一直按点提醒、课表上一直挂一颗刻度。用户唯一的办法是卸载重装，
        而这明明是**他知道自己交了**这一件再简单不过的事。
     🔴 存的是「截止秒」而不是 `true`：老师把截止时间改晚时，那条作业
        应该复活（他并没有交这份新期限的作业）。差 1 小时以内算同一次，
        因为学习通列表只给「剩余 90 小时」，每次反推都会差几秒。 */
  cxDone: 'zt.cxdone',
  /* 「这条作业/考试是什么时候第一次被我们看见的」（2026-11-15）。
     收到收件箱里当「新发布」用 —— 学习通不给发布时间，我们只能记「第一次
     见到它」的时刻。格式 `{"课程|标题": 首次见到的秒}`，超过一周的自动清掉。

     🔴 只存「第一次」，每次扫到不刷新：否则一条挂了半年的作业永远显示「新发布」。
     🔴 不存到账号里、退出不清：它只影响一条消息的措辞，不是凭据。 */
  cxSeen: 'zt.cxseen',
  /* 从**收件箱**里捡出来的作业 / 考试（2026-11-15）。
     用户：「如果发现收件箱里出现作业列表没有出现的，那就把它存进学习界面的
     作业或者考试里面，不要仅仅停留在收件箱」。

     它不是扫描结果，是「消息里提到、但作业列表里没有」的那几条的**存根**：
     `[{"k":"work","t":"第7章作业","c":"高等数学","u":"https://…","at":秒}]`。
     格式保持精简（不带正文、不带 status），因为它要活很久 ——
     一条作业的消息可能比那次扫描的数据还长寿。

     🔴 为什么不并进扫描缓存：那份缓存的写入方是 native.js / bridge.py 两份实现，
        并进去等于同一个规则写两遍（这个坑吃过很多次）。这里只动界面这一份，
        两端的表现天然一致。
     🔴 必须落盘：不落盘的话，收件箱 5 分钟缓存一过期、或者重启一次，
        那条刚被捡回来的作业就消失了 —— 用户看到的还是「消息里有、作业里没有」。 */
  cxMailTodo: 'zt.cxmtodo',
  /* 「左滑收起的条目」（2026-11-23）。
     用户：「作业或者通知改为向左滑动变为已读（收起）」。
     格式 `{"课程|标题": 秒}`，和 cxDone 同一个 key 口径（cxMarkKey）。

     🔴 和 cxDone 是两件事：cxDone =「我交过了」（沉到已完成段、不再提醒）；
        cxRead =「这条我看过了，先收起来」。后者不该影响提醒，也不该
        被当成完成 —— 只影响列表里摆不摆出来。 */
  cxRead: 'zt.cxread',
  /* 住理生活（洗澡热水）的消费账本（2026-11-24 U73）。
     用户：「顺便可以的话，记录花费」。格式 `[{at:秒, amt:1.5, dev:"宿舍洗漱台"}]`。
     🔴 和 CFG 分开存：settings 会被 store.set(KEY.settings, CFG) 整体覆盖，
        账本一旦混进去，某次「保存设置」就可能把它冲掉。
     🔴 只留最近 200 条：这是一本「这个月洗了几次澡」的流水，不是财务凭证。 */
  zlSpend: 'zt.zlspend',
  /* 住理生活的登录会话（2026-11-24 U73）。
     `{userId, identity, serverAddr, appId, serverId, secret, phone, at}` ——
     来自 `/api/zl/login`。**不含密码**：会话过期就重登一次，比把密码留在
     手机上安全（密码只在登录那一次从输入框直接送出去）。
     🔴 这份东西只用来**读账单**：开关水那条路走不了（住理要蓝牙直连水表）。 */
  zlSess: 'zt.zlsess',
  /* 住理账单缓存（最近 30 天）`{at, items:[{time,device,amount,status,orderId}]}`。
     🔴 必须落盘：生活页那张卡上的「本月花费」要能离线显示，
        否则每次进页面都得等一次网络。 */
  zlBills: 'zt.zlbills',
  /* 🔴 正在供水的那一次（1.3.15）。`{deviceId, isn, orderId, phase, at, devName}`
   *
   *  这是整条热水链路里**最要紧的一份数据**：isn 是关水唯一的凭据
   *  （住理只允许关「本 App 本次开的」那一单）。所以它必须在**下单之前**
   *  就落盘 —— 下单之后设备随时可能出水，那一刻之后 App 被杀、手机没电、
   *  关水失败，全都只能靠它把水关掉。
   *  正常关掉之后立刻删除；删不掉（关水失败）就一直留着，
   *  下次进住理那一页会顶一条「上次的热水可能还在流」。 */
  zlLive: 'zt.zllive',
  /* 上次下单成功的「支付渠道」（net_type）。住理各校项目配的渠道不一样，
     摸对一次就记下来，下次直接用，不必再从 4 开始挨个试。 */
  zlNetType: 'zt.zlnet',
  /* 已装插件（2026-11-28 U118）：`{id:{ver,code,size,at}}`。
     🔴 只存「装了什么」这份索引；插件代码本身另存 `zt.plugin.<id>`
        （见 pluginCodeKey）。分开存是为了删一个插件时不用整体重写索引，
        也不会因为某段代码存不下把索引一起弄坏。 */
  plugins: 'zt.plugins',
  /* 每个连接的**上一次结果**（U87）：`{zl:{at,ok,msg}, cx:{…}, …}`。
     只存结论，不存请求参数、密码、token。见 diagSet。 */
  diag: 'zt.diag',
  /* 智慧江财（U92）：查询账号、选过的电费房间、最近一次查询结果。
     独立 key，不塞进 CFG —— store.set(KEY.settings, CFG) 整体覆盖会冲掉它。 */
  jfAcc: 'zt.jfacc',
  jfRoom: 'zt.jfroom',
  jfData: 'zt.jfdata',
  /* U95⑦ AI 助手（2026-11-28）：用户自己填的服务密钥 + 本机对话记录。
     🔴 都不塞进 KEY.settings —— 那边被 store.set(KEY.settings, CFG) 整体覆盖。
     🔴 密钥只留本机、不随任何请求回传，也不写进对话气泡；
        对话内容（含查询结果）会发给用户填的服务商，这一点在界面里明示。 */
  aiKey: 'zt.aikey',
  aiChat: 'zt.aichat',
};
const DAY_CN = ['一', '二', '三', '四', '五', '六', '日'];
/* 住理生活（洗澡热水）的界面状态（2026-11-24 U73）。
   声明在这么靠前的位置，是因为 closeSheet() 要清它的 sheet 标记 —— 那个函数
   可能在初始化期间就被调到，晚声明会撞上 TDZ。 */
const ZL = { scan: false, sheet: false, billsTry: 0, billsOpen: false, prog: '', progBad: false, progAt: 0 };
/* 🔴 版本号只写一次（在 android/build_apk.py 顶部）。
   以前「我的 → 版本」那行是 HTML 里写死的 0.1.0，安卓的 versionName 又写在
   build_apk.py 里，两处各写一遍，迟早会出现「软件里显示 0.1.0、装上去是 0.1.1」
   这种没法解释的事。现在打包脚本 sync_version() 会在打包前把这里的两行
   自动改成 build_apk.py 里的 VERSION_NAME / VERSION_CODE —— 这里照旧要写，
   但**不用手改**，改了也会被覆盖。
   code 是整数，只增不减：比版本号字符串靠谱（"0.10.0" < "0.9.0" 是字符串比较的经典坑）。 */
const APP_VERSION = '1.0.8';
const APP_CODE = 15;

/* 2026-11-23：这里原来有 HELP_URL（功能说明书，指向 hobson.cc/help/）。
   「说明」按钮删了，地址也一起删 —— 那一页是原作者站点的航院通说明书。 */

/* 这一版是**测试版**还是正式版。2026-11-06 加。
 *
 * 🔴 2026-11-23：原来还靠它当「渠道门槛」（测试版不许进更新清单，打包时两边
 *    对不上就停下）。检查更新模块整块删掉之后，那道门槛连同 version.json
 *    一起没了 —— 现在这个值只影响界面上的写法（见下面的 verLabel）。
 *    打包脚本 sync_version() 会把它写成 'stable'。 */
const APP_CHANNEL = 'stable';

/* 测试版总开关（2026-11-28）：打包脚本对测试包会把上一行切成 'beta'。
 * beta 包：不检查更新、不访问 GitHub/Gitee、关于弹层里没有更新入口和项目链接 ——
 * 一切更新相关的行为在这里一刀断掉，代码其他地方不用再各自判断。 */
const NO_UPDATE = (APP_CHANNEL === 'beta');

/* 测试版序号（2026-11-07 起）：同一版号下的 v1 / v2 / v3…，正式版永远是 0。
 *
 * 用户原话：「以 0.49.2 的测试版 v1，v2 之类的来称呼非正式版本」。
 * 为什么单独一个数：攒量策略改了 —— 测试版不再每次 +1 版号，
 * 一整个开发周期都挂在同一个号上（0.49.2）。光看版号分不出手上装的是第几版，
 * 而这个数在「我的 → 版本」里是唯一能对上的线索。
 *
 * 🔴 2026-11-23：测试版那套流程（beta.py + 渠道）整个废了，这个数改成 0 ——
 *    它唯一的作用是给包名加 `-v14` 后缀，而自用版每次都是一个正式包，
 *    再挂个 v14 只会让文件名和「我的 → 版本」对不上。 */
const APP_BETA_SEQ = 0;

/* 「手上这一版」在界面上的写法：正式版 `0.48.0`，测试版 `0.49.0 v2`。
   同一个版号下会打好几个测试版，不带序号的话，手上这个包、录屏里说的那个包、
   用户报问题时报的那个包，三边对不上。 */
const MYVER = APP_VERSION +
  (APP_CHANNEL === 'beta' && APP_BETA_SEQ > 0 ? ' v' + APP_BETA_SEQ : '');

/* ===== 检查更新：版本清单地址（2026-11-27 根治，固定地址不跟版本走）=====
 * 🔴 关键：地址**不能带版本号**。旧版把 UPDATE_TAG 拼进 URL，结果每个包只读
 *    「自己那一版」的清单，永远检测不到新版。现在改成固定地址：
 *    ① GitHub 主源：`releases/latest/download/version.json` —— 官方 latest 简写，
 *       自动指向最新 Release 的附件（实测 200）。发新版只传清单到新 Release 即可。
 *    ② Gitee 备援：仓库根目录 `raw/master/version.json` —— Gitee 不支持 latest 简写，
 *       所以把清单放进仓库，跟着代码同步；更新时改文件 push 即可（实测 raw 通道 200）。
 *    ③ UPDATE_BACKUP_JSON 第三个可选备援（如 COS），留空 = 不启用。
 * 🔴 GitHub 读不到自动转 Gitee，都读不到才说「暂时检查不了更新」，不报错不弹框。
 * 🔴 apk 地址写在 json 的 downloadUrl 字段里（换下载地址只改 json、不用重新打包）。
 * 🔴 「关于」弹层两个入口都保留：Gitee 老仓库 + GitHub 新仓库。 */
const UPDATE_OWNER = 'vesper-a11y';
const UPDATE_REPO = 'jiangcaitong';
const UPDATE_GITHUB_JSON = 'https://github.com/' + UPDATE_OWNER + '/' + UPDATE_REPO +
  '/releases/latest/download/version.json';
const UPDATE_GITEE_JSON = 'https://gitee.com/' + UPDATE_OWNER + '/' + UPDATE_REPO +
  '/raw/master/version.json';
const UPDATE_BACKUP_JSON = '';   // ← 第三个备援（可选，如 COS）；留空不启用
// 测试版地址列表直接置空：就算别处漏了判断，也没有任何 URL 可请求。
const UPDATE_JSON_URLS = NO_UPDATE
  ? []
  : [UPDATE_GITHUB_JSON, UPDATE_GITEE_JSON, UPDATE_BACKUP_JSON].filter(Boolean);
// 「关于」弹层底部两个入口：Gitee 老仓库 + GitHub 新仓库，都保留。
const PROJECT_HOME_GITEE = 'https://gitee.com/' + UPDATE_OWNER + '/' + UPDATE_REPO;
const PROJECT_HOME_GITHUB = 'https://github.com/' + UPDATE_OWNER + '/' + UPDATE_REPO;
/** 检查更新结果缓存（每次启动会重查，查不到时用上次那份显示）。 */
let UPDATE_LAST = null;


/* 两套运行环境共用这一份界面：
     NATIVE=false  手机浏览器 + 电脑上的 bridge.py（凭据用 Windows DPAPI 存在电脑）
     NATIVE=true   APK 里（凭据用 Android Keystore 存在手机）
   凡是「存在哪台机器上」的说法都得跟着变 —— 在 APK 里写「存在这台电脑上」
   就是错的，会让人以为手机在偷偷连电脑。 */
const NATIVE = !!window.NativeApi;
const envText = (web, app) => (NATIVE ? app : web);

/* 默认作息：按常见高校排布填的，**不是从教务系统读的**（教务系统不给时间）。
   和实际不一样，在「我的 → 上课时间」里改，改完存本地。 */
// 🔴 2026-11-24 U67：用户给了「上课时间」弹层的截图（12 节），逐行抄下来的。
//    旧版是 10 节、且第 2→3 / 6→7 节的课间时间都对不上；这次按图改。
const DEFAULT_TIMES = [
  ['08:00', '08:45'], ['08:50', '09:35'],
  ['09:55', '10:40'], ['10:45', '11:30'],
  ['11:35', '12:20'], ['14:00', '14:45'],
  ['14:50', '15:35'], ['15:55', '16:40'],
  ['16:45', '17:30'], ['18:40', '19:25'],
  // 🔴 2026-11-24 U68：第 12 节结束时间 21:15 → 21:05（用户明确要求）。
  ['19:30', '20:15'], ['20:20', '21:05'],
];

// 旧的两套 10 节作息。用户如果只是点过「保存」但没真改，localStorage 里
// 存的可能是其中一套，光改 DEFAULT_TIMES 不会生效 —— 两套都要认出来替换。
const LEGACY_TIMES = [
  ['08:00', '08:45'], ['08:50', '09:35'],
  ['09:55', '10:40'], ['10:45', '11:30'],
  ['14:30', '15:15'], ['15:20', '16:05'],
  ['16:15', '17:00'], ['17:05', '17:50'],
  ['19:30', '20:15'], ['20:20', '21:05'],
];
const OLD_DEFAULT_TIMES = [
  ['08:00', '08:45'], ['08:55', '09:40'],
  ['10:00', '10:45'], ['10:55', '11:40'],
  ['14:30', '15:15'], ['15:25', '16:10'],
  ['16:30', '17:15'], ['17:25', '18:10'],
  ['19:30', '20:15'], ['20:25', '21:10'],
];

// ------------------------------------------------------------------ 存储

const store = {
  get(k, dflt) {
    try { const v = localStorage.getItem(k); return v == null ? dflt : JSON.parse(v); }
    catch (e) { return dflt; }
  },
  /** 写不进去时返回 false。
   *
   *  🔴 以前这里把异常整个吞掉（`catch (e) {}`），存储满了也不吭声 ——
   *     结果是「这次同步的数据没存下」，用户下次打开又要重新同步一遍，
   *     而且永远查不到原因。现在至少先牺牲最不要紧的那份（公告能重新拉），
   *     给课表/成绩腾个位置；还是不行就如实返回失败。 */
  set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) {
      try {
        // 只扔公告缓存：它能重新拉，课表/成绩/设置不能。
        if (k !== 'zt.notice') localStorage.removeItem('zt.notice');
        localStorage.setItem(k, JSON.stringify(v));
        return true;
      } catch (e2) {
        return false;
      }
    }
  },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};

let TOKEN = (() => {
  const q = new URLSearchParams(location.search).get('k');
  if (q) { store.set(KEY.token, q); return q; }
  return store.get(KEY.token, '') || '';
})();

let DATA = store.get(KEY.data, null);
/* 本机有没有存住凭据。null = 还没问过（别急着提示用户）。
   和「有没有课表数据」是两回事：数据在、密码没存是真实存在的情况。 */
let BOUND = null;
/* 凭据的更细状态：'none' 从没存上 / 'ok' 存着且解得开 / 'broken' 存着但解不开。
   🔴 这三种要说三套话。「存着但解不开」说成「没保存」，用户会以为软件每次
      都在骗他 —— 明明输过、明明提示保存成功，下次又要重输。 */
let CRED_STATE = null;
/* 「需要重新输入密码」那张卡被用户叉掉了吗（2026-11-23）。
   声明必须在这儿 —— renderMe() 在初始化阶段就会读它，而这个文件是从上往下执行的，
   写在下面就可能在它被求值之前先被用到（TDZ）。 */
let reauthX = false;

/* ---------------- 主题色（2026-11-23） ----------------
 * 用户给的参考图：灰色 / 红色 / 蓝色 / 绿色 / 米黄，默认灰。
 * 只换 `--accent` 这一套变量。为什么能这么省：全 App 的强调色只出现在
 * 小面积上（选中胶囊、主按钮、头像、绩点数字），换色不会把页面染成一片。
 * 灰白配色的「白」是底色，和主题色无关 —— 换主题不会让地面变红。 */
const THEMES = {
  gray: { n: '灰色', c: '#262b33', soft: '#eceef1',
          g: 'linear-gradient(135deg, #3a4048 0%, #23272e 100%)',
          glow: '0 8px 18px -8px rgba(24, 28, 34, .55)' },
  red: { n: '红色', c: '#b3261e', soft: '#fdecea',
         g: 'linear-gradient(135deg, #d0433a 0%, #a01d16 100%)',
         glow: '0 8px 18px -8px rgba(179, 38, 30, .5)' },
  blue: { n: '蓝色', c: '#2f6bee', soft: '#e9f1ff',
          g: 'linear-gradient(135deg, #5f9bff 0%, #2f6bee 100%)',
          glow: '0 8px 18px -8px rgba(47, 107, 238, .6)' },
  green: { n: '绿色', c: '#1e7d4f', soft: '#e6f4ec',
           g: 'linear-gradient(135deg, #2f9c66 0%, #1a6b44 100%)',
           glow: '0 8px 18px -8px rgba(30, 125, 79, .5)' },
  beige: { n: '米黄', c: '#8a6d3b', soft: '#f6f0e4',
           g: 'linear-gradient(135deg, #b08d52 0%, #7d6234 100%)',
           glow: '0 8px 18px -8px rgba(138, 109, 59, .45)' },
};

function applyTheme() {
  const t = THEMES[CFG.theme] || THEMES.gray;
  const s = document.documentElement.style;
  s.setProperty('--accent', t.c);
  s.setProperty('--accent-grad', t.g);
  s.setProperty('--accent-soft', t.soft);
  s.setProperty('--accent-glow', t.glow);
  s.setProperty('--primary', t.c);
  const box = document.getElementById('themeColors');
  if (box) {
    box.querySelectorAll('.tc').forEach((b) => {
      b.classList.toggle('on', b.dataset.t === (CFG.theme || 'gray'));
    });
  }
}

function renderThemeColors() {
  const box = document.getElementById('themeColors');
  if (!box) return;
  box.innerHTML = Object.keys(THEMES).map((k) => {
    const t = THEMES[k];
    return '<button class="tc' + ((CFG.theme || 'gray') === k ? ' on' : '') +
      '" data-t="' + k + '"><i style="background:' + t.c + '"></i>' + t.n + '</button>';
  }).join('');
  box.querySelectorAll('.tc').forEach((b) => {
    b.addEventListener('click', () => {
      CFG.theme = b.dataset.t;
      store.set(KEY.settings, CFG);
      applyTheme();
      toast('主题已换成「' + THEMES[CFG.theme].n + '」');
    });
  });
}
/* 上一次保存失败的原因（'fail: xxx'），只为在界面上说清楚，不落盘。 */
let CRED_ERR = '';
/* 正在看的**历史学期**课表。null = 就渲染 DATA 里那份（教务系统的当前学期）。
 *
 * 2026-10-31 加。用户原话：「你这怎么切换不了学期」「给我自己绑定的大二学年」——
 * 之前课表只能看学校**此刻**认定的那个学期，想回头翻上学期的课只能等教务系统
 * 自己切。教务系统的课表表单本来就有 `semester.id`，传上学期的 id 就能取回来。
 *
 * 有值时形如 { id, semester, courses, unitCount, totalWeeks, weekStart }，
 * 字段和 DATA 里那几个**同名**，所以下面所有渲染只要读 `tt()` 就行。
 * ⚠️ 不落盘：翻历史学期是临时看一眼，下次打开 App 应该回到当前学期 ——
 *    否则用户过几天打开，看到的是一张旧课表，会以为这学期没课。
 * 🔴 也**不改 DATA**：DATA 是同步下来的整份数据（成绩、考试都在里面），
 *    拿历史学期的课表覆盖它，会连带把「这学期在读学分」之类的统计算错。 */
let TT = null;
/* 正在取某个学期的课表。取数期间禁止再点 —— 学校服务器有「别点太快」的守卫。 */
let ttLoading = false;
/* 现在渲染用的那份课表。历史学期用 TT，否则用同步下来的 DATA。
 *
 * 🔴 名字不能叫 `tt` —— 这个文件里有十几处 `const tt = times()`
 *    （作息表），全局访问器跟它们撞名时，指向的是**那个局部变量**：
 *    同一个函数里先 `curTT().unitCount` 再 `const tt = times()` 更是直接
 *    TDZ 抛错，整张课表画不出来，控制台只有一句
 *    "Cannot access 'tt' before initialization"。 */
const curTT = () => TT || DATA || {};
/* 看的是不是当前学期。历史学期不能说「今天」「本周」——
   那学期早结束了，日期和今天对不上，说「今天第 3 周」是错的。 */
const ttIsNow = () => !TT;
/* 考试页选中的学期 id。'' = 教务系统默认的那个（当前学期）。 */
let examTerm = '';
/* 正在取某一学期的考试。取数期间界面显示「正在取…」，别让人以为没数据。 */
let examLoading = false;
/* 正在取的是哪个学期。用户可能在取数期间又点了别的 chip —— 只有
   「正在取的」和「选中的」是同一个学期时才算 loading，否则那一格会
   一直转圈（其实根本没在取它）。 */
let examLoadingSid = '';
/* 取数期间又被点了的学期，等这一次结束再补取。 */
let examPending = '';
/* 某一学期取失败的原因（sid → 原文）。只在内存里：下次进来重新试，
   不把一次网络抽风钉死成「这学期没有考试」。 */
const EXAM_ERR = {};
/* 上一次 renderExams 画出来的那批（按显示顺序）。点「加进日历」时按 data-i
   回查是哪一场 —— 不能按课程名找，同一门课可能既有结课考又有期末考。 */
let examItems = [];
/** 考试页「已考完」那段是不是展开着。
 *  不落盘：这是个临时看法，下次进来重新按「只看接下来考什么」开始。 */
let examPastOpen = false;
/* 整份同步是否正在进行。四个入口共用一个开关，防止连点变成两次登录。 */
let syncing = false;
/* 后台「把其他学期的考试也提前拉一遍」的进度。
   prefetchTok 是轮次号：换账号、重新同步都会 ++，正在跑的那一轮自己退出。 */
let prefetching = false;
let prefetchTotal = 0;
let prefetchDone = 0;
let prefetchTok = 0;

/* 校历出厂默认（用户 2026-11-25 拍板，见「学期设置」截图）：
 *   入学年份 2025 / 学期开始日 2026-09-07 / 总周数 17。
 * 🔴 为什么要写死一套：教务给的 marshalTable endWeek 是 24，跟真实校历对不上；
 *    江财学期名是「2025-2026学年第三学期」，termParts() 只认第 1/2 学期，
 *    认不出来时 defaultStart() 会退化成「今天所在的周一」，开学日就飘了。
 *    用户要的默认就是截图里这三项 —— 新装、恢复默认、解绑重来都回这里。
 *    仍以「学期设置」里手动改过的值优先；历史学期按自己的学期名推算，不碰 CFG。 */
const SEM_DEFAULT = { enrollYear: 2025, startDate: '2026-09-07', weeks: 17 };

/* 学期设置弹层里**还没点保存**的三项值。日历和设置页共用同一个 #sheetBody，
 * 来回重绘会销毁 DOM —— 不暂存就会「选了跟没选一样」（1.5.4 真机反馈）。
 * 关闭弹层 / 保存 / 恢复默认时清空。 */
let SEM_DRAFT = null;

let CFG = Object.assign(
  { startDate: '', week: 0, view: 'week', cursor: '', times: null, hidden: [],
    // 入学年份（四位）。0 = 从学籍信息自动推；手动填了就优先用这个（学期设置里改）。
    enrollYear: 0,
    // 自己给课程定的颜色：{ 课名: 色相 0~359 }。没记就是按课名散列（见 colorHue）。
    // 🔴 键是**课名**不是 code：教务数据里同一门课常被拆成好几条（不同周次、
    //    不同教室），按 code 存会出现「只改了其中一格」。
    cColors: {},
    // 上一次「打开/画课表」是哪一天（YYYY-MM-DD）。
    // 🔴 week / cursor 都存本机，而它们只在**当天**有意义 —— 见 syncToday()。
    seenDay: '',
    // 余额提醒：默认开着、阈值 20 元。一卡通刷完才发现没钱是最常见的懊恼，
    // 而这条提示是**常驻行内提示**，不弹窗 —— 弹窗会被点掉，行内的一直在。
    alertOn: true, alertLow: 20,
    // 学习通「屏蔽的课程」：元素是 "courseId:classId"（和 native 侧 cxRestKey 同口径）。
    // 往期/结课的课每轮都要探一遍签到，课多的人一轮几十个请求 —— 屏蔽掉就不发了。
    cxSkip: [],
    // 2026-11-30：往届课按名字里的学年**默认不查**，用户点开的那几门记在这里，
    // 否则每轮都会被年份规则重新塞回屏蔽名单，等于开了白开。
    cxAllowOld: [],
    // 2026-11-28 U117：生活页**已下载**的组件 id。null = 第一次打开，按
    // LIFE_WIDGETS 里的 pre 装（现有四张卡都在）。空数组 = 一个都没下载。
    lifeWidgets: null,
    // 住理生活这张卡「已经替老用户补过一次」的标记（见 lifeOn）。
    zlAdded: false,
    // 住理生活（洗澡热水）存下来的设备二维码：`[{id,name,raw,at}]`。
    // 🔴 存的是**二维码原文**，不是我们自己编的编号 —— 用户随时可以看见、
    //    复制、发给同学，也不怕哪天住理换了编号规则把我们存的变成废数据。
    zlDevs: [],
    // 2026-11-23：原来的 reportOn（匿名上报开关）删了 —— 用户不要这个开关，
    // 上报本身也一起停了，见 reportProblem 上面那段说明。
    // 绑定完课表后「要不要开提醒」问过没有（0.48.1）。
    // 🔴 只问一次：每次绑定都弹一遍就成了骚扰，用户会直接点「先不用」
    //    然后永远不再看它。问过、答过，这个标记就置 true，跟开关无关。
    remindAsked: false,
    // 后台自动（0.50.0 v5）：默认**两个都关**。
    // 后台联网、替用户动账号这种事，不能自己替他打开。
    //   cxOn   学习通每隔 cxMin 分钟自己查一次
    //   wtOn   今天没做完就自己跑一遍积分任务（做完当天不再动）
    auto: { cxOn: false, cxMin: 120, wtOn: false },
    // 求 Star 问过没有（2026-11-14）。只问一次，答过就置 true ——
    // 反复弹「给个 Star」是最快让人卸载的做法。
    starAsked: false,
    // 打开过几次。求 Star 要等到第 2 次以后：第一次打开就伸手是要糖。
    launchN: 0,
  },
  store.get(KEY.settings, {})
);

/* 🔴 1.5.4 默认校历补空迁移。
 * 老版本靠 CFG 三个空值（startDate:'' / weeks 缺失 / enrollYear:0）表示
 * 「交给教务推算」，结果就是截图里那套：总周数被教务的 24 顶掉、学期名
 * 「…第三学期」认不出来时开学日退化成今天所在周一。用户拍板不要这套推算，
 * 默认就要 2025 级 / 9-07 开学 / 17 周。
 * 只补「没设过」的字段：用户手动改过的日期 / 周数 / 年份一概不碰。
 * 和 migrateStartDate() 配合：老用户若存的是旧默认值 8-31，这里不动它，
 * 同步时由 migrateStartDate() 纠正成 9-07。 */
if (!CFG.startDate) CFG.startDate = SEM_DEFAULT.startDate;
if (!Number(CFG.weeks)) CFG.weeks = SEM_DEFAULT.weeks;
if (!Number(CFG.enrollYear)) CFG.enrollYear = SEM_DEFAULT.enrollYear;

// 认旧的默认作息：等于两套旧作息中的任一套，就说明用户没真改过，直接用新的。
// （只要有一条不一样就尊重用户的选择，不覆盖）
function isTimesPreset(v, preset) {
  return !!v && v.length === preset.length &&
    v.every((r, i) => r && r[0] === preset[i][0] && r[1] === preset[i][1]);
}
if (isTimesPreset(CFG.times, LEGACY_TIMES) || isTimesPreset(CFG.times, OLD_DEFAULT_TIMES)) {
  CFG.times = null;
}

// -------------------------------------------------------------- 失败留痕（本机）
//
/* 出问题的时候记一条：「哪一类问题、卡在哪一档、它说了什么」。
 *
 * 2026-11-06 原来是「悄悄 POST 回服务端」（hobson.cc/r），为了回答「多少人绑不上、
 * 从哪个版本开始、卡在哪一档」。2026-11-23 用户说**那个开关不要了** ——
 * 开关一撤，「能关」这个保证就没了；何况这一版是自用，hobson.cc 也不是我们的
 * 域名。所以整条**外发**的线一起撤掉：
 *   · 不再发任何请求，不攒队列；
 *   · 只写本机日志（appLog），出问题时在「问题反馈」页自己翻；
 *   · 发不发出去，只由用户在那页里自己决定。
 *
 * 🔴 保留两件事，别顺手删了：
 *   1) **脱敏**（reportScrub）—— 本地日志也是明文落盘，学号/手机号不该躺进去；
 *   2) **10 分钟去重**（REPORT_GAP）—— 用户连点十下会连打十几条，把 200 行的
 *      环形日志刷满，真正的线索反被挤掉。
 */
/* 只记这几类。别的 kind 一律丢掉 —— 调用处写错一个字也不该污染日志。 */
const REPORT_KINDS = ['eams_bind', 'eams_timetable', 'eams_sync', 'water_bind',
                      'water_task', 'water_score', 'cx_scan', 'mooc', 'js', 'net'];
const REPORT_GAP = 10 * 60 * 1000;  // 同一类、同一句话，10 分钟内只记一次

/** 把可能指到人的东西从原话里抹掉。
 *
 *  🔴 顺序不能换：先认「打过码的学号」（2507****30），它里面既有数字又有星号，
 *     放在后面会被「连续数字」那条拆成两半、留下 `****` 和零散位数。
 *     邮箱放在连续数字前面：不然 `zhang2021001@xx.edu.cn` 会先被数字那条切开。
 */
function reportScrub(s) {
  return String(s == null ? '' : s)
    .replace(/\d{3,4}\*{2,}\d{2,4}/g, '#')          // 2507****30（界面上显示的学号）
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, '#')  // 邮箱
    .replace(/\d{5,}/g, '#')                        // 学号、手机号、单号
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** 这台浏览器是不是**自动化**的（判据 / 截图脚本 / 爬虫）。
 *
 *  🔴 自动化环境下那两件「往外发」的事一律不做：用户主动发的问题反馈、
 *     以及任何统计类请求。脚本喂的是假数据、假门户，发出去的全是噪音 ——
 *     2026-11-09 就因为回归脚本把服务端的每日额度吃掉一半。
 *
 *  Playwright / Selenium 会把 navigator.webdriver 设成 true，真机是 undefined。
 */
function isBot() {
  try {
    return !!(navigator && navigator.webdriver);
  } catch (e) {
    return false;          // 老 WebView 连这个字段都没有
  }
}

/** 记一条失败。**永远不抛错、永远不等它**，调用处不用 try 也不用 await。 */
function reportProblem(kind, detail, msg, page) {
  try {
    if (REPORT_KINDS.indexOf(kind) < 0) return;
    const d = String(detail || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
    const m = reportScrub(msg);
    // 调用处知道是哪一页就按它记（绑定失败其实发生在「我的」那张表单上，
    // 哪怕用户当时还停在课表页）；不知道就按当前标签。
    const p = String(page || '').replace(/[^a-z]/g, '').slice(0, 20) || reportPage();

    // 同一件事 10 分钟内只记一次。失败重试会一瞬间连打十几条，
    // 全写进日志的话，200 行的环里就只剩这一件事了。
    const seen = store.get('zt.reportSeen', {}) || {};
    const key = kind + '|' + d + '|' + m.slice(0, 40);
    const now = Date.now();
    if (seen[key] && now - seen[key] < REPORT_GAP) return;
    seen[key] = now;
    // 只留最近 20 个标记，不然这个对象会一直长
    const ks = Object.keys(seen);
    if (ks.length > 20) {
      ks.sort((a, b) => seen[b] - seen[a]).slice(20).forEach((k) => { delete seen[k]; });
    }
    store.set('zt.reportSeen', seen);

    // 唯一的去处：本机日志。用户反馈时，这段比「哪一类失败」有用得多。
    appLog(kind + (d ? ' ' + d : '') + (m ? '：' + m : '') + (p ? ' @' + p : ''));
  } catch (e) { /* 留痕自己坏了，绝不能连累正事 */ }
}


/** 出事时在哪个页面。取当前标签；取不到就空着，不猜。
 *
 *  ⚠️ `CUR_PAGE` 是用 `let` 声明的，位置在本文件**后面**。页面还没画完就
 *     抛错的话（window.onerror 可能在启动阶段就触发），直接读它会撞上
 *     TDZ 抛 ReferenceError —— 而上报函数里那个 try 会把它吞掉，
 *     结果就是「页面名丢了」，看起来像没发出去。所以这里自己裹一层。
 */
function reportPage() {
  try {
    return String(CUR_PAGE || '').replace(/[^a-z]/g, '').slice(0, 20);
  } catch (e) {
    return '';
  }
}

/** 上报里那串「分类 + 证据」。
 *
 *  以前只传 `kind`（auth / net …），有些失败 kind 是空的，库里就只剩一个
 *  空字段 —— 2026-11-11 三条「绑不上」的上报全是 detail=''，看数据完全
 *  不知道发生了什么，只能靠猜。
 *
 *  `diag` 是数据层给的证据串（例如 `page_200_5969` = 页面回来了、长度
 *  5969、但里面没认出取盐那一行；`net_0_0` = 请求根本没通）。
 *  它只进上报，不上屏，用户看不到。
 */
function reportCode(res) {
  const k = String((res && res.kind) || '');
  const d = String((res && res.diag) || '');
  return d || k;
}

/* ===== 本机日志 + 问题反馈（2026-11-10）=====
 *
 * 用户原话：「能不能在校园网软件和酱菜通APP里都加上日志功能，能够自动记录日志，
 * 用户遇见bug或者问题时可以有问题描述，还能默认附上日志发到咱们的服务器…
 * 日志在用户端脱敏后存储在本地，发过来的时候只发脱敏的」。
 *
 * 🔴 这份日志**只存在这台手机上**（localStorage），发不发由用户在「问题反馈」页
 *    自己勾。程序**不会**自己把它传出去 —— 自动上报那条线（reportProblem）
 *    传的是一句话，不是日志。
 * 🔴 每写一行就先脱敏（`fbScrub`）—— 落盘那一刻就脱，就不会出现
 *    「本地一份明文、发之前忘了脱」。规则和 reportScrub 同一套，只是多了
 *    token=… / IP 两条，并且**每行单独一条**（日志要能按行读）。
 * 🔴 环形：只留最近 200 行。不设上限的话用一个学期能把 localStorage 吃满，
 *    而那时存不下的是课表 —— 那是主功能。
 */
const LOG_MAX = 200;
const LOG_LINE_MAX = 300;
let LOG_BUF = null;

/** 把可能指到人的东西抹掉。`max` 是这条最多留多少字。
 *
 *  ⚠️ 顺序不能换，理由见 reportScrub：打过码的学号 → 邮箱 → IP →
 *     查询串里那几个键 → 连续 5 位以上数字。反过来会互相切开。
 */
function fbScrub(s, max) {
  return String(s == null ? '' : s)
    .replace(/\d{3,4}\*{2,}\d{2,4}/g, '#')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, '#')
    .replace(/\b(password|passwd|pwd|token|sign|auth|session|cookie|uid|userId)=([^&\s]+)/gi, '$1=#')
    .replace(/\b(\d{1,3}\.\d{1,3})\.\d{1,3}\.\d{1,3}\b/g, '$1.*.*')
    .replace(/\d{5,}/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max || 300);
}

function logStamp() {
  const d = new Date();
  const p = (n) => (n < 10 ? '0' + n : '' + n);
  return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
         p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

/** 记一行日志。**永远不抛错**：日志写不进去不能连累正事。 */
function appLog(msg) {
  try {
    if (!LOG_BUF) LOG_BUF = store.get('zt.log', []) || [];
    LOG_BUF.push(logStamp() + ' ' + fbScrub(msg, LOG_LINE_MAX));
    while (LOG_BUF.length > LOG_MAX) LOG_BUF.shift();
    store.set('zt.log', LOG_BUF);
  } catch (e) { /* 日志自己坏了，绝不能连累正事 */ }
}

/** 整段日志（一行一条）。 */
function appLogText() {
  try {
    if (!LOG_BUF) LOG_BUF = store.get('zt.log', []) || [];
    return (LOG_BUF || []).join('\n');
  } catch (e) { return ''; }
}

/* ---- 崩溃留痕（2026-11-30，#7）---------------------------------------
 * 以前 JS 抛错不留任何痕迹，用户报「白屏 / 点了没反应」只能拿截图猜。
 * 现在把未捕获错误写进上面那份环形日志（带 ERR 前缀，好过滤），
 * 「关于 → 复制诊断信息」一键带走：版本 + 机型 + 最近日志 + 原生崩溃堆栈。
 * 🔴 只存本机；fbScrub 落盘即脱敏；监听器自己绝不抛错。 */
window.addEventListener('error', (e) => {
  try {
    const src = String(e.filename || '').split('/').pop();
    appLog('ERR ' + CUR_PAGE + ' ' + (e.message || '脚本出错') +
      (src ? ' @' + src + ':' + (e.lineno || 0) : ''));
  } catch (e2) { /* 记录失败不连累正事 */ }
});
window.addEventListener('unhandledrejection', (e) => {
  try {
    const r = e && e.reason;
    appLog('ERR ' + CUR_PAGE + ' Promise ' +
      ((r && r.message) || String(r == null ? '未知原因' : r)));
  } catch (e2) { /* 同上 */ }
});

/** 诊断信息全文：给「关于 → 复制诊断信息」用。 */
function diagText() {
  let crash = '';
  try {
    if (NATIVE && window.Android && typeof window.Android.crashLog === 'function') {
      crash = String(window.Android.crashLog() || '');
    }
  } catch (e) { crash = ''; }
  const log = appLogText().split('\n').slice(-30).join('\n');
  return 'v' + APP_VERSION + ' (code ' + APP_CODE + ')' +
    (NO_UPDATE ? ' 测试版' : '') + '\n' + navigator.userAgent +
    '\n\n[原生崩溃]\n' + (crash || '无') +
    '\n\n[最近日志]\n' + (log || '无');
}

/* ---------------- 连接结果记录（U87 起；U94 已摘掉面板） ----------------
 *
 * U87 曾把这里做成「账号管理 → 诊断」的一个弹层，U94 用户看了说
 * 「这个东西没有用，去掉」—— 面板连同入口、复制、日志展示全部删掉。
 * 现在只剩这层**本机记录**（不上墙、不请求任何接口）：api() 失败时留一句
 * 结论，万一以后要查还能从 zt.diag 里翻；界面上不再有任何入口。
 *
 * 🔴 只记结论（成/败 + 一句人话），**不记参数、密码、token、cookie**；
 *    落盘前还会走一遍 fbScrub。
 * 🔴 只存本机（zt.diag），程序不会自己传出去。
 * 🔴 轮询接口一秒一次，失败会重复 —— 同一件事 60 秒内只写一行日志，
 *    否则 200 行的环形日志会被它刷光。
 */
const DIAG_KEY = 'zt.diag';
const DIAG_MSG_MAX = 120;
const DIAG_NAMES = {
  jw: '教务系统', cx: '学习通', wt: '慧生活 · 设备',
  zl: '住理生活', jump: '快递取件', portal: '智慧门户', cw: '财务处',
};
let DIAG = null;
let DIAG_T = 0;

function diagAll() {
  if (!DIAG) {
    try { DIAG = store.get(DIAG_KEY, {}) || {}; } catch (e) { DIAG = {}; }
  }
  return DIAG;
}

/** 请求路径 → 哪个连接。只按前缀判，接口增删不会失配。 */
function diagOfPath(path) {
  const p = String(path || '');
  if (p.indexOf('/api/zl/') === 0) return 'zl';
  if (p.indexOf('/api/cx/') === 0 || p.indexOf('/api/mooc/') === 0) return 'cx';
  if (p.indexOf('/api/water/') === 0) return 'wt';
  if (p.indexOf('/api/portal/') === 0) return 'portal';
  if (p.indexOf('/api/cw/') === 0) return 'cw';
  if (p.indexOf('/api/cookie/') === 0 || p.indexOf('/api/jw') === 0) return 'jw';
  return '';
}

/** 记一次结果。`ok=false` 时顺带写一行日志（同一件事 60 秒内只写一次）。 */
function diagSet(id, ok, msg) {
  if (!id) return;
  try {
    const d = diagAll();
    const now = Math.floor(Date.now() / 1000);
    const m = fbScrub(msg, DIAG_MSG_MAX) || (ok ? '正常' : '失败');
    const prev = d[id] || null;
    const repeat = !!(prev && prev.ok === !!ok && prev.msg === m &&
                      now - Number(prev.at || 0) < 60);
    d[id] = { at: now, ok: !!ok, msg: m };
    if (!ok && !repeat) {
      appLog('[连接] ' + (DIAG_NAMES[id] || id) + ' 失败：' + m);
    }
    if (!DIAG_T) {
      DIAG_T = setTimeout(() => {
        DIAG_T = 0;
        try { store.set(DIAG_KEY, DIAG); } catch (e) { /* 存不下就算了 */ }
      }, 1500);
    }
  } catch (e) { /* 诊断自己坏了，绝不能连累正事 */ }
}

/** 系统那一行（Android 13 / Windows 10/11）。
 *
 *  ⚠️ 网页版要在浏览器里跑，UA 前半截是 `Mozilla/5.0 (Windows NT 10.0; Win64…` ——
 *     直接截 40 个字进日志，等于每次反馈都带一句没用的噪音。所以按系统认一遍，
 *     认不出来就**空着**：猜一个版本号比不写更坏。 */
function fbOsText() {
  try {
    const ua = navigator.userAgent || '';
    const m = ua.match(/Android\s+([\d.]+)/);
    if (m) return ('Android ' + m[1]).slice(0, 40);
    if (/Windows NT 10\.0/.test(ua)) return 'Windows 10/11';
    if (/Windows NT 6\.1/.test(ua)) return 'Windows 7';
    if (/Mac OS X/.test(ua)) return 'macOS';
    if (/iPhone|iPad/.test(ua)) return 'iOS';
    return '';
  } catch (e) { return ''; }
}

/* 界面自己抛的错（改坏一处、某个字段 undefined 之类）。
 *
 * 🔴 只报**一句话**，不报堆栈：堆栈里全是文件路径和行号，对我们排查没用
 *    （代码就是我们自己写的），却可能把用户的目录名带出去。
 *    真的要看堆栈，让他截图发过来就行。 */

window.addEventListener('error', (e) => {
  const m = (e && (e.message || (e.error && e.error.message))) || '';
  if (m) {
    // 界面抛的错先记进本机日志（反馈时能带上），再按老路报一句话。
    appLog('界面出错：' + m);
    reportProblem('js', '', m, reportPage());
  }
});

/* ===== 原来这里有一句「每天一枪日活」（POST hobson.cc/u，0.49.0）=====
 *
 * 2026-11-23 整条撤掉：那一枪是发给原作者的服务器的，这一版是自用，
 * 打过去既没人收、也算不出任何东西，纯粹每天多一个多余请求。
 * 连带的 `DEV_URL / devCode() / devPing()` 和 KEY.devDay / KEY.devSent 一起删。
 */
window.addEventListener('unhandledrejection', (e) => {
  const r = e && e.reason;
  const m = (r && (r.message || String(r))) || '';
  if (m) reportProblem('js', '', m, reportPage());
});

// ------------------------------------------------------------------ 工具

const $ = (id) => document.getElementById(id);
const pad2 = (n) => (n < 10 ? '0' + n : '' + n);

function toast(msg, ms) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, ms || 2000);
}


function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function api(path, body) {
  // APK 里没有电脑上的 bridge.py（手机连不到电脑的 127.0.0.1），
  // 改由 App 内置的原生桥 + 本地解析顶上；两条路径返回的 JSON 契约完全一样。
  if (NATIVE) {
    const did = diagOfPath(path);      // U87：失败一律落到诊断里（见 diagSet）
    let r = null;
    try {
      r = await window.NativeApi.handle(path, body || {});
    } catch (e) {
      diagSet(did, false, (e && e.message) || '请求出错');
      throw e;
    }
    // 契约里失败是 `{ok:false,error}`，不是异常 —— 两条路都要记。
    if (r && r.ok === false) {
      diagSet(did, false, r.error || r.kind || '失败');
    }
    return r;
  }

  const opt = { method: body ? 'POST' : 'GET', headers: { 'X-Token': TOKEN } };
  if (body) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  let r;
  try {
    r = await fetch(path, opt);
  } catch (e) {
    diagSet(diagOfPath(path), false, (e && e.message) || '网络不通');
    throw e;
  }
  if (r.status === 403) throw new Error('访问凭证错误，请重新扫描电脑启动窗口的二维码');
  return r.json();
}

const ymd = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
/* 两种日期写法，别混用：
   `mdDot`   → 10.12   周条副标题里用（比「10月12日」短，一行放得下）
   `mdSlash` → 10/12   日头里用（和大部分课表 App 一致，一眼认得出是日期） */
const mdDot = (d) => (d.getMonth() + 1) + '.' + pad2(d.getDate());
const mdSlash = (d) => (d.getMonth() + 1) + '/' + pad2(d.getDate());
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
const today0 = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };

function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return addDays(x, -((x.getDay() + 6) % 7));
}

// 往「后」找最近的周一。
function mondayAfter(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const back = (x.getDay() + 6) % 7;
  return addDays(x, back === 0 ? 0 : 7 - back);
}

// 学期的「最早可能开学日」：秋季从 9/1 起，春季从 2/20 起。
// 学期号兼容「第 1 学期」和「第一学期」两种写法——教务系统的措辞会变，
// 认不出来就会掉进「拿今天当第 1 周」的兜底，整张表悄悄错位。
function semesterBase(semester) {
  // ⚠️ `第` 必须可选。教务系统两种写法都出现过：
  //     课表页学期名  `2026-2027 学年第 1 学期`
  //     考试页学期下拉 `2026-2027学年1学期`
  //    只认带「第」的那种，用下拉里那串名字算开学日就会解析失败、退化成
  //    「今天所在的周一」—— 而 2026-10-31 的学期切换正好把下拉的名字
  //    写进了课表学期名，历史学期整张表会因此错位好几个月。
  //    termParts() 早就把「第」当可选了，这两处必须同时放宽。
  const m = /(\d{4})-(\d{4})\s*学年\s*第?\s*([12一二])\s*学期/.exec(semText(semester));
  if (!m) return null;
  const term = m[3] === '一' ? 1 : m[3] === '二' ? 2 : Number(m[3]);
  const y1 = Number(m[1]);
  return term === 1 ? new Date(y1, 8, 1) : new Date(y1 + 1, 1, 20);
}

function defaultStart(semester) {
  const base = semesterBase(semester);
  // ⚠️ 这个函数**历史学期也用**（TT.semester）。认不出名字时不能硬塞当前
  //    学期的 9-07，否则翻旧课表日期全挤到同一天。当前学期的默认由
  //    CFG.startDate / SEM_DEFAULT 保证，不靠这里。
  if (!base) return mondayOf(today0());
  // 🔴 这里必须往「后」找周一，不能往「前」。
  //    2026-09-01 是周二，往前找会得到 8/31，于是整学期周次多算一周
  //    （用户 2026-10-18 的 WakeUp 截图是第 6 周，按 8/31 会算成第 7 周）。
  //    学期不可能在 9/1 之前开学，所以「9/1 之后最近的周一」= 9/7 才对。
  return mondayAfter(base);
}

// 旧版本用 mondayOf(base) 当默认值，会算出比真实开学早一周的日期。
// 已存进 localStorage 的旧默认值要迁移掉，否则老用户永远差一周。
// 判据：存的正好等于「旧算法对当前学期算出的值」才改——用户自己挑的日期不碰。
function migrateStartDate(semester) {
  const base = semesterBase(semester);
  if (!base || !CFG.startDate) return false;
  const oldDefault = ymd(mondayOf(base));
  const newDefault = ymd(mondayAfter(base));
  if (oldDefault !== newDefault && CFG.startDate === oldDefault) {
    CFG.startDate = newDefault;
    return true;
  }
  return false;
}

/** 这一学期第 1 周的周一。
 *
 *  🔴 历史学期**不能**用 CFG.startDate：那是当前学期（用户可能自己调过）的
 *     开学日，套到去年那个学期上，整张表的日期会偏出好几个月。
 *     历史学期没有存过校历，只能按学期名推算 —— 比真实开学日可能差一两天，
 *     但周次条、日期范围、课程格子之间的关系是自洽的。
 */
const startDate = () => {
  if (TT) return defaultStart(TT.semester);
  // 当前学期：补空迁移后恒有值；万一被清掉也回固定默认，不再按学期名瞎推。
  return parseYmd(CFG.startDate || SEM_DEFAULT.startDate);
};

/** 学期总周数。
 *
 *  默认取教务系统给的（`marshalTable` 的 endWeek，实测 24），但允许用户
 *  在「学期设置」里改：学校临时调校历、或者哪天接口取不到这个数，
 *  得有个地方能自己填 —— 否则整学期的周次条就只有一半。
 *  `CFG.weeks` 为空 / 0 / 越界都当「没设置」，退回数据里的值。
 *
 *  ⚠️ 历史学期**只认教务给的那个数**，不看 CFG.weeks —— 那个值是给当前学期
 *     调的（比如「我们这学期只有 16 周」），套到别的学期上会把周次条截断。
 */
const totalWeeks = () => {
  if (TT) return Math.max(1, Math.floor(Number(TT.totalWeeks)) || SEM_DEFAULT.weeks);
  const n = Math.floor(Number(CFG.weeks));
  if (n >= 1 && n <= 60) return n;
  // 🔴 1.5.4：认不到 / 没设过就回用户拍板的 17 周，不再退回教务给的 24
  //    或凭空一个 20 —— 那两个数都会把「共几周 / 还剩几周」算错。
  return SEM_DEFAULT.weeks;
};

/** 学期名。历史学期用它自己的名字，当前学期用教务原文（用户改过就用用户改的）。 */
/** 学期名统一成字符串。
 *
 *  🔴 2026-11-23，用户截图：学期设置里写着「学期（教务系统原文）
 *     [object Object]」，判年级那句也变成「按入学年 2022 和「[object Object]」
 *     算出来的」。原因是江财这条数据链给的 `DATA.semester` 是**对象**
 *     （`{id, name, xn, xq}`，见 jxufe_native 的 syncOnce），而上游学校那套
 *     一直给字符串。凡是拿它去拼正则、拼页面文字的地方，全都得先过这里。
 *     连带后果不止难看：`defaultStart()` 拿 "[object Object]" 匹配不到学期，
 *     开学日就退化成「今天所在的周一」—— 课表顶栏因此写着
 *     「第 1 周 11.23–11.29」，明明已经第 12 周了。 */
function semText(v) {
  if (!v) return '';
  // 脏值直接挡掉：之前某个版本把对象塞进 input，用户点保存后
  // CFG.semester 里躺的就是字面量 "[object Object]"，此后每屏都印它（2026-11-24 截图）。
  const bad = (s) => !s || s === '[object Object]' || s === 'undefined' || s === 'null';
  if (typeof v === 'string') return bad(v) ? '' : v;
  if (typeof v !== 'object') return '';
  // 江财那条链给的是 {id, name, xn, xq}；有的地方又在外面多套一层
  // （TT.semester 的 name 还是对象）。逐层剥，只认字符串。
  const keys = ['name', 'label', 'semester', 'text', 'title', 'value'];
  for (let depth = 0; depth < 4; depth++) {
    if (typeof v !== 'object' || !v) return '';
    let got = '';
    for (const k of keys) {
      const x = v[k];
      if (typeof x === 'string') { got = x; break; }
    }
    if (got) return bad(got) ? '' : got;
    // 没有可直接取的字符串字段：往唯一的子对象里再走一层
    const child = Object.keys(v).map((k) => v[k]).find((x) => x && typeof x === 'object');
    if (!child) return '';
    v = child;
  }
  return '';
}

const semesterName = () => {
  if (TT) return semText(TT.semester);
  return semText(CFG.semester) || semText(DATA && DATA.semester);
};

// ------------------------------------------------------------------ 大几上/下

/** 入学年份（四位）。全部来自教务处给的学籍信息，不靠猜。
 *
 *  优先级：年级（原文「2025」）→ 入学年级 → 入校时间 → 班级名 / 学号前两位。
 *  🔴 2026-11-23：加了 `admissionYear`（江财学籍里的 `rxnj`）。之前只认
 *    `grade`，而江财那套只给 `admissionYear`，于是一路掉到最后那条「学号前
 *    两位」：学号 2202500000 的头两位是 22 ⇒ 当成 2022 级 ⇒ 2026-2027 学年
 *    算成「大五上」（用户原话：「为什么判定了我成大五了」）。
 *    班级名「…251」和学籍里的 2025 级才是一致的。
 */
function enrolledYear() {
  const p = (DATA && DATA.profile) || {};
  const ok = (y) => (y >= 1900 && y <= 2100 && y <= new Date().getFullYear() + 1);
  // 🔴 2026-11-24：用户在「学期设置」里手动填的入学年份优先 —— 自动推错时
  //    （江财学籍只给 admissionYear 或班级号）能在界面上自己纠正。
  const manual = parseInt(CFG.enrollYear, 10);
  if (ok(manual)) return manual;
  let y = parseInt(p.grade, 10);
  if (ok(y)) return y;
  y = parseInt(p.admissionYear, 10);
  if (ok(y)) return y;
  let m = /^(\d{4})/.exec(String(p.enrolledAt || ''));
  if (m) { y = parseInt(m[1], 10); if (ok(y)) return y; }
  // 班级名末尾的「251」= 2025 级 1 班（江财的写法：「网络空间安全…251」）。
  // 🔴 这一条必须排在**学号前面**：江财的学号前两位不是入学年
  //    （2202500000 是 2022 年编号，人却是 2025 级），拿它当入学年就是
  //    「大五上」那笔账。只认最近六年的，免得把别的编号规则当成年级。
  m = /(\d{2})(\d)$/.exec(String(p.className || '').trim());
  if (m) {
    y = 2000 + parseInt(m[1], 10);
    if (ok(y) && y >= new Date().getFullYear() - 6) return y;
  }
  // 班级名 / 学号里的两位年份：「25计科1班」「2512345678」⇒ 2025（最后一条退路）
  m = /^(\d{2})/.exec(String(p.className || '')) || /^(\d{2})/.exec(String(p.studentId || ''));
  if (m) { y = 2000 + parseInt(m[1], 10); if (ok(y)) return y; }
  return 0;
}

/** 学期名里的「学年起始年 + 第几学期」。认不出来返回 null。
 *
 *  教务系统两处写法不一样，都得认：
 *    考试页下拉   `2026-2027学年1学期`
 *    课表页学期名 `2026-2027 学年第 1 学期`
 */
function termParts(name) {
  const m = /(\d{4})\s*-\s*(\d{4})\s*学年\s*第?\s*([12一二])\s*学期/.exec(semText(name));
  if (!m) return null;
  return { y: Number(m[1]), s: (m[3] === '一' || m[3] === '1') ? 1 : 2 };
}

/** 学期名里的「学年起始年 + 第几学期」。学期名认不出来就按今天推。 */
function academicTerm(semester) {
  const a = termParts(semester);
  if (a) return a;
  // 退路：9 月开学算第一学期；1 月还属于上一学年的第一学期
  const t = today0();
  const mo = t.getMonth() + 1;
  if (mo >= 9) return { y: t.getFullYear(), s: 1 };
  if (mo >= 2) return { y: t.getFullYear() - 1, s: 2 };
  return { y: t.getFullYear() - 1, s: 1 };
}

/** 「大二上」这种说法。
 *
 *  为什么不直接显示「2026-2027 学年第 1 学期」：
 *  那是学校内部的编号，学生说自己从来不说这个 —— 他只说「我大二上」。
 *
 *  算法（三个数就能定，全部来自教务处，不猜）：
 *    入学年   年级 2025（或 入校时间 / 班级名 / 学号）
 *    学年     2026-2027 学年第 1 学期 ⇒ 起始年 2026、第 1 学期
 *    学期序号 = (起始年 − 入学年) × 2 + (第几学期 − 1)
 *    大几     = 序号 ÷ 2 + 1，序号奇偶决定上/下
 *  实测：2026 − 2025 = 1 ⇒ 序号 2 ⇒ 大二上，和他自己的说法一致。
 *
 *  🔴 算不出来、或者算出来的年级比学制还高（延期毕业 / 数据对不上）
 *     就返回空串，界面退回显示学期原文。宁可拗口，也不能瞎编一个「大七上」。
 */
function gradeLabel() {
  const a = academicTerm(semesterName());
  return gradeName(a.y, a.s);
}

/** 学期短名，只给界面用：「大二上」，算不出来才退回教务原文。
 *
 *  课表副标题和选学期的 chip 都用它 —— 学生认「大二上」，
 *  不认「2024-2025 学年第 1 学期」（那是学校内部编号）。
 *  和 gradeLabel 的区别：那个说的是**当前学期**，这个可以传任意学期名。
 */
function termShort(name) {
  const a = termParts(name);
  const g = a ? gradeName(a.y, a.s) : '';
  return g || String(name || '').replace(/\s+/g, ' ');
}

/** 给定「学年起始年 + 第几学期」，算「大二上」。
 *
 *  抽出来是因为**成绩页的学期筛选**也要用同一套说法：
 *  那里的学期来自成绩表（2025-2026 / 1），和当前学期不是一回事。
 */
function gradeName(startYear, term, y0Override) {
  // y0Override 只给「学期设置」编辑态预览用：草稿里的入学年份还没落盘，
  // 头部「现在是 大几」要跟着输入框实时变，不能还读 CFG 里的旧值。
  const y0 = y0Override || enrolledYear();
  if (!y0 || !startYear || !term) return '';
  const idx = (startYear - y0) * 2 + (term - 1);
  if (idx < 0) return '';
  const n = Math.floor(idx / 2) + 1;
  const dur = parseInt((DATA && DATA.profile && DATA.profile.duration) || '4', 10) || 4;
  if (n > dur + 1) return '';                 // 多留一年给延期毕业，再多就是数据不对
  const CN = ['一', '二', '三', '四', '五', '六', '七', '八'];
  if (n > CN.length) return '';
  return '大' + CN[n - 1] + (idx % 2 ? '下' : '上');
}

/** "2025-09-01" → "2025.09"。学籍里的日期都带日，学生只关心年月。
 *  认不出来就返回空串 —— 让调用方把整行收起来，而不是摆一个 "2025-09-01" 占着。 */
function ymDot(s) {
  const m = /^(\d{4})-(\d{1,2})/.exec(String(s == null ? '' : s).trim());
  return m ? m[1] + '.' + ('0' + m[2]).slice(-2) : '';
}

function weekOf(date) {
  const diff = Math.round((today0() && new Date(date.getFullYear(), date.getMonth(), date.getDate()) - startDate()) / 86400000);
  return Math.floor(diff / 7) + 1;
}
function currentWeek() {
  // 历史学期没有「本周」：那学期早就结束了，按今天算会得到第 60 多周。
  // 界面上默认落在第 1 周，用户自己翻。
  if (TT) return 1;
  const w = weekOf(new Date());
  return Math.min(Math.max(w, 1), Math.max(totalWeeks(), 1));
}

function times() {
  // 🔴 没数据时也按 12 节默认作息走（原来是写死 10，和新的 DEFAULT_TIMES 对不上）。
  const n = (DATA && curTT().unitCount) || DEFAULT_TIMES.length;
  const t = (CFG.times && CFG.times.length) ? CFG.times : DEFAULT_TIMES;
  const out = [];
  for (let i = 0; i < n; i++) out.push(t[i] || ['', '']);
  return out;
}

/** `08:45` → 525（当天第几分钟）。认不出返回 **null**，不是 0。
 *
 *  ⚠️ 别往「0 点」兜底：那样 `nowMin >= 0` 恒成立，
 *     一节没配时间的课会永远显示成「正在上」。宁可不算。
 *  周视图高亮、日视图高亮、「下一节」提示三处共用这一个。 */
function hhmmToMin(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s == null ? '' : s).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 此刻是第几分钟。单独抽出来，测试里好固定时钟。 */
function nowMinute() {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
}

/** 第 p 节到第 q-1 节这一整段（跨两节的大课算一块），此刻是不是正在上。
 *  头一节的开始 ~ 最后一节的结束。中间那个 10 分钟课间也算「在上」——
 *  学生这会儿还在那间教室，灯不该灭。 */
function liveAt(tt, p, q, nowMin) {
  const s = hhmmToMin(tt[p] && tt[p][0]);
  const e = hhmmToMin(tt[q - 1] && tt[q - 1][1]);
  if (s === null || e === null) return false;
  return nowMin >= s && nowMin <= e;
}

function weeksText(weeks) {
  if (!weeks || !weeks.length) return '—';
  const a = weeks.slice().sort((x, y) => x - y);
  const parts = [];
  let s = a[0], p = a[0];
  for (let i = 1; i < a.length; i++) {
    if (a[i] === p + 1) { p = a[i]; continue; }
    parts.push(s === p ? '' + s : s + '-' + p);
    s = p = a[i];
  }
  parts.push(s === p ? '' + s : s + '-' + p);
  return parts.join('、') + ' 周';
}

function periodsText(periods) {
  if (!periods.length) return '—';
  const a = periods.slice().sort((x, y) => x - y);
  const parts = [];
  let s = a[0], p = a[0];
  for (let i = 1; i < a.length; i++) {
    if (a[i] === p + 1) { p = a[i]; continue; }
    parts.push(s === p ? '第' + (s + 1) + '节' : '第' + (s + 1) + '-' + (p + 1) + '节');
    s = p = a[i];
  }
  parts.push(s === p ? '第' + (s + 1) + '节' : '第' + (s + 1) + '-' + (p + 1) + '节');
  return parts.join('、');
}

/** 课程颜色 = 一个色相（0~359）。
 *
 *  用户 2026-11-09：「课表改色的功能，能不能改成那种光谱，给用户更多选择」。
 *  原来是八档色槽（`.c0`~`.c7`），八种颜色对二十几门课必然撞色 ——
 *  撞了就是两门不同的课看起来一样，而这个功能的全部意义就是「分得开」。
 *  现在给一条 0~359 的色相滑条，想要多细有多细。
 *
 *  🔴 默认值仍然是**按课名散列到八个互相分得开的色相**，不是随机：
 *     同一门课永远同一个颜色，换台手机也一样，两个同学截同一周的课表能对上。
 *     直接用 `hash % 360` 的话，相邻两门课很容易拿到只差 10 度的两个色相，
 *     看起来就是同一种颜色 —— 那正是这次要解决的问题。
 *  🔴 键是**课名**不是 code：教务数据里同一门课常被拆成好几条记录
 *     （不同周次、不同教室各一条，code 也不同），按 code 存会「只改了一格」。
 */
/* 🔴 2026-11-09 第二次改（用户：「现在的颜色极其难看，灰中泛白，给人一种尸体感」）。
   上一版只把色相放开，明度饱和度写死成 72% / 87% —— 那是拿蓝色的标准去套黄色：
   HSL 里同一个 L 在黄、绿、蓝上完全不是一个亮度，72% 的饱和度压在 87% 的明度上，
   黄色被冲成米白、绿色成了灰绿，整张表像一叠褪色的旧纸。

   现在：**八档默认色逐档记下真实 HSL**，就是 0.50.0 那套
   （rose / orange / amber / emerald / teal / sky / violet / indigo），
   自定义色相在相邻两档之间按角度插值。
   这样默认观感和以前一模一样，拖到任意角度拿到的也是同一「厚度」的颜色。 */
const HUE_SLOT = [
  //  底色色相 底色S  底色L   字色色相 字色S  字色L
  // 🔴 2026-11-23 第二次调色。上一轮只是把明度压暗，饱和度没动，结果颜色更"艳"
  //    了 —— 用户对着江财通那张图说「还是太亮」。这里按江财通的观感来：
  //    **降饱和**（96% → 45~78%）、明度回到 86~91%，出来是灰一点的粉彩色，
  //    不再刺眼。字色不动（深色压在上面照样够对比度）。
  // 🔴 2026-11-23 第三次调色。用户：「整体改为灰白配色，然后颜色暗一点」。
  //    上一版为了贴近江财通把饱和度压到 45~78%，但在灰白的地面和顶栏之间
  //    显得太「浮」—— 色块像贴上去的。这次把明度再压 5~6 个点（80~85%），
  //    饱和度略收，色块就沉下去、和灰白的底属于同一个层次了。
  [352.7, 58.0, 80.0, 343.4, 79.7, 38.0],   // 玫红
  [32.1, 66.0, 79.0, 15.0, 79.1, 36.0],     // 橙
  [48.0, 52.0, 81.0, 22.7, 82.5, 34.0],     // 琥珀
  [152.4, 34.0, 80.0, 163.1, 88.1, 22.0],   // 翠绿
  [168.4, 38.0, 80.0, 176.1, 69.4, 24.0],   // 青绿
  [200.6, 50.0, 82.0, 201.0, 90.0, 28.0],   // 天蓝
  [250.5, 42.0, 82.0, 263.4, 69.3, 42.0],   // 紫
  [228.0, 48.0, 81.0, 243.7, 54.5, 42.0],   // 靛
  // 下面两档**只做插值锚点，不参与默认配色**（默认还是上面八档，见 SLOT_HUE）：
  [258.0, 42.0, 80.0, 263.0, 69.0, 40.0],   // 正紫
  [300.0, 40.0, 81.0, 316.0, 60.0, 40.0],   // 品红
];

/* 调色那一排色卡（0.52.0）。滑条一个像素跨 1.8 度，紫色那一段根本停不住，
   所以给一排能直接点中的色相。名字是给读屏和长按提示用的。 */
const HUE_PRESET = [
  { h: 352, n: '玫红' }, { h: 20, n: '红' }, { h: 32, n: '橙' }, { h: 48, n: '琥珀' },
  { h: 95, n: '黄绿' }, { h: 152, n: '绿' }, { h: 175, n: '青' }, { h: 200, n: '天蓝' },
  { h: 228, n: '靛' }, { h: 258, n: '紫' }, { h: 285, n: '紫红' }, { h: 315, n: '品红' },
];
// 🔴 字色和底色**不是同一个色相**：橙色块的底色在 32°，字色在 15°。
//    只存一个色相再去算字色，橙色块的字会变成橘红（蓝通道差 70）。
//    所以每档记两个字色相，任意角度上按「字色色相 - 底色色相」的差插值。
// 🔴 S/L 保留一位小数，别四舍五入成整数：饱和色取整后会明显偏色
//    （玫红那档的字色 #9f1239 取整成 80%/35% 后会变成 #a11223，蓝通道差了 22）。
const SLOT_HUE = HUE_SLOT.map((x) => Math.round(x[0]));
// 按色相排好，插值时找「包住这个角度的两个锚点」。
const HUE_RING = HUE_SLOT.slice().sort((a, b) => a[0] - b[0]);

/** 课程名 → 色相表。🔴 2026-11-24 U67 追加需求：**每一周颜色都随机**，
 *  但同一周里不同课程必须不同色。做法是「按周做种子 + 等分色相 + 洗牌」：
 *  · 同一周、同一份课表每次打开颜色一样（不会闪、不会翻页就变）；
 *  · 换一周种子变了 ⇒ 起始色相和课程顺序都变 ⇒ 看着就是随机换了一套；
 *  · 色相按 360/门数 等分后再洗牌，保证任意两门都不会撞色。 */
let HUE_NAMES = [];
let HUE_MAPS = {};

/** 32 位整数种子（mulberry32），同一周恒定。 */
function hueSeed(s) {
  let a = (s >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 取某一周的色相表（惰性构建，结果缓存，翻来翻去不会闪）。 */
function hueMapFor(week) {
  const w = Number(week) || 0;
  if (HUE_MAPS[w]) return HUE_MAPS[w];
  const rnd = hueSeed((w + 1) * 2654435761);
  const names = HUE_NAMES.slice();
  // 洗牌：同一批课换周后谁拿哪一档是随机的。
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = names[i]; names[i] = names[j]; names[j] = t;
  }
  const n = names.length || 1;
  const offset = Math.floor(rnd() * 360);       // 每周一个随机起点
  const out = {};
  names.forEach((k, i) => {
    // 等分 + 小抖动（不超过半档的一半），既散得开又不像机械色轮。
    const space = 360 / n;
    out[k] = Math.round((offset + i * space + (rnd() - .5) * space * .45 + 360) % 360);
  });
  HUE_MAPS[w] = out;
  return out;
}

/** 课表数据变了才需要重算：收集课名 + 清掉各周的缓存。 */
function rebuildHueMap() {
  const names = [];
  const seen = {};
  (allCourses() || []).forEach((c) => {
    const k = String(c.name || '');
    if (k && !seen[k]) { seen[k] = 1; names.push(k); }
  });
  names.sort();
  HUE_NAMES = names;
  HUE_MAPS = {};
}

/** week 省略时用当前正在看的那一周（日视图按光标日期算）。 */
function colorHue(name, week) {
  const key = String(name || '');
  const w = Number(week) > 0 ? Number(week)
    : (CFG.view === 'day' && CFG.cursor ? weekOf(parseYmd(CFG.cursor))
      : (CFG.week || currentWeek()));
  const auto = hueMapFor(w)[key];
  if (typeof auto === 'number') return auto;
  // 还没建表（用户自加的课、弹层先画出来的那种）→ 退回哈希取档
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return SLOT_HUE[h % 8];
}

/** HSL → RGB（0~255）。只给对比度兜底用。 */
function hslRgb(h, s, l) {
  const hh = ((((h % 360) + 360) % 360) / 60);
  const ss = Math.max(0, Math.min(100, s)) / 100;
  const ll = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = ll - c / 2;
  let r = 0, g = 0, b = 0;
  if (hh < 1) { r = c; g = x; }
  else if (hh < 2) { r = x; g = c; }
  else if (hh < 3) { g = c; b = x; }
  else if (hh < 4) { g = x; b = c; }
  else if (hh < 5) { r = x; b = c; }
  else { r = c; b = x; }
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function wcagLum(c) {
  const f = (v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}

function contrastOf(a, b) {
  const la = wcagLum(a);
  const lb = wcagLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 色相 → 一对底色/字色。跨 0 度那段也插（352.7° 与 32.1° 是相邻两档）。 */
function hueTone(hue) {
  const h = Math.max(0, Math.min(359, Number(hue) || 0));
  const r = HUE_RING;
  const n = r.length;
  let j = n - 1;                       // 落在第一档左边 = 当成「最后一档 → 第一档」
  for (let k = 0; k < n; k++) if (r[k][0] <= h) j = k;
  const a = r[j];
  const b = r[(j + 1) % n];
  const span = ((b[0] - a[0]) + 360) % 360 || 1;
  const t = (((h - a[0]) + 360) % 360) / span;
  const mix = (u, v) => u + (v - u) * t;
  const r1 = (x) => Math.round(x * 10) / 10;      // 一位小数，取整会偏色
  // 字色的色相按「和底色差了多少度」来插：橙色块是 -17°，绿色块是 +11°。
  const dA = a[3] - a[0];
  const dB = b[3] - b[0];
  const dFg = ((dB - dA + 540) % 360) - 180;      // 取近的那一头，别绕圈
  const fgH = (((h + dA + dFg * t) % 360) + 360) % 360;
  const bs = r1(mix(a[1], b[1]));
  const bl = r1(mix(a[2], b[2]));
  const fs = r1(mix(a[4], b[4]));
  let fl = r1(mix(a[5], b[5]));
  // 🔴 两档之间是插值出来的，插到黄绿那一段会「亮底配中亮字」：
  //    h=90 时原始插值只有 3.9，字糊在底上。所以加一道兜底 ——
  //    只把字压深，压到达标为止。八档锚点本来就 ≥5.4，一格都不会动，
  //    默认配色因此仍然是「原样」。
  const bg = hslRgb(h, bs, bl);
  for (let i = 0; i < 30 && contrastOf(bg, hslRgb(fgH, fs, fl)) < 4.6; i++) {
    fl = r1(Math.max(10, fl - 1.2));
  }
  return { h: Math.round(h), fgH: r1(fgH), bs: bs, bl: bl, fs: fs, fl: fl };
}

/** 五个 CSS 变量：色相 + 浅色一对 + 深色一对。写进 style 里给 CSS 用。 */
function colorVars(hue) {
  const t = hueTone(hue);
  return '--h:' + t.h +
    ';--cb:hsl(' + t.h + ',' + t.bs + '%,' + t.bl + '%)' +
    ';--cf:hsl(' + t.fgH + ',' + t.fs + '%,' + t.fl + '%)' +
    // 深色那套是同一色相压到暗底上：底色 30%/24%、字色 55%/74%，
    // 对比度实测 6.2~6.9，和原来那八档深色值说的是同一件事。
    ';--cdb:hsl(' + t.h + ',30%,24%)' +
    ';--cdf:hsl(' + t.h + ',55%,74%)';
}

/** 把一个元素的颜色变量整体换掉（色块、日卡片、调色色样都走这里）。 */
function paintHue(el, hue) {
  if (!el) return;
  const t = hueTone(hue);
  el.style.setProperty('--h', String(t.h));
  el.style.setProperty('--cb', 'hsl(' + t.h + ',' + t.bs + '%,' + t.bl + '%)');
  el.style.setProperty('--cf', 'hsl(' + t.fgH + ',' + t.fs + '%,' + t.fl + '%)');
  el.style.setProperty('--cdb', 'hsl(' + t.h + ',30%,24%)');
  el.style.setProperty('--cdf', 'hsl(' + t.h + ',55%,74%)');
}

/** 改一门课的颜色。hue 传 null = 恢复自动。 */
function setCourseColor(name, hue) {
  const key = String(name || '');
  if (!key) return;
  const m = Object.assign({}, CFG.cColors || {});
  if (hue == null) delete m[key];
  else {
    const v = Math.round(Number(hue));
    m[key] = Math.max(0, Math.min(359, isFinite(v) ? v : 0));
  }
  CFG.cColors = m;
  store.set(KEY.settings, CFG);
  renderSchedule();
}

/** 把 room 拆成「楼栋 / 房间号」两段，**所有教室都返回**。
 *
 *  教务系统给的是 `01B104`、`02A201` 这种连写。列宽只有 44~50px，
 *  一整串挤一行必然被截断 —— 而房间号恰恰是学生最需要看到的信息。
 *  拆成两段（`@01B 104`）后，两段各自都能完整显示，和 WakeUp 的排法一致。
 *
 *  🔴 **一门课可能给两个教室**：`02B506(D机房),02B505(C机房)`。
 *     两个都是上课地点（比如分机房上课），以前只取第一个 ——
 *     用户 2026-10-19 直接指出来了：「显示了两个教室，只显示了一个」。
 *     现在按逗号拆开、每间一行，全画出来。
 *
 *  括号里是场地类型（`(电工技术实验室)`），找教室用不上，而且一行放不下；
 *  格子里去掉，**完整原文仍在课程详情面板里**。
 *  拆不出来就原样返回（比如「东区操场8」这种没有楼栋编码的）。
 */
function roomList(room) {
  return String(room || '')
    .split(/[,，、;；]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      // 括号可能是全角也可能是半角，偶尔还多一个右括号（`…实验室）)`）
      let clean = s.replace(/[（(][^）)]*[）)]+/g, '').trim();
      clean = clean.replace(/[）)]+$/, '').trim() || s;
      const m = /^(\d{2}[A-Za-z]?)(.+)$/.exec(clean);
      return m ? m[1] + ' ' + m[2].trim() : clean;
    });
}

/** 日视图 / 详情里用的完整教室串：多个教室用 `·` 隔开，括号里的场地类型保留。
 *  日视图一行有 300px 宽，放得下；周视图格子里放不下（见 roomList）。 */
function roomFull(room) {
  return String(room || '')
    .split(/[,，、;；]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' · ');
}

/** 🔴 2026-11-24 U68：周视图格子里用的**短教室名**。
 *  格子只有 44~50px 宽，像「数字经济实训大楼S313」这种长楼名
 *  会占满整块、把下面的教师名挤没（用户圈出的正是这个）。
 *  规则：楼名里的「实训大楼 / 教学楼 / 实验楼」等通用尾缀去掉，
 *  只留「楼名首字 + 房间号」；实在拆不出来就用原串（CSS 仍会折行/限高）。
 *  完整教室串始终在课程详情面板里，这里不丢信息。 */
function roomBrief(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/[（(][^）)]*[）)]+/g, '').trim();   // 去校区括号
  const m = /^(.+?)([A-Za-z]?\d{2,4}[A-Za-z]?)$/.exec(s);
  if (!m) return s;
  let building = m[1].trim();
  const room = m[2];
  building = building.replace(/(实训|实验|教学|综合|办公)?(大楼|楼|馆|中心)$/, '');
  const short = building.length > 3 ? building.slice(0, 2) : building;
  return (short ? short + '·' : '') + room;
}

/** 单/双周判定。
 *
 *  教务系统给的是「逐周精确列表」，所以 [1,3,5,7] 就是隔周上课。
 *  判据：至少 2 周、相邻差全是 2。差不是 2 就是连续周或者有跳跃，
 *  那种情况宁可**不标**也不猜（标错了比不标更坑）。
 *  返回 'odd' / 'even' / ''。
 */
function parityOf(weeks) {
  if (!weeks || weeks.length < 2) return '';
  // 🔴 判据是「所有周次奇偶性一致」，不是「相邻差恒为 2」。
  //    大学英语I（三）周三实测周次 [2,4,6,8,10,12,16,18]——第 14 周停课，
  //    12→16 差 4，用「相邻差 == 2」就判不出双周，角标直接丢掉。
  //    （2026-10-18 跟用户 WakeUp 截图逐格对比时发现。）
  const odd = weeks.filter((w) => w % 2 === 1).length;
  if (odd === 0) return 'even';
  if (odd === weeks.length) return 'odd';
  return '';
}

/** 某周某天的课：day -> period -> [course] */
/* ---------------- 本机调整学校课（U107） ----------------
 *
 * 用户 2026-11-28：「这个教务系统本身的课为什么改不了」——调课、临时改教室是常事，
 * 但学校那套数据我们一个字都不能写（写了下次同步也会被覆盖，还可能把真课表弄坏）。
 *
 * 做法：**只改这台手机上怎么画**。`CFG.courseEdits[课程代码]` 存一份覆盖：
 *   { slots?, weeks?, room? }
 * occupancy 出图前套一层，其它地方（课程详情、成绩、同步）都用原数据。
 * 🔴 原始数据一个字不动，删掉这条覆盖就还原。
 * 🔴 键用课程代码，不是名字 —— 同名不同课（比如两个「体育」）不能互相串。
 */
function courseEdits() {
  const e = CFG.courseEdits;
  return (e && typeof e === 'object') ? e : {};
}

function courseEdit(code) {
  return courseEdits()[code] || null;
}

/** 这门课在本机调整表里的键。
 *  🔴 U109：教务数据里有个别行没有课程号（`code` 是空串）。以前直接拿
 *     `sch.code` 去写调整，`saveCourseEdit` 头一句 `if (!code) return;`
 *     就静默丢了 —— 可界面上已经回了「改好了」。用户看到的就是
 *     「说改好了，其实一点没动」。所以这里给一个稳定的兜底键：
 *     没有课程号就用「课名 + 老师」，同一门课每次算出来都一样。 */
function courseKey(c) {
  if (!c) return '';
  const k = String(c.code || '').trim();
  if (k) return k;
  return 'n:' + String(c.name || '').trim() + '|' + String(c.teacher || '').trim();
}

/** 写 / 删一条本机调整。patch 传 null 表示恢复原样。返回是否真的写进去。 */
function saveCourseEdit(code, patch) {
  const key = String(code || '').trim();
  if (!key) return false;
  const all = Object.assign({}, courseEdits());
  if (!patch) delete all[key];
  else all[key] = Object.assign({}, all[key] || {}, patch);
  CFG.courseEdits = all;
  store.set(KEY.settings, CFG);
  renderSchedule(); renderMe();
  return true;
}

/** 套上本机调整后的课（不改原始对象）。key 是 courseKey(raw)，一并写回 code，
 *  这样隐藏 / 单节隐藏 / 自检用的都是同一个键。 */
function withEdit(c, e, key) {
  const k = key || courseKey(c);
  if (!e) return (k && k !== c.code) ? Object.assign({}, c, { code: k }) : c;
  return Object.assign({}, c, {
    code: k || c.code,
    slots: Array.isArray(e.slots) ? e.slots : c.slots,
    weeks: Array.isArray(e.weeks) ? e.weeks : c.weeks,
    room: (e.room != null && e.room !== '') ? e.room : c.room
  });
}

function occupancy(week) {
  const map = {};
  const hid = hiddenSet();
  const hidSlot = slotHiddenSet();
  const edits = courseEdits();
  allCourses().forEach((raw) => {
    const key = courseKey(raw);
    const e = edits[key];
    // 「只调这一次」：这一周被跳过（见 update_course 的单次调课）。
    if (e && Array.isArray(e.skipWeeks) && e.skipWeeks.indexOf(week) >= 0) return;
    const c = withEdit(raw, e, key);
    if (hid.has(c.code)) return;               // 用户隐藏掉的课不画
    if (!c.weeks || c.weeks.indexOf(week) < 0) return;
    // 🔴 U114：整天调课只该跳那一天那几节，不能把同一门课在这周其他天的也一起抹掉。
    //    skipWeeks 的粒度是「这门课这一周」，粒度太粗；skipCells 精确到「第几周第几天第几节」。
    const cellSkip = (e && Array.isArray(e.skipCells)) ? e.skipCells : [];
    (c.slots || []).forEach((s) => {
      if (hidSlot.has(slotKey(c.code, s.day, s.period))) return;  // 只藏这一节
      if (cellSkip.length && cellSkip.some((x) => x && x.w === week && x.d === s.day && x.p === s.period)) return;
      const k = s.day + ':' + s.period;
      (map[k] = map[k] || []).push(c);
    });
  });
  return map;
}

/* ---------------- 自己加的课 ----------------
 *
 * 用户 2026-11-06：「再加上能自己添加课程的功能」。
 * 为什么需要：教务系统里只有**排进系统**的课 —— 补课、临时加的、实验课、
 * 校外报的班，还有干脆是教务那边漏排的，真实的课表常常比系统里多。
 *
 * 🔴 存在本机（`CFG.myCourses`），重同步**不会**覆盖：它们本来就不在教务数据里，
 *    要是混进 DATA 里，下一次同步就被整份替换掉了。
 * 🔴 只在看「本学期」时出现。翻到上学期还画着今年自己加的课，那是假话。
 * 🔴 code 用 `my:` 开头 —— 教务系统的课程代码不可能长这样，隐藏、详情、
 *    去重都靠它区分「这条是我自己加的」。
 */
function myCourses() {
  const a = Array.isArray(CFG.myCourses) ? CFG.myCourses : [];
  return a.filter((c) => c && c.name);
}

/** 课表上该画哪些课：教务给的 + 自己加的（只看本学期时）。 */
function allCourses() {
  const base = (curTT().courses || []);
  return TT ? base.slice() : base.concat(myCourses());
}

function saveMyCourses(list) {
  CFG.myCourses = list;
  store.set(KEY.settings, CFG);
  renderSchedule(); renderMe();
}

/** 这条是不是用户自己加的（不是教务系统给的）。 */
function isMyCourse(c) {
  return String((c && c.code) || '').indexOf('my:') === 0;
}

/** 周次输入 → 周次数组。**认不出返回 null**，让调用方明说，别猜。
 *
 *  能认：`1-16`（连着上）、`1,3,5`、`2-16双`、`1-15单`、`1~16`、`1到16`，
 *        中文逗号顿号空格都当分隔符。
 *  🔴 上限夹到 totalWeeks()：填 `1-30` 而学期只有 18 周时，多的那几周
 *     永远不会被画出来（也不会报错），人会以为课加失败了。
 */
function parseWeeksText(s, maxW) {
  const t = String(s == null ? '' : s).replace(/[，、;；\s]+/g, ',');
  if (!t.replace(/,/g, '')) return null;
  const lim = Math.max(1, Number(maxW) || 30);
  const out = new Set();
  const parts = t.split(',').filter(Boolean);
  if (!parts.length) return null;
  for (const raw of parts) {
    const m2 = /^(\d{1,2})[-~到](\d{1,2})([单双])?$/.exec(raw);
    const m1 = /^(\d{1,2})([单双])?$/.exec(raw);
    const m = m2 || m1;
    if (!m) return null;
    const a = Number(m[1]);
    const b = m2 ? Number(m[2]) : a;
    const par = (m2 ? m[3] : m[2]) || '';
    if (!(a >= 1) || b < a) return null;
    for (let w = a; w <= b && w <= lim; w++) {
      if (par === '单' && w % 2 === 0) continue;
      if (par === '双' && w % 2 === 1) continue;
      out.add(w);
    }
  }
  const arr = Array.from(out).sort((x, y) => x - y);
  return arr.length ? arr : null;
}

/** 学期一共几周（至少 1）。 */
function allWeeks() {
  const n = Math.max(1, totalWeeks() | 0);
  const out = [];
  for (let w = 1; w <= n; w++) out.push(w);
  return out;
}

/** 课表页此刻显示的是第几周。 */
function shownWeek() {
  return CFG.view === 'day'
    ? (CFG.cursor ? weekOf(parseYmd(CFG.cursor)) : currentWeek())
    : (CFG.week || currentWeek());
}

/** 跳到某一周（只动视图，不动数据）。加完课用它把结果亮给用户看。 */
function gotoWeek(w) {
  const n = Number(w);
  if (!(n >= 1)) return;
  if (CFG.view === 'day') CFG.cursor = ymd(addDays(startDate(), (n - 1) * 7));
  else CFG.week = n;
  store.set(KEY.settings, CFG);
  renderSchedule();
}

/** 连续节次 → 表单里的「时间段」行（一门课一天可能有好几段）。 */
function slotsToRows(slots) {
  const out = [];
  (slots || []).slice().sort((x, y) => (x.day - y.day) || (x.period - y.period))
    .forEach((s) => {
      const last = out[out.length - 1];
      if (last && last.day === s.day && s.period === last.p1 + 1) { last.p1 = s.period; return; }
      out.push({ day: s.day, p0: s.period, p1: s.period });
    });
  return out;
}

/** 表单里的「时间段」行 → slots。夹到节次范围内、去重、丢掉填错的。 */
function rowsToSlots(rows, units) {
  const seen = {};
  const out = [];
  (rows || []).forEach((r) => {
    let d = Number(r.day);
    if (!(d >= 0 && d <= 6)) d = 0;
    let a = Math.round(Number(r.p0));
    let b = Math.round(Number(r.p1));
    if (!(a >= 0)) a = 0;
    if (!(b >= a)) b = a;
    if (a > units - 1) a = units - 1;
    if (b > units - 1) b = units - 1;
    for (let p = a; p <= b; p++) {
      const k = d + ':' + p;
      if (seen[k]) continue;
      seen[k] = 1;
      out.push({ day: d, period: p });
    }
  });
  return out;
}

/** 加 / 改一门自己加的课。不传 code 就是新加。
 *
 *  用户 2026-11-07 提的两件事，都在这张表单里：
 *    ① 周次不要「第几周到第几周」，要**自己点哪一周就哪一周**；
 *    ② 有时候是补一节，有时候是加一整门课（一周上两次），
 *       所以「上课时间」可以有多段。
 *
 *  `preset` 是从课表空白格长按进来的位置：{day, p0, p1, weeks}（都是 0 基）。
 */
function openMyCourseForm(code, preset) {
  const editing = !!code;
  const cur = editing ? (myCourses().find((c) => c.code === code) || null) : null;
  const units = Math.max(2, (curTT().unitCount) || 10);
  const all = allWeeks();
  const maxW = all.length;

  let rows = cur ? slotsToRows(cur.slots) : [];
  // 🔴 只有「从某一格长按进来的」才预选那一格。凭空点「加一门课」时
  //    **一格都不该亮** —— 0.52.0 之前这里默认塞了「周一第 1 节」，
  //    用户什么都没点，保存出来的课就已经占了一格，而且他自己不知道。
  if (!rows.length && preset && typeof preset.day === 'number') {
    rows = [{
      day: preset.day,
      p0: preset.p0 || 0,
      p1: (typeof preset.p1 === 'number') ? preset.p1 : (preset.p0 || 0),
    }];
  }
  const wkSel = new Set(
    cur ? (cur.weeks || []).filter((w) => w >= 1 && w <= maxW)
        : ((preset && preset.weeks) || all).filter((w) => w >= 1 && w <= maxW)
  );

  // 待安排的课（0.51.0）：只藏了某一节、还没找到新时间的那些。
  // 加课时能直接挑一个，名字 / 老师 / 教室 / 周次全部带过来 ——
  // 用户原话是「添加课程的时候可以把这节课添加到这个时间」，
  // 所以入口在这里，而不是让他先去别处翻。
  const pend = editing ? [] : pendingSlots();
  const pendHtml = pend.length
    ? '<div class="fldlabel">从待安排里挑一节</div>' +
      '<div class="pendchips">' + pend.map((it, i) =>
        '<button type="button" class="pendchip" data-pi="' + i + '">' +
        esc(it.known ? it.name : '（已不在数据里）') + '</button>').join('') +
      '</div>'
    : '';

  $('sheetBody').innerHTML =
    '<div class="sh-title">' + (editing ? '改这门课' : '加一门课') + '</div>' +
    '<div class="sh-sub">仅保存在本机。</div>' +
    pendHtml +
    '<label class="field"><span>课程名</span>' +
      '<input id="myName" type="text" maxlength="24" autocomplete="off" placeholder="像 大学物理实验">' +
    '</label>' +
    // 用户 2026-11-09：「添加课程的时候能不能加个，选时间时可以直接在原课表上
    // 点击，点击那个时间就添加到哪个时间」。
    // 所以那两个「从第几节 / 到第几节」的数字输入没了，换成一张小课表：
    // 点一格开始、再点一格结束。填数字要先在心里数一遍「第 5 节是上午还是下午」，
    // 点格子不用 —— 选的就是他刚在课表上看见的那个位置。
    '<div class="fldlabel">上课时间 · 点下面的格子选</div>' +
    '<div class="pickgrid" id="myPick"></div>' +
    '<div class="picksum" id="myPickSum"></div>' +
    '<div class="pickchips" id="mySlotList"></div>' +
    '<div class="fldlabel">上哪些周</div>' +
    '<div class="wkquick">' +
      '<button type="button" class="wkq" id="myWkAll">全选</button>' +
      '<button type="button" class="wkq" id="myWkOdd">单周</button>' +
      '<button type="button" class="wkq" id="myWkEven">双周</button>' +
      '<button type="button" class="wkq" id="myWkNone">清空</button>' +
    '</div>' +
    '<div class="mywks" id="myWeeks"></div>' +
    '<div class="wksum" id="myWkSum"></div>' +
    '<div class="mrow2">' +
      '<label class="field"><span>教室</span>' +
        '<input id="myRoom" type="text" maxlength="20" autocomplete="off" placeholder="不填也行"></label>' +
      '<label class="field"><span>老师</span>' +
        '<input id="myTeacher" type="text" maxlength="16" autocomplete="off" placeholder="不填也行"></label>' +
    '</div>' +
    '<div class="sheetbtns">' +
      '<button class="btn" id="myNo">取消</button>' +
      '<button class="btn primary" id="myYes">保存</button>' +
    '</div>';

  // 预填。课程名放最后一个 focus 之外的地方先写，避免软键盘一上来就盖住表单。
  if (cur) {
    $('myName').value = cur.name || '';
    $('myRoom').value = cur.room || '';
    $('myTeacher').value = cur.teacher || '';
  } else if (preset && (preset.name || preset.teacher || preset.room)) {
    // 从「待安排 → 排时间」进来的：名字、老师带过来了，**时间不带** ——
    // 原来那节之所以被藏，多半就是那个时间上不了。
    // 🔴 教室也不带（用户 2026-11-09：「教室位置不自动同步过去，让用户自己填」）：
    //    挪了时间的课最常见的两种情况是换了教室、或者教室还没定。自动填上旧教室，
    //    用户很可能直接保存，然后整学期在错的教室门口等 —— 空着让他自己决定更安全。
    $('myName').value = preset.name || '';
    $('myTeacher').value = preset.teacher || '';
  }

  /* ---- 时间段：在一张小课表上点 ----
   * 用户 2026-11-09：「应该点哪个量哪个，再点一下取消，不要设置只能添加两节课的限制」。
   *
   * 所以每一格都是**独立开关**：点一下点亮，再点一下灭掉。没有起点/终点，
   * 也没有段数上限 —— 周一 1-2 节、周三第 5 节、周五晚上那两节，各点各的。
   * 保存时把点亮的所有格子按天排序、连着的合成一段（见 rowsFromSel）。
   *
   * 🔴 为什么不再用「点两下 = 一段」：那个交互要求用户记住「我刚才点的是起点」，
   *    点歪一格整段就错位，而且第二下之前的状态 indistinguishable ——
   *    两节课的限制也是从那儿来的（一段只能是一天里的连续节次）。
   */
  const sel = {};                       // "day:period" → 1
  const selKey = (d, p) => d + ':' + p;
  rows.forEach((r) => {
    for (let p = r.p0; p <= r.p1; p++) sel[selKey(r.day, p)] = 1;
  });

  /** 点亮的格子 → 按天、按节次排好的 slots。 */
  const slotsNow = () => Object.keys(sel)
    .map((k) => ({ day: Number(k.split(':')[0]), period: Number(k.split(':')[1]) }))
    .sort((a, b) => (a.day - b.day) || (a.period - b.period));

  const segTextOf = (runs) => runs.map((r) => '周' + DAY_CN[r.day] + ' 第 ' + (r.p0 + 1) +
    (r.p1 > r.p0 ? '–' + (r.p1 + 1) : '') + ' 节').join('、');

  const paintPick = () => {
    const days = [0, 1, 2, 3, 4, 5, 6];
    const usedDays = {};
    slotsNow().forEach((s) => { usedDays[s.day] = true; });
    // 用户 2026-11-09：「用户添加课程显示课程表时，把所有现有课程也都简要显示在表上，
    // 方便用户辨别」。原来这张小课表只有空格子，选时间等于闭着眼睛点 ——
    // 他得记住「周三第 5 节是空的那节吗」，而那张大课表已经被浮层挡住了。
    // 现在把这一周已排的课浓缩成「色块 + 课名头三个字」铺在格子里，一眼对得上。
    // 🔴 正在改的这门课不算「已有课」—— 它自己占的格子画成选中就够了。
    const occNow = occupancy(currentWeek());
    const myCode = cur ? (cur.code || '') : '';
    const exAt = (d, p) => {
      const list = occNow[d + ':' + p] || [];
      for (let i = 0; i < list.length; i++) {
        if (list[i].code !== myCode) return list[i];
      }
      return null;
    };
    let anyEx = false;
    let h = '<div class="pick-hd"><i></i>' + days.map((d) =>
      '<b' + (usedDays[d] ? ' class="on"' : '') + '>' + DAY_CN[d] + '</b>').join('') + '</div>' +
      '<div class="pick-g">';
    for (let p = 0; p < units; p++) {
      h += '<i class="pick-n">' + (p + 1) + '</i>';
      for (let k = 0; k < days.length; k++) {
        const d = days[k];
        const on = !!sel[selKey(d, p)];
        const ex = exAt(d, p);
        if (ex) anyEx = true;
        h += '<button type="button" class="pick-c' + (on ? ' on cur' : '') + (ex ? ' has' : '') +
          '" data-d="' + d + '" data-p="' + p + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
          (ex ? ' style="' + colorVars(colorHue(ex.name)) + '"' : '') +
          ' aria-label="周' + DAY_CN[d] + '第' + (p + 1) + '节' +
          (ex ? '，已有' + esc(ex.name) : '') + '">' +
          (ex ? '<s>' + esc(String(ex.name || '').slice(0, 3)) + '</s>' : '') +
          '</button>';
      }
    }
    $('myPick').innerHTML = h + '</div>' +
      (anyEx ? '<div class="pick-leg">浅色格子里是已排的课，点上去也能加（会撞课）</div>' : '');

    const list = slotsNow();
    $('myPickSum').textContent = list.length
      ? ('已选 ' + list.length + ' 节：' + segTextOf(slotsToRows(list)))
      : '还没选时间 —— 在上面点亮上课的那几格';
    $('myPickSum').className = 'picksum' + (list.length ? '' : ' bad');
  };

  /** 底下那颗「清空」只在选过东西时出现。 */
  const paintChips = () => {
    const n = Object.keys(sel).length;
    $('mySlotList').innerHTML = n
      ? '<button type="button" class="pick-chip del" id="myClearSlots">清空重选</button>'
      : '';
  };

  const paintSlots = () => { paintPick(); paintChips(); };

  paintSlots();

  // 点格子：点亮 / 灭掉
  $('myPick').addEventListener('click', (e) => {
    const c = e.target.closest ? e.target.closest('.pick-c') : null;
    if (!c) return;
    const d = Number(c.dataset.d);
    const p = Number(c.dataset.p);
    const k = selKey(d, p);
    if (sel[k]) delete sel[k]; else sel[k] = 1;
    paintSlots();
  });

  $('mySlotList').addEventListener('click', (e) => {
    const t = e.target.closest ? e.target.closest('button') : null;
    if (!t || t.id !== 'myClearSlots') return;
    Object.keys(sel).forEach((k) => { delete sel[k]; });
    paintSlots();
  });

  /* ---- 周次 ---- */
  const paintWeeks = () => {
    $('myWeeks').innerHTML = all.map((w) =>
      '<button type="button" class="mywk' + (wkSel.has(w) ? ' on' : '') +
      '" data-w="' + w + '">' + w + '</button>').join('');
    const arr = Array.from(wkSel).sort((x, y) => x - y);
    const sum = $('myWkSum');
    if (!arr.length) {
      sum.textContent = '一周都没选 —— 不选就不会显示';
      sum.className = 'wksum bad';
    } else {
      sum.textContent = '已选 ' + arr.length + ' 周：' + compactWeeks(arr);
      sum.className = 'wksum';
    }
  };

  $('myWeeks').addEventListener('click', (e) => {
    const b = e.target.closest ? e.target.closest('.mywk') : null;
    if (!b) return;
    const w = Number(b.dataset.w);
    if (wkSel.has(w)) wkSel.delete(w); else wkSel.add(w);
    b.classList.toggle('on', wkSel.has(w));
    paintWeeks();
  });

  const setWeeks = (fn) => {
    wkSel.clear();
    all.forEach((w) => { if (fn(w)) wkSel.add(w); });
    paintWeeks();
  };
  $('myWkAll').addEventListener('click', () => setWeeks(() => true));
  $('myWkNone').addEventListener('click', () => setWeeks(() => false));
  $('myWkOdd').addEventListener('click', () => setWeeks((w) => w % 2 === 1));
  $('myWkEven').addEventListener('click', () => setWeeks((w) => w % 2 === 0));

  paintWeeks();

  // 「从待安排里挑一节」：点一下把课名 / 老师 / 教室 / 周次带进表单。
  // 🔴 只填空，**不算已经排好了** —— 用户还得自己选时间再按保存。
  //    这里要是顺手把课存下来，他会得到一节自己没看过时间的课。
  if (pend.length) {
    $('sheetBody').querySelectorAll('.pendchip').forEach((b) => {
      b.addEventListener('click', () => {
        const it = pend[Number(b.dataset.pi)];
        if (!it) return;
        $('myName').value = it.name || '';
        // 教室留空，让用户自己填（见上面 preset 那段的原因）
        $('myTeacher').value = it.teacher || '';
        if (it.weeks && it.weeks.length) {
          wkSel.clear();
          it.weeks.forEach((w) => { if (w >= 1 && w <= maxW) wkSel.add(w); });
          paintWeeks();
        }
        $('sheetBody').querySelectorAll('.pendchip')
          .forEach((x) => x.classList.toggle('on', x === b));
      });
    });
  }

  $('sheetMask').hidden = false;

  $('myNo').addEventListener('click', () => { closeSheet(); });
  $('myYes').addEventListener('click', () => {
    const name = ($('myName').value || '').trim();
    if (!name) { toast('课程名要填'); $('myName').focus(); return; }
    const weeks = Array.from(wkSel).sort((x, y) => x - y);
    if (!weeks.length) { toast('至少要选一周'); return; }
    const slots = rowsToSlots(slotsToRows(slotsNow()), units);
    if (!slots.length) { toast('先点亮上课的那几格'); return; }

    const item = {
      code: editing ? code : ('my:' + Date.now().toString(36)),
      name: name,
      room: ($('myRoom').value || '').trim(),
      teacher: ($('myTeacher').value || '').trim(),
      weeks: weeks,
      slots: slots,
    };
    const list = myCourses().slice();
    const i = list.findIndex((c) => c.code === item.code);
    if (i >= 0) list[i] = item; else list.push(item);
    saveMyCourses(list);
    $('sheetMask').hidden = true;

    // 🔴 加完必须让人**看见**。他可能正看着第 5 周，而课加在第 12 周 ——
    //    不跳过去的话，界面上什么都没变，人会以为没加上，然后加第二遍。
    const here = shownWeek();
    if (weeks.indexOf(here) < 0) {
      gotoWeek(weeks[0]);
      toast('加好了 · 跳到第 ' + weeks[0] + ' 周');
    } else {
      toast(editing ? '改好了' : '加好了');
    }
    // 提醒清单跟着变（新加的课也要「快上课了」）
    remindPush(true);
  });
}

/** 周次数组 → 「1-16」。用来预填表单，别让用户对着一串数字改。 */
function compactWeeks(weeks) {
  const a = (weeks || []).slice().sort((x, y) => x - y);
  if (!a.length) return '';
  const out = [];
  let s = a[0]; let p = a[0];
  for (let i = 1; i < a.length; i++) {
    if (a[i] === p + 1) { p = a[i]; continue; }
    out.push(s === p ? '' + s : s + '-' + p);
    s = p = a[i];
  }
  out.push(s === p ? '' + s : s + '-' + p);
  return out.join(',');
}

/** 删掉一节自己加的课。**只有自己加的能删** —— 教务给的删不掉（同步会回来）。 */
function confirmDelMyCourse(code) {
  const c = myCourses().find((x) => x.code === code);
  if (!c) return;
  askConfirm('删掉这节自己加的课？', c.name, '删掉').then((ok) => {
    if (!ok) return;
    saveMyCourses(myCourses().filter((x) => x.code !== code));
    clearSlotHides(code);                 // 连它身上的「单节隐藏」记录一起清
    store.set(KEY.settings, CFG);
    toast('删掉了');
  });
}

/* ---------------- 隐藏课程 ----------------
 * 为什么需要：教务系统的数据里会有「你实际上不上的课」——实测江财 2026 秋季
 * 就有一门「高等数学Ⅰ(二)」，四个时段**全部**和别的课撞车，而学生实际课表里没有它。
 * 这种脏数据没法靠规则自动判（撞课也可能是真的调课），只能让用户自己点一下藏起来。
 * 键用 course.code：同一门课的多个时段/多个教室共用一个 code，一次隐藏全干净。
 */
function hiddenSet() {
  return new Set(CFG.hidden || []);
}

/* ---------------- 隐藏**单节**课（0.46.0） ----------------
 *
 * 用户 2026-11-06：「加上能隐藏单节课程的功能」。以前只能整门课一起藏 ——
 * 可脏数据常常只脏一格：一门课周一三五，只有周三那节是系统多排的/你实际不去的。
 * 整门藏掉，另外两节也跟着没了。
 *
 * 🔴 粒度是**这一格**（课程 + 星期 + 节次），不是这门课。
 * 🔴 一次性把这一块覆盖的每一节都记下来：跨两节的连堂课有两条 slot，
 *    只记第一条的话，第二格还留着半截。调用方传 period 数组。
 */
function slotKey(code, day, period) {
  return String(code || '') + '@' + day + ':' + period;
}

function slotHiddenSet() {
  return new Set(CFG.hideSlots || []);
}

/** 藏 / 放回「某门课的某几节」。periods 是节次数组。 */
function setSlotsHidden(code, day, periods, hide) {
  if (!code || !Array.isArray(periods) || !periods.length) return;
  const s = slotHiddenSet();
  periods.forEach((p) => {
    const k = slotKey(code, day, p);
    if (hide) s.add(k); else s.delete(k);
  });
  CFG.hideSlots = Array.from(s);
  store.set(KEY.settings, CFG);
  renderSchedule(); renderMe();
}

/** 这一格里被单独藏掉的节次（用来在「已隐藏」里说清是哪几节）。 */
function hiddenPeriodsOf(code, day) {
  const s = slotHiddenSet();
  const out = [];
  s.forEach((k) => {
    const m = /^(.*)@(\d+):(\d+)$/.exec(k);
    if (!m) return;
    if (m[1] === String(code || '') && Number(m[2]) === Number(day)) out.push(Number(m[3]));
  });
  return out.sort((a, b) => a - b);
}

/** 去掉所有关于这个 code 的隐藏记录（整门课被删掉时用）。 */
function clearSlotHides(code) {
  const pre = String(code || '') + '@';
  const kept = (CFG.hideSlots || []).filter((k) => String(k).indexOf(pre) !== 0);
  CFG.hideSlots = kept;
}

/** ---------------- 待安排 ----------------
 *
 *  用户 2026-11-08：「如果用户隐藏了一节课，就把这节课存入待安排，默认不显示出来，
 *  然后再添加课程的时候可以把这节课添加到这个时间」。
 *
 *  所以「只隐藏这一节」不再等于「这节没了」，而是**挪进一个候车室**：
 *  课表上照旧不画（默认不显示），但课名、老师、教室都还留着，
 *  等用户想给它找个新时间时，不用重新一个字一个字打。
 *
 *  🔴 记录本体还是 `CFG.hideSlots`（`code@day:period`），**没有另存一份**。
 *     另存一份就是两个真相：用户恢复了一节，待安排里还留着一条幽灵。
 *     这里只是把那份记录**读**成一个能给人看的列表。
 *  🔴 按「课程 + 星期几」合并：一门课在同一个下午藏了第 3、4 两节，
 *     分成两行会让人以为有两个待安排。
 */
function pendingSlots() {
  const byCell = new Map();
  (CFG.hideSlots || []).forEach((k) => {
    const m = /^(.*)@(\d+):(\d+)$/.exec(String(k));
    if (!m) return;
    const key = m[1] + '@' + m[2];
    if (!byCell.has(key)) byCell.set(key, { code: m[1], day: Number(m[2]), ps: [] });
    byCell.get(key).ps.push(Number(m[3]));
  });
  const out = [];
  byCell.forEach((it) => {
    const c = courseByCode(it.code);
    out.push({
      code: it.code,
      day: it.day,
      ps: it.ps.slice().sort((a, b) => a - b),
      // 课不在最新数据里了（教务那边删了/改名了）时，名字取空 ——
      // 调用方必须自己说清楚，不能编一个「这门课」糊过去。
      name: c ? String(c.name || '') : '',
      teacher: c ? String(c.teacher || '') : '',
      room: c ? String(c.room || '') : '',
      weeks: c ? (c.weeks || []) : [],
      known: !!c,
    });
  });
  out.sort((a, b) => (a.day - b.day) || (a.ps[0] - b.ps[0]));
  return out;
}

/** code -> 课程（同 code 可能有多条记录，取第一条够用）。
 *  ⚠️ 走 allCourses()：自己加的课也要能查到 ——「待安排」里查不到就
 *     显示成「这门课已不在最新数据里」。 */
function courseByCode(code) {
  return allCourses().find((c) => c.code === code) || null;
}

/** 这周一共几门课（按课程代码去重，不是按格子数）。
 *  放副标题里是为了让人一眼判断「这一周是不是我要找的那周」——
 *  光看「第 6 周」记不住，但「21 门课」能对上感觉。 */
function weekCourseCount(occ) {
  const s = new Set();
  Object.keys(occ).forEach((k) => occ[k].forEach((c) => s.add(c.code || c.name)));
  return s.size;
}

/** 这一屏显示哪几天（0 = 周一）。
 *
 *  🔴 **固定 7 列：周一到周日全显示**（2026-10-19 改回来的）。
 *
 *  上一版为了给工作日多挤点宽度，周末「整学期有课才显示那一列」。
 *  用户当天就反馈：「为什么没有周日了？很多人周日也有课」。
 *  这个规则有两个毛病：
 *    1. 没课的那天整列消失，用户分不清是「真的没课」还是「软件不支持周日」——
 *       看不见的东西没法被信任。
 *    2. 列数跟着数据变，两个人截同一周的图对不上，翻周时还容易看错列。
 *  宽度是紧了点（7 列比 6 列每列窄约 1/7），但「看得见」比「宽 7 像素」重要。
 *  挤的问题用别的办法补：留白压到 7px、节次栏 30px、字号按三档走（见 CSS）。
 *
 *  ⚠️ 返回值仍是「真实星期几」的数组，不是列号 —— 以后要是再想隐藏某天，
 *     记得 `cols[ci]` 才是星期几，`ci` 只是第几列。
 */
function visibleDays() {
  return [0, 1, 2, 3, 4, 5, 6];
}

// ------------------------------------------------------------------ 切换页

/* 🔴 底部**固定 5 个**，别再往上加。
   2026-10-21 用户提的：主流 App 底部最多 5 个，我们一度挤到 6 个。

   `calendar` / `rooms` 不是 tab，是**从课表页进去的子页**：
   底部继续亮着「课表」—— 校历和空教室本来就是「同一时间维度的另一面」，
   放在课表底下比单独占一个位置更顺。 */
/* 底部 4 格（2026-11-24 起）：课表 / 学习 / 生活 / 我的。
   「功能」那一格按 U67 改成「生活」，页面重排成小组件卡（见 LIFE_WIDGETS）。
   「百科」那一格用户要求整栏删掉（正文本来就在腾讯文档里，入口留着也只是
   跳一次外链）。中间那格的历史：公告 → WIKI → 百科 → 功能 → 生活。 */
const TABS = ['schedule', 'exams', 'campus', 'me'];
const SUBPAGES = ['calendar', 'rooms', 'accounts', 'notice', 'stats', 'services',
                  'feedback', 'perm', 'plugins', 'plgpage'];
/* 子页是从哪个 tab 进去的 —— 返回时回那里，底部也要高亮那一个。
   原来只有校历/空教室两个、都挂在课表下，所以写死成 'schedule'；
   0.14.0 的「账号管理」是从「我的」进去的，再写死就会高亮错 tab。
   0.50.0 的「校园服务」同理：它挂在「功能」下，是那一页的低频区块。 */
const SUB_PARENT = { calendar: 'schedule', rooms: 'schedule',
                      accounts: 'me', notice: 'campus', stats: 'me',
                      services: 'campus',
                      // 2026-11-10：问题反馈挂在「我的」。放在这里而不是底部，
                      // 理由和其他子页一样 —— 它不是天天用的。
                      feedback: 'me',
                      // 2026-11-15：权限自检挂在「我的」。它是一次「看看哪儿没配对」
                      // 的检查，一学期点不了两次，不该占底部一个位置。
                      perm: 'me',
                      // 2026-11-28 U119：插件市场也独立成一页了。它挂在「我的」下面，
                      // 但和权限那种「一学期点两次」不同 —— 装插件、看更新是常事，
                      // 所以底部 tab 仍亮「我的」，返回也是一步。
                      plugins: 'me',
                      // 2026-11-28 U130：插件自己的页面。它是从生活页那张卡
                      // 点进来的，所以挂在「生活」下面，返回一步回生活页。
                      // 🔴 所有插件共用这一页（id 固定），当前是哪一个由 PLGP 记着。
                      plgpage: 'campus' };

/* 当前真正在显示哪一页。
   🔴 不能拿 `.tab.active` 反推：子页亮的是「课表」，在空教室页按返回
      会以为自己在课表、直接退出 App（这就是为什么要有这个变量）。 */
let CUR_PAGE = 'schedule';

/* ---------------- 换页的动静 ----------------
   用户 2026-11-08 先说「点开和退出页面都是瞬间变化屏幕的，能不能做一下过渡动画」，
   第一版做完回来说：「完全没有流畅性可言，切换界面就上下闪一下」。

   🔴 第一版为什么闪：只让新页动、旧页立刻收走。`.page` 是铺满 100dvh 的块，
      新页从 translateY(6px) 起步，**顶部就露出 6px 的 App 底色**
      （实测 getBoundingClientRect().top = 6，而 #app 顶是 0），再压一层
      opacity .7 —— 150ms 里人眼读到的就是「内容跳一下 + 底色露一下」。
      横向更明显：translateX(22px) 会露 22px 的竖边。

   现在改成 iOS 那种**两页叠着走**：旧页不消失，跟着往旁边让 26%，
   新页从右侧整幅滑上来盖住它。任何时刻两页都首尾相接（底色一秒都没露）：
     进：新页左缘 W−W·t，旧页右缘 W−0.26W·t，恒有 W−W·t ≤ W−0.26W·t；
     退：反过来，等号只在 t=1 成立。
   闪的根就没了 —— 不是把位移调小，是**让它不再有缝**。

   🔴 底部五个 tab 之间**整幅左右切**（0.50.0 v5 起，用户两次点名）。
      这三版都试过，用户一句话一版：
        瞬切        —— 第一次提「完全没有过渡动画」；
        淡入 + 6px  —— 第二次提「切换底部栏还是不像在换页」；
        左右滑      —— 这一版。
      为什么这次的方向是**有意义的**：`TABS` 是个固定顺序的数组，
      点第 4 格和第 2 格点第 3 格，谁在左谁在右是确定的 —— 方向由下标算，
      不用猜。所以「平级 tab 没有进退」这个理由不成立（那是对没有顺序的
      tabbar 说的，比如 iOS 里可以自定义排序的那种）。
      ⚠️ 时长仍比子页短（240 vs 360）：同一个屏幕位置换内容，
         人对慢的容忍度更低，这是唯一一处两档不同的原因。

   🔴 只用 transform，不做透明度渐变：两页叠着改透明度会「重影」
      （半透明的上层透出下层正在动的内容），整页改透明度在低端机上也很贵。
   🔴 不用 View Transitions API（外面最流行的做法）：要 WebView 111 以上，
      我们最低支持 Android 6，还有一批不跟系统更新的 WebView。
      Web Animations 是 Chrome 36 就有的，全都能跑，不用维护两套代码。 */
/* 0.51.0 起 360ms（240 的 1.5 倍，也就是用户说的「0.75 倍速」）。
   走过的三档：
     240ms —— 用户「太快了，0.5 倍速才是正常速度」；
     480ms —— 按 0.5 倍速给的，用户「速度有点慢了，改成 0.75 倍速」；
     360ms —— 480 × 0.75 = 360，正好落在他两次说的区间里。
   ============================================================
   为什么**只加时长、不动曲线**：
   换成 emil-kowalski 那种强 ease-out（cubic-bezier(.23,1,.32,1)）或抽屉曲线
   （.32,.72,0,1），半程就走完 87%~96%，剩下的一半时间只在挪最后几个像素。
   240ms 时这叫「利落」，360ms 就开始像「卡住了」—— 尾巴太长比短动作更伤。
   这条 (.4,.5,.25,1) 半程 86%、四分之三处 98%，摊到 360ms 上每一段都还在动。
   ⚠️ 再往上（600ms 以上）就会明显「黏手」，那要同时换曲线，不能只调数字。 */
const PG_MS = 360;
/* 底部五个 tab 之间：**整幅左右切**，比进出一层更快。
   同一个屏幕位置换内容，人眼对「慢」的容忍度远低于隔一层进出 ——
   iOS 的 tabbar 换页、微信的切换都在 200~260ms 之间。
   🔴 240 是量出来的下限：再短（≤180）整幅平移就成了「闪一下」，
      眼睛还没跟上就结束了；子页的 360 放到 tab 上会显得拖沓。
   🔴 只在「左右平级的 tab」上用，子页仍然走下面那套 26% 让位。 */
const PG_TAB_MS = 240;
/* 起步不拖、尾巴不黏。
   量过几组：内置 ease-out 走完一半时间才到 60%；(.32,.72,0,1) 那种强曲线
   一半时间已经到 96%，最后四分之一的时间只挪几个像素，看着像「蹭着停下」。
   这条是半程 86%、四分之三处 98% —— 前半段把位移走完，剩下一小截平滑落位。

   🔴 **试过换成弹簧（linear() 采样 + 0.7% 过冲），退回来了。**
      2026-11-10 想照 OriginOS 6 的原子动效做「末段轻顿一下」。实测不行：
      整幅页面是**正好一屏宽**的两层首尾相接，落位时过冲 2.5px 就等于
      右缘往里缩 2.5px —— 边上露出一条底色。`check_page_motion` 逐帧量到
      359.02 / 360（差 0.98px），三条「每一帧都盖严」当场红。
      过冲只适合**不铺满屏幕**的东西（按钮、图标、弹层里的内容）；
      铺满整屏的位移一旦过冲，物理上就是「把幕布拉开一条缝」。
      ⚠️ 别用「把过冲调小一点」绕过：0.14% 也是 0.5px，一样贴到判据的容差边上；
         窗口宽度一变（有的手机 393/411dp）就又露。
      想再试的话，先让 `check_page_motion` 的 [E]/[G2] 两段绿了再说——
      那两段量的正是「任何一帧都不许露底」。 */
const PG_EASE = 'cubic-bezier(.4, .5, .25, 1)';
const PG_UNDER = .26;              // 下面那页让开多少（iOS 大约 0.3）

let pgRun = null;                  // 正在跑的那一次：{ a1, a2, top, bot }

/** 系统里开了「减少动效」（无障碍设置）就一点都不动。
 *  这个 App 别处已经有几条 prefers-reduced-motion 规则，口径保持一致。 */
function pgQuiet() {
  try {
    return !!(window.matchMedia &&
              window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) { return false; }
}

/** 只留下这一页。换页和动画收尾都走这一份，别各写一遍。 */
function pgOnly(name) {
  /* U132：改成按 DOM 里真实存在的 .page 来收 —— 插件注册的页面（host.route.add）
   * 不在 TABS/SUBPAGES 这两张表里，按老写法遍历表格会把它漏在外面，
   * 切页时旧的插件页会压在新页上。 */
  document.querySelectorAll('.page').forEach((el) => {
    el.hidden = (el.id !== 'page-' + name);
  });
}

/** 把一页临时变成「盖满整屏、自带底色」的一层。
 *  🔴 必须自己铺底色：`.page` 本身是透明的（底色在 body 上），不铺的话
 *     上层卡片之间那些缝会把**下层正在移动的内容**透出来，看着像重影。
 *  `shadow` 是投影落在哪一侧：`'left'` = 左边缘有影子（新页从右边压过来），
 *  `'right'` = 右边缘有影子（新页从左边压过来）。tab 左右切两个方向都有，
 *  写死 -10px 的话反方向滑会看到影子长在**后面**，像背光。 */
function pgLayer(el, z, shadow) {
  el.hidden = false;
  el.style.position = 'absolute';
  // 🔴 一条条写 top/right/bottom/left，**不用 `inset` 简写**：
  //    inset 是 Chrome 87 才有的，而 `el.animate` 从 Chrome 36 就有 ——
  //    在老 WebView 上会走进动画这条路，却因为 inset 不认而把页面撑成一团。
  el.style.top = '0';
  el.style.left = '0';
  el.style.right = '0';
  el.style.bottom = '0';
  el.style.zIndex = String(z);
  el.style.willChange = 'transform';
  el.style.backgroundImage = 'var(--bg-grad)';
  el.style.backgroundRepeat = 'no-repeat';
  el.style.backgroundSize = 'cover';
  if (shadow === 'right') {
    el.style.boxShadow = '10px 0 24px rgba(16, 30, 55, .18)';
  } else if (shadow) {
    el.style.boxShadow = '-10px 0 24px rgba(16, 30, 55, .18)';
  }
}

/** 把 pgLayer 动过的样式全部还回去 —— 少还一条，那一页下次进来就是错位的。 */
function pgRestore(el) {
  if (!el) return;
  el.style.position = '';
  el.style.top = '';
  el.style.left = '';
  el.style.right = '';
  el.style.bottom = '';
  el.style.zIndex = '';
  el.style.willChange = '';
  el.style.backgroundImage = '';
  el.style.backgroundRepeat = '';
  el.style.backgroundSize = '';
  el.style.boxShadow = '';
}

/** 立刻收尾正在跑的那一次（连点两下、或换页被别的东西打断时）。
 *  🔴 先清 pgRun 再 finish()：finish 会同步触发 finished 回调，
 *     不清的话两边都去 restore，第二次 restore 打在已经还原过的元素上。 */
function pgSettle() {
  const r = pgRun;
  if (!r) return;
  pgRun = null;
  clearTimeout(r.timer);
  // 两条路（整幅左右切 / 子页进出）现在都摆两页、挂两段动画，所以 a1/a2/top/bot
  // 都在；仍按「可能为空」写 —— 万一哪天再加一种只用单页的动画，这里不该崩。
  try { if (r.a1) r.a1.finish(); } catch (e) { /* 已被 cancel */ }
  try { if (r.a2) r.a2.finish(); } catch (e) { /* 已被 cancel */ }
  pgRestore(r.top);
  pgRestore(r.bot);
  document.getElementById('app').classList.remove('pg-run');
  pgOnly(CUR_PAGE);
}

/** 这一次换页该往哪个方向动。返回 '' = 不动（同一页被重复点、首屏）。
 *
 *  'push' 往下一层、'pop' 退回上一层 —— 这两档是「隔着层级」的，用 26% 让位；
 *  'left' / 'right' 是平级 tab 之间的**整幅左右切**，方向由 TABS 的下标算：
 *  'left'  = 新页从右侧进来（往右走，下标变大）；
 *  'right' = 新页从左侧进来（往左走，下标变小）。
 *  🔴 下标算不出来（理论上不会：所有页不是 TABS 就是 SUBPAGES）就**不动**，
 *     宁可瞬切也不要瞎滑一个方向 —— 滑错方向比不滑更让人分不清自己在哪。 */
function pgDirection(prev, name) {
  if (!prev || prev === name) return '';
  if (SUB_PARENT[name]) return 'push';      // 往下钻一层
  if (SUB_PARENT[prev]) return 'pop';       // 退回上一层
  const a = TABS.indexOf(prev), b = TABS.indexOf(name);
  if (a < 0 || b < 0) return '';
  return b > a ? 'left' : 'right';
}

/** 底部 tab 之间的换页（0.50.0 v5）。
 *
 *  用户 2026-11-08 两次提这件事：第一遍「切换底部栏完全没有过渡动画」，
 *  我给了淡入；第二遍「改成左右切换的」。这一版按他说的做整幅左右切。
 *
 *  🔴 和淡入那版最大的不同：**两页都得动**，而且是首尾相接的。
 *     旧页 0 → ∓100%，新页 ±100% → 0，任何一帧左页右缘都正好贴着右页左缘
 *     （两个动画同一条曲线、同一个起点终点，位移之和恒等于 W）。
 *     只让新页滑进来、旧页原地不动，新页滑到一半时右半边会露出旧页 ——
 *     那正是 0.50.0 第一版「露底」的形状，判据 E 段逐帧量过。
 *  🔴 方向相关的只有两件事：新页从哪边进、投影在哪一侧。
 *     两者都用同一个 `sign`，写成两处独立判断迟早会出现「从右进、影子在右」。
 *  🔴 连点：switchTab 每次都先 pgSettle 把上一段收干净，所以永远是
 *     「从干净的一屏出发」，不会两段动画叠加成横飞。
 */
function pgTabSlide(prevEl, nextEl, dir, name) {
  const sign = (dir === 'left') ? 1 : -1;   // +1 = 新页从右边来
  const top = nextEl, bot = prevEl;
  pgLayer(top, 6, sign > 0 ? 'left' : 'right');
  pgLayer(bot, 5, false);
  // 底栏别跟背景做实时模糊（见 #app.pg-run 那条注释）
  document.getElementById('app').classList.add('pg-run');

  const kTop = ['translateX(' + (sign * 100) + '%)', 'none'];
  const kBot = ['none', 'translateX(' + (sign * -100) + '%)'];
  pgRunPair(top, bot, kTop, kBot, PG_TAB_MS, name);
}

/** 两页叠着跑一段，播完把样式还回去、只留落脚那页。
 *
 *  子页的进/退和 tab 的左右切共用这一段 —— 收尾那七八行（还原两页、摘掉
 *  pg-run、pgOnly）写两遍的话，改一处漏一处就是「某一方向上换完页样式没还」，
 *  下次进那一页错位，而且只在那个方向复现。
 *
 *  🔴 `animation.finished` 是 Chrome 84 才有的。老 WebView 上它是 undefined，
 *     `Promise.all([undefined, undefined])` 会**立刻** resolve ⇒ 收尾马上执行 ⇒
 *     样式一撤，页面瞬间跳到终点 —— 看着就是「闪一下」。所以老机器走 onfinish
 *     （Chrome 36 就有），再挂一个超时兜底：两条路哪条先到都收得干净。
 */
function pgRunPair(top, bot, kTop, kBot, ms, name) {
  const opt = { duration: ms, easing: PG_EASE };
  let a1, a2;
  try {
    a1 = top.animate([{ transform: kTop[0] }, { transform: kTop[1] }], opt);
    a2 = bot.animate([{ transform: kBot[0] }, { transform: kBot[1] }], opt);
  } catch (e) {
    // 动画起不来不能连累换页：样式还原，页面照常切
    pgRestore(top); pgRestore(bot);
    document.getElementById('app').classList.remove('pg-run');
    pgOnly(name);
    return;
  }

  const run = { a1: a1, a2: a2, top: top, bot: bot, timer: 0 };
  pgRun = run;
  const done = () => {
    if (pgRun !== run) return;       // 中途被新的换页接走了，收尾归它
    pgRun = null;
    clearTimeout(run.timer);
    pgRestore(top);
    pgRestore(bot);
    document.getElementById('app').classList.remove('pg-run');
    pgOnly(name);
  };
  if (a1.finished && a2.finished) {
    Promise.all([a1.finished, a2.finished]).then(done, () => {});
  } else {
    a1.onfinish = done;
  }
  run.timer = setTimeout(done, ms + 150);
}

function pgMotion(prev, name) {
  const dir = pgDirection(prev, name);
  if (!dir) return;
  const prevEl = $('page-' + prev);
  const nextEl = $('page-' + name);
  if (!prevEl || !nextEl) return;
  if (pgQuiet()) return;
  if (typeof nextEl.animate !== 'function') return;  // 老 WebView：不动，页面照常切
  if (dir === 'left' || dir === 'right') {
    pgTabSlide(prevEl, nextEl, dir, name);
    return;
  }

  // 谁在上面：进是「新的」压旧的；退是「要走的那页」还压在上面往外滑。
  const top = (dir === 'push') ? nextEl : prevEl;
  const bot = (dir === 'push') ? prevEl : nextEl;

  const under = 'translateX(' + (-PG_UNDER * 100) + '%)';
  const kTop = (dir === 'push')
    ? ['translateX(100%)', 'none']
    : ['none', 'translateX(100%)'];
  const kBot = (dir === 'push') ? ['none', under] : [under, 'none'];

  pgLayer(top, 6, 'left');
  pgLayer(bot, 5, false);
  // 这 360ms 底栏别跟背景做实时模糊：它下面正好是页面留白区，糊不出东西，
  // 却要每帧重算一次 22px 模糊 —— 低端机最容易在这一条上掉帧。
  document.getElementById('app').classList.add('pg-run');
  pgRunPair(top, bot, kTop, kBot, PG_MS, name);
}

/** 数据台（控制台）在不在。
 *
 *  2026-11-13 起它整个在 `web/stats.js` 里，**正式版的包里没有这个文件**
 *  （build_apk.py 打正式版时不复制它，也不复制 index.html 里那一段和 stats.css）。
 *  所以这里不能直接读那边的名字 —— 正式版里那个标识符根本不存在，
 *  一读就是 ReferenceError，整份 app.js 在那一行停住（白屏）。
 *  `typeof` 对不存在的名字是安全的，它只会回 'undefined'。 */
function statsReady() {
  return typeof statsLoad === 'function' && statsOn();
}

/* ---- 视口复位：整页左移 / 上移（2026-11-24 U67）-------------------
 * 用户两处反馈：① 点「重新登录设备账号」再回来，整页向左平移；
 * ② 输入完设备编号、键盘收起后，整页上移一截（标题都被切掉）。
 * 根因不在某个页面 —— WebView 在 input focus / 外部 Activity 返回时会
 * **程序性地**滚一下 #app 或根文档；`overflow:hidden` 只挡手势，挡不住这个。
 * 这些容器本来就一像素都不该滚：统一拨回 0，各处生命周期都调一次。
 * ⚠️ 各页内部 `.scroll` 的**纵向**位置是用户自己滚的，绝对不能动；
 *    只把它们的横向归零。 */
function resetViewportShift() {
  const de = document.documentElement, bd = document.body, app = $('app');
  if (de) { if (de.scrollLeft) de.scrollLeft = 0; if (de.scrollTop) de.scrollTop = 0; }
  if (bd) { if (bd.scrollLeft) bd.scrollLeft = 0; if (bd.scrollTop) bd.scrollTop = 0; }
  if (app) { if (app.scrollLeft) app.scrollLeft = 0; if (app.scrollTop) app.scrollTop = 0; }
  document.querySelectorAll('.page .scroll').forEach((el) => {
    if (el.scrollLeft) el.scrollLeft = 0;
  });
}

function switchTab(name) {
  resetViewportShift();
  // 🔴 数据台只有测试版：正式版里被深链指着（?p=stats）也不许开，
  //    否则会看到一张永远「正在取数…」的空页。
  if (name === 'stats' && !statsReady()) return;
  appLog('切到 ' + name);
  // 换页时关掉气泡：它是 fixed 定位的，页都换了它还悬在那儿，
  // 指着的却是上一个页面的行。
  if (typeof wtPopClose === 'function') wtPopClose();
  const pgPrev = CUR_PAGE;
  // 上一次叠层还没滑完就点了别的：先把它收干净，否则两层都还挂在上面。
  pgSettle();
  pgOnly(name);
  CUR_PAGE = name;
  // 用户自己点进来了 —— 这时才允许重新取数（清缓存后那条限制解除）。
  if (name === 'campus' || name === 'services') CAMPUS.noAuto = false;
  // 接水轮询只在「功能」页看得见的时候跑。换到别的 tab 就停 ——
  // 不停的话它会在后台每 10 秒打一次服务器，最长打 10 分钟。
  if (name !== 'campus') wtLiveStopPoll();
  const hl = SUB_PARENT[name] || name;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === hl));
  if (name === 'exams') {
    renderExamView(); renderExams(); renderGrades();
    // 只加载当前那一格：外部平台看的是平台（学习通 / MOOC），
    // 学校平台的数据是整份同步下来的，进页面不用再问一次。
    if (CFG.examView === 'mooc') moocEnter();
    // 停在学习通 / 作业这两格时要进一次；成绩不用。
    // 🔴 认不出来的旧值一律当学习通处理，否则从那个版本升上来的人一进学习页
    //    就什么都不加载 —— 整页空白。
    //    U122 起 'sign' 是**合法**视图（签到整页），不再走这条兜底：
    //    上面 renderExamView 已经把它送进 signEnter，数据照样是学习通那一份。
    else if (!CFG.examView || CFG.examView === 'cx' || CFG.examView === 'work' ||
             EX_VIEWS.indexOf(CFG.examView) < 0) cxEnter();
    // 🔴 2026-11-24 U67：「每次点开学习界面都自动检查学习通没做好」。
    // 原来只有学习通那个子视图（cxEnter）才会查；用户停在 MOOC 视图时切进来
    // 一次都不查。这里**不管当前是哪个子视图**都走一次自动检查，
    // cxAutoCheckOnTab 内部按 20 分钟阈值挡着，20 分钟内反复切页不会重复请求。
    cxAutoCheckOnTab();
    // 随堂练习快查（0.52.3 v6）：进这一页顺手问一次「今天这几门课现在有没有
    // 正在进行的练习/签到」。不 await、不挡渲染，失败就当没查（见 cxLiveRun）。
    cxLiveRun();
  }
  if (name === 'me') renderMe();
  // 插件市场（U119）：每次进来都重拉清单 —— 看到的是缓存那份的话，刚上架 /
  // 刚更新的插件要退出去再进两次才出现。断网时下面会明说「连不上 GitHub」。
  if (name === 'plugins') pluginPaintList(true);
  // 插件自己那一页（U130）：每次进来重画一遍，插件里跟时间有关的内容才对得上。
  if (name === 'plgpage') pluginPagePaint();
  // 数据台（只有测试版）：进来就取一次，一分钟内重复进来不再打。
  // 上面那道 statsReady() 已经在这个分支之前 return 过了，这里只管调用。
  if (name === 'stats') statsLoad(false);
  // 财务处的状态是本机存的，读一下就有（不打学校服务器），所以和慧生活一起刷。
  if (name === 'accounts') {
    renderAccounts(); wtStateRefresh();
    cwStateRefresh(false).then(renderAccounts);
  }
  // 功能：直饮水是这一页的主体，先画本机缓存再探一次网（见 renderWater）
  if (name === 'campus') { renderCampus(); renderWater(); renderLifeWidgets(); }
  // 校园服务（二级页）：门户 / 一卡通 / 办事入口。原来的 `#cpMoreBox` 就在这一页上。
  if (name === 'services') renderServices();
  // 校历纯本地计算，没有网络，每次进来重画一遍就行（跨零点后周次会变）
  if (name === 'calendar') renderCalendar();
  // 公告：本机有就先画，再按新鲜度决定要不要后台刷。
  // （以前是「第一次进来才抓」，等于每次都从空白页开始等 6 个学校站点。）
  if (name === 'notice') enterNotice();
  if (name === 'rooms') {
    renderRooms();
    // 第一次进这一页就直接查一遍：用户点「空教室」就是想看结果，
    // 再让他点一次「查询」属于白等。整个 App 生命周期只自动查这一次，
    // 之后切来切去不再打学校服务器（空教室数据也不会几秒钟就变）。
    if (DATA && !ROOM.autoTried) {
      ROOM.autoTried = true;
      queryRooms().then(() => { loadRoomOptions(); });
    }
  }
  // 课表页重新可见时补量一次：隐藏状态下量不出宽度，两间教室的字号没法缩
  if (name === 'schedule') {
    fitRoomLines($('wkTrack')); fitRoomLines($('dayView'));
    // 轨道（上一周 / 本周 / 下一周）也要重摆：数据可能是在别的 tab 上更新完的，
    // 那会儿量不到宽度，摆在错的位置上 —— 切回来会看到上一周漏在时间栏右边。
    swipeSettle();
  }

  // 换页的动静：放在最后一行 —— 等这一页该画的都画完，动画第一帧就是完整内容。
  pgMotion(pgPrev, name);
  // 动画用 transform 摆位，落定后可能把根容器又推偏一点；再归零一次。
  setTimeout(resetViewportShift, 60);
}
document.querySelectorAll('.tab').forEach((b) => {
  b.addEventListener('click', () => switchTab(b.dataset.tab));
});

/* ---- 键盘弹出时收起底栏（2026-11-23）--------------------------------
 * 用户原话：「打字的时候下面的选项不要一起弹上来啊」。
 * 原因是 APK 的 WebView 用 adjustResize：键盘一起来 #app 变矮，
 * 而底栏是 `position:absolute; bottom:0` —— 它就跟着骑到键盘上面，
 * 看着像「选项跟键盘一起弹出来」。输入的时候没人点底栏，直接藏掉。
 * 🔴 延迟 120ms 再收：从密码框点到学号框会先 focusout 再 focusin，
 *    立刻收会闪一下。 */
let kbHideTimer = 0;
function appKb(on) {
  const app = document.getElementById('app');
  if (!app) return;
  clearTimeout(kbHideTimer);
  if (on) { app.classList.add('kb'); return; }
  kbHideTimer = setTimeout(() => { app.classList.remove('kb'); }, 120);
}
document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) appKb(true);
});
document.addEventListener('focusout', (e) => {
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
    appKb(false);
    // 键盘收起时 WebView 会把根容器滚一下（用户：「输完整个界面上移了一点」）。
    // 键盘动画有 300ms 左右，120ms / 450ms 各拨一次，迟到的那下也能兜住。
    setTimeout(resetViewportShift, 120);
    setTimeout(resetViewportShift, 450);
  }
});
// 视口尺寸变化（键盘弹起/收起、Activity 返回导致的 resize）同样会推偏根容器。
window.addEventListener('resize', () => {
  setTimeout(resetViewportShift, 80);
  setTimeout(resetViewportShift, 400);
});

/* 切到后台就停接水轮询，切回来接着盯。
 * 🔴 不这么做的话，手机锁屏后那条 10 分钟里还在每 10 秒发一次请求 ——
 *    安卓会把这种「后台偷偷联网」当耗电，而且它查的账单本来也没人看。
 * ⚠️ 回到前台要**重新起**：定时器在隐藏时已经清掉了，不重起就永远不查了
 *    （「切回来还是显示正在出水」就是这个坑的形状）。 */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { wtLiveStopPoll(); return; }
  resetViewportShift();
  setTimeout(resetViewportShift, 150);
  // 从内置网页登完教务回来：把 WebView 里的会话抄过来（2026-11-23）。
  // 放在最前面 —— 用户回来第一眼看到的应该是课表，不是那张没绑定的卡。
  if (typeof jxPullWebCookie === 'function') jxPullWebCookie();
  if (CUR_PAGE === 'campus' && WT.live) wtLiveStartPoll();
  // 0.39.0：从后台切回「学习」页也顺手查一次（同样受 CX_AUTO_SEC 挡着）。
  // 用户最常做的动作就是「课间切回来看一眼新作业」，这正是最该是最新的时刻。
  if (CUR_PAGE === 'exams') {
    cxAutoScan();
    // 0.45.0：从内置网页登完 MOOC 回来，这一下正是「该读了」的时刻。
    // 🔴 不接这一下，登录卡上那句「登录完成后回到这个页面，会自动读」
    //    就是空话 —— 人登完回来看到的还是一张「请登录」，只能自己再点一次。
    // 🔴 这里**不能调 moocEnter**：它只在 state === null（头一次进来）时才去读，
    //    「未登录」和「读失败」两种状态它都是直接画完就走 —— 正好是登完回来
    //    最需要重读的那两种。所以直接调 moocRefresh，做完再画。
    if (CFG.examView === 'mooc' && typeof MOOC !== 'undefined' &&
        MOOC.state !== 'ok') {
      moocRefresh(true, false).then(moocPaint);
    }
  }
});

// ------------------------------------------------------------------ 公告

/* 数据来自学校 6 个部门的**公开网页**（校级 / 教务处×2 / 团委 / 后勤 / 信息中心），
 * 不需要登录 —— 所以这一页是整个 App 里唯一「没绑教务账号也能用」的栏目。
 *
 * 🔴 列表和详情分成两个接口，这是有意的：
 *    /api/notice         一次抓 6 个列表页 → 标题 / 日期 / 来源 / 分类
 *    /api/notice/detail  才去抓某一篇的正文 → 从里面抠「时间 / 地点」
 *    合成一个接口的话，一进页面就得抓 60 篇正文，慢，而且把学校服务器打疼。
 *
 * 但只有标题的话，这页跟直接看学校官网没区别 —— 用户要的是
 * 「什么时候、在哪儿、有没有餐券」，那三样只在正文里。
 * 所以列表画完之后**异步**给最上面几条补详情，补到一条就更新一张卡：
 * 用户不用等，也不会盯着一屏「正在加载」。
 */

const NT_TIERS = [
  ['all', '全部'],
  ['impact', '影响出行'],
  ['action', '要办事'],
  ['activity', '活动'],
  ['other', '其他'],
];

const NT = {
  tried: false,     // 抓过一次没有（不管成没成）
  loading: false,
  err: '',
  at: 0,            // 服务端取数的 unix 秒
  total: 0,         // 过滤前的总条数（用来算「76 条里显示最近 60 条」）
  sources: 0,       // 这次成功取到几个源
  failed: [],       // [{source, status, count}] —— 必须往界面上报，不能安静地少一块
  all: [],          // 全部条目，服务端已按日期倒序
  tier: 'all',      // 当前筛选
  fromCache: false, // 这批是不是从本机读出来的（决定要不要顺手刷一次）
  showN: 4,         // 首屏铺几条。真机 360×712 上每条 93px，
                    // 五十九条全铺是 5487px —— 这一页天生是「翻」的，
                    // 但第一屏得先装得下（用户 2026-11-01：每个界面一屏）。
};

/* url → {ok, when, where, summary} 或 {ok:false, error}。
   undefined = 还没取过；有对象 = 取过了（成功失败都算，失败的不再重试）。 */
const NT_DETAIL = {};
/* 正在取的（防止同一条被两个 worker 同时抓）。 */
const NT_BUSY = {};
/* 详情弹层当前是哪一篇。数据晚到时要靠它判断「要不要重画」。 */
let ntSheetUrl = '';

/** 属性值转义。`esc()` 不转引号，直接塞进 data-url="" 会把属性截断。 */
function escAttr(s) {
  return esc(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** 今年的省掉年份（「10-20」），往年的带上（「2025-12」）。
 *  学校通知绝大多数是近两个月的，每条都写「2026-」纯属占地方。 */
function ntDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return String(s || '');
  return m[1] === String(new Date().getFullYear()) ? m[2] + '-' + m[3] : m[1] + '-' + m[2];
}

function ntStamp(sec) {
  const d = new Date(sec * 1000);
  return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
         pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/** 「3 小时前」这种说法。
 *  缓存数据的界面必须用它 —— 「10-21 12:03」要人自己算差多久，
 *  而「1 天前」一眼就知道该不该刷新。 */
function agoText(sec) {
  if (!sec) return '';
  const d = Math.max(0, Date.now() / 1000 - sec);
  if (d < 60) return '刚刚';
  if (d < 3600) return Math.floor(d / 60) + ' 分钟前';
  if (d < 86400) return Math.floor(d / 3600) + ' 小时前';
  if (d < 86400 * 30) return Math.floor(d / 86400) + ' 天前';
  return ntStamp(sec);
}

function ntTierClass(tier) {
  return tier === 'impact' ? 't-impact'
       : tier === 'action' ? 't-action'
       : tier === 'activity' ? 't-activity' : 't-other';
}

function ntFiltered() {
  return NT.tier === 'all' ? NT.all : NT.all.filter((x) => x.tier === NT.tier);
}

/** 一张卡。**详情没到就只画标题** —— 不写「时间：无」，
 *  「没读到」和「没有」是两件事，写成一样等于把错误说成事实。 */
function ntCardHtml(it) {
  const d = NT_DETAIL[it.url];
  const tag = (it.tags && it.tags[0])
    ? '<span class="nt-tag ' + ntTierClass(it.tier) + '">' + esc(it.tags[0]) + '</span>'
    : '';
  let extra = '';
  if (d && d.ok && (d.when || d.where)) {
    extra = '<div class="nt-extra">' +
      (d.when ? '<div class="nt-kv"><span class="k">时间</span><span class="v">' +
                esc(d.when) + '</span></div>' : '') +
      (d.where ? '<div class="nt-kv"><span class="k">地点</span><span class="v">' +
                 esc(d.where) + '</span></div>' : '') +
      '</div>';
  }
  return '<div class="ntitem" data-url="' + escAttr(it.url) + '">' +
    '<div class="nt-title">' + esc(it.title) + '</div>' +
    '<div class="nt-meta">' + tag +
      '<span class="nt-dept">' + esc(it.dept || it.source || '') + '</span>' +
      '<span class="nt-date">' + esc(ntDate(it.date)) + '</span>' +
    '</div>' + extra +
  '</div>';
}

function ntPaintState() {
  const has = NT.all.length > 0;
  const f = NT.failed || [];
  $('ntLoading').hidden = !NT.loading;
  $('ntChips').hidden = !has;
  $('ntSum').hidden = !has;
  $('ntList').hidden = !has;

  // 「一条都没有」和「取失败」要分开说：前者可能真的没通知，
  // 后者是我们没拿到。混成一句「暂无数据」等于把故障说成事实。
  const dead = !NT.loading && NT.tried && !has;
  $('ntEmpty').hidden = !dead;
  if (dead) {
    $('ntEmptyTitle').textContent = NT.err ? '没取到公告' : '这次一条都没取到';
    $('ntEmptyText').textContent = NT.err ||
      '可能是学校网站临时故障，请稍后再试。';
  }

  // 有内容但有源失败 / 刷新失败：黄色提示条。两种情形说两句不同的话。
  let warn = '';
  if (has && NT.err) warn = '刷新没成功（' + NT.err + '），下面是上一次取到的内容。';
  else if (has && f.length) {
    warn = '有 ' + f.length + ' 个来源没取到（' +
      f.map((x) => x.source).join('、') + '），下面的内容可能不全。';
  }
  $('ntWarn').hidden = !warn;
  if (warn) $('ntWarn').textContent = warn;
}

function renderNotice() {
  const all = NT.all;
  const cnt = { all: all.length };
  NT_TIERS.forEach((t) => { if (t[0] !== 'all') cnt[t[0]] = all.filter((x) => x.tier === t[0]).length; });

  // 分类 chip 上带条数：一眼能看出「影响出行」只有两三条、
  // 「要办事」二十几条 —— 这就是回答「公告太杂」最直接的办法，
  // 不用写一段说明文字去解释。
  $('ntChips').innerHTML = NT_TIERS.map((t) =>
    '<button class="chip' + (NT.tier === t[0] ? ' on' : '') + '" data-tier="' + t[0] + '">' +
    esc(t[1]) + (cnt[t[0]] ? '<i class="ntc">' + cnt[t[0]] + '</i>' : '') + '</button>'
  ).join('');

  $('ntSum').textContent = NT.sources + ' 个来源 · ' + NT.total + ' 条' +
    (all.length < NT.total ? '（显示最近 ' + all.length + ' 条）' : '') +
    (NT.at ? ' · ' + ntStamp(NT.at) + ' 更新' : '');

  const list = ntFiltered();
  const shown = list.slice(0, NT.showN);
  $('ntList').innerHTML = shown.map((it) => ntCardHtml(it)).join('') +
    (list.length > shown.length
      ? '<button class="cx-more" id="ntMore">还有 ' + (list.length - shown.length) + ' 条</button>'
      : '');
  // 0.40.0：列表底部那块「内容摘自学校各部门网站，以原文为准。」撤了。
  // 话没少说 —— 详情弹层里本来就有一句「时间地点可能有出入，以原文为准」，
  // 而这里要说的「哪些来源」上面那行 `6 个来源` 已经写了。
  // 一块 39px 的页脚重复一句已有的话，压的正是这一页最紧的那 40 像素。
  ntPaintState();
  // 公告 tab 的红点（0.24.1）：用户说「公告也是[低频的]」——
  // 低频的东西不该靠一个常驻 tab 提醒人去点，而是**有新东西才亮**。
  // 只有正看着公告页的时候才算「看过了」；后台刷到新公告照样亮着。
  ntMarkSeen();
  // 只在**公告页正显示着**的时候才去补正文。
  // 以前是无条件补：开机后台刷新一次就会顺手敲 8 个详情页 ——
  // 用户可能正在看课表，这 8 个请求纯属白打。
  if (CUR_PAGE === 'notice') ntPrefetchFor(list);
}

/* ---------------- 公告的本地缓存 ----------------
 *
 * 为什么要缓存：公告是 6 个学校部门站点串起来抓的，冷启动要两三秒。
 * 用户的原话是「点打开软件自动更新公告」—— 所以顺序必须是
 * **先拿本机这份画出来（立刻有内容），再去后台刷**，
 * 而不是让他对着空白页等 6 个站点。
 *
 * 只存列表，不存正文：正文（NT_DETAIL）是几十 KB 的解析结果，
 * 而且列表里最上面几条一进来就会重新补，存了也是白存。
 */
const NT_CACHE_MAX = 80;

function ntCacheSave() {
  try {
    store.set(KEY.notice, {
      at: NT.at, total: NT.total, sources: NT.sources,
      // 裁一下：公告一直累积，不裁的话 localStorage 会被慢慢撑爆
      all: NT.all.slice(0, NT_CACHE_MAX),
    });
  } catch (e) { /* 存不下就算了，不能因为缓存失败把界面搞坏 */ }
}

/* ---- 公告「有新东西」的红点（0.24.1 → 0.44.0 撤掉）--------------------
   🔴 0.44.0 去掉。用户 2026-11-03：「功能页面底部为什么会有红点？你给红点去掉」。
      红点本来是为了「有新公告」，但它挂在**底部标签栏**上：那是一个导航
      元素，上面出现一个没有任何文字说明的点，用户第一反应是「这里有 bug」，
      而不是「公告有新的」。而且公告那一页自己就会写「新增 N 条」，
      不缺点这个提示。
   ⚠️ 「看过了」的记录仍然留着（NT_SEEN_KEY / ntMarkSeen）：公告页里
      「新」这个标记还要用它。只是不再往标签栏上画点。
   🔴 只读本机缓存来判断，**不动 NT** —— 在这里调 ntCacheLoad() 会把
      NT.tried 置 true，于是 enterNotice 里「先画本机那份」那一支被跳过，
      用户点进公告页会对着空白等 6 个站点（正是以前修过的那个毛病）。
   「看过了」记的是**最新那条的身份**（url），不是时间：学校各站点的日期
   格式不统一，拿时间比大小迟早比错，比身份则只要「是不是同一条」就够。 */
const NT_SEEN_KEY = 'nt.seen';

function ntNewestId(all) {
  const it = Array.isArray(all) && all[0];
  if (!it) return '';
  return String(it.url || it.title || '');
}

/** 「这一屏的公告我看过了」。只在这一页正显示时才算。
 *  🔴 必须同时被 renderNotice **和** enterNotice 调到：
 *     NT.tried 一旦为 true，再进这一页 renderNotice 就不会跑了
 *     （`if (!NT.tried && ntCacheLoad())`），只在 renderNotice 里记的话
 *     「第二次进来」永远不记，红点就再也不灭。 */
function ntMarkSeen() {
  if (CUR_PAGE !== 'notice' || !NT.all.length) return;
  // 0.44.0：只记「看到哪一条」—— 标签栏上的红点已经撤了（见上面那段），
  // 这里仍然要记，因为公告页里每条前面的「新」标记靠它算。
  store.set(NT_SEEN_KEY, ntNewestId(NT.all));
}

/** 从本机读回来。有内容返回 true。
 *  🔴 读回来要标记 fromCache —— 界面得说清楚这是「上次看到的」，
 *     不能把旧数据伪装成刚刷新的。 */
function ntCacheLoad() {
  const c = store.get(KEY.notice, null);
  if (!c || !Array.isArray(c.all) || !c.all.length) return false;
  NT.all = c.all;
  NT.total = c.total == null ? c.all.length : c.total;
  NT.sources = c.sources == null ? 0 : c.sources;
  NT.at = c.at || 0;
  NT.tried = true;
  NT.fromCache = true;
  return true;
}

/** 进公告页 / 开机预热共用的一条路。
 *
 *  顺序很重要：**先画本机那份**（立刻有内容），再决定要不要刷。
 *  反过来就是用户对着空白页等 6 个站点 —— 那正是要改掉的体验。
 *
 *  `stale` 用 10 分钟：服务端自己还有 30 分钟 TTL，所以这里大多数时候
 *  连学校站点都不会碰，只是把本机缓存对齐一下时间戳。 */
/* ---------------- 钉钉通知（0.52.1 v12） ----------------
 *
 *  数据全在原生那边：用户在系统设置里给了「通知使用权」，DingListener 把钉钉
 *  推出来的那条抄一份存在本机（见 Ding.java）。这边只负责画。
 *
 *  🔴 不缓存、不写 localStorage：原生是本机几十条，每次进页面现读一次就够。
 *     再存一份到网页存储，等于把「谁给你发过消息」多留一份在别处。
 *  🔴 网页版拿不到能力（`NativeApi.ding.state()` 是 null）时整块 hidden ——
 *     不是显示一句「仅 App 可用」，是连占位都不要有。
 *  🔴 一屏只画前 {@link DING_SHOW} 条：再往下就是上周的事，去钉钉翻更合适。
 */
const DING_SHOW = 12;

function dingApi() {
  const n = window.NativeApi;
  return (n && n.ding) ? n.ding : null;
}

/** 「09:12 / 昨天 / 3 天前 / 11/2」。一列只有 34px，放不下「昨天 09:12」。 */
function dingWhen(ms) {
  const t = Number(ms) || 0;
  if (!t) return '';
  const d = new Date(t);
  const d0 = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = Math.round((today0().getTime() - d0.getTime()) / 86400000);
  const hm = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  if (diff <= 0) return hm;
  if (diff === 1) return '昨天';
  if (diff < 7) return diff + '天前';
  return (d.getMonth() + 1) + '/' + d.getDate();
}

function dingPaint() {
  const box = $('dingBox');
  if (!box) return;
  const api = dingApi();
  const st = api ? api.state() : null;
  box.hidden = !st;
  if (!st) return;

  const sub = $('dingSub');
  const act = $('dingAct');
  const list = $('dingList');
  const granted = !!st.granted;

  if (!granted) {
    // 权限列表里那一项叫「酱菜通」，不叫钉钉 —— 这里把名字给出来，
    // 用户才知道该勾哪一个。两家一起说：勾一次两个都收。
    sub.textContent = '开启后，钉钉、完美校园的消息在这里也能看到';
    act.textContent = '去开启';
    act.dataset.act = 'grant';
    list.hidden = true;
    list.textContent = '';
    return;
  }

  const items = api.list();
  if (!items.length) {
    sub.textContent = '已开启，最近没有新消息';
    act.textContent = '去钉钉';
    act.dataset.act = 'open';
    act.dataset.pkg = 'ding';
    list.hidden = true;
    list.textContent = '';
    return;
  }

  // 条数写在副标题里：用户要能判断「是不是漏了」。
  // 完美校园那条单独点一下 —— 校园卡的消费通知和「谁找我」不是一回事，
  // 混在一个数字里，用户会以为钉钉里有一堆未读。
  const nw = items.filter((i) => String(i.s || '') === 'wanxiao').length;
  sub.textContent = '最近 ' + items.length + ' 条'
    + (nw ? '（其中校园卡 ' + nw + ' 条）' : '')
    + ' · 只存在本机，不上传';
  // 有列表时这个按钮还是「清空」（用户最常想干的是清掉）。
  // 「打开对应 App」挪到**点某一条**上 —— 点哪条就开哪个，比一个
  // 固定写死「去钉钉」的按钮准。空列表时按钮才变「去…」。
  act.textContent = '清空';
  act.dataset.act = 'clear';
  list.hidden = false;
  list.innerHTML = items.slice(0, DING_SHOW).map((it) => {
    const nm = esc(String(it.t || '通知'));
    const tx = esc(String(it.x || ''));
    const wx = String(it.s || '') === 'wanxiao';
    return '<div class="dingitem' + (wx ? ' wx' : '') + '" data-app="'
      + (wx ? 'wanxiao' : 'ding') + '">' +
      '<span class="dt">' + dingWhen(it.w) + '</span>' +
      '<span class="dx"><span class="dn">' + nm + '</span>' +
      (tx ? '<span class="dc"> ' + tx + '</span>' : '') +
      '</span></div>';
  }).join('');
}

/** 钉钉的几个包名（和 Ding.PKGS、`<queries>` 是同一份）。
 *
 *  专有版排在最前：学校手机上装的是「江西财经大学」那个（`rimet.zzhy`），
 *  官方通用版通常不在。hasApp / openApp 只认**精确包名**，所以只能一个个试。 */
const DING_PKGS = [
  'com.alibaba.android.rimet.zzhy',   // 江财专有版（学校发的）
  'com.alibaba.android.rimet',        // 官方通用版
  'com.alibaba.work.android',         // 阿里郎/专属版
];

/** 拉起钉钉，真的起来了才回 true。
 *
 *  🔴 不能只写一个包名：认死 `rimet` 时，学校那台机器上「装了却说没装、
 *     点了没反应」—— 2026-11-13 用户拿真机 APK 来问，根因就是这。
 *  🔴 老 APK 没有 hasApp（回 'none'）时挨个试：openApp 认白名单，
 *     没装的回 notinstalled，不会把别的 App 拉起来。 */
function dingOpen() {
  const n = window.NativeApi;
  if (!n || typeof n.openApp !== 'function') return false;
  let list = DING_PKGS;
  try {
    const got = DING_PKGS.filter((p) => n.hasApp(p) === '1');
    if (got.length) list = got;
  } catch (e) { /* 老壳：退回挨个试 */ }
  for (const p of list) {
    try {
      if (n.openApp(p) === 'ok') return true;
    } catch (e) { /* 试下一个 */ }
  }
  return false;
}

/** 完美校园的包名（和 Ding.PKGS、NativeBridge.ALLOWED_APPS、`<queries>` 同一份）。 */
const WX_PKG = 'com.newcapec.mobile.ncp';

/** 拉起完美校园，真的起来了才回 true。 */
function wxOpen() {
  const n = window.NativeApi;
  if (!n || typeof n.openApp !== 'function') return false;
  try {
    return n.openApp(WX_PKG) === 'ok';
  } catch (e) {
    return false;
  }
}

function enterNotice() {
  dingPaint();       // 进来先画一次：从系统设置回来时就是靠这个刷新的
  if (!NT.tried && ntCacheLoad()) renderNotice();
  ntMarkSeen();      // 已经加载过的情况：renderNotice 不会再跑，这里补一刀
  if (NT.loading) return;
  const age = NT.at ? (Date.now() / 1000 - NT.at) : 1e9;
  if (!NT.tried || age > 10 * 60) loadNotice(false);
}

async function loadNotice(force) {
  if (NT.loading) return;
  NT.loading = true;
  const gen = CACHE_GEN;          // 同上：清过缓存就把这份结果扔掉
  NT.err = '';
  ntPaintState();
  try {
    const r = await api('/api/notice?limit=60' + (force ? '&force=1' : ''));
    if (gen !== CACHE_GEN) return;  // 清过缓存了：不写 NT、不落盘、不重画
    if (!r || !r.ok) throw new Error((r && r.error) || '没取到数据');
    NT.all = r.items || [];
    NT.total = r.total == null ? NT.all.length : r.total;
    NT.sources = r.sources == null ? 0 : r.sources;
    NT.failed = r.failed || [];
    NT.at = r.at || 0;
    NT.tried = true;
    NT.fromCache = false;
    ntCacheSave();          // 刷成功才落盘：失败时保留上一次那份，别用空列表盖掉
    renderNotice();
  } catch (e) {
    // 🔴 刷新失败不能把已经拿到的列表清空 —— 那是把「这次没刷上」
    //    变成「什么都没有」，比不刷新更糟。
    NT.err = (e && e.message) || String(e);
    NT.tried = true;
  } finally {
    NT.loading = false;
    ntPaintState();
  }
}

/** 取一条的正文（时间 / 地点 / 摘要）。失败也记下来，不再重试。 */
async function ntLoadDetail(it) {
  if (!it || NT_BUSY[it.url] || NT_DETAIL[it.url]) return;
  NT_BUSY[it.url] = true;
  let d;
  try {
    d = await api('/api/notice/detail?u=' + encodeURIComponent(it.url));
    if (!d || !d.ok) d = { ok: false, error: (d && d.error) || '没读到正文' };
  } catch (e) {
    d = { ok: false, error: (e && e.message) || String(e) };
  }
  delete NT_BUSY[it.url];
  NT_DETAIL[it.url] = d;
  ntPatchCard(it.url);
  // 弹层可能已经关了（或者换成了别的弹层）—— 只在它还开着、
  // 且显示的就是这一篇时才重画。不判断的话会把别的弹层内容冲掉。
  if (ntSheetUrl === it.url && !$('sheetMask').hidden) ntPaintSheet(it, d);
}

/** 给列表最上面几条补详情。两个并发：
 *  一个太慢（八条要等八轮），六个就是同时敲学校服务器。 */
function ntPrefetchFor(list) {
  const queue = list.slice(0, 8).filter((x) => !NT_DETAIL[x.url] && !NT_BUSY[x.url]);
  if (!queue.length) return;
  let i = 0;
  const worker = async () => {
    while (i < queue.length) {
      const it = queue[i++];
      if (NT_DETAIL[it.url] || NT_BUSY[it.url]) continue;
      await ntLoadDetail(it);
    }
  };
  worker(); worker();
}

/** 只换这一张卡。整列重画的话，用户正在滑的时候滚动位置和点击态都会丢。 */
function ntPatchCard(url) {
  const nodes = $('ntList').children;
  for (let k = 0; k < nodes.length; k++) {
    if (nodes[k].dataset.url !== url) continue;
    const it = NT.all.find((x) => x.url === url);
    if (!it) return;
    const box = document.createElement('div');
    box.innerHTML = ntCardHtml(it);
    if (box.firstChild) nodes[k].parentNode.replaceChild(box.firstChild, nodes[k]);
    return;
  }
}

function ntPaintSheet(it, d) {
  const meta = [it.dept || it.source || '', it.date || ''].filter(Boolean).join(' · ');
  let kv = '';
  if (d && d.ok) {
    if (d.when) kv += '<div class="sh-row"><span class="k">时间</span><span class="v">' +
                      esc(d.when) + '</span></div>';
    if (d.where) kv += '<div class="sh-row"><span class="k">地点</span><span class="v">' +
                       esc(d.where) + '</span></div>';
    if (d.publish && d.publish !== it.date) {
      kv += '<div class="sh-row"><span class="k">发布</span><span class="v">' +
            esc(d.publish) + '</span></div>';
    }
  }
  let mid;
  if (!d) {
    mid = '<div class="ntd-loading">正在读原文…</div>';
  } else if (!d.ok) {
    mid = '<div class="ntd-loading">没读到正文（' + esc(d.error || '原因不明') +
          '）。下面可以直接打开原文。</div>';
  } else if (d.summary) {
    mid = '<div class="ntd-body">' + esc(d.summary) + '</div>';
  } else {
    mid = '';
  }

  $('sheetBody').innerHTML =
    '<div class="sh-title">' + esc(it.title) + '</div>' +
    '<div class="sh-sub">' + esc(meta) + '</div>' +
    (kv ? '<div class="sh-rows">' + kv + '</div>' : '') +
    mid +
    '<div class="ntd-note">时间地点可能有出入，以原文为准。</div>' +
    '<div class="sheetbtns">' +
      '<button class="btn" id="ntClose">关闭</button>' +
      '<button class="btn primary" id="ntOpen">看原文</button>' +
    '</div>';
  $('ntClose').addEventListener('click', () => {
    ntSheetUrl = '';
    $('sheetMask').hidden = true;
  });
  $('ntOpen').addEventListener('click', () => {
    // 0.17.3 起在 App 内打开：公告正文在门户域名下，带着 CASTGC 进去就不用重登。
    // 以前交给系统浏览器 —— 那是第三个 cookie 罐子，每次都要在浏览器里再登一次，
    // 登完回来还得再切回 App。
    // warn=false：公告源是 www / jwc / tuanwei 这些**公开**新闻站，
    // 没连门户也照样能看，别弹「登录已过期」。
    if (!openApp(it.url, '公告原文', false)) toast('打不开，可以复制链接手动打开');
  });
}

function openNotice(it) {
  ntSheetUrl = it.url;
  ntPaintSheet(it, NT_DETAIL[it.url]);
  $('sheetMask').hidden = false;
  // 预取只覆盖最上面八条，点第 20 条时现取一次。
  if (!NT_DETAIL[it.url]) ntLoadDetail(it);
}

$('ntRefresh').addEventListener('click', () => { if (!NT.loading) loadNotice(true); });
// 公告是「功能」页的子页，返回回那里（见 SUB_PARENT）
$('ntBack').addEventListener('click', () => switchTab('campus'));
$('ntRetry').addEventListener('click', () => loadNotice(true));

/* 钉钉那一块上唯一一个按钮，四个状态共用一个位置（去开启 / 去钉钉 / 清空）。
   用 `data-act` 分流，不绑三个监听 —— 三个监听都得自己判断"现在该不该响应"，
   改一处漏两处。 */
$('dingAct').addEventListener('click', () => {
  const api = dingApi();
  if (!api) return;
  const act = $('dingAct').dataset.act;
  if (act === 'grant') {
    // 系统设置页只在"通知使用权"那一层，用户勾完按返回就回到这里。
    // 拿不到（个别定制 ROM）就告诉他去哪找，别让人以为按钮坏了。
    if (!api.grant()) toast('去 系统设置 → 通知 → 通知使用权 里打开');
    return;
  }
  if (act === 'clear') {
    api.clear();
    dingPaint();
    toast('已清空');
    return;
  }
  if (act === 'open') {
    if (!dingOpen()) toast('没找到钉钉');
  }
});

/* 点某一条通知 → 打开**它来自的那个 App**（v15 起收两家）。
   绑在容器上而不是每条上：列表每次重画都换 innerHTML，绑在条目上必然漏。 */
$('dingList').addEventListener('click', (e) => {
  const it = e.target && e.target.closest ? e.target.closest('.dingitem') : null;
  if (!it) return;
  if (it.dataset.app === 'wanxiao') {
    if (!wxOpen()) toast('没找到完美校园');
    return;
  }
  if (!dingOpen()) toast('没找到钉钉');
});

/* 从系统设置勾完回来，页面不会重新 enter 一次（我们是同一个 WebView），
   所以要在这里补一刀。只在这一页才画，别的地方白算一次。 */
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && CUR_PAGE === 'notice') dingPaint();
});

$('ntChips').addEventListener('click', (e) => {
  const b = e.target.closest ? e.target.closest('.chip') : null;
  if (!b || !b.dataset.tier || NT.tier === b.dataset.tier) return;
  NT.tier = b.dataset.tier;
  NT.showN = 4;      // 换了分类，首屏重新从 4 条开始
  renderNotice();
});
$('ntList').addEventListener('click', (e) => {
  // 「还有 N 条」—— 挂在 #ntList 上而不是按钮上：列表每次重画都会换掉
  // innerHTML，绑在按钮上要每次重绑（漏一次就点不动）。
  if (e.target.closest && e.target.closest('#ntMore')) {
    NT.showN = 9999;
    renderNotice();
    return;
  }
  const card = e.target.closest ? e.target.closest('.ntitem') : null;
  if (!card) return;
  const it = NT.all.find((x) => x.url === card.dataset.url);
  if (it) openNotice(it);
});

// ------------------------------------------------------------------ 课表

/** 换了日历日，就把「看到第几周 / 哪一天」拉回今天。
 *
 *  🔴 `CFG.week` 和 `CFG.cursor` 都存在本机（`zt.settings`），可它们只在
 *     **当天**有意义。2026-10-23 用户报的「周切日显示的不是当天」就是这条：
 *     他昨天看过日视图，cursor 停在 10-22，今天切过去还画 10-22。
 *     更危险的是周视图那一半 —— 上周日看的是第 7 周，周一已经第 8 周，
 *     开 App 还停在第 7 周，照着上周的课表走**会跑错教室**。
 *
 *  规则：同一天内照旧记住（「我刚翻到第 12 周」不能被冲掉），
 *        跨了一天就归位。判断依据是 `seenDay` 而不是「有没有 cursor」。
 */
function syncToday() {
  const t = ymd(today0());
  if (CFG.seenDay === t) return;
  CFG.seenDay = t;
  CFG.week = 0;          // 0 = 「没选过」，renderWeek 会补成 currentWeek()
  CFG.cursor = '';
  store.set(KEY.settings, CFG);
}

/** 日视图该画哪一天。
 *
 *  日视图的日期必须落在「周视图正在看的那一周」里，否则两个视图各说各的
 *  （顶栏写着「第 12 周」，切过去却是第 3 周的某一天）。
 *    · cursor 已经在那周里 —— 同一天内自己翻过天，保留，别抢用户的选择
 *    · 不在 —— 取那一周里**今天这个星期几**；看的就是当周时，正好是今天
 */
function dayAnchor() {
  const w = Math.min(Math.max(CFG.week || currentWeek(), 1), totalWeeks());
  const wd = (today0().getDay() + 6) % 7;
  if (CFG.cursor) {
    const cur = parseYmd(CFG.cursor);
    if (weekOf(cur) === w) return cur;
  }
  return addDays(startDate(), (w - 1) * 7 + wd);
}

/** 课表空着的时候这一屏该说什么。
 *
 *  用户 2026-11-06：「绑定完成之后莫名其妙显示去绑定，但事实上已经绑定了」。
 *
 *  🔴 根因不是判断写错，是**问的问题不对**：以前这段只问「本机有没有课表」，
 *     没有课表就说「还没绑定教务处账号」，还摆一颗「去绑定」。可「有没有课表」
 *     和「绑没绑」是两件事 —— 已绑定的人（界面上甚至还挂着「直接同步 ·
 *     2507****30」）照样被劝去绑一次，而他已经绑过了。
 *     按成绩页那三档的同一条原则分开说：
 *       ① 确实没绑         → 去绑定
 *       ② 绑了，本机还没有   → 直接同步（凭据在上一台机器/电脑上）
 *       ③ 绑了，也同步过了   → 是教务那边没课，别再催他绑
 *  🔴 ②③ 两档必须把「去绑定」**藏掉**。留着它，等于嘴上说「你已经绑了」，
 *     手上还递一张「去绑定」的票 —— 用户只会以为自己没绑上（这次报的就是这个）。
 *  ⚠️ BOUND === null（还没问到 / 网页版没有这个接口）按没绑走：这时候
 *     只有「去绑定」是真能走下去的那条路。
 */
function renderSchEmpty() {
  const box = $('schEmpty');
  if (!box) return;
  const h = box.querySelector('h2');
  const p = box.querySelector('p');
  const bind = $('goBind');
  const quick = $('goQuick');

  // 「绑过」的证据有两个：BOUND 明确为真，或者本机躺着学籍数据。
  // 后者用来兜 BOUND 还没回来（probeBound 不 await）的那几百毫秒。
  const bound = BOUND === true ||
    !!(DATA && DATA.profile && DATA.profile.studentId);
  const synced = !!(DATA && (DATA.profile || DATA.courses));

  if (!bound) {
    h.textContent = '还没绑定教务处账号';
    p.textContent = '绑定后课表成绩同步到手机，断网可看';
    if (bind) bind.hidden = false;
    if (quick) quick.hidden = true;
    return;
  }

  if (!synced) {
    // 换了手机、清了缓存：凭据还在，只是这台机器上什么都没有。
    h.textContent = envText('这台电脑还没同步过', '这台手机还没同步过');
    p.textContent = envText(
      '电脑上存着账号，点下面同步一次，无需密码',
      '点下方「同步」即可，无需再输密码。'
    );
    if (bind) bind.hidden = true;
    if (quick) quick.hidden = false;
    return;
  }

  // 🔴 「没读到」和「没有」必须分开说（2026-11-06）：
  //    课表页开得开、但里面没编号（没分班 / 还没排课 / 页面改版）时，
  //    以前一律显示「教务那边还没排出课」—— 那是把「我没读到」说成「学校没有」。
  if (DATA && DATA.timetableError) {
    h.textContent = '课表这次没读到';
    p.textContent = DATA.timetableError + '。成绩和考试照常能看。';
    if (bind) bind.hidden = true;
    if (quick) quick.hidden = false;
    return;
  }

  // 绑了、也同步过了，就是没有课 —— 新生开学前、放假、这学期没排课都会这样。
  h.textContent = '还没有课表';
  p.textContent = '教务还没排课，或这学期没课；点刷新重试';
  if (bind) bind.hidden = true;
  if (quick) quick.hidden = true;
}

/** 顶上那条「这次没读到，下面是上次同步的」。
 *
 *  🔴 只在**真留了旧数据**时才出现：`timetableError` 有、而且屏幕上确实
 *     还摆着课（`DATA.courses` 非空）。没有旧数据的空课表走 `renderSchEmpty`
 *     那条，那里会把「没读到」和「学校没排课」分开说 —— 两条不许同时出现。
 */
function paintStaleBar() {
  const el = $('schStale');
  if (!el) return;
  const d = DATA;
  const kept = !!(d && d.timetableError && d.courses && d.courses.length);
  el.hidden = !kept;
  if (!kept) { el.textContent = ''; return; }
  const when = d.keptFrom ? timeAgo(d.keptFrom) : '';
  el.innerHTML = '<b>课表这次没读到</b>（' + esc(d.timetableError) + '）。' +
    '下面是上次同步的那份' + (when ? '（' + esc(when) + '）' : '') +
    '，点右上角刷新再试。';
}

function renderSchedule() {
  syncToday();
  paintStaleBar();
  // 每次重画都重新分一次色：课表换学期、加了课、同步到新课，配色都该跟着重排
  rebuildHueMap();
  // 每次重画都把这两个索引丢掉重算：用户可能刚在「学习」页扫完作业、
  // 或者在考试页拉完一场新的，数据换了但索引还是上一次那份。
  _dueIdx = null;
  _exIdx = null;
  const hasData = allCourses().length > 0;
  $('schEmpty').hidden = hasData;
  if (!hasData) renderSchEmpty();
  $('gridWrap').hidden = !(hasData && CFG.view === 'week');
  $('dayWrap').hidden = !(hasData && CFG.view === 'day');
  const isDay = hasData && CFG.view === 'day';
  // 日期条只有日视图要（周视图那行表头就是它，见 renderWeek 里的说明）
  if ($('dayStrip')) $('dayStrip').hidden = !isDay;
  if ($('dayLegend')) $('dayLegend').hidden = !isDay;
  // 日视图才显示左右两颗翻天箭头（见 index.html 的 .wk-arrow）
  if ($('page-schedule')) $('page-schedule').classList.toggle('is-day', isDay);
  // 视图切换按钮上写的是**当前**视图（周 / 日），点一下换成另一个。
  // 以前是两个 SVG 互切，网格图标表示不了「点一下会换一种」。
  $('wkViewLab').textContent = CFG.view === 'week' ? '周' : '日';
  $('viewToggle').classList.toggle('is-day', CFG.view === 'day');
  // 没数据的时候顶上那排「翻周 / 今天 / 切视图」全是无效控件 ——
  // 点了没反应，还让人以为界面坏了，直接收起来。
  document.querySelector('.weekbar').hidden = !hasData;
  if (!hasData) return;
  if (CFG.view === 'day') renderDay(); else renderWeek();
}

/* ---------------- 周视图 ----------------
 *
 * 🔴 **一屏画三页**（上一周 / 本周 / 下一周）并排塞进一条 `.track`。
 *    之前只画当前这一页，手指一拖就把唯一那页推走了，底下什么都没有 ——
 *    用户看到的就是「先整屏空白，再蹦出下一页」。
 *    三页同时在场，拖到一半时左右两边都是真课表，这才叫翻页。
 *    松手后把轨道平移一页、重画三页、再把轨道摆回中间，全在同一帧里完成。
 */
function renderWeek() {
  const total = totalWeeks();
  if (!CFG.week) CFG.week = currentWeek();
  const week = Math.min(Math.max(CFG.week, 1), total);
  // 把夹紧后的值写回去。不然用户在「学期设置」里把总周数从 24 改成 10 时，
  // CFG.week 还停在 18，界面显示第 10 周，但下次 `‹ ›` 是从 18 开始加减的。
  CFG.week = week;

  const ws = addDays(startDate(), (week - 1) * 7);
  const we = addDays(ws, 6);

  // 副标题改成「10.12 – 10.18 · 21 门课」。
  // 原来写「10月12日 - 10月18日」，中文月份把一行占满，没地方再放门数。
  // 标题：`第 12 周 周一`（2026-11-23 照江财通的样子，把「今天周几」并进第一行）。
  // 只有「今天在这一周里」时才加 —— 翻到别的周还写周几就是假话。
  const sameWeek = weekOf(today0()) === week;
  $('wkNum').textContent = '第 ' + week + ' 周' +
    (sameWeek ? ' 周' + DAY_CN[(today0().getDay() + 6) % 7] : '');

  // 门数单独包一层：顶栏加了刷新按钮之后，320dp 的老机型只剩 107px，
  // 日期范围 + 门数放不下，会变成「10.19 – 10.25 · 14 …」。
  // 让门数先让位（它是锦上添花），日期范围必须完整 —— CSS 里按宽度藏。
  //
  // 🔴 看历史学期时，副标题换成「大一上 · 9.01–9.07」：
  //    这一屏最要紧的信息不再是「几门课」，而是「我看的是哪一学期」——
  //    否则往上翻两页，用户根本分不清这张表是今年还是去年的。
  //    同时「现在」按钮比「今天」宽，顶栏只剩 100 来像素，
  //    再挤下去副标题会变成「大一上 · 9.01 – …」，日期被省略号吃掉。
  //    所以：按钮只写「现在」两字（CSS `.is-back` 再收窄内边距），
  //    副标题的日期连接符也从 ` – ` 收成 `–`（省两个字符宽度）。
  $('wkRange').innerHTML = TT
    ? '<b class="wk-term">' + esc(termShort(TT.semester)) + '</b> · ' +
      mdDot(ws) + '–' + mdDot(we)
    : mdDot(ws) + ' – ' + mdDot(we) +
      '<i class="wk-cnt"> · ' + weekCourseCount(occupancy(week)) + ' 门课</i>';
  // 第三行：这条手势提示（2026-11-23 照用户给的参考图补上）。
  // 箭头删掉之后，「怎么翻周」这件事就只剩滑动一条路 —— 不写出来没人知道。
  if ($('wkTip')) $('wkTip').textContent = '左右滑动翻周';
  // ⚠️ 周视图**不画**那条日期条：网格自己那行表头（周一 / 23）就是它，
  //    再挂一条就变成「上面一行数字、下面又一行星期」，重复且多占 40px。
  //    参考图里那一条其实就是表头，只是画成了「星期在上、日期数字在下」。
  // 已经在「本周」时把「今天」按钮标成浅蓝：按下去没变化，
  // 不标的话用户会以为按钮坏了。
  // 历史学期下这个按钮变成「回到现在」—— 否则它点了会跳到「历史学期的今天」，
  // 而那个日期根本不存在（week 被夹到 1，看着像没反应）。
  $('wkToday').classList.toggle('is-here', ttIsNow() && week === currentWeek());
  $('wkToday').classList.toggle('is-back', !ttIsNow());
  $('wkToday').textContent = ttIsNow() ? '今天' : '现在';

  renderGutter(week);
  const track = $('wkTrack');
  track.innerHTML = '';
  // 越界那一页画成空表：拖到头时橡皮筋只露一点点边，
  // 露出一张别的周的课表会让人以为翻页翻错了。
  [[week - 1, week > 1], [week, true], [week + 1, week < total]].forEach((p, i) => {
    const g = buildWeekGrid(p[1] ? p[0] : 0);
    if (i === 1) g.id = 'grid';   // 中间那页才是「当前页」，测试和老代码都认这个 id
    track.appendChild(g);
  });
  fitRoomLines(track);
  centerTrack(track);
}

/** 放不下的单行文本：量一下宽度，放不下就把字号往下压（最低 8px）。
 *
 *  管两类元素，都是「裁一半等于没写」的东西：
 *    · `.br2` —— 双教室号 `02B506`。9.5px 在电脑上量得下，在用户手机上
 *      末尾那个 6 被裁掉一半（2026-10-19 截图）。
 *    · `.bt`  —— 老师名字。带单双周角标的块还要让出右下角 12px，
 *      于是「李怡琦」显示成「李…」（2026-10-30 截图）。
 *
 *  🔴 为什么不靠 CSS 定死字号：Android WebView 的 Roboto 比桌面 Chromium 宽。
 *     只有**量出来**才知道放不放得下。判据用 scrollWidth > clientWidth ——
 *     元素是 nowrap + overflow:hidden，放不下时 scrollWidth 会大于可视宽度。
 *     `clientWidth` 不含 padding，所以 `.bt` 让给角标的那 12px 自动算在内。
 */
function fitRoomLines(root) {
  const els = root.querySelectorAll('.br2, .bt');
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    el.style.fontSize = '';
    el.classList.remove('wrap');       // 每次重画都从「不折行」重新量
    // 页面被切走时（display:none）量出来全是 0，硬缩会把字号一路压到 8px。
    // 量不了就先不动，等切回课表页时 switchTab 会再调一次。
    if (!el.clientWidth) continue;
    // 🔴 起始字号必须**读 CSS**，不能写死一个数。写死 9.5 而 CSS 是 10 的话，
    //    第一次比较用的是 10px（还没赋值），循环第一轮直接跳到 9.0 ——
    //    9.5 这一档永远试不到，最后可能多缩半档还差 1px 被裁。
    let size = parseFloat(getComputedStyle(el).fontSize) || 10;
    while (size > 8 && el.scrollWidth > el.clientWidth + 0.5) {
      size -= 0.5;
      el.style.fontSize = size.toFixed(1) + 'px';
    }
    // 8px 还是放不下：老师名折到第二行（CSS 的 `.bt.wrap`），完整比截断重要。
    // ⚠️ 只对 `.bt` 这么做。`.br2` 的注释写明「锁死 nowrap，再折行就真的
    //    塞不下（360dp 实测溢出 10px）」—— 教室号折行会把格子撑破。
    if (el.classList.contains('bt') && el.scrollWidth > el.clientWidth + 0.5) {
      el.classList.add('wrap');
    }
  }
}

/** 「上午 / 下午 / 晚上」之间的那几道缝（0.50.0 v9）。
 *
 *  用户 2026-11-09：「课表界面，能不能把上午和下午，下午和晚上，的中间略微留点间隙」。
 *  为什么是「少量留白」而不是三张小卡片：一天十节的表本来就满，
 *  拆成三块会把「连着上」这件事画断 —— 而连堂（第 3、4 节一门课）是常态。
 *
 *  🔴 界**不写死**成第 4 节、第 8 节。界是作息本身给出来的：
 *     相邻两节之间空出半小时以上（午饭、晚饭），那里就是上午/下午/晚上的分界。
 *     写死的话，改了作息（12 节、或者上午 5 节）缝就落在错的地方，
 *     而且看起来像是课表画错了。
 *  🔴 时间读不到（'' 或格式不认识）就**不放缝**：宁可没有，
 *     也不能凭空在课表中间插一道白条。
 */
const DAY_BREAK_MIN = 45;      // 两节之间空出这么多分钟，算分段

function dayBreaks(tt, units) {
  const out = [];
  for (let p = 1; p < units; p++) {
    const end = hhmmToMin(tt[p - 1] && tt[p - 1][1]);
    const start = hhmmToMin(tt[p] && tt[p][0]);
    if (end === null || start === null) continue;
    if (start - end >= DAY_BREAK_MIN) out.push(p);   // 第 p 节（0 基）之前断开
  }
  return out;
}

/** 节次（0 基）→ 网格行号。缝自己也占一行，所以行号不再是 p + 2。 */
function rowOf(p, breaks) {
  let extra = 0;
  for (let i = 0; i < breaks.length; i++) if (breaks[i] <= p) extra++;
  return p + 2 + extra;
}

/** 整张表的行模板：表头 + 每节一行 + 分段的缝。 */
function gridRowsCss(units, breaks, breakH) {
  const out = ['40px'];
  const tt = times();
  for (let p = 0; p < units; p++) {
    out.push('var(--cell-h, 56px)');
    if (breaks.indexOf(p + 1) >= 0) {
      // 有名字的缝（午休 / 晚餐）留高一点，才放得下那两个字
      out.push((breakLabel(tt, p + 1) ? BREAK_LABEL_H : breakH) + 'px');
    }
  }
  return out.join(' ');
}

/** 这条缝叫什么。空串 = 不给名字，按普通缝处理。
 *
 *  2026-11-23 用户给的参考图里，中午和傍晚那两段是写着「午休」「晚餐」的 ——
 *  它比空着一条白缝有用：一眼知道「接下来是下午的课」还是「晚上还有一节」。
 *  判据用**真实作息时间**，不写死第几节：作息改了（第一节 8:00 还是 8:20）
 *  这里跟着走，不会把「午休」标到上午去。
 */
function breakLabel(tt, p) {
  const end = hhmmToMin(tt[p - 1] && tt[p - 1][1]);
  const start = hhmmToMin(tt[p] && tt[p][0]);
  if (end === null || start === null) return '';
  if (start - end < 30) return '';          // 课间小休息不配名字
  if (start >= 780 && end <= 800) return '午休';   // 12:00 之后、13:20 之前结束的那段
  if (start >= 1080) return '晚餐';                // 18:00 之后才上课
  return '';
}

const DAY_BREAK_H = 6;         // 普通缝的高度（px）
const BREAK_LABEL_H = 24;      // 写名字的缝（午休 / 晚餐）

/** 左边固定的「节次 / 起止时间」栏。它不跟着翻页走，所以只画一次。 */
function renderGutter(week) {
  const units = (curTT().unitCount || 10);
  const tt = times();
  const g = $('wkGutter');
  const breaks = dayBreaks(tt, units);
  g.style.setProperty('--units', units);
  // 行模板要和右边的表格**一模一样**，否则节次和时间会错位半格。
  g.style.gridTemplateRows = gridRowsCss(units, breaks, DAY_BREAK_H);
  let html = '<div class="g-corner"></div>';
  for (let p = 0; p < units; p++) {
    // 三行：开始 / 节次 / 结束。
    // 用户 2026-11-09：「现在是 1 换行 8:00 换行 8:45，你改成 8:00 换行 1 8:45
    // 这种，时间的字体稍微大一些」。所以开始时间提到最上面 —— 找「几点上课」
    // 是竖着扫这一列时最先要的答案，节次只是它的编号。
    // 🔴 行号必须显式给：分段的缝也占一行，靠自动排会有一节掉进缝里。
    //    `data-p` 是给判据用的：DOM 里 row 已经不是 p+2 了（中间夹着缝行），
    //    判据要靠它把「第几行」翻回「第几节」，否则一整排断言都会算错位。
    //
    // 2026-11-10：用户「左边的时间可读性不太好，每两个课时中间画上不太显眼的
    // 虚线，每两节课中间加上实线」。
    //   「课时」= 一节课（1、2、3…），「两节课」= 一个大节（1-2、3-4…）。
    //   所以分组只按**两节一组**，不看作息里真实的间隔 —— 作息改过之后
    //   课间长短会变，但「上午两大节」这件事是课表本来的结构。
    //   （`dayBreaks` 那个 6px 的缝仍在，它跟的是真实课间，两件事不冲突。）
    const bigEnd = ((p + 1) % 2 === 0);
    html += '<div class="g-slot' + (bigEnd ? ' gb' : '') +
      '" data-p="' + p +
      '" style="grid-row:' + rowOf(p, breaks) + '">' +
      (tt[p][0] ? '<i>' + tt[p][0] + '</i>' : '') +
      '<b>' + (p + 1) + '</b>' +
      (tt[p][1] ? '<i>' + tt[p][1] + '</i>' : '') + '</div>';
    // 缝上写字（午休 / 晚餐）。行号 = 这一节的行 + 1，和 gridRowsCss 里那条缝对齐。
    if (breaks.indexOf(p + 1) >= 0) {
      const lb = breakLabel(tt, p + 1);
      if (lb) {
        html += '<div class="g-break" style="grid-row:' + (rowOf(p, breaks) + 1) + '">' +
          lb + '</div>';
      }
    }
  }
  g.innerHTML = html;
}

/** 长按课表里的**空白格子**加课。
 *
 *  为什么是长按而不是点一下：一天有十来个空格，点一下就弹表单，
 *  翻周、滑屏、点到空白处歇一下都会误触。长按等于「我确定要在这里加」。
 *
 *  🔴 手指一动就取消。翻周是横滑、上下滚是竖滑，两种都会先来 touchmove；
 *     不取消的话滑一下课表就弹出表单 —— 那是比误触更烦的事。
 *
 *  🔴 只认 `.g-cell`（空白格）。课程块 `.g-block` 有自己的点击（看详情），
 *     长按它不该冒出一个「加课」。
 */
function bindCellPress(grid, week) {
  let timer = 0;
  let cell = null;
  let sx = 0;
  let sy = 0;

  const clear = () => {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (cell) { cell.classList.remove('press'); cell = null; }
  };

  const start = (x, y, el) => {
    if (!el || !el.classList || !el.classList.contains('g-cell')) return;
    clear();
    cell = el;
    sx = x; sy = y;
    cell.classList.add('press');
    timer = setTimeout(() => {
      timer = 0;
      const d = Number(cell.dataset.day);
      const p = Number(cell.dataset.p);
      clear();
      // 从哪一周按出来的就先只勾那一周 —— 他站在第 5 周，多半是在补第 5 周的课；
      // 想改成整学期，按一下「全选」就行。
      const w = Number(week);
      const weeks = (w >= 1 && w <= totalWeeks()) ? [w] : allWeeks();
      openMyCourseForm('', { day: d, p0: p, p1: p, weeks: weeks });
    }, 520);
  };

  const moved = (x, y) => !!cell && (Math.abs(x - sx) > 8 || Math.abs(y - sy) > 8);

  grid.addEventListener('touchstart', (e) => {
    const t = e.touches && e.touches[0];
    if (t) start(t.clientX, t.clientY, e.target);
  }, { passive: true });
  grid.addEventListener('touchmove', (e) => {
    const t = e.touches && e.touches[0];
    if (t && moved(t.clientX, t.clientY)) clear();
  }, { passive: true });
  grid.addEventListener('touchend', clear);
  grid.addEventListener('touchcancel', clear);

  // 桌面和网页版：鼠标按住也算（判据就是在浏览器里这样点的）。
  grid.addEventListener('mousedown', (e) => start(e.clientX, e.clientY, e.target));
  grid.addEventListener('mousemove', (e) => { if (moved(e.clientX, e.clientY)) clear(); });
  grid.addEventListener('mouseup', clear);
  grid.addEventListener('mouseleave', clear);

  // 安卓 WebView 长按会试着弹系统菜单（选中/分享），把菜单顶掉。
  grid.addEventListener('contextmenu', (e) => { e.preventDefault(); });
}

/** 画某一周的一整张表，返回还没插进文档的 `.grid` 元素。 */
/** 截止缓存按天索引一次（`'2026-11-15' → [条目…]`，当天按时间排好）。
 *
 *  🔴 为什么要缓存：课表一次重画要问 21 次（三页 × 七天 + 日视图三页），
 *     每次都 `JSON.parse` 那 60 条纯属浪费 —— 手指划一下就是 21 次。
 *     一次重画只解析一次，重画入口（renderSchedule）和写入处（dueCacheSave）
 *     各自把它清掉。判据那边量的是行为（点上有、日期对），不受这点影响。
 */
let _dueIdx = null;

/** 截止缓存里的一条（`{t,c,e,k,s}`）是不是被手动标成了「我交过了」。
 *
 *  和作业列表共用同一份标记：key 都是 `课程|标题`，值都是标记那一刻的截止秒。
 *  🔴 三处都要用它（课表刻度 / 提醒 / 加日历）—— 少一处，用户就会看见
 *     「列表里没了、课表上还挂着」这种自相矛盾的画面。
 */
function dueMarked(it) {
  const marks = cxDoneMarks();
  const key = String((it && it.c) || '') + '|' + String((it && it.t) || '');
  if (!Object.prototype.hasOwnProperty.call(marks, key)) return false;
  const at = Number(marks[key]) || 0;
  const e = Number(it && it.e) || 0;
  if (!at || !e) return true;
  return Math.abs(e - at) <= 3600;
}

function dueIndex() {
  if (_dueIdx) return _dueIdx;
  const c = store.get(KEY.due, null);
  const list = (c && Array.isArray(c.list)) ? c.list : [];
  const m = Object.create(null);
  list.forEach((it) => {
    const sec = Number(it && it.e);
    if (!(sec > 0)) return;
    if (dueMarked(it)) return;          // 交过了就不在课表上挂刻度
    const k = ymd(new Date(sec * 1000));
    (m[k] = m[k] || []).push(it);
  });
  Object.keys(m).forEach((k) => {
    m[k].sort((a, b) => Number(a.e) - Number(b.e));
  });
  _dueIdx = m;
  return m;
}

/** 这一天有几条作业/考试到期（读本机那份截止缓存，见 KEY.due）。
 *
 *  用户 2026-11-11：「或者直接在课程表上显示出来哪个作业在何时截止」。
 *  🔴 只读缓存、不打服务器：课表页要能在没网的时候照常画出来。
 *  🔴 缓存里只有「还没过期 + 最多 60 条」（dueCacheSave），所以这里给出的
 *     永远是**下界**，不是「这一天一共要交几样」。文案上不能写成「共 N 条」。
 */
function dueOn(date) {
  return dueIndex()[ymd(date)] || [];
}

/** 当天第几分钟 → `09:05`。 */
function hm2(min) {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(Number(min) || 0)));
  return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
}

/** 截止时刻 → `19:07`。 */
function dueHm(it) {
  const d = new Date(Number(it && it.e) * 1000);
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/* ---- 学校的考试也落到课表上（2026-11-12） ---------------------------
 *
 *  用户 2026-11-12：「考试时间也加进去，包括学习通和学校的」。
 *
 *  两种来源的**性质**不一样，画法就不该一样：
 *    学习通 → 只有「交卷截止」这一刻（dueCacheSave 里 `k:'exam'`），是个**时刻**；
 *    教务处 → 日期 + 考试安排（`09:00-11:00`），是一段**时间**。
 *  时刻画一颗菱形刻度，时间段画一条横跨的带子 —— 带子表达的正是「这段时间被
 *  考试占住了」，这本来就是课表要干的事。
 *
 *  🔴 只收**日期抠得出来**的场次。学校对没排考的写「时间未安排」，那种在考试
 *     页里显示「待定」，但落不到具体某一天上；硬塞进去就是「每天课表上都挂着
 *     一场考试」。
 *  🔴 当前学期在 `DATA.exams` 和 `DATA.examsBySem[当前学期]` 里**各有一份**，
 *     不去重会画两条带子叠在一起，看着像渲染坏了。
 */
let _exIdx = null;

function examIndex() {
  if (_exIdx) return _exIdx;
  const out = Object.create(null);
  const seen = Object.create(null);
  const push = (bucket) => {
    ((bucket && bucket.exams) || []).forEach((e) => {
      const d = examDate(e && e.date);
      if (!d) return;
      const k = ymd(d);
      const r = parseArrange(e && e.arrange);
      // 同一天同名的两场（上午场 / 下午场）靠起始分钟区分，不算重复。
      const id = k + '|' + String(e.name || '') + '|' + (r ? r.b : '-');
      if (seen[id]) return;
      seen[id] = 1;
      (out[k] = out[k] || []).push({
        name: String(e.name || '').trim() || '一场考试',
        b: r ? r.b : null,
        e: r ? r.e : null,
        room: blankField(e.room) ? '' : String(e.room).trim(),
        seat: blankField(e.seat) ? '' : String(e.seat).trim(),
        form: blankField(e.form) ? '' : String(e.form).trim(),
        noTime: !r,
      });
    });
  };
  push(DATA && DATA.exams);
  const by = (DATA && DATA.examsBySem) || {};
  Object.keys(by).forEach((k) => push(by[k]));
  Object.keys(out).forEach((k) => {
    // 定了时间的排前面、按开始时间；「时间未安排」的垫底。
    out[k].sort((a, b) => (a.b === null ? 1e9 : a.b) - (b.b === null ? 1e9 : b.b));
  });
  _exIdx = out;
  return out;
}

function examsOn(date) {
  return examIndex()[ymd(date)] || [];
}

/** 一个时刻（当天的第几分钟）→ 第几节 + 行内比例。
 *
 *  🔴 作息之外不许丢：早于第一节挂到第一节的顶，晚于最后一节挂到最后一节的底。
 *     丢掉就是「今天明明有东西要交，课表上什么都没有」。
 *  🔴 **两节之间的空档**（午休 11:40–14:30、21:10 之后）也要有个去处：
 *     12:30 截止的那条既不在第 4 节里也不在第 5 节里，旧写法会一路掉到最后
 *     一节的底 —— 屏幕上看着像晚上九点多截止。
 *     `prefer='before'` 贴着上一节的底（一个「截止」发生在它之后），
 *     不传就贴下一节的顶（一场「考试」从那儿开始）。
 */
function slotOf(tt, units, m, prefer) {
  let after = -1;
  let before = -1;
  for (let i = 0; i < units; i++) {
    const a = hhmmToMin(tt[i] && tt[i][0]);
    const b = hhmmToMin(tt[i] && tt[i][1]);
    if (a === null || b === null) continue;
    if (m >= a && m < b) return { p: i, f: (m - a) / Math.max(1, b - a) };
    if (b <= m) before = i;
    if (a > m && after < 0) after = i;
  }
  if (prefer === 'before' && before >= 0) return { p: before, f: 1 };
  if (after >= 0) return { p: after, f: 0 };
  if (before >= 0) return { p: before, f: 1 };
  return { p: 0, f: 0 };
}

/** 课表上那些「一点」的标记：作业截止、学习通的考试截止。
 *
 *  用户 2026-11-12：「把未完成作业截止线也标在课表的对应位置……默认缩略
 *  形式，比如以点或者线形式显示在课表上，点击后查看具体作业」。
 *
 *  返回 `[{p, f, n, at, kind}]`：`p` 第几节、`f` 节内比例、`n` 这一节里有几样、
 *  `at` 最早那一分钟、`kind` = `'work'` / `'exam'`。
 *
 *  🔴 **不画横线**，画一颗贴在左缘的竖条 / 菱形。第一版是横穿整列的一条线，
 *     截图一看「代数」被拦腰划了一道 —— 44px 宽的格子里，任何横着走过去的东西
 *     都会变成删除线。竖着的一小颗才是「时间轴上的刻度」，而且不碰字。
 *  🔴 同一节里**同类**的合并成一颗（两条 19:00 / 19:05 相差不到 3px，会糊成
 *     一个粗块），合并后停在**最早**那条 —— 最紧的那件事才有意义；条数靠
 *     `--k` 让刻度长一点，不写数字（44px 放不下，写上去就是压在课名上）。
 *     类别不同的**不合并**：作业和考试得一眼分得开。
 */
function tickMarksOf(date, tt, units) {
  const byKey = new Map();
  const add = (m, kind) => {
    // 截止时刻优先贴上一节的底：一个「截止」发生在那一节之后。
    const s = slotOf(tt, units, m, 'before');
    const k = s.p + ':' + kind;
    const cur = byKey.get(k);
    if (!cur) byKey.set(k, { p: s.p, f: s.f, n: 1, at: m, kind });
    else {
      cur.n += 1;
      if (m < cur.at) { cur.at = m; cur.f = s.f; }
    }
  };
  dueOn(date).forEach((it) => {
    const sec = Number(it && it.e);
    if (!(sec > 0)) return;
    const d = new Date(sec * 1000);
    add(d.getHours() * 60 + d.getMinutes(), it.k === 'exam' ? 'exam' : 'work');
  });
  // 学校那边「时间未安排」的考试也是有这一场的 —— 挂到当天第一节课的顶上，
  // 让「这天有考试」这件事至少看得见，具体时间在明细里写「时间未安排」。
  examsOn(date).forEach((x) => { if (x.noTime) add(-1, 'exam'); });
  return Array.from(byKey.values());
}

/** 这一天的考试时间段 → 课表上横跨的那条带子（只有定了时间的才有）。 */
function examBandsOf(date, tt, units) {
  return examsOn(date).filter((x) => !x.noTime).map((x) => {
    const a = slotOf(tt, units, x.b);
    // 结束时刻可能正好踩在下一节的开头（11:00 下课的考试）：那一刻属于
    // 下一节的开头，带子会多伸出一整节。所以结束按「减一分钟」算。
    const b = slotOf(tt, units, Math.max(x.b + 1, x.e - 1));
    const q = Math.max(a.p, b.p);
    return {
      p: a.p,
      q,
      f1: a.f,
      f2: q === a.p ? Math.max(a.f + 0.06, b.f) : b.f,
      x,
    };
  });
}

/** 一天要画在课表上的东西：刻度 + 考试带子。
 *
 *  `busy` 是这一列「有课」的节次集合。带子只在**整段都空着**的时候才画 ——
 *  考试和上课撞上时（教务排考迟到、调课），一块半透明的卡片压在课上会把课名
 *  透出来，看着像重影；压成实底又把课藏了，用户会以为那天没课。
 *  所以撞课的时候退回一颗菱形刻度（贴在时间轴上、不占地方），信息一样不丢。
 */
function dayMarks(date, tt, units, busy) {
  const ticks = tickMarksOf(date, tt, units);
  const bands = [];
  examBandsOf(date, tt, units).forEach((b) => {
    let clash = false;
    if (busy) {
      for (let p = b.p; p <= b.q; p++) if (busy.has(p)) { clash = true; break; }
    }
    if (!clash) { bands.push(b); return; }
    const s = slotOf(tt, units, b.x.b);
    // 已经在同一节有考试刻度了就别再放一颗（两颗会叠成一坨）。
    const dup = ticks.some((t) => t.kind === 'exam' && t.p === s.p &&
      Math.abs(t.f - s.f) < 0.08);
    if (!dup) ticks.push({ p: s.p, f: s.f, n: 1, at: b.x.b, kind: 'exam', done: true });
  });
  return { ticks, bands };
}

/** 这一天「有事」的清单：考试 + 要交的东西，按时间升序。
 *
 *  日视图和「点开的那张明细」共用这一份 —— 两边各算一次，迟早有一天对不上。
 *  `min` 是当天第几分钟（`null` = 没定时间），排序时垫底。
 */
function dayAgenda(date) {
  const out = [];
  const hmOf = hm2;
  examsOn(date).forEach((x) => {
    out.push({
      min: x.b,
      kind: 'exam',
      title: x.name,
      start: x.noTime ? '—' : hmOf(x.b),
      endLab: x.noTime ? '时间未定' : hmOf(x.e),
      when: x.noTime ? '时间未安排' : (hmOf(x.b) + '–' + hmOf(x.e)),
      sub: [x.room ? '地点 ' + x.room : '', x.seat ? '座位 ' + x.seat : '',
            x.form ? x.form : ''].filter(Boolean).join(' · ') || '还没排考场',
      // 2026-11-14：这两项给「点开看详情」用。教务排的考试没有单场页面，
      // 所以 url 空着；src 写 school，界面上因此不出现「打开学习通」。
      src: 'school', url: '', at: null, course: '',
    });
  });
  dueOn(date).forEach((it) => {
    const sec = Number(it && it.e);
    if (!(sec > 0)) return;
    const d = new Date(sec * 1000);
    out.push({
      min: d.getHours() * 60 + d.getMinutes(),
      kind: it.k === 'exam' ? 'exam' : 'work',
      title: String(it.t || '').trim() || (it.k === 'exam' ? '一场考试' : '一条作业'),
      start: dueHm(it),
      endLab: '截止',
      when: dueHm(it) + ' 截止',
      sub: [String(it.c || '').trim(), it.k === 'exam' ? '考试' : '作业']
        .filter(Boolean).join(' · ') || '没写是哪门课',
      // 学习通那条：条目自己的地址（dueCacheSave 存的 u）和来源。
      // 有地址才能「点一下就落到那条作业上」，没有就只能去列表里找。
      src: it.s || 'cx', url: String(it.u || ''), at: sec,
      course: String(it.c || ''),
    });
  });
  out.sort((a, b) => (a.min === null ? 1e9 : a.min) - (b.min === null ? 1e9 : b.min));
  return out;
}

function buildWeekGrid(week) {
  const ws = addDays(startDate(), (week - 1) * 7);
  const occ = week >= 1 ? occupancy(week) : {};
  // 显示哪几天。拿到的是**真实星期几**，不是列序号 ——
  // 跳过空的周末列之后，最后一列的 d 可能是 4（周五）也可能是 6（周日），
  // 拿列号当星期用会把课画到错误的列上。
  const cols = visibleDays();
  const days = cols.length;

  const units = (curTT().unitCount || 10);
  const tt = times();
  const nowMin = nowMinute();

  const t0 = today0();
  const todayIdx = (week === weekOf(t0))
    ? Math.round((t0 - mondayOf(t0)) / 86400000) : -1;

  const grid = document.createElement('div');
  grid.className = 'grid';
  grid.style.setProperty('--days', days);
  grid.style.setProperty('--units', units);
  // 上午 / 下午 / 晚上之间留一道缝（见 dayBreaks）。模板写在这里而不是 CSS：
  // 缝在**第几节之后**取决于作息，CSS 里写死就只能在默认作息上对。
  const breaks = dayBreaks(tt, units);
  grid.style.gridTemplateRows = gridRowsCss(units, breaks, DAY_BREAK_H);
  const frag = document.createDocumentFragment();

  // 「今天」那一列铺一条很淡的底色（整列，从表头到最后一节）。
  // 只在表头上做个胶囊，翻到别的周再翻回来时很容易看丢；
  // 整列一条淡淡的「泳道」，扫一眼就知道哪列是今天。
  // 🔴 必须先于 g-day / g-cell / g-block 入 DOM —— 网格项按 DOM 顺序叠，
  //    放后面就会盖住课程块。
  // ⚠️ 列号是 ci + 1：节次栏已经挪到轨道外面了，第 1 列就是周一。
  if (todayIdx >= 0) {
    const ci = cols.indexOf(todayIdx);
    if (ci >= 0) {
      const lane = document.createElement('div');
      lane.className = 'g-today-lane';
      lane.style.gridColumn = (ci + 1);
      // 最后一节所在的行号就是这一列要铺到的高度（缝也算在里面）
      lane.style.gridRow = '1 / span ' + rowOf(units - 1, breaks);
      frag.appendChild(lane);
    }
  }

  for (let ci = 0; ci < days; ci++) {
    const d = cols[ci];
    const el = document.createElement('div');
    // 这天有作业到期 → 日期后面点一个点（周视图只有这么点地方）。
    // 明细在日视图里（见 buildDayPage 的 .dv-due）：哪门课、几点截止。
    // 🔴 不做成「点上能点开」：表头格子本来不可点，加一个只有表头能点的
    //    交互，比不响应更让人困惑。
    const hasDue = dueOn(addDays(ws, d)).length > 0;
    el.className = 'g-day' + (d === todayIdx ? ' is-today' : '') + (hasDue ? ' has-due' : '');
    el.style.gridColumn = (ci + 1);
    // 两行：星期在上（小、灰），月/日在下（大、深）。
    // 以前是「一 12」挤在一行、日期还是 <i> 斜体 —— 又小又斜，
    // 基本看不出那是日期，用户直接说「怎么不写日期」。
    // 写「周一」不写「一」：单个「一」渲染出来就是一根横线，
    // 摆在日期上面像条分隔符，不像星期。
    el.innerHTML = '<b>' + DAY_CN[d] + '</b>' +
      '<span class="dnum">' + addDays(ws, d).getDate() + '</span>';
    frag.appendChild(el);
  }

  for (let ci = 0; ci < days; ci++) {
    for (let p = 0; p < units; p++) {
      const el = document.createElement('div');
      el.className = 'g-cell';
      el.style.gridRow = rowOf(p, breaks);
      el.style.gridColumn = (ci + 1);
      // 长按空白格加课要用（见 bindCellPress）。带上 0 基的星期和节次。
      el.dataset.day = String(cols[ci]);
      el.dataset.p = String(p);
      frag.appendChild(el);
    }
  }

  for (let ci = 0; ci < days; ci++) {
    const d = cols[ci];
    let p = 0;
    while (p < units) {
      const here = occ[d + ':' + p];
      if (!here || !here.length) { p++; continue; }
      const sig = here.map((c) => c.name + '@' + c.room).sort().join('|');
      let q = p + 1;
      while (q < units) {
        const nxt = occ[d + ':' + q];
        if (!nxt || !nxt.length) break;
        if (nxt.map((c) => c.name + '@' + c.room).sort().join('|') !== sig) break;
        q++;
      }
      const span = q - p;
      const startP = p;                       // p 会被改写，闭包里另存
      const main = here[0];
      const blk = document.createElement('div');
      // tall = 跨 2~3 节，xtall = 跨 4 节以上，one = 只有一节。
      // 三种高度能放下的文字行数不同，靠 class 决定课名最多占几行。
      // 「正在上」高亮：只在这一列**就是今天**、且此刻落在这块的起止之间时亮。
      // 翻到别的周 todayIdx 已经是 -1，天然不亮 —— 别让用户以为第 5 周
      // 也有节课正在上。
      const isNow = todayIdx >= 0 && cols[ci] === todayIdx && liveAt(tt, p, q, nowMin);
      // 0.51.0：自己加的课带一层斜纹底（CSS `.is-mine`）。
      // 用户 2026-11-08：「用户自己添加的课程应该跟原本有的课程有明显区别，便于分辨」。
      // 11-09 又嫌上一版不够显眼，换成了满块斜纹：格子只有 44px 宽，
      // 放不下「自加」两个字，纹路是唯一不占地方又一眼看得出的标记。
      // 🔴 用 some 不用 main：撞课时格子只画了第一门，而自己加的那门可能排在后面。
      const mine = here.some(isMyCourse);
      blk.className = 'g-block' +
        (mine ? ' is-mine' : '') +
        (here.length > 1 ? ' multi' : '') +
        (span >= 4 ? ' tall xtall' : (span >= 2 ? ' tall' : ' one')) +
        (isNow ? ' live' : '');
      // 颜色靠几个 CSS 变量传下去（底色 / 字色 / 深色那一对）。
      // 不再用 `.c0`~`.c7` 那八档：见 colorHue 上面那段说明。
      // 🔴 2026-11-24：按**这一格所在的周**取色 —— 三周轨道上同一门课
      // 每周颜色不同；翻回同一周又是同一套，不会闪。
      paintHue(blk, colorHue(main.name, week));
      // 跨节的一块从起点那行铺到终点那行；中间的缝会被这一块盖住 ——
      // 连堂（第 4、5 节同一门课）本来就该看着是连着的。
      blk.style.gridRow = rowOf(p, breaks) + ' / span ' +
        (rowOf(q - 1, breaks) - rowOf(p, breaks) + 1);
      blk.style.gridColumn = (ci + 1);
      const names = here.map((c) => '<div class="bn">' + esc(c.name) + '</div>').join('');
      // 撞课（一格两门）时不放教室和教师 —— 分不清哪个属于哪门课，
      // 写了反而误导。单节的格子也照常写：字小一点塞得下，
      // 「这节课在哪个教室」比「课名多显示两个字」重要。
      let foot = '';
      if (here.length === 1) {
        if (main.room) {
          // 一间一行。两个教室就两行 —— 不能只写第一个（用户 2026-10-19 提的）。
          // 两间时把「楼栋 房间」中间那个空格去掉，**并且不要 @ 前缀**：
          // 格子只有 44px 宽，`@02B506` 在手机 WebView 里正好差几个像素，
          // 末尾的 6 被裁掉一半（用户 2026-10-19 第二次截图）。
          const rl = roomList(main.room);
          rl.forEach((r) => {
            const two = rl.length > 1;
            // U68：周视图格子里用短名，完整原文放 title 里，鼠标/长按仍看得到。
            const brief = roomBrief(r);
            foot += '<div class="br' + (two ? ' br2' : '') + '"' +
              ' title="' + escAttr(r) + '">' +
              (two ? '' : '@') + esc(two ? brief.replace(/\s+/g, '') : brief) + '</div>';
          });
        }
        // 多个老师只写第一个。`张强,苏博` 在 27px 宽的角落只能显示成
        // 「张强,...」，还不如干净显示一个；完整名单在详情面板里。
        const tname = String(main.teacher || '').split(/[,，、]/)[0].trim();
        if (tname) foot += '<div class="bt">' + esc(tname) + '</div>';
      }
      blk.innerHTML = names + foot;
      const par = parityOf(main.weeks);
      if (par) blk.dataset.par = par;         // 右下角单/双周角标，纯 CSS 画
      blk.addEventListener('click', () => openCourseSheet(here, d, startP, span, week));
      frag.appendChild(blk);
      p = q;
    }
  }
  // ---- 考试 / 截止标记（2026-11-12，用户要求）----
  //
  //  两种形状，对应两件不同性质的事：
  //    考试（带时间）→ 横跨这段时间的**带子**，「这段被考掉了」；
  //    其余（作业截止、学习通考试截止、时间未安排的考试）→ 左缘一颗**刻度**。
  //
  //  🔴 刻度是**竖着**的一小颗，不是横线。第一版画的是横穿整列的线，
  //     截图一看「代数」被拦腰划了一道：44px 宽的格子里，横着走过去的东西
  //     一律会被读成删除线。竖着的一颗读起来才是「时间轴上的一个点」，
  //     而且一个像素都不碰课名。
  //  🔴 必须画在课程块**之后**：同一行同一列里 DOM 靠后的盖在上面。截止时刻
  //     落在一节课中间是常态，那时候最该看见的就是这颗刻度。
  //  🔴 位置靠 `--f`（节内比例）+ `transform: translateY(cell-h * f)`，不去算
  //     整张表的绝对坐标：分段的 6px 缝、表头 40px 都会让绝对坐标算错。
  //  🔴 点它不许冒泡到格子：`bindCellPress` 的长按加课挂在 `.g-cell` 上，
  //     不拦的话点刻度会顺带弹「在这里加课」。
  for (let ci = 0; ci < days; ci++) {
    const date = addDays(ws, cols[ci]);
    // 这一列哪几节有课（见 dayMarks 里那条「撞课就退回刻度」的规矩）。
    const busy = new Set();
    for (let p = 0; p < units; p++) if (occ[cols[ci] + ':' + p]) busy.add(p);
    const mk = dayMarks(date, tt, units, busy);

    mk.bands.forEach((b) => {
      // 课名能放几行看带子有多高：一格 51px，扣掉「考」徽标 12px + 内边距 4px，
      // 三行（31px）要 47px ⇒ 满一格才放三行。44px 宽两行只够 8 个字，
      // 「马克思主义基本原理」会被截成「马克思 主义…」，所以这场要三行。
      // 🔴 门槛原来是 1.8（那时带子底上还钉着一行考场，占了 10px）。
      const hf = (b.q - b.p) + b.f2 - b.f1;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'g-exam' + (hf >= 1.0 ? ' tall' : '');
      el.style.gridRow = rowOf(b.p, breaks) +
        ((b.q > b.p) ? ' / span ' + (rowOf(b.q, breaks) - rowOf(b.p, breaks) + 1) : '');
      el.style.gridColumn = (ci + 1);
      el.dataset.date = ymd(date);
      // 带子的上下沿都是「节内比例」，所以高度用 (跨几节 + 尾 - 头) 表示。
      el.innerHTML =
        '<i class="bd" style="top:calc(var(--cell-h, 51px) * ' + b.f1.toFixed(4) + ');' +
          'height:calc(var(--cell-h, 51px) * ' + Math.max(0.12, hf).toFixed(4) + ')">' +
          // 🔴 头顶只放「考」这一个字，不排开始时刻：360dp 七列时带子内宽只有
          //    36px，`考 09:00` 要 39px —— 试过，最后一个 0 被裁掉（「09:0(」）。
          //    时刻本来就由带子的**上下沿**表达，精确到分钟的去明细里看。
          '<span class="tag">考</span>' +
          '<span class="nm">' + esc(b.x.name) + '</span>' +
          // 🔴 带子上**不写考场**（2026-11-12，第三版）：360dp 七列时带子内宽
          //    36px，`05C201` 要么被折成两行、要么被尾部省略号吃掉一半，矮带子
          //    里还会把课名挤到只剩一行。考场属于「要点开才知道」的信息，
          //    交给 openDaySheet —— 那里一行写全，还能看清。少一行字换来的是
          //    课名多一行、矮带子不打架。
        '</i>' +
        '<span class="hit"></span>';
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openDaySheet(date);
      });
      frag.appendChild(el);
    });

    // 🔴 2026-11-24 用户：「下面还是有个红点，点完之后出现黑色字体」。
    //    课表上这些截止刻度（作业=橙色小点、考试=菱形）点开十有八九是空的，
    //    只弹一句「这天没有要交的，也没有考试」——一个没有说明、也点不出东西
    //    的噪点。整类不画，课表回到干净的格子；作业/考试明细仍在日视图
    //    （.dv-due）和「学习」页里，信息一点没丢。
    //    保留 forEach 的代码体只是为了将来要不要恢复时一处开关即可，
    //    用一个空数组驱动，运行时一次都不会执行。
    const noTicks = [];
    noTicks.forEach((m) => {
      const el = document.createElement('button');
      el.type = 'button';
      // 🔴 最后一列（周日）单独一个类：它贴着翻页边界，刻度要往里让 4px
      //    （见 app.css 的 `.g-due.is-last`）。用户 2026-11-16：「考试的菱形
      //    在周日的话会把图形的大部分显示到下一页，点它也没反应」。
      el.className = 'g-due' + (m.kind === 'exam' ? ' is-exam' : '') +
        (ci === days - 1 ? ' is-last' : '');
      el.style.gridRow = rowOf(m.p, breaks);
      el.style.gridColumn = (ci + 1);
      el.style.setProperty('--f', m.f.toFixed(4));
      el.style.setProperty('--k', String(Math.min(m.n, 4)));
      el.dataset.p = String(m.p);
      el.dataset.kind = m.kind;
      // 🔴 用 `data-date` 不用 `data-day`：`.g-cell` 上的 `data-day` 是**星期序号**
      //    （0~6，长按加课要用），两个同名字段一个放日期一个放序号，
      //    以后谁写选择器都会踩坑。
      el.dataset.date = ymd(date);
      el.innerHTML = '<i class="tk"></i><span class="hit"></span>';
      // 🔴 触摸阶段就要拦下来：`.g-due` 只有 0 高，外面套着翻周手势的宿主
      //    （`#schScroll` 的 touchstart/touchend 会重摆轨道）和格子的长按加课。
      //    只在 click 上 stopPropagation 是不够的 —— 手指按下的那一刻，
      //    轨道已经被别人接走了，用户看到的是「点了没反应」。
      el.addEventListener('touchstart', (ev) => { ev.stopPropagation(); }, { passive: true });
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openDaySheet(date);
      });
      frag.appendChild(el);
    });
  }

  grid.appendChild(frag);
  bindCellPress(grid, week);
  return grid;
}

/* ---------------- 日视图 ----------------
 * 和周视图同一套做法：前后各画一天并排塞进轨道，翻天才不会先白一下。
 */
function renderDay() {
  const date = CFG.cursor ? parseYmd(CFG.cursor) : today0();
  const week = weekOf(date);
  const dayIdx = (date.getDay() + 6) % 7;
  const total = totalWeeks();

  // 标题：大日期 + 「周三 · 第 12 周」（用户 2026-11-23 给的样子）。
  // 以前是「周一 11月23日 / 第 12 周」，两行说的是同一件事，还占两行。
  $('wkNum').textContent = (date.getMonth() + 1) + '月' + date.getDate() + '日';
  $('wkRange').textContent = '周' + DAY_CN[dayIdx] + ' · ' +
    ((week < 1 || week > total)
      ? (week < 1 ? '还没开学' : '学期已结束')
      : '第 ' + week + ' 周');
  $('wkToday').classList.toggle('is-here', ymd(date) === ymd(today0()));

  // 第三行：日视图写「今天 · 学年学期」，周视图写手势提示。
  // 🔴 2026-11-23：日视图这行原来是「左右滑动切换日期」，换成学期信息 ——
  //    参考图里就是这两行（「今天 · 2026—2027 学年第一学期」+「左右滑动切换日期」），
  //    但顶栏只能放三行。滑动这件事现在不跟手、且两头有箭头，比学期名次要得多；
  //    而「我在看哪一学期」是翻历史学期时最容易搞混的。
  if ($('wkTip')) {
    const sn = semesterName();
    // 看今天时前面加「今天 ·」，翻到别的日子就不加 —— 否则是假话
    $('wkTip').textContent = sn
      ? ((ymd(date) === ymd(today0()) ? '今天 · ' : '') + sn)
      : '左右滑动切换日期';
  }

  renderDayStrip(date, week);

  const track = $('dayView');
  track.innerHTML = '';
  [addDays(date, -1), date, addDays(date, 1)].forEach((d, i) => {
    const p = buildDayPage(d);
    if (i === 1) p.id = 'dayCur';
    track.appendChild(p);
  });
  centerTrack(track);
  renderDayNext(date);
}

/** 日视图上面那条「一~日 + 日期数字」。
 *
 *  2026-11-23 用户给的样子：一行七个数字，选中的那天实心。
 *  以前日视图只能左右滑，滑到哪天全靠手感 —— 而且滑到周三之后，
 *  「这周还有哪天有课」这件事完全看不到。
 */
function renderDayStrip(date, week, weekMode) {
  const box = $('dayStrip');
  if (!box) return;
  const monday = addDays(date, -((date.getDay() + 6) % 7));
  const todayS = ymd(today0());
  let html = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const on = weekMode ? (ymd(d) === todayS) : (ymd(d) === ymd(date));
    const here = ymd(d) === todayS;
    html += '<button class="ds-d' + (on ? ' on' : '') + (here ? ' here' : '') +
      '" data-d="' + ymd(d) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
      '<i>' + DAY_CN[i] + '</i><b>' + d.getDate() + '</b></button>';
  }
  box.innerHTML = html;
  box.querySelectorAll('.ds-d').forEach((b) => {
    b.addEventListener('click', () => {
      if (!weekMode && b.dataset.d === ymd(date)) return;
      // 周视图里点某一天 = 进那一天的日视图（参考图就是这个交互）
      CFG.view = 'day';
      CFG.cursor = b.dataset.d;
      store.set(KEY.settings, CFG);
      renderSchedule();
    });
  });
}

/** 「现在这节 / 下一节」那条提示。
 *
 *  纯本地推算：课表、上课时间、当前时间都是现成的，不打服务器。
 *
 *  🔴 只在**看今天**的时候出现。翻到明天还写「下一节 14:00」，
 *     用户会以为那是在说现在 —— 这比不显示更糟。
 *
 *  两个刻意的克制：
 *    · 下一节在 3 小时以外就不显示（早上八点弹一条「还有 9 小时」没意义）
 *    · 今天课上完了就说「上完了」，别显示成「下一节」后面跟个负数
 */
/* 2026-11-24：用户「这个提醒都把上面的给挡了，不要」——
   「下一节 / 正在上」那条浮层盖住日期标题，整块下线。
   保留这个空壳函数是因为两处调用还在，别的地方可能还会调到它；
   只做一件事：把 #dayNext 收起来。原来的计算 / 每分钟定时器都删了。 */
function renderDayNext() {
  const el = $('dayNext');
  if (el) el.hidden = true;
}

/** 画某一天的整列卡片，返回还没插进文档的 `.dayview` 元素。 */
function buildDayPage(date) {
  const week = weekOf(date);
  const total = totalWeeks();
  const dayIdx = (date.getDay() + 6) % 7;
  const occ = week >= 1 ? occupancy(week) : {};
  const units = (curTT().unitCount || 10);
  const tt = times();

  const list = [];
  for (let p = 0; p < units; p++) {
    const here = occ[dayIdx + ':' + p];
    if (here && here.length) list.push({ p, courses: here });
  }

  const box = document.createElement('div');
  box.className = 'dayview';

  // 这一天「有事」的清单（作业截止 + 考试）。周视图只有一颗刻度、一条带子，
  // 明细放在这里 —— 日视图是唯一有地方写「几点、哪一条」的地方，而且它本来
  // 就是「今天怎么过」。🔴 和周视图点开的那张明细用**同一份** dayAgenda：
  // 两处各算一次，迟早有一天对不上。
  const agenda = dayAgenda(date);
  const dueHtml = agenda.length
    ? '<div class="dv-due">' + agenda.slice(0, 3).map((r) =>
        '<div class="dv-due-i' + (r.kind === 'exam' ? ' is-exam' : '') + '">' +
        '<b>' + esc(r.start) + '</b>' +
        '<span>' + (r.kind === 'exam' ? '<i class="dv-k">考</i>' : '') +
          esc(r.title) + '</span></div>'
      ).join('') +
      // 「另 N 条」不能挂在 `.dv-due-i` 里：那一行左边是 44px 的时刻列，
      // 写进去会被读成「另一个时间」。单独一行、右对齐、带一个 ›。
      (agenda.length > 3
        ? '<div class="dv-due-more">还有 ' + (agenda.length - 3) + ' 条 ›</div>' : '') +
      '</div>'
    : '';

  if (!list.length) {
    box.innerHTML = '<div class="empty" style="padding-top:48px">' +
      '<div class="empty-ico"><svg viewBox="0 0 24 24"><path d="M20 12.5A8 8 0 1 1 11.5 4"/><path d="M12 8v4.5l3 1.8"/></svg></div>' +
      '<h2>' + (week < 1 ? '还没开学' : (week > total ? '学期已结束' : '这天没课')) + '</h2>' +
      '<p>' + (week < 1 ? '开学日期设成 ' + ymd(startDate()) + '，可以在「我的」里改' : '') + '</p></div>' +
      dueHtml;
    bindAgenda(box, date);
    return box;
  }

  // 连续同课合并
  const merged = [];
  list.forEach((it) => {
    const last = merged[merged.length - 1];
    const sig = it.courses.map((c) => c.name + '@' + c.room).sort().join('|');
    if (last && last.p + last.len === it.p && last.sig === sig) { last.len++; return; }
    merged.push({ p: it.p, len: 1, sig, courses: it.courses });
  });

  const nowMin = nowMinute();
  const isToday = ymd(date) === ymd(today0());

  box.innerHTML = merged.map((m) => {
    const startT = tt[m.p][0] || '';
    const endT = tt[m.p + m.len - 1][1] || '';
    const periods = [];
    for (let i = 0; i < m.len; i++) periods.push(m.p + i);
    // 跟周视图同一套判据（`liveAt`），两处别各写一份 ——
    // 一份用 split(':')、一份用正则，遇到空串就会一边亮一边不亮。
    const live = isToday && liveAt(tt, m.p, m.p + m.len, nowMin);
    const main = m.courses[0];
    const extra = m.courses.slice(1);
    // 日视图有地方写字，所以除了虚线还挂一个「自加」小标签 ——
    // 周视图只能靠虚线（格子太窄），这里不用将就。
    const mine = m.courses.some(isMyCourse);

    // 上过 / 正上 / 还没上（用户 2026-11-23 给的样子：右上角一个小胶囊）。
    // 只有看今天才谈得上「上过」；看明天后天一律是「未上课」。
    const endMin = hhmmToMin(endT);
    const state = live ? 'live'
      : (!isToday ? 'todo' : (endMin !== null && nowMin > endMin ? 'done' : 'todo'));
    const stateText = state === 'live' ? '正在进行' : state === 'done' ? '已上课' : '未上课';

    // 第 2-17 周（单/双周也要说，否则单周课会被当成每周都有）
    const wk = (main.weeks || []).slice().sort((a, b) => a - b);
    let wkText = '';
    if (wk.length) {
      wkText = wk.length === 1 ? '第 ' + wk[0] + ' 周'
        : '第 ' + wk[0] + '-' + wk[wk.length - 1] + ' 周';
      if (main.parity === '单') wkText += '（单）';
      else if (main.parity === '双') wkText += '（双）';
    }

    const meta = [main.teacher, roomFull(main.room)].filter(Boolean).map(esc).join(' · ');
    return '<div class="dv-card st-' + state + (mine ? ' is-mine' : '') +
        '" style="' + colorVars(colorHue(main.name, week)) + '">' +
      '<div class="dvc-top"><span class="dvc-name">' + esc(main.name) +
        (mine ? '<span class="dv-tag">自加</span>' : '') + '</span>' +
        '<span class="dvc-st">' + stateText + '</span></div>' +
      '<div class="dvc-line">' + esc(periodsText(periods)) +
        (startT ? ' · ' + esc(startT) + (endT ? '-' + esc(endT) : '') : '') + '</div>' +
      (meta || wkText
        ? '<div class="dvc-foot"><span class="dvc-where">' + (meta || '教室没写') + '</span>' +
          (wkText ? '<span class="dvc-wk">' + esc(wkText) + '</span>' : '') + '</div>'
        : '') +
      (extra.length ? '<div class="dvc-line">另：' + extra.map((c) => esc(c.name)).join('、') + '</div>' : '') +
      '</div>';
  }).join('') + dueHtml;

  box.querySelectorAll('.dv-card').forEach((el, i) => {
    el.addEventListener('click', () => {
      const m = merged[i];
      openCourseSheet(m.courses, dayIdx, m.p, m.len, week);
    });
  });
  bindAgenda(box, date);
  return box;
}

/** 日视图底下那串「几点 · 什么」点一下也和课表上的刻度一样弹明细。 */
function bindAgenda(box, date) {
  const el = box.querySelector('.dv-due');
  if (el) el.addEventListener('click', () => openDaySheet(date));
}

/* ---------------- 课程详情 ---------------- */
function openCourseSheet(courses, day, period, span, week) {
  const tt = times();
  const periods = [];
  for (let i = 0; i < span; i++) periods.push(period + i);
  const t1 = tt[period] && tt[period][0];
  const t2 = tt[period + span - 1] && tt[period + span - 1][1];

  const bodyHtml = courses.map((c) => {
    const w = c.weeks || [];
    const odd = w.length > 1 && w.every((x) => x % 2 === 1);
    const even = w.length > 1 && w.every((x) => x % 2 === 0);
    const mine = isMyCourse(c);
    // 🔴 2026-11-24：用户「把修改颜色的选项删除」—— 每周颜色随机，
    // 所以课程详情里那一整排色卡 / 滑杆 / 自动按钮全部撤掉，没有手动入口。
    // 2026-11-23：用户「按钮改成下面这样，隐藏没有用，删掉」。
  // 教务课的「隐藏这门课 / 只隐藏这一节」整组撤掉 —— 隐藏只是把课挪进
  // 「待安排」，下次同步又会回来，用户从没用上过，还占着弹层最显眼的位置。
  // 自己加的课的「修改 / 删掉」是唯一的编辑入口，必须留着。
  //
  // 信息区照参考图重排：左灰标签、右黑值、行间细分隔线，另补「课程」
  // 「节次时间」两行 —— 原来课名当大标题、时间挤在一行里。
  const acts = mine
    ? '<div class="sh-hides">' +
        '<button class="sh-hide" data-edit="' + esc(c.code || '') + '">修改</button>' +
        '<button class="sh-hide" data-del="' + esc(c.code || '') + '">删掉</button>' +
      '</div>'
    : '';
  const dateD = (week >= 1) ? addDays(startDate(), (week - 1) * 7 + day) : null;
  const dateText = dateD
    ? (dateD.getMonth() + 1) + '月' + dateD.getDate() + '日 周' + DAY_CN[day] + ' '
    : '';
  const pText = periodsText(periods).replace(/第(\d+(?:-\d+)?)节/, '第 $1 节');
  // 🔴 2026-11-24 U68：「优化课表教室信息展示，避免过长文本遮挡关键信息」。
  // 原来把完整教室 + 校区括号全塞进右列，长楼名会把「时间 / 周次」挤到换行、
  // 甚至和标签叠在一起。现在详情里保留完整教室串（这是核对用，不能砍），
  // 但交给 CSS 折行 + 缩小字号 + 允许值区收缩（见 .sh-info .sh-row .v）。
  const roomText = roomFull(c.room) + (c.campus ? '(' + c.campus + ')' : '');
  return '<div class="sh-block sh-detail">' +
      '<div class="sh-rows sh-info">' +
        '<div class="sh-row"><span class="k">课程</span><span class="v">' + esc(c.name) + '</span></div>' +
        '<div class="sh-row"><span class="k">教师</span><span class="v">' + esc(c.teacher || '—') + '</span></div>' +
        '<div class="sh-row"><span class="k">教室</span><span class="v">' + esc(roomText || '—') + '</span></div>' +
        '<div class="sh-row"><span class="k">时间</span><span class="v">' + dateText + pText + '</span></div>' +
        '<div class="sh-row"><span class="k">节次时间</span><span class="v">' +
          (t1 && t2 ? t1 + '-' + t2 : '—') + '</span></div>' +
        '<div class="sh-row"><span class="k">周次</span><span class="v">第 ' + weeksText(w) +
          (odd ? '（单周）' : (even ? '（双周）' : '')) + '</span></div>' +
      '</div>' + acts +
      '</div>';
  }).join('');
  $('sheetBody').innerHTML = '<h2 class="sh-detail-title">课程详情</h2>' + bodyHtml;
  $('sheetMask').hidden = false;

  // 2026-11-24：改色整块删除（每周自动随机），上面不再有色卡 / 滑杆 / 自动按钮。

  // 2026-11-23：教务课的隐藏按钮已删，这里只剩自己加的课的「修改 / 删掉」。
  // 那两颗上挂的是 data-edit / data-del，没有 data-code —— 拿 code 去调
  // 会拿到空串、「点了没反应」还不报错（0.46.0 踩过）。
  $('sheetBody').querySelectorAll('.sh-hide').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.del) { confirmDelMyCourse(btn.dataset.del); return; }
      if (btn.dataset.edit) { openMyCourseForm(btn.dataset.edit); return; }
    });
  });
}

/* ---------------- 这一天的明细（课表上点刻度 / 考试带子进来） ----------------
 *
 *  用户 2026-11-12：「把未完成作业截止线也标在课表的对应位置……
 *  点击后查看具体作业之类的」，以及「考试时间也加进去，包括学习通和学校的」。
 *
 *  课表上只有一个刻度、一条带子（一寸地方都没有），明细全在这里。
 *  作业那部分来自本机那份截止缓存 —— **不联网**，没网也点得开；
 *  学校考试那部分来自已经落盘的考试安排，同样不联网。
 *
 *  🔴 标题不许写死「今天」：这条明细是**点哪一天看哪一天**的，翻到下周点开
 *     还写「今天要交」，那句就是假话。今天以外一律用「这天」。
 *  🔴 标题也不许写「今天的作业」：截缓存里只有「未交 / 未开始 / 待互评」
 *     （见 dueCacheSave），写「作业」等于替平台承诺了一个它没承诺的范围。
 *  🔴 条数不写「共 N 条」：缓存上限 60 条、且只留还没过期的，给出的永远是
 *     下界。写「共」等于替平台承诺了一个它没承诺的数。
 */
function openDaySheet(date) {
  const rows = dayAgenda(date);
  // 有一颗刻度却一条数据都取不出来 —— 说明截止缓存和考试数据对不上了。
  // 静默 return 会变成「点了没反应」（用户 2026-11-16 报的正是这个）；说一句更好。
  // 2026-11-24：刻度点已从课表撤掉，这个函数不再被「点空刻度」触发；
  // 日视图的截止行仍会调它。空的时候安静收住 —— 用户明确不要那句黑字 toast。
  if (!rows.length) return;
  const today = ymd(date) === ymd(today0());
  const word = today ? '今天' : '这天';
  const hasExam = rows.some((r) => r.kind === 'exam');
  const hasWork = rows.some((r) => r.kind !== 'exam');
  // 两样都有时不挑一边说（写了「要交」就把考试藏了），只留「今天」两个字，
  // 具体是什么在每一行上写着。
  const title = (hasExam && hasWork) ? word
    : (hasExam ? word + '有考试' : word + '要交');

  $('sheetBody').innerHTML =
    '<div class="sh-block due-block">' +
      '<div class="sh-title">' + esc(title) + '</div>' +
      '<div class="sh-sub">' + mdSlash(date) + ' · 星期' + DAY_CN[(date.getDay() + 6) % 7] +
        (hasWork ? '，作业到点前都可以交' : '，以教务系统为准') + '</div>' +
      rows.map((r, i) => (
        // 🔴 每一行自己可以点（2026-11-14「点开后可以看详情」）。
        //    data-i 指回 rows，不在 DOM 里塞整条数据 —— 标题里可能有引号。
        '<div class="due-row is-tap' + (r.kind === 'exam' ? ' is-exam' : '') +
          '" data-i="' + i + '">' +
          '<span class="due-t"><b>' + esc(r.start) + '</b>' +
            '<i>' + esc(r.endLab) + '</i></span>' +
          '<span class="due-b">' +
            '<span class="due-n">' + esc(r.title) + '</span>' +
            '<span class="due-s">' + esc(r.sub) + '</span>' +
          '</span>' +
          '<span class="due-more">›</span>' +
        '</div>'
      )).join('') +
      '<button class="due-go" id="dueGo">去「学习」里看</button>' +
    '</div>';
  $('sheetMask').hidden = false;
  // 点某一条 → 这一条的详情（学习通的还给跳转）。
  $('sheetBody').querySelectorAll('.due-row.is-tap').forEach((el) => {
    el.addEventListener('click', () => {
      const r = rows[Number(el.dataset.i)];
      if (r) openDueItem(r, date);
    });
  });
  const go = $('dueGo');
  if (go) {
    go.addEventListener('click', () => {
      closeSheet();
      // 落到学习通那一格：作业本来就长在那儿。不这么设的话，用户上次停在
      // 「成绩」，点「去学习里看」看到的是成绩单 —— 那句话就变成了谎话。
      CFG.examView = 'cx';
      switchTab('exams');
    });
  }
}

/* ---------------- 单条作业 / 考试的详情（0.52.3 加） ----------------
 *
 *  用户 2026-11-14：「显示在课表上的作业和考试，点开后可以看详情」。
 *
 *  课表上点刻度/带子进的是**那一天**的清单（openDaySheet），里面每一条再点
 *  就是这里。
 *
 *  🔴 0.52.3 v6（用户 2026-11-14 第二次提）：「不要再显示二级界面，那个界面
 *     显示的全是重复的信息，直接打开学习通对应作业链接就行」。
 *     对 —— 那一屏的「时间 / 剩余 / 课程 / 来源」四行，用户刚刚在清单里
 *     逐条看过，再确认一次等于让他多点一下才能开始做作业。所以：
 *       有地址（学习通的作业/考试）→ **直接开**，一层都不多。
 *       没地址（教务排的考试）→ 才落到这屏，因为它唯一要说的「考场 / 座位」
 *       在清单那一寸地方写不下。
 *  🔴 地址用的是**条目自己的**（dueCacheSave 的 `u`，带 courseId/classId/
 *     activeId）。不许拿课程首页或作业列表页顶替 —— 那种链接点进去还要
 *     自己找是哪一条，和「方便快速找到」正好相反。
 */
function dueFullWhen(sec) {
  const d = new Date(sec * 1000);
  const mon = d.getMonth() + 1;
  return mon + '/' + d.getDate() + ' 周' + DAY_CN[(d.getDay() + 6) % 7] +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function openDueItem(r, date) {
  if (!r) return;
  // 有地址 = 这一条在学习通里真有落点 ⇒ 一步到位，不再插一层详情。
  // 关掉清单再开网页：不关的话回来时那张清单还盖在上面，用户会以为没跳成功。
  if (r.url) {
    const nm = r.kind === 'exam' ? '学习通 · 考试' : '学习通 · 作业';
    if (openApp(r.url, nm)) { closeSheet(); return; }
    toast('打不开这个链接，换「打开学习通」再找一次');
    return;
  }
  const isExam = r.kind === 'exam';
  const srcWord = r.src === 'mooc' ? '中国大学 MOOC'
    : (r.src === 'school' ? '教务系统' : '学习通');
  const when = (r.at && r.at > 0)
    ? dueFullWhen(r.at)
    : ((date ? mdSlash(date) : '') + (r.when ? ' ' + r.when : '')).trim();
  const left = (r.at && r.at > 0)
    ? cxLeftShort(r.at * 1000 - Date.now()) + '后截止' : '';

  const rows = [];
  if (when) rows.push(['时间', when + (isExam && r.at ? ' 截止' : '')]);
  if (left) rows.push(['剩余', left]);
  if (r.course) rows.push(['课程', r.course]);
  // 🔴 作业那条的 `sub` 就是「课程 · 作业」，和上面两行完全重复 ——
  //    删掉重复，不是删信息（极简那条规矩）。考试那条的 sub 是考场/座位/形式，
  //    必须留着，那是这一屏里唯一写着「去哪儿考」的地方。
  const subDup = !isExam && r.sub === (r.course ? (r.course + ' · 作业') : '作业');
  if (r.sub && !subDup) rows.push([isExam ? '安排' : '科目', r.sub]);
  rows.push(['来源', srcWord + (isExam ? ' · 考试' : ' · 作业')]);

  $('sheetBody').innerHTML =
    '<div class="sh-title">' + esc(r.title || (isExam ? '一场考试' : '一条作业')) + '</div>' +
    '<div class="sh-sub">' + esc(isExam ? '考试安排' : '作业截止') + '</div>' +
    '<div class="dd-list">' + rows.map((x) =>
      '<div class="dd-r"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></div>'
    ).join('') + '</div>' +
    '<button class="due-go" id="dueGo2">去「学习」里看</button>';
  $('sheetMask').hidden = false;

  const g2 = $('dueGo2');
  if (g2) {
    g2.addEventListener('click', () => {
      closeSheet();
      CFG.examView = 'cx';
      switchTab('exams');
    });
  }
}

/* ---------------- 确认框（自绘，不用 window.confirm） ----------------
 *
 * 🔴 为什么不用 confirm()：
 *    WebView 里的 confirm() 要靠 WebChromeClient.onJsConfirm() 才会弹框。
 *    MainActivity 只 setWebViewClient，没设 WebChromeClient ⇒ confirm()
 *    **连框都不弹，直接返回 false** ⇒ 按钮点了毫无反应。
 *    2026-10-19 用户报「清除本机缓存和解除绑定之类的按钮形同虚设」就是这个。
 *
 * ⚠️ 也别「网页版用 confirm、APK 用自绘」—— 两套行为不一致的话，
 *    在浏览器里测着好好的，装到手机上才发现是死的。统一走这里。
 */
let askResolve = null;   // 正在等回答的那个 Promise 的 resolve

/** 弹一个两按钮的确认框，返回 Promise<boolean>。
 *
 *  `danger` 默认 true —— 原来四个调用点（断开门户 / 断开学习通 / 解除绑定 /
 *  清除缓存）全是「删掉点什么」，红色是对的。直饮水的「开始接水」不是删除，
 *  红色会让人以为要删东西，所以那里传 false 走主按钮色。
 *  ⚠️ 默认值必须是 true：漏传的那个调用点会从红变蓝，而且**不报错**。
 */
function askConfirm(title, sub, okText, danger) {
  const cls = (danger === false) ? 'primary' : 'danger';
  return new Promise((resolve) => {
    // 上一张还没答就又来一张：先把旧的按「取消」结掉。
    // 不结的话那个 Promise 永远悬着，对应的 await 之后再也走不下去。
    if (askResolve) { const old = askResolve; askResolve = null; old(false); }
    askResolve = resolve;
    $('sheetBody').innerHTML =
      '<div class="sh-title">' + esc(title) + '</div>' +
      '<div class="sh-sub">' + esc(sub) + '</div>' +
      '<div class="sheetbtns">' +
        '<button class="btn" id="askNo">取消</button>' +
        '<button class="btn ' + cls + '" id="askYes">' + esc(okText) + '</button>' +
      '</div>';
    $('sheetMask').hidden = false;
    $('askNo').addEventListener('click', () => askDone(false));
    $('askYes').addEventListener('click', () => askDone(true));
  });
}

/** 收尾：关框 + 回答。只能答一次，重复调用是空操作。 */
function askDone(v) {
  if (!askResolve) return false;
  const r = askResolve;
  askResolve = null;
  $('sheetMask').hidden = true;
  r(v);
  return true;
}

/** 关掉底部弹层。**唯一的正确关法** —— 遮罩点击、返回键、右上角 ✕ 全走这里。
 *
 *  🔴 只把 `#sheetMask` 藏掉是不行的：openPick / openInput / askConfirm
 *     各挂着一个 Promise，不 resolve 就永远悬着，下次点同一个按钮
 *     「没反应」而且**不报错**（0.37.0 踩过一次，0.38.0 把它收成一个函数）。
 *  🔴 0.38.0：原来只有「点遮罩」和「按返回键」两条路能出去。用户 2026-11-01：
 *     「很多界面进入后没有返回按钮，会导致用户不知所措」——
 *     ⇒ 弹层外壳上固定一颗 ✕，**不用每个调用方各自记得加取消按钮**。
 */
function closeSheet() {
  // 学期设置里没点保存的三项值，关掉弹层就丢弃（下次打开重新从落盘值起算）。
  SEM_DRAFT = null;
  if (zlCapDone(null)) return true;
  if (askDone(false)) return true;
  if (pickDone(null)) return true;
  if (inputDone(null)) return true;
  // 碰一碰（0.52.0 v7）：弹层被关掉（✕ / 点遮罩 / 返回键 / 自己收）时，
  // 读卡模式也得跟着关。不关的话它会一直挂到 30 秒超时 —— 这段时间里
  // 用户贴支付宝那一下会被我们接走，而他不知道为什么没反应。
  if (wtNfcOpenFlag) {
    wtNfcOpenFlag = false;
    const api = (typeof nfcApi === 'function') ? nfcApi() : null;
    if (api) api.stop('');
  }
  $('sheetMask').hidden = true;
  // 关于 / 更新日志弹层给外壳加过 .about-sheet / .log-sheet（改留白），关掉时一起撤掉，
  // 别污染下一个弹层。
  if ($('sheetBody') && $('sheetBody').parentElement) {
    $('sheetBody').parentElement.classList.remove('about-sheet', 'log-sheet', 'wn-sheet');
  }
  // 住理生活的弹层也是走这一个 sheet：关掉时把标记清掉，
  // 免得「记一笔」在弹层关了之后还去重画一个看不见的 body。
  ZL.sheet = false;
  resetViewportShift();
  return true;
}

$('sheetMask').addEventListener('click', (e) => {
  if (e.target !== $('sheetMask')) return;
  // 点外面 = 取消。必须走 closeSheet，别在这里再写一遍三条 done()。
  closeSheet();
});
$('sheetX').addEventListener('click', closeSheet);

/* ---------------- 单选弹层（替代原生 <select>） ----------------
 *
 * 为什么不用 <select>：安卓 WebView 里点开是**系统那个「一列单选框」的对话框**
 * （白底、系统字体、圆点靠右），跟应用里其他所有弹层都不是一个世界 ——
 * 用户 2026-10-19 截了图说「跟老安卓页面似的」。
 *
 * 这里用应用自己的底部弹层：同一个 .sheet 容器、同一套配色和深色主题、
 * 返回键和点遮罩的行为也跟别处一致。
 *
 * 返回 Promise：
 *   resolve(选项 id)  选中了（**空串是合法的「不限」**）
 *   resolve(null)     取消了（点遮罩 / 按返回键）
 * 🔴 取消必须 resolve，不能只是把框藏掉 —— 否则 await 永远不回来。
 */
let pickResolve = null;

function openPick(title, sub, groups, cur) {
  return new Promise((resolve) => {
    // 上一个还没选就又来一个：先按「取消」结掉，别留下悬着的 Promise
    if (pickResolve) { const old = pickResolve; pickResolve = null; old(null); }
    pickResolve = resolve;
    let html = '<div class="sh-title">' + esc(title) + '</div>' +
      (sub ? '<div class="sh-sub">' + esc(sub) + '</div>' : '<div class="pickgap"></div>') +
      '<div class="picklist">';
    groups.forEach((g) => {
      if (!g || !g.items || !g.items.length) return;
      if (g.title) html += '<div class="pickhead">' + esc(g.title) + '</div>';
      g.items.forEach((it) => {
        const id = it.id == null ? '' : String(it.id);
        html += '<button class="pickopt' + (id === String(cur || '') ? ' on' : '') +
          (it.danger ? ' danger' : '') +
          '" data-id="' + esc(id) + '">' +
          '<span class="t">' + esc(it.name) + '</span>' +
          '<svg class="ck" viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg>' +
          '</button>';
      });
    });
    html += '</div>' +
      // 🔴 0.38.0：原来这个弹层**只有点遮罩才能关**，没有取消按钮。
      //    用户 2026-11-01：「很多界面进入后没有返回按钮，会导致用户不知所措」——
      //    「点外面关掉」是知道的人才知道的规矩，不知道的人只能按返回键试。
      //    凡是能进来的地方，都得给一颗写得出来的出口。
      '<div class="sheetbtns"><button class="btn" id="pickNo">取消</button></div>';
    $('sheetBody').innerHTML = html;
    $('sheetMask').hidden = false;
    $('sheetBody').querySelectorAll('.pickopt').forEach((b) => {
      b.addEventListener('click', () => pickDone(b.dataset.id));
    });
    const no = $('pickNo');
    if (no) no.addEventListener('click', () => pickDone(null));
  });
}

/** 收尾：关框 + 交回结果。只能交一次，重复调用是空操作。 */
function pickDone(id) {
  if (!pickResolve) return false;
  const r = pickResolve;
  pickResolve = null;
  $('sheetMask').hidden = true;
  r(id);
  return true;
}

/* ---------------- 文本输入弹层（0.28.1） ----------------
 *
 * 只有「添加饮水机」一处用得上：把二维码里的内容粘进来。
 *
 * 🔴 为什么不用 window.prompt()：跟 confirm() 同一个原因 ——
 *    WebView 里要靠 WebChromeClient.onJsPrompt() 才会弹，而 MainActivity
 *    只 setWebViewClient ⇒ prompt() **连框都不弹，直接返回 null**，
 *    按钮点了毫无反应。同一个坑别踩第二遍（见上面 askConfirm 的注释）。
 *
 * 返回 Promise：
 *   resolve(字符串)  点了确定（**空串是合法的**，交给调用方判）
 *   resolve(null)    取消了（点遮罩 / 按返回键 / 点取消）
 * ⚠️ 取消必须 resolve，不能只把框藏掉 —— 否则 await 永远不回来。
 */
let inputResolve = null;

function openInput(title, sub, placeholder, okText, value) {
  return new Promise((resolve) => {
    if (inputResolve) { const old = inputResolve; inputResolve = null; old(null); }
    inputResolve = resolve;
    $('sheetBody').innerHTML =
      '<div class="sh-title">' + esc(title) + '</div>' +
      (sub ? '<div class="sh-sub">' + esc(sub) + '</div>' : '') +
      '<input class="sheetinput" id="inputVal" type="text" inputmode="text"' +
      ' autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"' +
      ' placeholder="' + escAttr(placeholder || '') + '">' +
      '<div class="sheetbtns">' +
        '<button class="btn" id="inputNo">取消</button>' +
        '<button class="btn primary" id="inputYes">' + esc(okText || '确定') + '</button>' +
      '</div>';
    $('sheetMask').hidden = false;
    const el = $('inputVal');
    // 0.37.0：可选预填。改名时要把现在的名字放进去 —— 让用户在一个空框里
    // 重敲一遍自己的名字，是纯粹的刁难。
    if (value != null && value !== '') el.value = String(value);
    // 弹层刚显示时立刻 focus，部分安卓机不弹软键盘（元素还在 hidden 的祖先里）。
    // 等一帧再 focus，键盘才稳。
    setTimeout(() => { try { el.focus(); } catch (e) { /* 没有键盘的设备（模拟器）*/ } }, 60);
    $('inputNo').addEventListener('click', () => inputDone(null));
    $('inputYes').addEventListener('click', () => inputDone(el.value));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') inputDone(el.value); });
  });
}

/** 收尾：关框 + 交回内容。只能交一次，重复调用是空操作。 */
function inputDone(v) {
  if (!inputResolve) return false;
  const r = inputResolve;
  inputResolve = null;
  $('sheetMask').hidden = true;
  resetViewportShift();
  // 键盘收起还有一次异步的 resize/focusout，晚一点再兜住（见 focusout 那条）。
  setTimeout(resetViewportShift, 400);
  r(v);
  return true;
}

/* ---------------- 学期切换（课表） ----------------
 *
 * 用户 2026-10-31 的原话：「你这怎么切换不了学期」「给我自己绑定的大二学年」
 *   「又更新了一下 变到大二下了」。
 * 之前课表只认教务系统**此刻**认定的那个学期 —— 学校一换，整张表跟着变，
 * 想回头看上学期的课只能等学校自己切回来。
 * 教务的课表表单里本来就有 `semester.id`（以前恒传空串 = 当前学期），
 * 传上学期的 id 就能把那学期的课表取回来，**同一个接口，不用另找页面**。
 *
 * 入口放在「跳到第几周」那个弹层的顶上：这两件事都是「我要看别处的课表」。
 * 顶栏已经挤了 6 个控件（翻周 / 标题 / 今天 / 空教室 / 周·日），
 * 再挂一个按钮，会把「第 8 周 10.19–10.25」那串字直接挤没。
 */

/** 当前学期的 id（同步时教务给的那个，考试页也在用同一个）。取不到返回空串。 */
const nowTermId = () => String((DATA && DATA.exams && DATA.exams.semesterId) || '');

/** 切到某一学期的课表。`sid` 为空 = 回到当前学期（不用联网，DATA 里就有）。
 *
 *  三种「不用真的去取」的情况分开处理，别让用户白等一次网络：
 *    · 点的就是正在看的那学期
 *    · 已经是当前学期、又点了当前学期
 *    · 上一次还在取
 */
async function switchTerm(sid) {
  sid = String(sid || '');
  if (ttLoading) return;
  if (sid && TT && sid === TT.id) { $('sheetMask').hidden = true; return; }
  if (!sid && ttIsNow()) { $('sheetMask').hidden = true; return; }

  if (!sid) {
    // 回到当前学期：TT 一置空，tt() 就退回 DATA 那份，不用再打学校服务器。
    TT = null;
    CFG.week = currentWeek();
    CFG.cursor = CFG.view === 'day' ? ymd(dayAnchor()) : '';
    store.set(KEY.settings, CFG);
    $('sheetMask').hidden = true;
    renderSchedule();
    toast('已回到当前学期');
    return;
  }

  const t = studyTerms().find((x) => x.id === sid);
  ttLoading = true;
  toast('正在取' + (t ? t.label : '这一学期') + '的课表…', 8000);
  let r;
  try {
    r = await api('/api/timetable', {
      semesterId: sid, semesterName: (t && t.name) || '',
    });
  } catch (e) {
    r = { ok: false, error: '连不上服务，稍后再试' };
  }
  ttLoading = false;
  if (!r || !r.ok) { toast((r && r.error) || '这一学期的课表没取到'); return; }

  // 🔴 空课表要**明说**「教务系统里没有」，不能说成「取失败」，
  //    更不能安静地切过去显示一张空表 —— 那会让人以为软件坏了。
  if (!r.courses || !r.courses.length) {
    toast('教务系统里' + (t ? t.label : '这一学期') + '没有课表');
    return;
  }

  TT = {
    id: sid,
    semester: r.semester || (t && t.name) || '',
    courses: r.courses,
    unitCount: r.unitCount || 10,
    totalWeeks: r.totalWeeks || 20,
  };
  // 换了一张表，周次必须从第 1 周重新开始 —— 上一张表停在第 15 周，
  // 新表如果只有 18 周，会直接落在一半的位置，看着像丢了前半学期。
  CFG.week = 1;
  CFG.cursor = '';
  store.set(KEY.settings, CFG);
  $('sheetMask').hidden = true;
  renderSchedule();
  $('schScroll').scrollTop = 0;
  toast('已切到' + (termShort(TT.semester) || '该学期'));
}

/* ---------------- 周次选择器 ---------------- */
$('wkTitle').addEventListener('click', () => {
  if (!DATA) return;
  const total = totalWeeks();
  const cur = CFG.view === 'day'
    ? (CFG.cursor ? weekOf(parseYmd(CFG.cursor)) : currentWeek())
    : (CFG.week || currentWeek());
  // 副标题写「大二上 · 共 24 周」。算不出年级才退回教务系统的学期原文。
  const sl = gradeLabel() || semesterName();
  let html = '';

  // 学期 chip（见上面 switchTerm 的说明）。只有**两个以上**学期时才摆出来：
  // 只有一个学期的账号，摆一排点了没变化的按钮，比不摆更让人困惑。
  const terms = studyTerms();
  if (terms.length > 1) {
    const nowId = nowTermId();
    html += '<div class="sh-title">学期</div><div class="sh-terms">';
    // 看历史学期时，最前面给一个「当前学期」—— 不用在列表里找自己那格。
    if (!ttIsNow()) html += '<button class="chip" data-sid="">当前学期</button>';
    html += terms.map((t) => {
      const on = TT ? t.id === TT.id : t.id === nowId;
      return '<button class="chip' + (on ? ' on' : '') + '" data-sid="' + esc(t.id) + '">' +
        esc(t.label) +
        (t.id === nowId ? '<i class="sh-now">在读</i>' : '') + '</button>';
    }).join('');
    html += '</div>';
  }

  html += '<div class="sh-title">跳到第几周</div>' +
    '<div class="sh-sub">' + (sl ? esc(sl) + ' · ' : '') +
    '共 ' + total + ' 周，点击直接跳转</div><div class="wkgrid">';
  for (let i = 1; i <= total; i++) {
    html += '<button class="wkcell' + (i === cur ? ' on' : '') + '" data-w="' + i + '">' + i + '</button>';
  }
  // 周数不对 / 开学日期不对，就在这儿给个入口 —— 用户翻周翻到一半发现
  // 「怎么只有 20 周」时，第一反应是找地方改，不会跑去「我的」翻设置。
  // 「看校历」也放这儿：顶栏已经 6 个控件，再加一个，「第 8 周 10.19-10.25」
  // 那串字就没地方写了。而点周次本来就是「我要看时间安排」，语义正好。
  //
  // ⚠️ 这两个入口都只对**当前学期**有意义（校历是当前学期的，学期设置改的
  //    也是它）。翻历史学期时藏起来 —— 否则点进去看到的是另一个学期的校历，
  //    改完还会把当前学期弄乱。
  html += '</div>';
  if (ttIsNow()) {
    // 「导出日历」和上面两颗是**同一层**的动作（都是「关于这张表的事」），
    // 所以并排放在一起，不另外开一个更深的入口。
    html += '<div class="sheetbtns wrap3">' +
      '<button class="btn" id="wkToCalendar">看校历</button>' +
      '<button class="btn" id="wkToSemester">学期设置</button>' +
      '<button class="btn" id="wkToIcs">导出日历</button></div>';
  }
  $('sheetBody').innerHTML = html;
  $('sheetMask').hidden = false;
  if (ttIsNow()) {
    $('wkToCalendar').addEventListener('click', () => {
      $('sheetMask').hidden = true;
      switchTab('calendar');
    });
    $('wkToSemester').addEventListener('click', () => { SEM_DRAFT = null; openSemesterSheet(); });
    $('wkToIcs').addEventListener('click', () => {
      $('sheetMask').hidden = true;
      exportScheduleIcs();
    });
  }
  $('sheetBody').querySelectorAll('.sh-terms .chip').forEach((b) => {
    b.addEventListener('click', () => switchTerm(b.dataset.sid));
  });
  $('sheetBody').querySelectorAll('.wkcell').forEach((b) => {
    b.addEventListener('click', () => {
      const w = Number(b.dataset.w);
      $('sheetMask').hidden = true;
      if (CFG.view === 'day') {
        CFG.cursor = ymd(addDays(startDate(), (w - 1) * 7 + ((CFG.cursor ? (parseYmd(CFG.cursor).getDay() + 6) % 7 : 0))));
      } else {
        CFG.week = w;
      }
      store.set(KEY.settings, CFG);
      renderSchedule();
    });
  });
});

/* ---------------- 导航按钮 ----------------
 * 2026-11-23：周视图的左右箭头撤了（用户圈出来要求删）；翻周走左右滑动，
 * 跳周走标题里的周次面板。日视图的两颗保留 —— 那边是「翻天」，
 * 一天一屏，滑动和点箭头一样自然，参考图里也是这么摆的。 */
if ($('dayPrev')) $('dayPrev').addEventListener('click', () => step(-1));
if ($('dayNext')) $('dayNext').addEventListener('click', () => step(1));

/* ---------------- 左右滑动翻周 / 翻天 ----------------
 *
 * 参考了几个开源课表 App 的做法（晴课表 CourseSchedule、时光课程表、
 * 下节啥课），共同点是**跟手**：手指往左推，课表跟着往左走，松手才决定
 * 翻不翻。只判「滑了多远」不跟手，手感像在戳按钮，不像在翻页。
 *
 * 三个必须踩住的点：
 *  1. **不能抢纵向滚动** —— 课表纵向要滚 10 节课，横向才是翻周。
 *     所以先看前 8px 的位移方向，横向要明显压过纵向（1.4 倍）才接管。
 *  2. **到头要停** —— 第 1 周再往右拉只给 28% 位移（橡皮筋），松手弹回。
 *  3. **滑动后要吞掉那个 click** —— 否则松手时会顺带把手指底下的
 *     课程块点开，弹出详情面板，看着像误触。
 */
let swipeAt = 0;
/* 动画期间不接受新的滑动。不然连着甩两下，第二下会在第一下的
   中途重新起算位移，画面会「抖一下再跳」。 */
let sliding = false;

/** 这个方向还能不能翻。到头了就不让滑（只留橡皮筋）。 */
function canStep(dir) {
  if (!DATA) return false;
  if (CFG.view === 'day') return true;        // 日视图不设边界，方便看空白天
  const w = CFG.week || currentWeek();
  return dir < 0 ? w > 1 : w < totalWeeks();
}

function swipeInner() {
  return CFG.view === 'day' ? $('dayView') : $('wkTrack');
}

/* 一页到底多宽。
   🔴 别用 `track.clientWidth`：容器有纵向滚动条时会比「一页」窄十几像素，
      平移量就会差那十几像素 —— 上一页会从左边漏出一条边（实测漏 20px）。
   🔴 量不到就返回 0，**别退回一个「大概」的宽度**（以前是 || 320）：
      页面藏在别的 tab 底下时整条轨道宽度就是 0，退回 320 会把三页摆到错的
      位置；等切回课表，上一周就从时间栏右边漏出一条彩边 —— 用户 2026-11-09
      截图里那条绿边就是它。现在量不到就什么也不做，切回来时统一重摆。 */
function pageW(el) {
  const p = el && el.firstElementChild;
  const w = p ? p.getBoundingClientRect().width : 0;
  return Math.round(w || (el && el.clientWidth) || 0);
}

/* 三页并排，位移基准是「一页宽」。
   轨道里三页等宽，所以把中间那页摆到可视区就是 translateX(-W)，
   翻页时再 ± 一个 W。 */
function centerTrack(track) {
  if (!track) return;
  const w = pageW(track);
  track.style.transition = 'none';
  // 藏着的时候（w = 0）不摆 —— 摆错了没人看得见，切回来却会露馅。
  if (!w) return;
  track.style.transform = 'translate3d(' + (-w) + 'px,0,0)';
}

/** 换回课表页时把两条轨道摆正、手势状态清掉。
 *  数据常常是在别的 tab 上更新完的（后台同步、从「我的」改设置），
 *  那会儿量不到宽度，轨道可能停在一个错的位置上。 */
function swipeSettle() {
  sliding = false;
  const el = swipeInner();
  if (el) { el.style.transition = ''; }
  centerTrack($('wkTrack'));
  centerTrack($('dayView'));
}

/** 滑完一页的收尾：把轨道整页平移过去，再重画三页并把轨道摆回中间。 */
function slideStep(dir) {
  if (sliding) return;
  sliding = true;
  const el = swipeInner();
  if (!el) { sliding = false; return; }
  const w = pageW(el);
  if (!w) { sliding = false; return; }   // 页面藏着：别拿 0 去摆轨道
  const ease = 'transform .24s cubic-bezier(.32,.72,0,1)';
  el.style.transition = ease;
  el.style.transform = 'translate3d(' + (-w - dir * w) + 'px,0,0)';
  setTimeout(() => {
    step(dir);          // 重画三页；renderWeek / renderDay 里会把轨道摆回中间
    sliding = false;
  }, 245);
}

/** 拖到一半松手、又不翻页时，把轨道弹回原位。 */
function snapBack() {
  const el = swipeInner();
  if (!el) return;
  const w = pageW(el);
  if (!w) return;
  el.style.transition = 'transform .18s ease-out';
  el.style.transform = 'translate3d(' + (-w) + 'px,0,0)';
  setTimeout(() => { if (el) el.style.transition = ''; }, 200);
}

(function attachSwipe() {
  const host = $('schScroll');
  if (!host) return;

  let sx = 0; let sy = 0; let dx = 0; let t0 = 0;
  let axis = '';            // '' = 还没定方向，'x' = 翻周，'y' = 纵向滚动（我们不插手）
  let active = false;

  const reset = () => {
    active = false; axis = ''; dx = 0;
    const el = swipeInner();
    if (el) { el.style.transition = ''; centerTrack(el); }
  };

  host.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || !DATA || sliding) return;
    const t = e.touches[0];
    sx = t.clientX; sy = t.clientY; dx = 0; t0 = Date.now();
    axis = ''; active = true;
    const el = swipeInner();
    if (el) el.style.transition = 'none';
  }, { passive: true });

  host.addEventListener('touchmove', (e) => {
    if (!active || e.touches.length !== 1) return;
    const t = e.touches[0];
    dx = t.clientX - sx;
    const dy = t.clientY - sy;
    if (!axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      axis = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'x' : 'y';
      if (axis === 'y') { active = false; const el = swipeInner(); if (el) el.style.transition = ''; return; }
    }
    if (axis !== 'x') return;
    // 🔴 2026-11-23 用户：「左右滑换成无痕」。
    //    以前手指划动时轨道跟着平移，能看到隔壁那周半张表 —— 那半张表里的
    //    色块和今天那条泳道都会跟着露出来，看起来像界面在「抖」。
    //    现在**不跟手**：只记手势方向和距离（`dx` 在上一行已经算好），
    //    松手够格就整页换掉（瞬时），屏幕上不出现任何中间态。
  }, { passive: true });

  const finish = () => {
    if (!active || axis !== 'x') { reset(); return; }
    const el = swipeInner();
    const w = pageW(el);
    const dt = Math.max(1, Date.now() - t0);
    const v = Math.abs(dx) / dt;                 // px/ms
    // 两种都算翻页：划得够远（屏幕 22%，上限 70px），或者快速一甩（>0.45 px/ms）
    const far = Math.abs(dx) > Math.min(70, w * 0.22);
    const flick = v > 0.45 && Math.abs(dx) > 24;
    const dir = dx > 0 ? -1 : 1;                 // 手指往右 = 看上一周
    const go = (far || flick) && canStep(dir);
    const moved = dx;
    // 🔴 这里不能调 reset() —— 它会把 transform 摆回中间，
    //    等于把已经拖出去的距离瞬间抹掉，看起来就是「抖一下再跳」。
    //    只清手势状态，位移交给 slideStep / snapBack。
    active = false; axis = ''; dx = 0;
    // 无痕：翻页直接换掉，不做滑行动画（轨道本来也没被拖动过）
    if (go) { swipeAt = Date.now(); step(dir); }
    else if (el) el.style.transition = '';
  };

  host.addEventListener('touchend', finish, { passive: true });
  host.addEventListener('touchcancel', finish, { passive: true });

  // 滑动后浏览器会补一个 click，落在课程块上就弹出详情 —— 吞掉它。
  // 用捕获阶段，比在每个课程块里各判一次靠谱。
  host.addEventListener('click', (e) => {
    if (Date.now() - swipeAt < 350) { e.stopPropagation(); e.preventDefault(); }
  }, true);
})();

function step(n) {
  if (!DATA) return;
  if (CFG.view === 'day') {
    const d = CFG.cursor ? parseYmd(CFG.cursor) : today0();
    CFG.cursor = ymd(addDays(d, n));
  } else {
    CFG.week = Math.min(Math.max(1, (CFG.week || currentWeek()) + n), totalWeeks());
  }
  store.set(KEY.settings, CFG);
  renderSchedule();
}

$('wkToday').addEventListener('click', () => {
  if (!DATA) return;
  // 历史学期下这个按钮叫「回到现在」：先切回当前学期，再落到本周/今天。
  if (!ttIsNow()) {
    switchTerm('');
    return;
  }
  if (CFG.view === 'day') CFG.cursor = ymd(today0());
  else CFG.week = currentWeek();
  store.set(KEY.settings, CFG);
  renderSchedule();
  $('schScroll').scrollTop = 0;
});

// U95⑦：课表顶栏的学习助手入口（AI 模块在 index.html 里先于本文件加载）。
$('wkAiBtn').addEventListener('click', () => {
  if (window.AI && typeof AI.open === 'function') AI.open();
  else toast('当前版本不支持学习助手');
});

$('viewToggle').addEventListener('click', () => {
  CFG.view = CFG.view === 'week' ? 'day' : 'week';
  // 🔴 不能写成「cursor 为空才设今天」—— cursor 是存本机的，昨天看过就非空。
  if (CFG.view === 'day') CFG.cursor = ymd(dayAnchor());
  store.set(KEY.settings, CFG);
  renderSchedule();
  $('schScroll').scrollTop = 0;
});

/* 日视图底部那个「+ 添加课程」。和「我的 → 我的课表 → 添加课程」同一个入口，
   只是把它挪到了最顺手的地方 —— 看着某天的空档想加一节课，不用绕回设置里。 */
if ($('dayAdd')) {
  $('dayAdd').addEventListener('click', () => openMyCourseForm(''));
}

/* App 被切到后台过夜，回来时课表还停在昨天 —— 同一类问题。
   只在「日期真的变了」时重画：同一天切来切去不该闪一下。 */
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !allCourses().length) return;
  if (CFG.seenDay === ymd(today0())) return;
  syncToday();
  renderSchedule();
  // 空教室那个「默认查哪天」也是按今天算的（课上完了默认明天），
  // 跨日之后同样得重算 —— 否则第二天进去还在查昨天。
  ROOM.date = '';
  renderRooms();
});

/* 校历是课表页的「子页」（底部固定 5 个 tab 之后收进来的）。
   进出都走 switchTab —— 不要自己改 hidden，否则 CUR_PAGE、底部高亮、
   系统返回键三处会互相打架。
   ⚠️ 2026-11-23：空教室那个入口删了（江财没有空闲教室接口），
      所以这里不再有 wkRooms 那条绑定 —— 元素都不在了，绑它会直接抛错。 */
$('calBack').addEventListener('click', () => switchTab('schedule'));
// 数据台（0.49.0 v4）：入口挂在「我的」标题右边，只有测试版露出。
// 2026-11-13 起它的接线也在那边（`stats.js` 的 statsWire）—— 那几颗元素
// 只在这一页存在，正式版里连这个文件都没有，这里就是一句空转。
if (typeof statsWire === 'function') statsWire();
// 2026-11-24：「我的」右上角那颗「已开启 / 后台」入口删了（#meAuto）。
// 积分任务的开关留在慧生活详情里就地切；学习通的后台开关改由系统设置管。

/* 「说明」按钮 2026-11-23 删了：它打开的是原作者 hobson.cc/help/ ——
   那一页是航院通的说明书，这边既打不开、内容也对不上。
   入口没了，`HELP_URL` 常量跟着一起删，留着一句没人读的地址只会误导。 */
$('rmBack').addEventListener('click', () => switchTab('schedule'));

// ------------------------------------------------------------------ 成绩

let gradeTerm = 'all';
let gradeFind = '';        // 搜索词（课程名 / 课程号）
let gradeSort = 0;         // 0 默认 / 1 分数优先 / 2 学分优先
// 0.33.0：列表**首屏**显示几门。一学期十几门 × 65px 就是 900+，
// 这一页可用只有 678（上面还有汇总卡、绩点趋势、学期筛选、搜索框）。
// 5 门 + 一颗「还有 N 门」正好一屏；要看全套点一下，或者用上面的搜索。
let gradeShowN = 5;
// 🔴 2026-11-23 用户：「这个排序改为按名称，分数升序，分数降序」。
//    原来第二档是「学分优先」，用处不大 —— 查成绩的时候人只会想
//    「谁最高／谁最低／按课名找」，学分多少是顺带看到的。
const GRADE_SORTS = ['按名称', '分数升序', '分数降序'];


/** 每学期一根柱子画绩点。
 *
 *  只有总绩点的话，「大一上 3.11 → 大一下 2.06」会被平均成 2.51，
 *  看上去风平浪静 —— 但那是掉了一整个档。数据一直在 grades.summary 里，
 *  以前只是没画出来。
 *
 *  少于两学期就不画：一根柱子不叫趋势，还白占一块地方。
 */
function renderGpaTrend(g) {
  const box = $('grTrend');
  if (!box) return;
  const rows = (g.summary || []).map((s) => {
    const y = /^(\d{4})/.exec(String(s.year || ''));
    const gl = y ? gradeName(Number(y[1]), Number(s.term)) : '';
    return {
      label: gl || (String(s.year || '') + ' ' + String(s.term || '')).trim(),
      gpa: parseFloat(s.gpa),
    };
  }).filter((r) => !isNaN(r.gpa) && r.gpa > 0);

  if (rows.length < 2) { box.hidden = true; return; }
  box.hidden = false;

  // 分母取 max(4, 实际最高)：江财是 4 分制，按 4 折算柱子高矮可比；
  // 万一遇到 5 分制的学校也不会把柱子顶出框。
  const top = Math.max(4, Math.max.apply(null, rows.map((r) => r.gpa)));
  const last = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  const d = last.gpa - prev.gpa;
  // 涨了是绿的、掉了是红的 —— 这里不是股票，别套「红涨绿跌」那套。
  const dHtml = '<i class="gpt-d ' + (d >= 0 ? 'up' : 'down') + '">' +
    (d >= 0 ? '↑ ' : '↓ ') + Math.abs(d).toFixed(2) + '</i>';

  // 2026-11-01：默认**收起**，只留标题行（右侧带涨跌）。
  // 真机 360×712 上成绩页超出 105px，这张图一个人占 72 —— 它是「看趋势」，
  // 不是「查分数」，收起来不影响任何一件事；点一下标题就展开。
  // 收起状态记在 data-closed 上（不用 CSS 类，免得和 .on 那套混）。
  const open = box.getAttribute('data-open') === '1';
  box.innerHTML = '<button class="gpt-hd" type="button" id="gptTog" aria-expanded="' +
      (open ? 'true' : 'false') + '"><span>绩点趋势</span>' +
      '<span class="gpt-right">' + dHtml +
      '<svg class="gpt-caret" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M6 9l6 6 6-6"/></svg></span></button>' +
    '<div class="gpt-bars"' + (open ? '' : ' hidden') + '>' + rows.map((r) =>
      '<div class="gpt-col"><b>' + r.gpa.toFixed(2) + '</b>' +
      '<div class="gpt-track"><i style="height:' +
        Math.max(4, Math.round(r.gpa / top * 100)) + '%"></i></div>' +
      '<span>' + esc(r.label) + '</span></div>').join('') + '</div>';
  $('gptTog').addEventListener('click', () => {
    const now = box.getAttribute('data-open') === '1';
    box.setAttribute('data-open', now ? '0' : '1');
    box.querySelector('.gpt-bars').hidden = now;
    $('gptTog').setAttribute('aria-expanded', now ? 'false' : 'true');
    box.classList.toggle('open', !now);
  });
  box.classList.toggle('open', open);
}

/** 分数读成数字；等级制（优秀/良好）读不出来，返回 NaN 排到最后。 */
function scoreNum(c) {
  const n = parseFloat(c.final || c.score);
  return isNaN(n) ? NaN : n;
}

function renderGrades() {
  const hasData = !!(DATA && DATA.grades && DATA.grades.courses && DATA.grades.courses.length);
  $('grEmpty').hidden = hasData;
  $('grBody').hidden = !hasData;
  if (!hasData) {
    // 🔴 空态有三种，别混成一句「还没有成绩数据」（原来那句子还催人去绑定，
    //    已经绑定的人看了只会以为自己没绑上）：
    //    ① 没绑账号 ② 绑了、但确实还没出分 ③ 读失败，原因照实写。
    //    新生第一学期走的永远是 ②，而 2026-11-01 之前后端把它当成了
    //    「登录态过期」，人连绑定都过不去 —— 所以这里必须说清楚是「没有分」。
    const g = (DATA && DATA.grades) || null;
    const bound = !!(DATA && DATA.profile && DATA.profile.studentId) || BOUND;
    const h = $('grEmpty').querySelector('h2');
    const p = $('grEmpty').querySelector('p');
    const btn = $('goBind2');
    if (!bound) {
      h.textContent = '还没有成绩数据';
      p.textContent = '绑定账号后会自动同步一次。';
      if (btn) btn.hidden = false;
    } else if (g && g.error) {
      h.textContent = '这次没读到成绩';
      p.textContent = '课表、考试这些都正常，只有成绩这一块没取到：' + g.error;
      if (btn) btn.hidden = true;
    } else {
      h.textContent = '还没有成绩';
      p.textContent = '可能还没出分，出分后自动同步';
      if (btn) btn.hidden = true;
    }
    return;
  }

  const g = DATA.grades;
  const o = g.overall || {};
  $('grGpa').textContent = o.gpa || '—';
  $('grCredits').textContent = o.credits || '—';
  $('grCount').textContent = o.count || '—';

  renderGpaTrend(g);

  // 学期筛选条。教务系统给的是「2025-2026 1」，学生认的是「大一上」——
  // 用户 2026-10-19 明确提过：别再摆学年编号。
  // key 保留原样（成绩记录的 term 字段就是它），只换显示的文字。
  const terms = (g.summary || []).map((s) => {
    const key = s.year + ' ' + s.term;
    const y = /^(\d{4})/.exec(String(s.year || ''));
    const gl = y ? gradeName(Number(y[1]), Number(s.term)) : '';
    return { key: key, label: gl || key };
  });
  const chips = [{ key: 'all', label: '全部' }].concat(terms);
  $('grChips').innerHTML = chips.map((t) =>
    '<button class="chip' + (gradeTerm === t.key ? ' on' : '') + '" data-term="' + esc(t.key) + '">' +
    esc(t.label) + '</button>').join('');
  $('grChips').querySelectorAll('.chip').forEach((b) => {
    b.addEventListener('click', () => {
      gradeTerm = b.dataset.term;
      gradeShowN = 5;      // 换了学期，首屏重新从 5 门开始
      renderGrades();
    });
  });

  // 排序按钮的文字就是当前状态 —— 不用再猜「现在按什么排的」
  const sb = $('grSort');
  if (sb) {
    sb.textContent = GRADE_SORTS[gradeSort] || GRADE_SORTS[0];
    sb.classList.toggle('on', gradeSort !== 0);
  }

  let list = g.courses.filter((c) => gradeTerm === 'all' || c.term === gradeTerm);

  const q = gradeFind.trim().toLowerCase();
  if (q) {
    list = list.filter((c) =>
      (String(c.name || '') + ' ' + String(c.code || '')).toLowerCase().indexOf(q) >= 0);
  }

  // 排序三档：按名称 / 分数升序 / 分数降序（用户 2026-11-23 定的）
  // 🔴 等级制（优秀/良好）读不出分数：**两种分数排序都把它排到最后**，
  //    不是当 0 分算（升序会被顶到最前面，看着像「不及格」）。
  const cmpScore = (a, b, desc) => {
    const x = scoreNum(a), y = scoreNum(b);
    if (isNaN(x) && isNaN(y)) return 0;
    if (isNaN(x)) return 1;
    if (isNaN(y)) return -1;
    return desc ? (y - x) : (x - y);
  };
  if (gradeSort === 0) {
    list = list.slice().sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN'));
  } else if (gradeSort === 1) {
    list = list.slice().sort((a, b) => cmpScore(a, b, false));
  } else if (gradeSort === 2) {
    list = list.slice().sort((a, b) => cmpScore(a, b, true));
  }

  // 0.33.0：首屏只铺前 `gradeShowN` 门（默认 5），多的收在「还有 N 门」后面。
  // 🔴 只截**渲染**：会话统计（`list.length`）和下面的空态判断仍按全量算。
  const shown = list.slice(0, gradeShowN);

  $('grList').innerHTML = (shown.map((c) => {
    const score = c.final || c.score || '';
    const num = parseFloat(score);
    let cls = '';
    if (!isNaN(num)) cls = num >= 85 ? ' s-good' : (num >= 60 ? ' s-mid' : ' s-bad');
    // nature 缺了就什么都没有 —— 宁可少写一行，也不猜一个「必修」出来。
    const nature = c.nature || c.category || '';
    const meta = [esc(c.credit) + ' 学分', nature ? esc(nature) : '']
      .filter(Boolean).join(' · ');
    return '<div class="gradeitem">' +
      '<div class="gi-main"><div class="gi-name">' + esc(c.name) + '</div>' +
      '<div class="gi-meta">' + meta + '</div></div>' +
      '<div class="gi-score' + cls + '"><b>' + esc(score) + '</b><span>绩点 ' + esc(c.gpa) + '</span></div>' +
      '</div>';
  }).join('') || ('<div class="gradeitem"><div class="gi-main"><div class="gi-meta">' +
    (q ? '没搜到「' + esc(gradeFind.trim()) + '」' : '这个学期没有成绩记录') +
    '</div></div></div>')) +
    (list.length > shown.length
      ? '<button class="cx-more" id="grMore">还有 ' + (list.length - shown.length) +
        ' 门没显示</button>'
      : '');
  if ($('grMore')) {
    $('grMore').addEventListener('click', () => { gradeShowN = 9999; renderGrades(); });
  }
}

// ------------------------------------------------------------------ 考试

/** 从「2026-10-25」「2026/10/25」「2026年10月25日」里抠出 Date。
 *
 *  抠不出来返回 null。学校换个日期写法是常事，这里宁可显示原文，
 *  也别在界面上出现 "Invalid Date" 或者悄悄算成 1970 年。
 */
function examDate(s) {
  const m = /(\d{4})\s*[-\/年.]\s*(\d{1,2})\s*[-\/月.]\s*(\d{1,2})/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

/** 学校用「未安排」占位：`时间未安排`、`地点未安排`、`座位未安排`。
 *
 *  这些值一律当空处理 —— 否则详情里会出现「地点 地点未安排」
 *  「座位 地点未安排」这种把占位符原样念一遍的行（2026-10-19 实测）。
 */
function blankField(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return true;
  return /^(时间|地点|考场|座位|周次|考试)?\s*未安排$/.test(s);
}

/* ---------------- 考试加进手机日历 ----------------
 *
 * 用户 2026-10-20 提的：逐场倒计时有了，但还得自己抄到日历里设提醒。
 *
 * 同一份「事件」数据，两条落地的路：
 *   APK  → NativeApi.addCalendar(...) → 拉起系统日历的「新建事件」界面，
 *          时间/地点/备注都填好，用户确认一下保存。
 *   网页 → 生成 .ics 下载，双击或导入都能进日历。
 *
 * 🔴 只有**能算出真实开始时间**的场次才给按钮。
 *    学校对没排时间的场次写「时间未安排」，那种加进日历只会多一个
 *    不知道该放哪天的事件 —— 与其给个坏按钮，不如不给。
 *    有日期、没时间的（学校只给了日期）算**全天事件**，至少提醒那天有考试。
 */

/** 从 "09:00-11:00" / "14:30~16:10" / "09:00" 里取起止分钟数。
 *
 *  只认 `时:分` 这种带冒号的写法：日期里的 "2026-10-21" 不会被误当成时间。
 *  取不到返回 null；只给了一个时间时，结束按 +120 分钟算。
 */
function parseArrange(s) {
  const hits = String(s || '').match(/\d{1,2}\s*[:：]\s*\d{2}/g) || [];
  if (!hits.length) return null;
  const at = (t) => {
    const a = t.split(/[:：]/);
    const h = Number(a[0]);
    const mi = Number(a[1]);
    if (!(h >= 0 && h < 24) || !(mi >= 0 && mi < 60)) return null;
    return h * 60 + mi;
  };
  const b = at(hits[0]);
  if (b === null) return null;
  let e = hits.length > 1 ? at(hits[1]) : null;
  // 结束早于或等于开始 = 学校把时间写反了（或者只给了开始）⇒ 兜底两小时。
  // 别让日历里出现「16:30 到 14:30」这种负长度的场次。
  if (e === null || e <= b) e = Math.min(b + 120, 23 * 60 + 59);
  return { b, e };
}

/** 一场考试 → 日历事件。翻译不出来返回 null（界面上就不出现按钮）。 */
function examEvent(e) {
  const d = examDate(e.date);
  if (!d) return null;
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const t = parseArrange(e.arrange);
  const lines = [];
  if (!blankField(e.seat)) lines.push('座位 ' + String(e.seat).trim());
  if (!blankField(e.form)) lines.push('形式 ' + String(e.form).trim());
  if (!blankField(e.category)) lines.push('类型 ' + String(e.category).trim());
  if (!blankField(e.code)) lines.push('课程号 ' + String(e.code).trim());
  if (!blankField(e.note)) lines.push('说明 ' + String(e.note).trim());
  lines.push('来自「酱菜通」，以教务系统为准');
  return {
    title: '考试：' + String(e.name || '未命名课程').trim(),
    desc: lines.join('\n'),
    loc: blankField(e.room) ? '' : String(e.room).trim(),
    begin: t ? day + t.b * 60000 : day,
    end: t ? day + t.e * 60000 : day + 86400000,
    allDay: !t,
  };
}

/** 毫秒 → iCalendar 的 UTC 时间戳（20261021T013000Z）。 */
function icsStamp(ms) {
  const d = new Date(ms);
  return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) +
    'T' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + 'Z';
}

/** 毫秒 → 本地日期（20261021）。全天事件用日期而不是时刻。 */
function icsDay(ms) {
  const d = new Date(ms);
  return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
}

/** 文本值里的特殊字符必须转义，否则日历软件解析会断在半截。 */
function icsEsc(s) {
  return String(s == null ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** 生成一份只含一场考试的 .ics。
 *
 *  🔴 行尾必须是 CRLF（RFC 5545 硬性要求），用 \n 拼出来有些日历会整份不认。
 */
function icsText(ev) {
  const uid = 'exam-' + icsDay(ev.begin) + '-' +
    String(ev.title).replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, '').slice(0, 24) +
    '@jiangcaitong';
  const L = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//JiangCaiTong//Exam//CN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + uid,
    'DTSTAMP:' + icsStamp(Date.now()),
  ];
  if (ev.allDay) {
    // 全天事件的 DTEND 是**不含**的，所以结束要往后推一天
    L.push('DTSTART;VALUE=DATE:' + icsDay(ev.begin));
    L.push('DTEND;VALUE=DATE:' + icsDay(ev.begin + 86400000));
  } else {
    L.push('DTSTART:' + icsStamp(ev.begin));
    L.push('DTEND:' + icsStamp(ev.end));
  }
  L.push('SUMMARY:' + icsEsc(ev.title));
  if (ev.loc) L.push('LOCATION:' + icsEsc(ev.loc));
  L.push('DESCRIPTION:' + icsEsc(ev.desc));
  L.push('BEGIN:VALARM');
  L.push('TRIGGER:-PT12H');          // 前一天晚上提醒一次，考试当天早上能看见
  L.push('ACTION:DISPLAY');
  L.push('DESCRIPTION:' + icsEsc(ev.title));
  L.push('END:VALARM');
  L.push('END:VEVENT');
  L.push('END:VCALENDAR');
  return L.join('\r\n') + '\r\n';
}

/* ---------------- 整学期课表 → 日历文件 ----------------
 *
 * 用户 2026-11-11：「其他模块也可以去找找开源的成熟方案，取其精华」。
 * 开源课表项目（WakeUp / 晴课表 / 各类学习通助手）里最值得抄的一条就是
 * **导出一份 .ics**：手机自带日历、电脑上的 Outlook、iOS 都能读，
 * 不用我们自己做提醒，也不占用通知权限。
 *
 * 🔴 为什么不是「一条条加进系统日历」（考试那条走的路）：
 *    一学期几十次课，每次都弹一次「新建事件」界面让用户点保存，
 *    等于让他自己抄一遍。几百个事件必须一次成文、一次导入。
 *
 * 🔴 日期一律复用 `startDate()` + 第几周 × 7 天的**同一个公式**
 *    （就是课表本身用的那条），不自己重新算开学日。两处各算一遍，
 *    迟早出现「日历里是周二、课表里是周三」。
 */

/** UTF-8 下这个字符占几个字节。折行按字节算，不按字符算。 */
function utf8Len(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x80) return 1;
  if (cp < 0x800) return 2;
  if (cp < 0x10000) return 3;
  return 4;
}

/** 按 RFC 5545 折行：一行不超过 75 个**字节**，续行以空格开头。
 *
 *  🔴 这是个不会报错但会静默失败的坑：中文一个字 3 字节，25 个汉字就到 75 了。
 *     不折行的整份文件，部分日历软件会直接拒收（Android 自带的能读，
 *     Outlook 和 Google 日历不行），用户看到的是「导入失败」而不知道原因。
 *  🔴 不能按字符数折：`DESCRIPTION` 里混着中英文和 emoji，按字符算必然超字节数。
 *  🔴 不能把多字节字符切开（半个汉字就是乱码）：所以按**码点**遍历，
 *     一个码点整体判断放不放得下。
 */
function icsFold(line) {
  const s = String(line);
  const out = [];
  let buf = '';
  let bytes = 0;
  for (const ch of s) {
    const n = utf8Len(ch);
    // 首行 75 字节；续行前面那个空格也算 1 字节，所以续行内容最多 74。
    if (bytes + n > 75) {
      out.push(buf);
      buf = ' ';
      bytes = 1;
    }
    buf += ch;
    bytes += n;
  }
  out.push(buf);
  return out.join('\r\n');
}

/** 一批事件 → 一整份 .ics。
 *
 *  `events` 每项：{ title, desc, loc, begin, end }（毫秒，本地时区）。
 *  只写普通定时事件 —— 全天事件留给考试那条路，课表用不上。
 */
function icsTextMulti(events, prodid, calName) {
  const L = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:' + prodid,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    // 这两个 X- 字段不是标准，但各家日历都认：导入后日历名字就是它，
    // 用户在一堆日历里能把「课表」认出来（不写的话会变成「未命名」）。
    'X-WR-CALNAME:' + icsEsc(calName),
    'X-WR-TIMEZONE:Asia/Shanghai',
  ];
  const stamp = icsStamp(Date.now());
  (events || []).forEach((ev, i) => {
    L.push('BEGIN:VEVENT');
    // 🔴 UID 必须唯一且稳定。重导一次如果 UID 变了，日历里就会出现两份。
    //    这里用「时间 + 序号」：同一份课表每次导出的 UID 一致。
    L.push('UID:' + icsStamp(ev.begin).replace(/Z$/, '') + '-' + i + '-sched@jiangcaitong');
    L.push('DTSTAMP:' + stamp);
    L.push('DTSTART:' + icsStamp(ev.begin));
    L.push('DTEND:' + icsStamp(ev.end));
    L.push('SUMMARY:' + icsEsc(ev.title));
    if (ev.loc) L.push('LOCATION:' + icsEsc(ev.loc));
    if (ev.desc) L.push('DESCRIPTION:' + icsEsc(ev.desc));
    L.push('BEGIN:VALARM');
    // 提前量按事件给：课表 15 分钟（走到教室就够），作业 2 小时（还来得及写）。
    L.push('TRIGGER:-PT' + (Number(ev.alarm) > 0 ? Number(ev.alarm) : 15) + 'M');
    L.push('ACTION:DISPLAY');
    L.push('DESCRIPTION:' + icsEsc(ev.title));
    L.push('END:VALARM');
    L.push('END:VEVENT');
  });
  L.push('END:VCALENDAR');
  // 每一行都要折，折完再拼 CRLF（RFC 5545 硬性要求 \r\n）。
  return L.map(icsFold).join('\r\n') + '\r\n';
}

/** 把「星期几的第几节」这些格子，按天合并成连续的段。
 *
 *  第 3、4 节连堂在数据里是两条 slot，直接一条一个事件会变成两个
 *  「各 45 分钟」的日程，中间还夹着课间 —— 学生看到的是一天里两节课，
 *  而不是一门课连上两节。合并后按**第一段的开始到最后一段的结束**算。
 */
function courseBlocks(c) {
  const byDay = {};
  (c.slots || []).forEach((s) => {
    const d = Number(s && s.day);
    const p = Number(s && s.period);
    if (!(d >= 0 && d < 7) || !(p >= 0)) return;
    (byDay[d] = byDay[d] || []).push(p);
  });
  const out = [];
  Object.keys(byDay).forEach((d) => {
    const ps = byDay[d].sort((a, b) => a - b);
    const blocks = [];
    ps.forEach((p) => {
      const last = blocks[blocks.length - 1];
      // 同一节重复出现（调课记录合并过）不算新的段
      if (last && p === last[1]) return;
      if (last && p === last[1] + 1) last[1] = p;
      else blocks.push([p, p]);
    });
    blocks.forEach((b) => out.push({ day: Number(d), from: b[0], to: b[1] }));
  });
  return out;
}

/** 这学期的每一次课 → 日历事件。
 *
 *  🔴 取不到上下课时间的格子**整段跳过**，不猜。
 *     猜出来的时间会实打实地在用户日历里提前半小时响铃，比没有更坏。
 *     （作息可以在「我的 → 上课时间」里改，改完再导一次就是对的。）
 */
function scheduleEvents() {
  const tt = times();
  const total = totalWeeks();
  const out = [];
  const skipped = [];
  allCourses().forEach((c) => {
    const weeks = (c.weeks || []).map(Number)
      .filter((w) => w >= 1 && w <= total);
    if (!weeks.length) {
      // 一门课一周都没有（数据不对）—— 记下来，导出完如实告诉用户
      if (c.slots && c.slots.length) skipped.push(String(c.name || ''));
      return;
    }
    courseBlocks(c).forEach((b) => {
      const st = hhmmToMin(tt[b.from] && tt[b.from][0]);
      const en = hhmmToMin(tt[b.to] && tt[b.to][1]);
      if (st == null || en == null || en <= st) {
        skipped.push(String(c.name || ''));
        return;
      }
      weeks.forEach((w) => {
        const day = addDays(startDate(), (w - 1) * 7 + b.day);
        const base = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
        const lines = [];
        if (c.teacher) lines.push('教师 ' + c.teacher);
        lines.push('来自「酱菜通」，以教务系统为准');
        out.push({
          title: String(c.name || '课程'),
          desc: lines.join('\n'),
          loc: c.room ? String(c.room) : '',
          begin: base + st * 60000,
          end: base + en * 60000,
        });
      });
    });
  });
  out.sort((a, b) => a.begin - b.begin);
  return { events: out, skipped: Array.from(new Set(skipped)) };
}

/** 把生成好的文本交给「该收的人」：APK 走系统分享，网页走下载。
 *
 *  🔴 这里不能复用 `downloadIcs`：APK 的 WebView 里点 `<a download>` 是**没反应**的
 *     （没有 DownloadListener 接 blob:），用户会以为按钮坏了。原生那边写文件 +
 *     ACTION_SEND，交给系统日历 / 文件管理器 / 微信都行。
 */
function shareCalendar(name, text, okMsg) {
  const nat = (NATIVE && window.NativeApi &&
    typeof window.NativeApi.shareFile === 'function') ? window.NativeApi : null;
  if (nat) {
    let r = '';
    try {
      r = String(nat.shareFile(name, text, 'text/calendar') || '');
    } catch (e) {
      r = 'fail: ' + e;
    }
    if (r === '') { toast(okMsg); return true; }
    // 'none' = 老版本壳没有这个方法，退回去走下载那条路
    if (r !== 'none') { toast('打不开分享：' + r.replace(/^fail[:：]\s*/, ''), 3500); return true; }
  }
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
  toast('已下载 ' + name);
  return true;
}

/** 导出整学期课表。 */
function exportScheduleIcs() {
  const r = scheduleEvents();
  if (!r.events.length) {
    toast('课表还空着，没有可以导出的课');
    return;
  }
  const name = ('酱菜通-课表-' + ymd(startDate())).replace(/[\\/:*?"<>|]/g, '_') + '.ics';
  const text = icsTextMulti(r.events, '-//JiangCaiTong//Schedule//CN', '课表');
  shareCalendar(name, text, '已生成 ' + r.events.length + ' 次课，可导出到日历');
  if (r.skipped.length) {
    // 「有几门课没导出来」必须说出来 —— 否则用户以为导全了，
    // 到了教室发现日历里没有这门课，会以为是我们算错了日期。
    toast(r.skipped.length + ' 门课没排上课时间，没导出：' + r.skipped.join('、'), 4000);
  }
}

/** 还没交的作业 / 待考的试 → 日历事件。
 *
 *  用户 2026-11-11：「再加个作业结束时间日历」。导出成 .ics 交给系统日历，
 *  比自己再造一个日历页划算 —— 截止时间该和课、和别的日程摆在一起看。
 *
 *  数据来自本机那份截止时间缓存（`KEY.due`，扫描时顺手存的，作业提醒也用它）。
 *  🔴 只认 `e`（截止时刻）**明确存在**的那些。实测真有「未交但没写截止时间」
 *     的作业，给它编一个时间是假的 —— 那会在用户日历里多出一个不存在的日子。
 *  🔴 事件占「截止前 15 分钟」这一段，不是整整一小时：它在日历上是个块，
 *     而不是一条横跨一小时的安排。提醒提前 2 小时，和 App 里那条一致。
 */
function dueEvents() {
  const c = store.get(KEY.due, null);
  const list = (c && Array.isArray(c.list)) ? c.list : [];
  const now = Date.now();
  const out = [];
  list.forEach((it) => {
    const end = Number(it && it.e) * 1000;
    if (!(end > now)) return;                 // 过点的、没写时间的都不导
    if (dueMarked(it)) return;                // 「我交过了」的不进日历
    const kind = it.k === 'exam' ? '考试' : '作业';
    const name = String(it.t || '').trim() || kind;
    out.push({
      title: kind + ' · ' + name,
      desc: (it.c ? String(it.c) + '\n' : '') + '来自「酱菜通」，以学习通为准',
      loc: '',
      begin: end - 15 * 60000,
      end: end,
      alarm: 120,
    });
  });
  out.sort((a, b) => a.begin - b.begin);
  return out;
}

/** 把待交的作业整批导进系统日历。 */
function exportDueIcs() {
  const evs = dueEvents();
  if (!evs.length) {
    toast('没有写截止时间的作业');
    return;
  }
  const name = ('酱菜通-作业-' + ymd(today0())).replace(/[\\/:*?"<>|]/g, '_') + '.ics';
  const text = icsTextMulti(evs, '-//JiangCaiTong//Due//CN', '作业');
  shareCalendar(name, text, '已生成 ' + evs.length + ' 条，可导出到日历');
}

/** 网页版：把 .ics 下载下来。 */function downloadIcs(ev) {
  const base = String(ev.title).replace(/^考试[:：]\s*/, '');
  const name = ('酱菜通-' + base + '-' + icsDay(ev.begin))
    .replace(/[\\/:*?"<>|]/g, '_') + '.ics';
  const blob = new Blob([icsText(ev)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
  toast('已下载 ' + name + '，用日历打开即可');
}

/** 点「加进日历」的落地动作：APK 走原生，网页走下载。 */
function addExamToCalendar(ev) {
  const nat = (NATIVE && window.NativeApi &&
    typeof window.NativeApi.addCalendar === 'function') ? window.NativeApi : null;
  if (nat) {
    const r = String(nat.addCalendar(ev.title, ev.desc, ev.loc,
      ev.begin, ev.end, !!ev.allDay) || '');
    if (r === '') {
      toast('已打开日历，确认时间后保存');
      return;
    }
    // 'none' = 这个版本的壳没有日历能力（老 APK），退回去下载 .ics
    if (r !== 'none') {
      toast('打不开日历：' + r.replace(/^fail[:：]\s*/, ''), 3500);
      return;
    }
  }
  downloadIcs(ev);
}

/** 列表里的按钮是每次重画出来的，所以用事件委托，只绑一次。 */
$('exList').addEventListener('click', (e) => {
  if (!e.target.closest) return;
  // 0.35.0：已考完那一段默认是收着的，点一下展开（再点收起）
  if (e.target.closest('#exFold')) {
    examPastOpen = !examPastOpen;
    renderExams();
    return;
  }
  const btn = e.target.closest('.excal');
  if (!btn) return;
  const it = examItems[Number(btn.dataset.i)];
  if (!it) return;
  const ev = examEvent(it.e);
  if (ev) addExamToCalendar(ev);
});

/** 考试列表。
 *
 *  🔴 空态必须分三种，不能一律说「没有考试」：
 *     ① 没绑账号 —— 让他去绑；
 *     ② 学校还没排考（published=false）—— 是**学校没发**，不是我们漏了；
 *     ③ 取数出错 —— 把错误原话摆出来，别装成「没有」。
 *     把「没读到」说成「没有」，就是在把错误说成事实。
 *
 *  选学期之后还要多分一种：**这一学期**没排考 ≠ 所有学期都没排考，
 *  文案里必须点出是哪一学期，否则用户会以为整个软件都没有考试数据。
 */

/** 选学期用的 chip 列表。
 *
 *  教务系统给 53 个学期，全摆出来没法看。只留「他读过 / 正在读」的：
 *  入学年之后、且不晚于当前学期。未来的学期一定没有考试，摆出来是空按钮。
 *
 *  🔴 一个都筛不出来时返回空数组，界面退回「只看当前学期」，
 *     绝不硬编几个假学期糊上去 —— 点进去是空的，比没有按钮更让人困惑。
 */
function studyTerms() {
  const ex = (DATA && DATA.exams) || null;
  const raw = (ex && ex.semesters) || [];
  // ⚠️ 边界必须是**教务系统的当前学期**，不能图省事用 semesterName()：
  //    那个在看历史学期时会返回历史学期名，列表就被截到那一年之前 ——
  //    用户正在看的那一学期自己反倒不在列表里，选完回不去。
  const cur = academicTerm(DATA && DATA.semester);
  const y0 = enrolledYear();
  const out = [];
  const seen = {};
  raw.forEach((s) => {
    const a = termParts(s && s.name);
    if (!a || !s.id || seen[s.id]) return;
    if (a.y > cur.y || (a.y === cur.y && a.s > cur.s)) return;   // 还没开学
    if (y0 && a.y < y0) return;                                  // 入学之前
    seen[s.id] = 1;
    out.push({ id: s.id, name: s.name, y: a.y, s: a.s,
      label: gradeName(a.y, a.s) || s.name });
  });
  out.sort((a, b) => (a.y - b.y) || (a.s - b.s));
  return out;
}

/** 考试页的学期 chip 列表 = 在读的那几个学期（和课表页共用一份筛选）。 */
function examTerms() {
  return studyTerms();
}

/** 某一学期的考试数据：当前学期用同步下来的那份，其余查缓存。 */
function examBucket(sid) {
  const ex = (DATA && DATA.exams) || null;
  const curId = (ex && ex.semesterId) || '';
  if (!sid || sid === curId) return ex;
  return ((DATA && DATA.examsBySem) || {})[sid] || null;
}

function renderExamChips(terms) {
  const box = $('exChips');
  if (!box) return;
  if (terms.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = terms.map((t) =>
    '<button class="chip' + (t.id === examTerm ? ' on' : '') +
    '" data-sid="' + esc(t.id) + '">' + esc(t.label) + '</button>').join('');
  box.querySelectorAll('.chip').forEach((b) => {
    b.addEventListener('click', () => selectExamTerm(b.dataset.sid));
  });
}

/* ---------------- 学习：外部平台 / 学校平台 ----------------
 *
 * 成绩原来单独占一个底部 tab。用户 2026-10-19 的原话：
 *   「查询成绩使用的频率比较低，不需要单独列出」
 * 一学期也就期末看几次，占着一个常驻入口不值当 —— 并进考试页，
 * 上面一个分段切换，底部 tab 从五个回到四个。
 *
 * 2026-10-22 用户又说：
 *   「学习通功能可以跟考试合并，就叫学习，进入这个界面后先展示学习通，
 *    其他的考试学分什么的放到什么的选项里」
 * ⇒ 底部 tab 改叫「学习」，分段多出第一项「学习通」，且是默认视图。
 *
 * 🔴 2026-11-04 再改：用户要按**来源**分两类 ——
 *   「学习通和其他平台是同一类的，属于外部平台；
 *     考试成绩学分这些是学校平台，属于一类」
 *
 *   做法是**一行里分两组**，不是上下两行。为什么不做成两级导航：
 *   多一行就是 46px，而学习通页在 360×712 上只剩 9px 余量
 *   （check_one_screen 量的 534 / 544），加一行要超 37px。
 *   分类靠分组标签表达，一行里也能一眼看出哪几颗是一组。
 *
 *   以后再接平台：往 EX_VIEWS 里加一项、在 EX_GROUP 里标它是外部就完了，
 *   学校那组一个字都不用动 —— 这正是用户说的「以后可能会适配更多平台」。
 *
 * 🔴 选中的视图记进 CFG（`examView`）：连着看成绩的那几天，
 *    不该每次进来都先点一下「成绩」。默认是「学习通」。
 */
/* 🔴 2026-11-23：「考试」这一格撤掉了（用户：「这个考试不要了，就改成成绩」）。
 *    理由不是它坏了，而是它没用 —— 江财的排考数据常年是空的，而成绩那一格
 *    现在按大一上…大四下分学期列，本来就是「查分数」的地方。少一格还省钱：
 *    窄屏上这一行原来是 5 颗 chip，去掉一颗之后 320dp 也不用横向滚。
 *    旧的 CFG.examView === 'exam' 会在 renderExamView 里自动落回 'cx'。 */
// 🔴 2026-11-24 U68：学习通下再加一级「作业」小标题（用当前默认的学习通待办界面）。
// 它不是新平台，是学习通的一个筛选视图 —— 所以 tier=2、exPrimaryOf 归到 cx。
// 🔴 2026-11-24 U73：签到**当时**不是二级标题 —— 用户原话「这个签到是放到三级标题的
//    作业后面啊，就是全部、作业、其他那一排」。所以这里当时没有 sign，
//    它改成了 cx-cats 那一排里的筛选药丸（见 CX_KINDS / cxCatsHtml）。
// 🔴 2026-11-28 U122：用户改主意 ——「把签到页和学习通还有中国大学 MOOC 并列」。
//    签到又回到 EX_VIEWS 里，这回是**一级视图**（不是二级、不是药丸）：
//    它有一整页自己的地方（#exViewSign / #cxSignBody）。
//    ⚠️ 加回 'sign' 之后，exOn() 里那句「把误加的 sign 清掉」必须拆掉，
//       否则每次 exOn 都把这个新视图删出筛选表 ⇒ 导航里永远不出现。
const EX_VIEWS = ['cx', 'mooc', 'sign', 'grade', 'work'];
// 这个映射就是「分类」本身。改分类只改这里，不用动渲染。
const EX_GROUP = {
  cx: '外部平台', mooc: '外部平台', sign: '外部平台',
  grade: '学校平台',
  work: '外部平台',
};
/* 🔴 2026-11-24：导航改成**两级**（用户给的第二张参考图）。
 *   一级（大标题，深底胶囊）= 学习通 / 中国大学 MOOC —— 这是两个「平台」；
 *   二级（小标题，浅色文字）= 成绩 / 作业 —— 挂在「学习通」下面。
 *   为什么这么排：用户原话「学习通中国大学慕课用大标题，成绩和学分作为小标题
 *   放在学习通下方」。原来四个 chip 一字排开，看不出平台和数据是两类东西。
 *   🔴 1.5.4：学分页面整套移除，二级现在只剩成绩 / 作业；上面那句原话保留原貌。
 *   `EX_TIER` 只描述层级，筛选和显隐仍走 EX_VIEWS / exWidgets。 */
const EX_TIER = { cx: 1, mooc: 1, sign: 1, grade: 2, work: 2 };
// 筛选：null / 缺项 = 全部显示；数组里只放要显示的 id（口径同 lifeWidgets）。
// 用户：「让学习通或中国大学慕课显示还是不显示，就和生活里的小组件一样」。
function exOn() {
  // 🔴 必须是 let：下面要就地清掉老配置里过期的 id（比如 1.5.4 撤掉的 credit），
  //    用 const 会抛「Assignment to constant variable」—— 而 exOn 被
  //    renderExamView 调用，一抛就是**整个学习页空白**（1.3.11 事故，见 U74）。
  let v = CFG.exWidgets;
  if (Array.isArray(v)) {
    let dirty = false;
    // 老配置里可能还留着已下线的 id（credit = 1.5.4 撤掉的学分页）。
    // 🔴 2026-11-28 U122：这里**不再删 sign** —— 签到已经是一级视图了。
    //    原来那句 `k !== 'sign'` 是 U74 为了清理 U72 的误加写的，
    //    留着它等于每次进学习页都把「签到」这颗新导航删掉。
    const cleaned = v.filter((k) => k !== 'credit');
    if (cleaned.length !== v.length) { v = cleaned; CFG.exWidgets = cleaned; dirty = true; }
    // 🔴 一次性迁移（2026-11-28 U122）：老用户升级上来时 exWidgets 里没有 sign，
    //    不补的话导航里根本不画「签到」，用户找不到入口。
    //    为什么用标记而不是每次都比一遍：以前 work 就是这么补的，结果用户
    //    取消勾选「作业」后下次进来又被塞回去 —— 勾选框看着像坏的。
    //    这次 sign 补一次就记账（CFG.exMig=2），之后用户自己取消就真取消。
    if (Number(CFG.exMig || 0) < 2) {
      ['work', 'sign'].forEach((k) => {
        if (v.indexOf('cx') >= 0 && v.indexOf(k) < 0) { v.push(k); dirty = true; }
      });
      CFG.exMig = 2;
      if (dirty) CFG.exWidgets = v;
    }
    if (dirty) { try { store.set(KEY.settings, CFG); } catch (e) { /* 存不了不影响显示 */ } }
  }
  const arr = Array.isArray(v) ? v.slice() : EX_VIEWS.slice();
  // 成绩/作业是挂在学习通下面的次标题：学习通被筛掉时它们也不能单独留着。
  // 🔴 签到不在此列 —— 它是一级视图（U122），学习通关掉也照样能自己站着，
  //    只是页面上会请他连学习通而已。
  if (arr.indexOf('cx') < 0) return arr.filter((k) => EX_SUBVIEWS.indexOf(k) < 0);
  return arr;
}
// 一级只有三块并列的主软件；成绩/作业属于学习通那一块。
// 🔴 2026-11-28 U122：用户「把签到页和学习通还有中国大学 MOOC 并列」——
//    签到排在 MOOC 后面：先平台、后数据，和学习通下面那两颗的顺序一个道理。
const EX_PRIMARY = ['cx', 'mooc', 'sign'];
// 🔴 2026-11-24 U71：用户「这个作业放到成绩的前面」—— 作业排第一颗。
const EX_SUBVIEWS = ['work', 'grade'];
function exPrimaryOf(v) {
  if (v === 'mooc') return 'mooc';
  if (v === 'sign') return 'sign';
  return 'cx';
}
const EX_NAME = { cx: '学习通', mooc: '中国大学 MOOC', sign: '签到',
                  grade: '成绩', work: '作业' };
// 🔴 2026-11-24 U71：用户「最顶上这个点了成绩的话会变成成绩，我要固定为学习」。
//   这一页整页都叫「学习」，二级 tab 只是筛选，不该把页标题改掉。
const EX_HEAD = { cx: '学习', mooc: '学习', sign: '学习', grade: '学习', work: '学习' };

/** 导航条：同一组里的连着画，组与组之间画一道竖线。
 *
 *  🔴 2026-11-12：两个分组名（外部平台 / 学校平台）从这一行里撤走了。
 *     它们各占 45px / 55px，五颗 chip 加上它们一共 479px —— 412 屏只有 384，
 *     「考试 / 成绩」整排滚到屏幕外，用户看到的只有外部平台那一组
 *     （他原话：「外部平台太过显眼，把学校界面完全挤出屏幕外了」）。
 *     现在名字挂到页面标题旁边（`#exGroup`），这一行只留五颗 chip：
 *     分组靠一道竖线 + `data-group` 表达，选中的那颗才有颜色，其余是灰字。
 *     接新平台：往 `EX_VIEWS` 加一项、在 `EX_GROUP` 里标来源，别处都不用动。
 */
function renderExNav(cur) {
  const box = $('exNav');
  const sub = $('exNavSub');
  if (!box) return;
  const on = exOn();
  const prime = exPrimaryOf(cur);

  // 一级：学习通 / 中国大学 MOOC —— 并列的主软件，深底大胶囊。
  // 点一级平台 = 回到那一格的首页（学习通 = 待办页），和参考图一致。
  box.innerHTML = EX_PRIMARY.filter((k) => on.indexOf(k) >= 0).map((k) =>
    '<button class="exnav-b exnav-p' + (k === prime ? ' on' : '') +
    '" data-view="' + esc(k) + '" aria-pressed="' + (k === prime ? 'true' : 'false') +
    '">' + esc(EX_NAME[k]) + '</button>'
  ).join('');

  // 二级：成绩 / 作业 —— 挂在学习通下面，浅色小胶囊。
  // 🔴 2026-11-24 U68：用户「成绩和学分仅归属于学习通，选中中国大学MOOC后隐藏」。
  //    原来只判断「学习通没被筛掉」⇒ 切到 MOOC 时子标题还赖着不走。
  //    现在加 prime === 'cx'：只有当前那一格真的属于学习通才画二级。
  const subs = (prime === 'cx' && on.indexOf('cx') >= 0)
    ? EX_SUBVIEWS.filter((k) => on.indexOf(k) >= 0) : [];
  if (sub) {
    sub.innerHTML = subs.map((k) => {
      // 🔴 2026-11-25：默认进学习页落在 cx（学习通待办），它显示的就是作业列表。
      //    原来只有 k===cur 才点亮，而 cur='cx' 时 work/grade 都不匹配 ⇒
      //    二级两颗全是纯文字，用户看不出当前选中了谁（截图：「下面应该有灰框」）。
      //    所以 cx 视图下把「作业」也算选中，和点进 work 视图的观感一致。
      const on = (k === cur) || (cur === 'cx' && k === 'work');
      return '<button class="exnav-b exnav-s' + (on ? ' on' : '') +
        '" data-view="' + esc(k) + '" aria-pressed="' + (on ? 'true' : 'false') +
        '">' + esc(EX_NAME[k]) + '</button>';
    }).join('');
    sub.hidden = subs.length === 0;
  }

  // 眉标「外部平台」按 U68 要求已从 DOM 删掉；这里只做存在性判断，
  // 老缓存/别人改过的页面里有也不会报错，没有就安静跳过。
  const eb = $('exGroup');
  if (eb) {
    const g = EX_GROUP[cur] || '';
    eb.textContent = g;
    eb.hidden = !g;
  }

  [box, sub].forEach((b) => {
    if (!b) return;
    b.querySelectorAll('.exnav-b').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.view === CFG.examView) return;
        setExamView(btn.dataset.view);
      });
    });
    // 🔴 只滚这一行自己，绝不 scrollIntoView（那会把整个页面推着左移）。
    const active = b.querySelector('.exnav-b.on');
    if (!active) return;
    const l = active.offsetLeft;
    const r = l + active.offsetWidth;
    if (l < b.scrollLeft) b.scrollLeft = Math.max(0, l - 8);
    else if (r > b.scrollLeft + b.clientWidth) b.scrollLeft = r - b.clientWidth + 8;
  });
}

function renderExamView() {
  let v = EX_VIEWS.indexOf(CFG.examView) >= 0 ? CFG.examView : 'cx';
  // 用户把当前这一格筛掉了 ⇒ 落回第一个还显示着的视图，别停在空白页上。
  if (exOn().indexOf(v) < 0) {
    const first = EX_VIEWS.find((k) => exOn().indexOf(k) >= 0);
    v = first || 'cx';
    CFG.examView = v;
  }
  EX_VIEWS.forEach((k) => {
    // 「作业」是学习通的一个筛选视图：显示 exViewCx 那一份 UI，
    // 它自己的空壳 exViewWork 永远藏着（免得两处同时出现）。
    const shown = (k === 'work') ? (v === 'work') : (k === v && v !== 'work');
    const el = $('exView' + k.charAt(0).toUpperCase() + k.slice(1));
    if (el) el.hidden = !shown;
  });
  const cxEl = $('exViewCx');
  if (cxEl) cxEl.hidden = (v !== 'cx' && v !== 'work');
  $('exHead').textContent = EX_HEAD[v] || '学习';
  renderExNav(v);
  if (v === 'cx' || v === 'work') {
    // 切到「作业」时默认按作业筛（用户要的「当前默认界面」），
    // 但只在用户没自己选过分类时才设 —— 他手动改过就尊重他的选择。
    if (v === 'work' && !CFG.cxKindTouched) CFG.cxKind = 'work';
    else if (v === 'cx' && !CFG.cxKindTouched) CFG.cxKind = 'all';
    cxPaint();
  }
  if (v === 'mooc') moocEnter();
  if (v === 'grade') renderGrades();
  // 签到（U122）：自己一整页，数据仍走学习通那一份 CX.data。
  if (v === 'sign') signEnter();
  // 顶部那条只在学习通/作业两屏出现，切走要收起来、切回要补上。
  // （签到那一页满页都是签到，再顶一条就是同一句话说两遍。）
  renderCxSignBar();
}

function setExamView(v) {
  CFG.examView = EX_VIEWS.indexOf(v) >= 0 ? v : 'cx';
  store.set(KEY.settings, CFG);
  renderExamView();
}

/** 「筛选」：勾掉不用的平台，和学习页的 +组件 同一套口径。
 *  🔴 至少留一个：全勾掉会让人对着空白页，退出筛选也不知道去哪。 */
function openExFilterSheet() {
  const on = exOn();
  // 按层级排：学习通（主）+ 成绩/作业（挂在它下面），再一条分隔线接慕课。
  const opt = (k) => '<button type="button" class="pickopt ' +
    (EX_SUBVIEWS.indexOf(k) >= 0 ? 'exf-child' : 'exf-parent') +
    (on.indexOf(k) >= 0 ? ' on' : '') + '" data-exf="' + esc(k) + '">' +
    '<span class="t">' + esc(EX_NAME[k]) + '</span>' +
    '<svg class="ck" viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg></button>';
  $('sheetBody').innerHTML =
    '<div class="sh-title">筛选平台</div>' +
    '<div class="sh-sub">取消勾选即可隐藏对应板块。</div>' +
    '<div class="picklist">' + opt('cx') + opt('grade') +
    // U122：签到是一级视图了，排在 MOOC 后面（和导航一致）。
    '<div class="exf-div" aria-hidden="true"></div>' + opt('mooc') + opt('sign') + '</div>' +
    '<div class="sheetbtns"><button class="btn primary" id="exfDone">完成</button></div>';
  $('sheetMask').hidden = false;
  $('sheetBody').querySelectorAll('[data-exf]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.dataset.exf;
      let cur = exOn().slice();
      const i = cur.indexOf(id);
      if (i >= 0) {
        // 一级平台至少留一个；二级项目可以全勾掉。
        if (EX_PRIMARY.indexOf(id) >= 0 &&
            EX_PRIMARY.filter((k) => cur.indexOf(k) >= 0).length <= 1) {
          toast('至少留一个平台');
          return;
        }
        cur.splice(i, 1);
        // 干掉学习通 ⇒ 挂在它下面的成绩/作业一起收掉。
        if (id === 'cx') cur = cur.filter((k) => EX_SUBVIEWS.indexOf(k) < 0);
      } else cur.push(id);
      CFG.exWidgets = EX_VIEWS.filter((k) => cur.indexOf(k) >= 0);
      store.set(KEY.settings, CFG);
      // 勾掉学习通会连带改掉子项，所以整表重刷，不能只翻当前这一颗。
      $('sheetBody').querySelectorAll('[data-exf]').forEach((x) => {
        x.classList.toggle('on', CFG.exWidgets.indexOf(x.dataset.exf) >= 0);
      });
      renderExamView();
    });
  });
  const done = $('exfDone');
  if (done) done.addEventListener('click', closeSheet);
}
if ($('exFilter')) $('exFilter').addEventListener('click', openExFilterSheet);

function renderExams() {
  const ex = (DATA && DATA.exams) || null;
  const curId = (ex && ex.semesterId) || '';
  const terms = examTerms();
  if (!examTerm) examTerm = curId;
  // 选中的学期不在列表里（换了账号、学期列表变了）⇒ 回到当前学期
  if (terms.length && !terms.some((t) => t.id === examTerm)) examTerm = curId;
  renderExamChips(terms);
  renderPrefetchHint();

  const bucket = examBucket(examTerm);
  const list = (bucket && bucket.exams) || [];
  const has = list.length > 0;
  const err = (bucket && bucket.error) || EXAM_ERR[examTerm] || '';
  // 只有「正在取的就是选中这个学期」才算 loading
  const loading = examLoading && examLoadingSid === examTerm && !bucket;
  const cur = !examTerm || examTerm === curId;
  const pick = terms.find((t) => t.id === examTerm);
  const which = pick ? pick.label : '';

  $('exLoading').hidden = !loading;
  $('exEmpty').hidden = has || loading;
  $('exBody').hidden = !has;

  if (!has) {
    if (loading) return;
    const bound = !!(DATA && DATA.profile && DATA.profile.studentId);
    const title = $('exEmptyTitle');
    const text = $('exEmptyText');
    $('goBind3').hidden = bound;
    $('exRetry').hidden = !(bound && err);
    if (!bound) {
      title.textContent = '还没绑定账号';
      text.textContent = '绑定教务处账号后，会自动同步这个学期的考试安排。';
    } else if (err) {
      title.textContent = which ? (which + '的考试没取到') : '考试安排没取到';
      text.textContent = '教务系统那边出了点问题：' + err;
    } else if (!cur) {
      title.textContent = which ? (which + '没有考试安排') : '这一学期没有考试安排';
      text.textContent = '教务系统本学年无排考数据，请切换学期查看。';
    } else {
      title.textContent = '学校还没发布考试安排';
      // 0.39.1：原来这句后半截是「这不是漏同步 —— 等学校排好考，点右上角刷新
      // 就有了」。前半截是在解释**我们的同步没坏**，用户没怀疑过这件事；
      // 后半截才是他要做的。留后半截（「点右上角刷新」给了动作）。
      text.textContent = '等学校排好考，点右上角刷新。';
    }
    return;
  }

  // 有日期的按日期排，没日期的排最后（保持原顺序，别打乱）
  const items = list.map((e, i) => ({ e, d: examDate(e.date), i }));
  items.sort((a, b) => {
    if (a.d && b.d) return (a.d - b.d) || (a.i - b.i);
    if (a.d) return -1;
    if (b.d) return 1;
    return a.i - b.i;
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const next = items.find((x) => x.d && x.d >= today);

  // 选中的是不是**已经过完**的学期。
  // 🔴 这一条决定了「待定」还是「已结束」：大一下整体都过去了，
  //    里面那门「认识实习」学校写的是「时间未安排」—— 整学期不能因此
  //    显示成「还有考试没定日期」（用户 2026-10-19 直接指出来了）。
  // ⚠️ 边界用 DATA.semester（教务的当前学期），不能用 semesterName()：
  //    课表页翻到历史学期时它会返回历史学期名，于是所有考试都会被算成「未来学期」。
  const curT = academicTerm((DATA && DATA.semester) || '');
  const isPastTerm = !!(pick && (pick.y < curT.y || (pick.y === curT.y && pick.s < curT.s)));

  let sum = '<div class="exsum-main"><span>共</span><b>' + items.length + '</b><span>场考试</span></div>';
  if (next) {
    // 用「日期相减 / 一天毫秒数」而不是小时数：跨夏令时也不至于差 1 天
    const days = Math.round((next.d - today) / 86400000);
    // 「3 天」+「后最近一场」分两行读起来是断的（后 / 最近一场）。
    // 改成「3 天后」+「最近一场」，两行各自成句。
    sum += '<div class="exsum-side"><b>' + (days === 0 ? '今天' : days + ' 天后') + '</b>' +
      '<span>最近一场</span></div>';
  } else if (!isPastTerm && items.some((x) => !x.d)) {
    // 当前/未来学期里有没定日期的场次，才叫「待定」
    sum += '<div class="exsum-side"><b>待定</b><span>还有考试没定日期</span></div>';
  } else {
    sum += '<div class="exsum-side"><b>已结束</b><span>都是过去的考试</span></div>';
  }
  $('exSummary').innerHTML = sum;

  const row = (k, v) => (blankField(v) ? '' :
    '<div class="exrow"><i>' + k + '</i><span>' + esc(v) + '</span></div>');

  const built = items.map(({ e, d }, idx) => {
    // 过去的学期里每一场都算过去（包括学校没给日期的那场）
    const past = isPastTerm || (d && d < today);
    // 学校对没排时间的场次会直接写「时间未安排」，照它的说法显示，
    // 别一律写「待定」—— 那会让人以为还没定、还有机会安排。
    const md = d ? (d.getMonth() + 1) + '/' + d.getDate()
      : (/未安排|未定/.test(String(e.date || '')) ? '未安排' : '待定');
    const wd = d ? '周' + DAY_CN[(d.getDay() + 6) % 7] : '';
    // 逐场倒计时。顶上那条汇总只说「最近一场还有几天」，
    // 但一个学期常有四五场，谁近谁远得一场一场看 —— 否则得自己拿日期减。
    // 已考完的不写「-5 天」：那既不是倒计时也不好看，整张卡本来就压暗了。
    const leftDays = d ? Math.round((d - today) / 86400000) : null;
    const leftTxt = leftDays === null || leftDays < 0 ? ''
      : (leftDays === 0 ? '今天' : leftDays === 1 ? '明天' : leftDays + '天后');
    // 三天以内用强调色：再远的天天标红，整列都在喊，反而看不出哪个最急。
    const leftHtml = leftTxt
      ? '<i class="excd' + (leftDays <= 3 ? ' soon' : '') + '">' + leftTxt + '</i>' : '';
    const meta = [e.category, e.form, e.code].filter(Boolean).join(' · ');
    let rows = row('时间', e.arrange);
    rows += row('地点', e.room);
    rows += row('座位', e.seat);
    // 没日期时才把「考试周次与星期」拿出来当参考，有日期就不重复占地方
    if (!d) rows += row('周次', e.weekText);
    rows += row('情况', e.status);
    rows += row('说明', e.note);

    // 能算出真实时间的场次才给「加进日历」；没日期的（学校写「时间未安排」）
    // 加进去只会多一个不知道该放哪天的事件。已经考完的也不给 —— 加进去干嘛。
    const canCal = !past && !!examEvent(e);
    if (canCal) {
      rows += '<button class="excal" data-i="' + idx + '" type="button">加进日历</button>';
    }

    return { past: past, html: '<div class="exitem' + (past ? ' past' : '') + '">' +
      '<div class="exdate' + (d ? '' : ' txt') + '"><b>' + esc(md) + '</b>' +
      (wd ? '<span>' + wd + '</span>' : '') + leftHtml + '</div>' +
      '<div class="exmain">' +
      '<div class="exname">' + esc(e.name) + '</div>' +
      (meta ? '<div class="exmeta">' + esc(meta) + '</div>' : '') +
      rows +
      '</div></div>' };
  });

  // ---- 0.35.0：考完的收起来 ----
  // 一个学期常见的形状是「接下来 3 场、已经考过 9 场」。那 9 场一直铺在
  // 下面，把「下一场什么时候」压到需要滑屏才看得到 —— 而来看这一页的人
  // 关心的就是接下来考什么。收成一行按钮，点开照旧逐条看，一个字都不删。
  // 🔴 两种情况不收：
  //    ① 这个学期整段都在过去（用户主动切回来翻旧账，收起来等于什么都没有）
  //    ② 一场都没剩（全考完了，那这些就是他来看的东西）
  const ahead = built.filter((x) => !x.past);
  const gone = built.filter((x) => x.past);
  if (!ahead.length) {
    $('exList').innerHTML = gone.map((x) => x.html).join('');
  } else {
    $('exList').innerHTML = ahead.map((x) => x.html).join('') +
      (gone.length
        ? '<button class="exfold" id="exFold" aria-expanded="' +
            (examPastOpen ? 'true' : 'false') + '">' +
            '<span>已考完 ' + gone.length + ' 场</span>' +
            '<i>' + (examPastOpen ? '收起' : '展开') + '</i></button>' +
          (examPastOpen ? gone.map((x) => x.html).join('') : '')
        : '');
  }
  examItems = items;
}

/** 点了某一学期的 chip。缓存里有就直接画，没有就去教务系统取。 */
function selectExamTerm(sid) {
  if (!sid) return;
  examTerm = sid;
  // 换学期 ⇒ 「已考完」回到收着的状态。不然上个学期展开着，
  // 切过来直接铺开一屏旧考试，看着像切换没生效。
  examPastOpen = false;
  renderExams();                       // 先把选中态画出来，别等请求回来才高亮
  if (!examBucket(sid) && !EXAM_ERR[sid]) loadExamTerm(sid);
}

/** 取某一学期的考试安排。
 *
 *  🔴 取失败**不能**安静地画成「没有考试」：把原因记进 EXAM_ERR，
 *     界面显示「这一学期的考试没取到 + 原因」，还留一个「再试一次」。
 *     缓存只存成功的（DATA.examsBySem 落盘），失败只在内存里，
 *     下次进考试页会重新试一遍。
 */
async function loadExamTerm(sid) {
  if (!sid) return;
  // 单飞：一次只发一个请求，别把学校服务器打成并发的。
  // 取数期间又点了别的学期就记下来，这一次结束再补。
  if (examLoading) { examPending = sid; return; }
  examLoading = true;
  examLoadingSid = sid;
  renderExams();
  try {
    const res = await api('/api/exams', { semesterId: sid });
    if (res && res.ok) {
      delete EXAM_ERR[sid];
      const rec = {
        exams: res.exams || [],
        published: !!res.published,
        semesterId: res.semesterId || sid,
        at: Math.floor(Date.now() / 1000),
      };
      if (DATA) {
        DATA.examsBySem = DATA.examsBySem || {};
        DATA.examsBySem[sid] = rec;
        store.set(KEY.data, DATA);
        // 课表上那几条考试带子要跟着变（索引是懒建的，见 examIndex）。
        _exIdx = null;
        // 🔴 和作业那条同理（见 dueCacheSave 末尾）：考试是开机后**补取**的，
        //    首屏画的时候带子还没有。不重画的话，用户要切一次页才看得见 ——
        //    表现出来就是「课表上什么都没有」。
        if (CUR_PAGE === 'schedule') renderSchedule();
      }
    } else {
      EXAM_ERR[sid] = (res && res.error) || '教务系统没给数据';
    }
  } catch (e) {
    EXAM_ERR[sid] = e.message || String(e);
  } finally {
    examLoading = false;
    examLoadingSid = '';
    renderExams();
    // 取的过程中用户又点了别的学期 ⇒ 接着取那个
    const next = examPending;
    examPending = '';
    if (next && next !== sid && !examBucket(next) && !EXAM_ERR[next]) loadExamTerm(next);
  }
}

// ------------------------------------------------------------------ 后台补取考试

/** 补取进度提示。
 *
 *  为什么要有：绑定后会把「他在读的每一学期」的考试都提前拉一遍，这个过程
 *  几秒到十几秒。不说一声的话，用户切学期时看到的那一下等待就是没来由的。
 */
function renderPrefetchHint() {
  const el = $('exPrefetch');
  if (!el) return;
  if (!prefetching || !prefetchTotal) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  el.textContent = '正在提前取其他学期的考试 · ' + prefetchDone + '/' + prefetchTotal;
}

/** 停掉正在跑的补取（解绑、清缓存时用）。不调的话那一轮会继续往
 *  已经清空的 DATA 里写，而且进度条会挂在「还没绑定账号」的页面上。 */
function cancelPrefetch() {
  prefetchTok++;
  prefetching = false;
  prefetchTotal = 0;
  prefetchDone = 0;
  renderPrefetchHint();
}

/** 把「他在读的每一学期」的考试都提前取一遍，存进 examsBySem。
 *
 *  用户 2026-10-19：「首次绑定账号后直接把咱们软件能同步的东西全给同步了吧，
 *  比如考试信息，不然看考试信息还得在对应页面上等半天。」
 *
 *  整份同步本来就带**当前学期**的考试，缺的是其他学期：以前要等用户点 chip
 *  才现取，一次三四秒。这里在同步结束后按顺序补上，之后切学期就是瞬间的。
 *
 *  🔴 必须串行、且只补没缓存的：并发会把学校服务器打疼（登录那边有 3 秒防抖），
 *     而且 examsBySem 是落盘的，第二次启动一个都不用取。
 *  🔴 失败不重试、也不吞：loadExamTerm 会把原因记进 EXAM_ERR，用户切过去
 *     看到的是「没取到 + 原话 + 再试一次」，而不是「这学期没有考试」。
 */
async function prefetchExams() {
  // 先作废上一轮：换账号 / 重新同步时，旧那一轮还在跑的话必须自己退出，
  // 否则它会把上一个账号的考试写进这个账号的缓存里。
  const tok = ++prefetchTok;
  prefetching = false;
  prefetchTotal = 0;
  prefetchDone = 0;

  if (!DATA || !DATA.profile || !DATA.profile.studentId) { renderPrefetchHint(); return; }
  const terms = examTerms();
  const curId = (DATA.exams && DATA.exams.semesterId) || '';
  const todo = terms.filter((t) => t.id !== curId && !examBucket(t.id) && !EXAM_ERR[t.id]);
  if (!todo.length) { renderPrefetchHint(); return; }

  prefetching = true;
  prefetchTotal = todo.length;
  renderPrefetchHint();
  try {
    for (let i = 0; i < todo.length; i++) {
      if (tok !== prefetchTok) return;
      const sid = todo[i].id;
      // 前面可能有人在取（用户自己点了 chip）⇒ 等它落地再发下一个，绝不并发
      while (examLoading) {
        await new Promise((r) => setTimeout(r, 120));
        if (tok !== prefetchTok) return;
      }
      if (examBucket(sid) || EXAM_ERR[sid]) {
        prefetchDone++; renderPrefetchHint(); continue;
      }
      await loadExamTerm(sid);
      if (tok !== prefetchTok) return;         // 取的过程中换了账号，别动计数器
      prefetchDone++;
      renderPrefetchHint();
    }
  } finally {
    if (tok === prefetchTok) { prefetching = false; renderPrefetchHint(); }
  }
}

// ------------------------------------------------------------------ 空闲教室
//
// 数据全部来自学校教务系统的「空闲教室查询」（/eams/classroom/apply/free.action）。
// 我们只是把它的表单换成点两下就能用的样子，**不猜、不补、不缓存结果**：
// 空教室是「现在这一刻」的状态，昨天查到的今天没意义，落盘反而会骗人。
//
// 🔴 两个已知的服务端脾气（都是实测出来的，不是猜的）：
//   1. 不先摸一次 stdDetail，服务端会说 project not selected（500）；
//   2. 不传 pageSize，只回 20 行 —— 而且那 20 行是按容量升序的前 20 个，
//      全是常年空着的小实验室，换个节次换个日期看起来「一模一样」。
//   这两条在 eams.py / native.js 里已经处理掉了，界面只需要如实显示 truncated。

/** 节次块：两块一组，跟作息表对得上。学校接口收的是「第几节」。 */
/** 节次块：两节一组，跟作息表对得上。学校接口收的是「第几节」。
 *
 *  🔴 块数**不能写死**。这里以前硬编码了 6 块（1-2 … 11-12），是照「常见高校
 *     12 节」抄的 —— 江财只有 10 节，于是界面上凭空多出一个「11-12」，
 *     用户会以为学校真有第 11、12 节课（2026-10-20 用户就是照这个问的）。
 *
 *  真值从 `curTT().unitCount` 来：它是教务系统课表 HTML 里 `unitCount = 10`
 *  直接读出来的，学校自己声明的节次数，比任何猜测都可靠（见 native.js
 *  parseTimetable）。没同步过课表时按 10 兜底。
 *
 *  节数是奇数时最后一块会退化成「9-9」（`Math.min` 夹住），学校作息都是偶数，
 *  这里只为不越界，不为好看。 */
function roomBlocks() {
  const n = Math.max(2, (DATA && curTT().unitCount) || 10);
  const out = [];
  for (let p = 1; p <= n; p += 2) out.push([p, Math.min(p + 1, n)]);
  return out;
}

const ROOM = {
  date: '',          // YYYY-MM-DD
  p1: 1, p2: 2,      // 节次区间
  typeId: '', campusId: '', buildingId: '', seats: '', name: '',
  opts: null,        // {types, campuses, buildings}
  optsErr: '',
  optsLoading: false,
  filterOpen: false,
  res: null,         // 最近一次成功的结果
  err: '',           // 最近一次失败的原话
  loading: false,
  again: false,      // 查询期间又改了条件 ⇒ 这次回来再查一遍
  tok: 0,            // 轮次号：条件变了，旧响应直接丢
  autoTried: false,  // 本次打开 App 只自动查一次
  _sig: '',          // 筛选项的结构签名，没变就不重建 DOM
};

/** 默认查「接下来那一大节」。
 *  下午四点打开 App 却默认查上午 1-2 节，等于每次都要多按一下。 */
function defaultRoomBlock() {
  const tt = times();
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  for (let i = 0; i < tt.length; i++) {
    const end = tt[i] && tt[i][1];
    if (!end) continue;
    const hm = end.split(':').map(Number);
    if (hm[0] * 60 + hm[1] > mins) {
      // 第 i 节（0 起）落在哪一大节：0,1 → 1-2；2,3 → 3-4 ……
      // 上限是作息表自己的长度，不是写死的 12（江财只有 10 节）。
      const start = i - (i % 2) + 1;
      return [start, Math.min(start + 1, tt.length)];
    }
  }
  // 晚自习都下课了：给最后一大节（同样按节数算，不写死 9-10）。
  const bs = roomBlocks();
  return bs[bs.length - 1];
}

/** 默认查哪天：今天；今天的课都上完了就查明天。 */
function defaultRoomDate() {
  const tt = times();
  const last = tt.length ? tt[tt.length - 1][1] : '';
  let d = today0();
  if (last) {
    const hm = last.split(':').map(Number);
    const now = new Date();
    if (now.getHours() * 60 + now.getMinutes() >= hm[0] * 60 + hm[1]) d = addDays(d, 1);
  }
  return ymd(d);
}

function roomInit() {
  if (ROOM.date) return;
  const b = defaultRoomBlock();
  ROOM.date = defaultRoomDate();
  ROOM.p1 = b[0];
  ROOM.p2 = b[1];
}

/** 换账号 / 清缓存：把上一次的查询结果和筛选项一起扔掉。
 *  留着别人的查询结果比留着别人的课表更糟 —— 那张表看起来完全是「现在的」。 */
function resetRooms() {
  ROOM.tok++;
  ROOM.res = null;
  ROOM.err = '';
  ROOM.loading = false;
  ROOM.again = false;
  ROOM.opts = null;
  ROOM.optsErr = '';
  ROOM._sig = '';
  ROOM.date = '';
  ROOM.autoTried = false;
  ROOM.typeId = '';
  ROOM.campusId = '';
  ROOM.buildingId = '';
  ROOM.seats = '';
  ROOM.name = '';
  renderRooms();
}

function roomDayLabel(key) {
  const d = parseYmd(key);
  return mdDot(d) + ' 周' + DAY_CN[(d.getDay() + 6) % 7];
}

function renderRoomDays() {
  const box = $('rmDays');
  if (!box) return;
  const t = today0();
  const short = [0, 1, 2].map((off) => ({ key: ymd(addDays(t, off)), label: ['今天', '明天', '后天'][off] }));
  const isShort = short.some((x) => x.key === ROOM.date);
  let html = short.map((x) =>
    '<button class="chip' + (x.key === ROOM.date ? ' on' : '') +
    '" data-day="' + x.key + '">' + x.label + '</button>').join('');
  // 「选日期」那个 chip 选中后要变成真实日期 —— 否则用户看不出自己选了哪天。
  html += '<button class="chip' + (isShort ? '' : ' on') + '" data-day="pick">' +
    (isShort ? '选日期' : esc(roomDayLabel(ROOM.date))) + '</button>';
  box.innerHTML = html;
  box.querySelectorAll('.chip').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.dataset.day === 'pick') { openRoomPicker(); return; }
      if (b.dataset.day === ROOM.date) return;      // 点的就是当前项：别白发一次请求
      ROOM.date = b.dataset.day;
      roomChanged();
    });
  });
}

function renderRoomPeriods() {
  const box = $('rmPeriods');
  if (!box) return;
  const blocks = roomBlocks();
  // 当前选中的块如果不在列表里（节数变少了，或者残留了旧的 11-12），
  // 夹回最后一个合法块 —— 否则整排按钮一个都不高亮，用户看不出自己在查哪节。
  if (!blocks.some((b) => b[0] === ROOM.p1 && b[1] === ROOM.p2)) {
    const last = blocks[blocks.length - 1];
    ROOM.p1 = last[0];
    ROOM.p2 = last[1];
  }
  box.innerHTML = blocks.map((b) =>
    '<button class="chip' + (b[0] === ROOM.p1 && b[1] === ROOM.p2 ? ' on' : '') +
    '" data-p1="' + b[0] + '" data-p2="' + b[1] + '">' + b[0] + '-' + b[1] + '</button>').join('');
  box.querySelectorAll('.chip').forEach((b) => {
    b.addEventListener('click', () => {
      const p1 = Number(b.dataset.p1), p2 = Number(b.dataset.p2);
      if (p1 === ROOM.p1 && p2 === ROOM.p2) return;
      ROOM.p1 = p1;
      ROOM.p2 = p2;
      roomChanged();
    });
  });
}

function roomFilterSummary() {
  const o = ROOM.opts || {};
  const pick = (list, id) => {
    const x = (list || []).find((i) => i.id === id);
    return x ? x.name : '';
  };
  const parts = [];
  const campus = pick(o.campuses, ROOM.campusId);
  const bld = pick(o.buildings, ROOM.buildingId);
  const typ = pick(o.types, ROOM.typeId);
  if (campus) parts.push(campus);
  if (bld) parts.push(bld);
  if (typ) parts.push(typ);
  if (ROOM.seats) parts.push('≥' + ROOM.seats + ' 座');
  if (ROOM.name) parts.push('「' + ROOM.name + '」');
  return parts.length ? parts.join(' · ') : '不限';
}

function renderRoomFilter() {
  const box = $('rmFilterBox');
  if (!box) return;
  box.hidden = !ROOM.filterOpen;
  $('rmFilterIco').style.transform = ROOM.filterOpen ? 'rotate(90deg)' : '';
  $('rmFilterSum').textContent = roomFilterSummary();

  // 结构没变就只同步值。整块重建会打断正在操作的输入框，
  // 也会让「刚选好的教学楼」在重画后跳回第一项。
  const sig = JSON.stringify([ROOM.opts, ROOM.optsErr, ROOM.optsLoading]);
  if (sig === ROOM._sig) {
    syncRoomFilterValues();
    return;
  }
  ROOM._sig = sig;

  if (!ROOM.opts) {
    if (ROOM.optsLoading) {
      box.innerHTML = '<div class="rmfilter-err">正在读取筛选项…</div>';
      return;
    }
    // 🔴 筛选项取不到**不影响查询**，别把整页弄成不可用；
    //    但也别装作「本来就没有筛选项」—— 把原因原话摆出来。
    box.innerHTML = '<div class="rmfilter-err">筛选项没取到：' +
      esc(ROOM.optsErr || '未知原因') + '。直接查也能用，只是不能按楼筛。</div>' +
      '<button class="btn block" id="rmOptsRetry">重试</button>';
    $('rmOptsRetry').addEventListener('click', () => loadRoomOptions(true));
    return;
  }

  // 三个筛选项都是「点一行 → 弹层里挑一个」，不再是原生 <select>
  const row = (id, label) =>
    '<button class="rmpick" id="' + id + '">' +
    '<span class="k">' + label + '</span>' +
    '<span class="v muted" id="' + id + 'V">不限</span>' +
    '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>' +
    '</button>';

  box.innerHTML =
    row('rmCampus', '校区') +
    row('rmBuilding', '教学楼') +
    row('rmType', '教室类型') +
    '<label class="rmfield"><span>至少能坐（人）</span>' +
    '<input id="rmSeats" type="number" inputmode="numeric" ' +
    'placeholder="不限" value="' + esc(ROOM.seats) + '"></label>' +
    // 一次能查出七百多间，靠滚动找某间教室不现实 —— 给个按名字找的口子。
    '<label class="rmfield rm-wide"><span>教室名（可只写一部分，如 01B）</span>' +
    '<input id="rmName" type="text" placeholder="不限" value="' + esc(ROOM.name) + '"></label>';

  const o = ROOM.opts;
  const anyGroup = (list) => [{ items: [{ id: '', name: '不限' }].concat(list || []) }];

  $('rmCampus').addEventListener('click', async () => {
    const v = await openPick('校区', '先选校区，教学楼是全校的', anyGroup(o.campuses), ROOM.campusId);
    if (v === null || v === ROOM.campusId) return;
    ROOM.campusId = v;
    roomChanged();
  });

  $('rmBuilding').addEventListener('click', async () => {
    const v = await openPick('教学楼', '按楼号排；南区和各区字母楼放在「其他」',
      roomBuildingGroups(o.buildings), ROOM.buildingId);
    if (v === null || v === ROOM.buildingId) return;
    ROOM.buildingId = v;
    roomChanged();
  });

  $('rmType').addEventListener('click', async () => {
    const v = await openPick('教室类型', '', anyGroup(o.types), ROOM.typeId);
    if (v === null || v === ROOM.typeId) return;
    ROOM.typeId = v;
    roomChanged();
  });

  $('rmSeats').addEventListener('change', () => {
    // 只留数字：服务端认的是纯数字，输个「50人」过去它会当没填。
    ROOM.seats = String($('rmSeats').value || '').replace(/\D/g, '');
    roomChanged();
  });
  $('rmName').addEventListener('change', () => {
    ROOM.name = String($('rmName').value || '').trim();
    roomChanged();
  });

  syncRoomFilterValues();
}

/** 把当前选中的名字刷到那三行上（没选就写「不限」并变灰）。 */
function syncRoomFilterValues() {
  const o = ROOM.opts || {};
  const name = (list, id) => {
    const x = (list || []).find((i) => i.id === id);
    return x ? x.name : '';
  };
  const put = (id, text) => {
    const el = $(id + 'V');
    if (!el) return;
    el.textContent = text || '不限';
    el.classList.toggle('muted', !text);
  };
  put('rmCampus', name(o.campuses, ROOM.campusId));
  put('rmBuilding', name(o.buildings, ROOM.buildingId));
  put('rmType', name(o.types, ROOM.typeId));
  const s = $('rmSeats');
  if (s && s.value !== ROOM.seats) s.value = ROOM.seats;
  const n = $('rmName');
  if (n && n.value !== ROOM.name) n.value = ROOM.name;
}

/* 教学楼分两组：
 *   「按楼号」—— 名字形如「08楼」「3号楼」，**按数字从小到大**排。
 *               学校返回的顺序是乱的（06/09/08/07/05/02/01…），不排的话
 *               找一个楼得把整列读一遍。
 *   「其他」  —— 南区A座 / 南区实验楼 / 工程实训中心 / A / B / C 这些不是楼号的。
 *               ⚠️ A/B/C 在教务系统里是**独立的楼栋 ID**，删掉它们大学路校区
 *               那些教室就再也筛不出来了，所以收在「其他」里而不是丢掉。
 */
function roomBuildingGroups(list) {
  const num = [];
  const other = [];
  (list || []).forEach((x) => {
    const m = /^0*(\d+)\s*(?:号)?楼$/.exec(String(x.name || '').trim());
    if (m) num.push({ id: x.id, name: x.name, n: parseInt(m[1], 10) });
    else other.push(x);
  });
  num.sort((a, b) => a.n - b.n);
  // 「其他」里也要有个固定次序：字母楼（A/B/C）→ 南区/东区这类带方位的 → 其余。
  // 纯按名字排的话 ICU 的中文排序会把「南区实验楼」排到 A 前面，看着像乱序。
  const rank = (n) => {
    const s = String(n || '');
    if (/^[A-Za-z]+$/.test(s)) return '0' + s;
    if (/^[东南西北]/.test(s)) return '1' + s;
    return '2' + s;
  };
  other.sort((a, b) => rank(a.name).localeCompare(rank(b.name), 'zh-Hans-CN', { numeric: true }));
  return [
    { items: [{ id: '', name: '不限' }] },
    { title: '按楼号', items: num },
    { title: '其他', items: other },
  ];
}

function renderRoomResult() {
  $('rmLoading').hidden = !ROOM.loading;
  $('rmErrCard').hidden = !ROOM.err;
  if (ROOM.err) $('rmErrText').textContent = ROOM.err;

  const r = (!ROOM.err && ROOM.res) || null;
  $('rmResult').hidden = !r;
  // 没查过、没出错、也没在查 ⇒ 显示「选好点查询」的引导
  $('rmFirst').hidden = !!(r || ROOM.err || ROOM.loading);
  if (!r) return;

  // 学校是按容量**升序**返回的：一屏下来全是 6 座的小实验室/储藏室，
  // 而人问「哪儿能自习」要的是大教室。所以按容量从大到小排。
  // 相同容量保持学校原来的顺序（sort 是稳定的）。
  // ⚠️ 两条必须挡住的坑（2026-10-19 用真数据看到的）：
  //   1. 「公用资源」那一类根本不是教室（办公室、国际教学办、
  //      「请联系任课老师」「无卷开放考试」这类占位条目），
  //      容量写 900~9999。按容量排会把它们全顶到第一屏。→ 一律排最后。
  //   2. 9999 是「不限额」的占位值，当容量参与排序没有意义 → 按 0 算。
  const isPublic = (x) => (x.type || '') === '公用资源';
  const capOf = (x) => (x.capacity && x.capacity < 2000 ? x.capacity : 0);
  const rooms = (r.rooms || []).slice().sort((a, b) =>
    (isPublic(a) - isPublic(b)) || (capOf(b) - capOf(a)));
  const notice = r.notice || [];
  const d = parseYmd(r.dateBegin || ROOM.date);
  const w = '周' + DAY_CN[(d.getDay() + 6) % 7];
  const pTxt = r.periodBegin === r.periodEnd
    ? '第 ' + r.periodBegin + ' 节'
    : '第 ' + r.periodBegin + '-' + r.periodEnd + ' 节';
  const head = mdDot(d) + ' ' + w + ' · ' + pTxt;

  $('rmSum').innerHTML = rooms.length
    ? esc(head) + ' · 空闲 <b>' + rooms.length + '</b> 间'
    : esc(head) + ' · <b>没有</b>空闲教室';

  // 「停课」这种行：学校塞在结果表里的状态，不是教室。
  // 单独说一句，别让它变成一间叫「停课」的教室，也别悄悄吞掉。
  // 「这一节可能不排课」只在真的一间都没有时才说 —— 明明有 199 间还这么讲就是瞎猜。
  const nb = $('rmNotice');
  nb.hidden = !notice.length;
  if (notice.length) {
    nb.textContent = '学校在结果里标了「' + notice.join('、') +
      '」，那不是教室，已经跳过。' + (rooms.length ? '' : '这一节可能本来就不排课。');
  }

  $('rmList').innerHTML = rooms.map((x) => {
    const meta = [x.building, x.type, x.campus].filter(Boolean).join(' · ');
    // 三种容量要分开说：有数、学校没给（0）、学校写的是「不限」（9999）。
    // 把 9999 原样画出来，屏幕上就是一排「9999 座」，看着像算错了。
    const cap = x.capacity >= 2000
      ? '<span>容量不限</span>'
      : (x.capacity ? '<b>' + x.capacity + '</b><span>座</span>' : '<span>容量未知</span>');
    return '<div class="rmitem"><div class="rm-main">' +
      '<div class="rm-name">' + esc(x.name) + '</div>' +
      (meta ? '<div class="rm-meta">' + esc(meta) + '</div>' : '') +
      '</div><div class="rm-cap">' + cap + '</div></div>';
  }).join('');

  // 截断要说清楚：不然「全校就这 200 间」会被当成事实。
  const tr = $('rmTrunc');
  tr.hidden = !r.truncated;
  if (r.truncated) {
    tr.textContent = '还有教室没列出来，加个筛选能缩小范围。';
  }
}

function renderRooms() {
  const bound = !!(DATA && DATA.profile && DATA.profile.studentId);
  $('rmEmpty').hidden = bound;
  $('rmMain').hidden = !bound;
  if (!bound) return;
  roomInit();
  renderRoomDays();
  renderRoomPeriods();
  renderRoomFilter();
  renderRoomResult();
}

/** 条件变了：先重画选中态，停手 320ms 再真去查。
 *  连着点「今天→明天→后天」时，中间的日期不该各打一次学校服务器。 */
let roomTimer = 0;
function roomChanged() {
  renderRooms();
  clearTimeout(roomTimer);
  roomTimer = setTimeout(() => { if (DATA) queryRooms(); }, 320);
}

function openRoomPicker() {
  const inp = $('rmDate');
  inp.value = ROOM.date;
  // 老 WebView 没有 showPicker()，退回 click()；两个都不行的话
  // 至少把日期框留在那儿（用户还能手动改）。
  try {
    if (typeof inp.showPicker === 'function') { inp.showPicker(); return; }
  } catch (e) { /* 落到下面 */ }
  try { inp.click(); } catch (e) { /* 什么都不做 */ }
}

async function loadRoomOptions(force) {
  if (!DATA || ROOM.optsLoading) return;
  if (ROOM.opts && !force) return;
  ROOM.optsLoading = true;
  ROOM.optsErr = '';
  renderRooms();
  try {
    const r = await api('/api/room-options');
    if (r && r.ok) {
      const o = { types: r.types || [], campuses: r.campuses || [], buildings: r.buildings || [] };
      // 三个下拉全空 = 学校没给，等于没有筛选项；说成「不限」是在骗人。
      if (!o.types.length && !o.campuses.length && !o.buildings.length) {
        ROOM.opts = null;
        ROOM.optsErr = '学校没返回筛选项';
      } else {
        ROOM.opts = o;
      }
    } else {
      ROOM.opts = null;
      ROOM.optsErr = (r && r.error) || '没取到筛选项';
    }
  } catch (e) {
    ROOM.opts = null;
    ROOM.optsErr = e.message || envText('连不上电脑上的服务', '连不上教务系统，检查网络后重试');
  } finally {
    ROOM.optsLoading = false;
    renderRooms();
  }
}

async function queryRooms() {
  if (!DATA) { toast('先绑定账号'); return; }
  // 单飞：查询期间又改了条件，只记一个「等会儿再查」，绝不并发打学校服务器。
  if (ROOM.loading) { ROOM.again = true; return; }
  const tok = ++ROOM.tok;
  ROOM.loading = true;
  ROOM.err = '';
  renderRooms();
  try {
    const res = await api('/api/free-rooms', {
      date: ROOM.date,
      periodBegin: ROOM.p1,
      periodEnd: ROOM.p2,
      campusId: ROOM.campusId,
      buildingId: ROOM.buildingId,
      typeId: ROOM.typeId,
      seats: ROOM.seats,
      name: ROOM.name,
    });
    if (tok !== ROOM.tok) return;            // 条件已经换了，这份结果作废
    if (!res || !res.ok) {
      ROOM.res = null;
      ROOM.err = (res && res.error) || '查询失败';
      return;
    }
    ROOM.res = res;
    ROOM.err = '';
  } catch (e) {
    if (tok !== ROOM.tok) return;
    ROOM.res = null;
    ROOM.err = e.message || envText('连不上电脑上的服务', '连不上教务系统，请检查网络后重试');
  } finally {
    if (tok === ROOM.tok) {
      ROOM.loading = false;
      renderRooms();
      if (ROOM.again) { ROOM.again = false; queryRooms(); }
    }
  }
}

// ------------------------------------------------------------------ 我的

function renderMe() {
  // 版本号在 HTML 里只留一个占位（「—」），真值从 APP_VERSION 来。
  // 写死在 HTML 里的话，改版本号就会漏掉这一处。
  // 测试版单独标出来：装的是手上这版、还是商店/群里那个正式版，
  // 出了问题时这句是第一件要确认的事。
  // 序号也带上（0.49.2 测试版 v2）：同一个版号下打好几版，没有序号就分不清。
  $('meVersion').textContent = 'v' + APP_VERSION +
    (APP_CHANNEL === 'beta'
      ? ' · 测试版' + (APP_BETA_SEQ > 0 ? ' v' + APP_BETA_SEQ : '')
      : '');
  // 🔴 数据台只给测试版：正式版里这个按钮不能出现（连"灰着"都不要）。
  //    2026-11-13 起这件事由 stats.js 的 statsWire 自己做（那颗按钮也只在那份
  //    HTML 里）—— 正式版的包里两样都没有，这里不再碰它。
  // 标题行那颗「后台自动」：文案跟着开关走（开着写「自动开着」）——
  // 不写清楚的话，用户只能点进弹层才知道自己到底开没开。
  autoRepaint();
  // 「权限」那颗半按钮：只在读得到状态的壳里出现（网页版没有系统权限这回事）。
  renderPermEntry();
  // 插件市场那行右边的字（还没装插件 / 已装 N 个 / N 个可更新）。
  pluginPaintEntry();
  const bound = !!(DATA && DATA.profile && DATA.profile.studentId);
  $('meBound').hidden = !bound;
  $('meUnbound').hidden = bound;
  // 2026-11-15：头像块挪出了 `#meBound`（和「账号管理」并成一张卡），
  // 所以它现在得自己管显隐。少这一句，没绑教务的人会看到一个空头像
  // 「?」和两行「—」，而账号管理那行被压在下面 —— 比原来的两张卡更糟。
  if ($('rowProfile')) $('rowProfile').hidden = !bound;
  // 有数据但本机没存住凭据 ⇒ 提示重新输入密码。
  // 只认 BOUND === false（问过、且确实没有）；null（还没问到 / 服务没开）不提示，
  // 否则开 App 的瞬间会闪一下这条警告。
  // reauthX：用户点了卡片上那个叉。本次会话不再弹，下次真失败会重置回 false。
  $('reauthCard').hidden = reauthX || !(bound && BOUND === false);
  if (bound && BOUND === false) {
    // 🔴 「从来没存上」和「存着但解不开」是两件事，得说两套话。
    //    混成一句「密码没保存」，在第二种情况下就是在说假话 ——
    //    密文明明在文件里，只是密钥被系统重置了。
    const broken = CRED_STATE === 'broken';
    // 🔴 2026-11-23 用户：「这个改为需要重新扫码，并说明每次刷新都要重新扫码」。
    //    APK 里登录只剩扫码这一条路（见 scanOnlyLogin），再说「重新输入密码」就是
    //    指路指到一扇已经封死的门上。网页版仍走密码，所以文案分环境。
    $('reauthHead').textContent = NATIVE ? '需要重新扫码' : (broken ? '密码还在，但解不开了' : '需要重新输入密码');
    $('reauthSub').textContent = NATIVE
      ? '课表成绩还在本机。教务那边的登录每次都过（学校的登录状态很短），刷新一次就要扫一次。'
      : (broken ? '密码已失效（换手机或清数据），重输一次' : '课表成绩还在，密码未存，每次需重输');
    $('reauthTip').textContent = CRED_ERR ? ('上次没存住的原因：' + CRED_ERR) : '';
  }

  // 账号管理那一行的摘要：账号页里连上了几个。
  // 这里给一个数，而不是「查看」—— 一行里右边那个位置要么说事、要么空着。
  //
  // 🔴 这一段**必须在 `if (!bound) return` 之前**。
  //    账号管理里除了三个学校系统还有慧生活（接水/积分），
  //    没绑教务的人照样能进去、照样可能连了学习通和门户。
  //    原来写在 return 之后 ⇒ 没绑教务的人这一行永远是 HTML 里那个「—」，
  //    而页面看上去一切正常（没人报错，只是那句话一直不出现）。
  //
  // 🔴 口径**只能**是 `accRows()`（2026-11-16）。上一版这儿自己写死
  //    `['jw','cx','portal']`，加财务处之后还写「已连 3 个」，用户当场问
  //    「为什么还是已连三个」。数字和账号页必须是同一份数据，否则加一行
  //    账号就必然漏一次，且不报错、没人发现。
  paintAccCount();
  // 🔴 财务处的状态是**本机存的**（读一下就有，不打学校服务器），
  //    但它默认要等开机预热 1.2 秒才读。人一点进「我的」，这行就已经画完了，
  //    数字里少一个财务处 —— 判据就是这么红的（'已连 2 个'，该是 3 个）。
  //    没读过就顺手读一次，读完把数字补上。
  if (!CW.at) cwStateRefresh(false).then(paintAccCount);

  if (!bound) return;

  const p = DATA.profile;
  $('meAvatar').textContent = (p.name || '?').slice(0, 1);
  $('meName').textContent = p.name || '—';
  $('meMeta').textContent = (p.className || '') + (p.major ? ' · ' + p.major : '');

  // 个人信息收成了一行（见 index.html 里那段注释）。
  // 右边小字只写学号 —— 名字和班级上面那张头像卡已经有了，
  // 再写一遍只会被挤成省略号。
  $('meProfileHint').textContent = p.studentId || '—';
  // 弹层正开着就顺手刷一遍，别让数据变了弹层还显示旧的
  paintProfileSheet();
  $('meSyncTime').textContent = DATA.syncedAt ? timeAgo(DATA.syncedAt) : '还没同步';
  // 「学期设置」这一行右边写「大二上 · 9.07 开学 · 24 周」。
  // 以前只写开学日期和周数，学期名（2026-2027 学年第 1 学期）只在弹层里 ——
  // 但那串编号学生自己根本不用，他认的是「大二上」。
  //
  // 🔴 这一行点进去改的是**当前学期**，所以四个值都必须取当前学期的：
  //    startDate()/totalWeeks()/gradeLabel() 在看历史学期时会返回那一学期的，
  //    而这里显示错的值 = 用户以为自己改的是历史学期。
  const curSemName = CFG.semester || (DATA && DATA.semester) || '';
  const ca = academicTerm(curSemName);
  const gl = gradeName(ca.y, ca.s);
  const curStart = parseYmd(CFG.startDate || SEM_DEFAULT.startDate);
  // 🔴 0.52.1：这里原来写「大二上 · 9.07 开学 · 24 周」，下面又追加
  //    「· 第 10/24 周」—— 两处都说「24 周」，整串 229px、可用只有 209px
  //    （320 宽的机器上只有 169px），被省略号截成「… · 第 10/...」。
  //    总周数只留一处：它在这里的用途是「判断结课没结课」，那个结论由下面
  //    那句「已结课」直接说出来，不需要再摆一个数让人自己算。
  $('meSemester').textContent = (gl ? gl + ' · ' : '') +
    mdDot(curStart) + ' 开学';

  const tt = times();
  const first = tt.find((x) => x[0]);
  $('meTimes').textContent = CFG.times
    ? '已自定义' + (first ? '（第1节 ' + first[0] + '）' : '')
    : '默认作息，可修改';

  // 🔴 0.46.0：「课程调整」这一行**常显** —— 它是「自己加课」唯一的常驻入口。
  //    以前只有藏过课才出现，现在跟着隐藏条数一起藏着的话，
  //    想加课的人根本没有地方可点。
  //    副标题只报「有变化」的那一半；什么都没改过就说「加课 / 调整」。
  //    2026-11-28：整门隐藏的入口和恢复列表都已下线，这里不再报「藏了 N 门」，
  //    免得副标题写着有、点进去却找不到地方恢复。单节隐藏仍有「待安排」承接。
  const hidSlots = CFG.hideSlots || [];
  const mineN = myCourses().length;
  const parts = [];
  if (mineN) parts.push('加了 ' + mineN + ' 节');
  if (hidSlots.length) parts.push('藏了 ' + hidSlots.length + ' 节');
  $('meHidden').textContent = parts.length ? parts.join(' · ') : '加课 / 调整';

  // 把「按这个开学日期算，现在是第几周」直接写出来。
  // 周次是靠开学日期推的，学校实际开学日期差一周，整张课表就整体错一周 ——
  // 与其让用户自己去猜，不如把推算结果摆在眼前让他核对。
  const wk = currentWeek();
  const total = totalWeeks();
  // 2026-11-01：这段原来写进「我的」页单独一条提示（#startHint），占 50px。
  // 它说的就是「学期设置」那一行的事，于是并进那行的副标题 ——
  // 真机 360×712 上「我的」页正好差这 50px 才装得下。
  const seam = $('meSemester');
  if (wk < 1) {
    seam.textContent += ' · 还没开学';
  } else if (wk > total) {
    seam.textContent += ' · 已结课';
  } else {
    seam.textContent += ' · 第 ' + wk + ' 周';
  }
  // 「该办的事」卡片 0.48.1 下线，这里原来有一句 renderTodo()。
}

/* ---------------- 个人信息弹层 ----------------
 *
 * 「我的」页原来把 11 个学籍字段一行行铺开，滑好几屏才到底，
 * 而每天真正要看的就是最上面那张头像卡。
 * 用户 2026-10-22 的原话：「我的 界面不要拉这么长，你在前面展示的一大堆
 * 个人信息其实只需要一个 个人信息 栏就够了，点进个人信息栏查看自己的详细信息」。
 *
 * 为什么是「按需生成 HTML」而不是把那块 DOM 搬进弹层再搬回来：
 *   sheetMask 有十几处关闭入口（点遮罩、返回键、各个按钮），
 *   搬 DOM 就得在每一处都记得搬回去，漏一个那张卡就永远消失了。
 *   生成一份 HTML 没有这个隐患 —— 关掉就是关掉。
 *
 * ⚠️ 字段是「有才显示」：很多专业压根没有「方向」这一项，
 *    摆一行「—」等于专门跟用户说「这项是空的」。
 * ⚠️ 学籍状态那一项最要紧：写着「大类分流」就等于说专业还没最终定，
 *    这一栏不能省，免得把「未分流」误读成「信息没同步到」。
 */
const PROFILE_FIELDS = [
  ['学号', (p) => p.studentId],
  ['学院', (p) => p.dept],
  ['专业', (p) => p.major],
  ['方向', (p) => p.direction],
  ['班级', (p) => p.className],
  ['校区', (p) => p.campus],
  ['性别', (p) => p.gender],
  ['年级', (p) => (p.grade ? p.grade + ' 级' : '')],
  ['学历', (p) => [p.level, p.duration ? p.duration + ' 年制' : ''].filter(Boolean).join(' · ')],
  ['学籍状态', (p) => p.status],
  ['在校时间', (p) => {
    const a = ymDot(p.enrolledAt); const b = ymDot(p.graduateAt);
    return (a && b) ? (a + ' – ' + b) : '';
  }],
];

function profileRowsHtml(p) {
  return PROFILE_FIELDS.map((f) => {
    let v = '';
    try { v = String(f[1](p) == null ? '' : f[1](p)).trim(); } catch (e) { v = ''; }
    if (!v) return '';
    return '<div class="row"><span class="k">' + esc(f[0]) + '</span>' +
           '<span class="v">' + esc(v) + '</span></div>';
  }).join('');
}

function openProfileSheet() {
  const p = (DATA && DATA.profile) || {};
  const rows = profileRowsHtml(p);
  $('sheetBody').innerHTML =
    // data-sheet 是给 paintProfileSheet 认人的：数据一变就重画，
    // 但不能把别人开着的弹层冲掉。
    '<div data-sheet="profile">' +
    '<div class="sh-title">个人信息</div>' +
    '<div class="sh-sub">' + esc(p.name || '—') +
      (p.className ? ' · ' + esc(p.className) : '') + '</div>' +
    '<div class="card">' +
      (rows || '<p class="tip">还没同步到学籍信息，去「同步教务处数据」试一次。</p>') +
    '</div>' +
    '<p class="note">来自学校教务系统的学籍页，只做读取。</p>' +
    // 2026-11-13：这次学籍没读到时，上面那些行是**上次同步的那份**。
    // 不说的话，用户会以为这就是现在的状态（也可能以为我们又把他数据弄丢了）。
    ((DATA && DATA.profileError)
      ? '<p class="stalebar">个人信息这次没读到（' + esc(DATA.profileError) +
        '）。上面是上次同步的那份' +
        (DATA.keptFrom ? '（' + esc(timeAgo(DATA.keptFrom)) + '）' : '') + '。' +
        (DATA.profileError.indexOf('没读到') >= 0 ? '请稍后重试同步。' : '') +
        '</p>'
      : '') +
    '</div>';
  $('sheetMask').hidden = false;
}

/** 弹层开着的时候由 renderMe 调一次，保证看到的是最新数据。 */
function paintProfileSheet() {
  const m = $('sheetMask');
  if (!m || m.hidden) return;
  // 只认「当前弹层就是个人信息」——别把课程详情之类的内容冲掉
  if (!$('sheetBody').querySelector('[data-sheet="profile"]')) return;
  openProfileSheet();
}

// ------------------------------------------------------------------ 该办的事
//
// 选课 / 评教 / 免听 / 免修：一年就开那么几次，错过要等半年，
// 而且评教不做完查不了成绩。所以专门查一遍，摆在「我的」靠上的位置。
//
// 🔴 只查状态、给入口，**绝不代替提交** —— 跟「充值和办套餐不代办」
//    是同一条规矩：写操作出错了不是重试能救的。
//
// 为什么不放进 /api/sync：这四页要打四次教务系统，学校有「别点太快」
// 的守卫，串起来十几秒。为了一个一学期才变几次的状态，让每次同步都
// 白等十几秒不值当。所以同步后**在后台**查一次，用户也可以手动刷新。

const TODO_TTL = 12 * 3600;      // 12 小时内不自动重查
// 手点「重新检查」的最小间隔。跟 TODO_TTL 是两回事：
// 缓存挡的是「正常进页面」，这个挡的是「反复戳」—— 后者会被学校 WAF 判成异常。
const CX_COOL_SEC = 90;
// ---- 自动查（0.39.0）--------------------------------------------------
//
// 用户 2026-11-01：「学习通的内容只能让用户主动发起扫描，很麻烦，
// 还很容易错过作业和考试，还有随堂练习」。
//
// 以前真的没有自动查的入口 —— 只有「登录成功后扫一次」和用户手点。
// 现在接上：进「学习」页 / 从后台切回来，只要上次扫完超过 CX_AUTO_SEC 就自己扫。
//
// 每次进「学习」页 / 从后台切回来都会过一遍这个闸：距上次扫完超过阈值就自己扫。
//
// 🔴 阈值 20 分钟（2026-11-30 用户定：固定 20 分钟，不做可调滑杆）：
//    一次全量扫描要 60~90 秒、几十个请求，扫得太勤超星会直接 403（限流）。
//    2026-11-23 试过 10 分钟，当场撞到 403 被要求改回 30 —— 所以下限就停在 20，
//    这是「更及时」和「不被限流」之间能接受的最紧一档。
//    20 分钟意味着「一节课里切进切出七八次，最多只扫一次」。
// ⚠️ 别调到 10 分钟以下：那点间隔挡不住连续戳，403 会直接让整页查不出东西。
const CX_AUTO_SEC = 20 * 60;
// 自动查失败之后隔多久再试。
// 没有它的话，一次网络抖动会让用户**每次**进页面都撞一次失败 ——
// 而自动查是静默的，他只会觉得「怎么一进这一页就转圈」。
// 同样 30 分钟：失败本身就是「这会儿不通」，几分钟内重试十有八九还是不通；
// 真急着要新的，右上角「重新查」随时能点（手点只受 CX_COOL_SEC 90 秒限制）。
const CX_AUTO_RETRY = 30 * 60;
// ---- 轮询的两种「卡住」（2026-10-24）----------------------------------
//
// 🔴 为什么要有这两个数：原来 cxPoll 的 catch 里只有一句 cxStopPoll() ——
//    一次请求失败（切 WiFi / 息屏 / 后端正好在忙）就把定时器**永久**掐掉，
//    而 CX.scan 还停在 {state:'scanning'}。之后没有任何代码会把它改回来，
//    因为改它的只有 cxPoll，而 cxPoll 已经不跑了。
//    界面上：有旧数据 ⇒ 一条永远不动的进度条；没旧数据 ⇒ 整页「正在检查…」，
//    连一个按钮都没有，唯一出路是杀掉 App 重开。
//
//    所以失败要能容忍（抖动不是故障），卡住要能判（没失败、但也没进展）。
const CX_POLL_FAIL_MAX = 3;        // 连续 3 次拿不到 /api/cx/todo 才算失联
// 单门课最坏多久：课程页 25 + 作业 25 + 考试 20 + 活动 25，加三个 1 秒间隔
// ≈ 98 秒（四个请求全超时）。刚启动时还有一段 i=0/n=0 的登录窗口（≤35 秒）。
// 取 180 秒 = 最坏情况的 1.8 倍：真的卡住三分钟内一定判得出来，
// 又不至于把「这门课特别慢」误判成卡住。
const CX_STUCK_MS = 180 * 1000;
let TODO = null;                 // { at, items, error }
let todoLoading = false;

/**
 * 拉 `/api/todo` —— 2026-11-07 起它**只为了提醒**，不再画界面。
 *
 * 用户的「该办的事」卡片在 0.48.1 下线了（原话：大部分都没什么用），
 * 但这次请求不能跟着删：它顺手把作业截止时间精简存一份（dueCacheSave），
 * 作业提醒完全靠这份数据。删掉的表现是「卡片没了，提醒也跟着不响了」——
 * 而且不报错，等用户发现的时候已经错过一整周的作业。
 */
async function loadTodo(force) {
  if (todoLoading) return;
  if (!force && TODO && TODO.at && (Date.now() / 1000 - TODO.at) < TODO_TTL) return;
  todoLoading = true;
  try {
    const res = await api('/api/todo');
    if (!res.ok) {
      // 「没查到」和「查了但没开」必须分开。前者可能是网络或登录态，
      // 后者才是「没事」—— 混在一起会让人以为真没事。
      TODO = { at: 0, items: [], error: res.error || '没查到' };
    } else {
      TODO = {
        at: res.at || Math.floor(Date.now() / 1000),
        items: res.items || [],
        error: '',
      };
      // 🔴 这里**不写**截止缓存。这个接口给的是教务的「选课 / 评教 / 免听 /
      //    免修」四项开放状态（`{key,name,state,text,detail}`），一条 endAt
      //    都没有。0.47.8 起误把它当作业源喂给 dueCacheSave，过滤后恒为空，
      //    而且每次都把这个空表**写回去**——学习通刚存好的作业被它抹掉。
      //    作业来自 `/api/cx/todo` / `/api/mooc/todo`，在那两处存。
      remindPush();
    }
  } catch (e) {
    TODO = { at: 0, items: [], error: e.message || String(e) };
  } finally {
    todoLoading = false;
  }
}

// renderTodo() 与「重新检查」按钮一起随卡片下线了（0.48.1）。
// 卡片、列表、页脚、状态标签的 DOM 都已经不在 index.html 里，
// 这里再去找 #todoCard 会拿到 null —— 别想着「先留着不调用」，留着就是下次误用的坑。

// 成绩页的搜索框和排序按钮只绑一次。
// 🔴 不能写在 renderGrades 里面 —— 那个函数每点一次学期 chip 就重跑一遍，
//    绑在里面会越积越多（点 5 次就有 5 个监听器）。输入框本身不会被重建，
//    所以绑一次就够，重画列表也不会丢焦点。
$('grFind').addEventListener('input', () => {
  gradeFind = $('grFind').value;
  gradeShowN = 5;        // 换了搜索词，首屏重新从 5 门开始
  renderGrades();
});
$('grSort').addEventListener('click', () => {
  gradeSort = (gradeSort + 1) % GRADE_SORTS.length;
  gradeShowN = 5;        // 换了排序，首屏重新从 5 门开始
  renderGrades();
});

function timeAgo(ts) {  const d = Math.floor(Date.now() / 1000) - ts;
  if (d < 60) return '刚刚同步';
  if (d < 3600) return Math.floor(d / 60) + ' 分钟前同步';
  if (d < 86400) return Math.floor(d / 3600) + ' 小时前同步';
  return Math.floor(d / 86400) + ' 天前同步';
}

/* ---------------- 学期设置 ----------------
 *
 * 🔴 1.5.4：点「学期开始日」打开日历、选完点「完成」后，原来只把新日期写进
 *    一个**马上要被重绘销毁**的 button DOM，什么都没暂存；openSemesterSheet()
 *    一重绘又从 CFG.startDate 读回旧值 —— 用户看到的就是「选了跟没选一样」。
 *    现在用 SEM_DRAFT 存未提交的三项值，日历来回都带着走，点保存才落盘。
 *
 * 为什么单独做一个面板，而不是在「我的」里塞一个日期框：
 * 周次是靠**开学第一周的周一**推出来的，这个日期错一天，整张课表就整体错一周。
 * 所以它得让人能核对、能改、还能看见改完的结果 —— 一个孤零零的日期框做不到。
 *
 * 顺带把「总周数」也放开：教务系统给的是 `marshalTable` 的 endWeek（实测 24），
 * 但换学期、或者接口哪次没取到这个值，用户得有地方自己填，
 * 否则周次条只有一半，后半学期翻不过去。
 */
/** 🔴 2026-11-24 U68：学期开始日 → 点开自定义日历面板（照参考图）。
 *  原生 <input type=date> 在 WebView 里各家长得都不一样，而且只有一条日期行；
 *  参考图是「学期开始日」标题 + 月份左右翻 + 星期一到日grid + 底部一句提示，
 *  所以在同一张 sheet 里重画一个日历：点日期即对齐到那周的周一并回填。
 */
/** 从落盘设置生成一份草稿；没设过的字段一律回 1.5.4 那套默认校历。 */
function semDraftInit() {
  const n = Math.floor(Number(CFG.weeks));
  return {
    year: String(CFG.enrollYear || SEM_DEFAULT.enrollYear),
    start: CFG.startDate || SEM_DEFAULT.startDate,
    weeks: String((n >= 1 && n <= 60) ? n : SEM_DEFAULT.weeks),
  };
}
/** 离开面板前，把三个控件上的当前值收进草稿（用户可能先改了年份/周数）。 */
function semDraftFromDom() {
  const d = semDraftInit();
  const nm = $('setName'), st = $('meStartDate'), wk = $('setWeeks');
  if (nm) d.year = String(nm.value || '').trim();
  if (st) d.start = String(st.value || st.textContent || '').trim();
  if (wk) d.weeks = String(wk.value || '').trim();
  return d;
}

function openStartDateCalendar() {
  const input = $('meStartDate');
  if (!input) return;
  // 🔴 1.5.4：paint() 会把 sheetBody 整个换成日历，三个控件 DOM 立刻销毁。
  //    进日历前先存草稿，回来时 openSemesterSheet() 才有东西可回显。
  SEM_DRAFT = semDraftFromDom();
  const init = parseYmd(SEM_DRAFT.start || SEM_DEFAULT.startDate);
  // 选中的一定是周一（口径和开学第一周一致）
  const sel = addDays(init, -((init.getDay() + 6) % 7));
  let view = new Date(sel.getFullYear(), sel.getMonth(), 1);
  const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

  const paint = () => {
    const y = view.getFullYear(), m = view.getMonth();
    const first = new Date(y, m, 1);
    const lead = (first.getDay() + 6) % 7;         // 周一在前
    const days = new Date(y, m + 1, 0).getDate();
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span class="cal-cell pad"></span>';
    for (let d = 1; d <= days; d++) {
      const date = new Date(y, m, d);
      const monday = addDays(date, -((date.getDay() + 6) % 7));
      const on = ymd(monday) === ymd(sel);
      cells += '<button type="button" class="cal-cell' + (on ? ' on' : '') +
        '" data-day="' + ymd(date) + '">' + d + '</button>';
    }
    $('sheetBody').innerHTML =
      '<div class="sh-title">学期开始日</div>' +
      '<div class="cal-bar">' +
        '<button type="button" class="cal-nav" id="calPrev" aria-label="上个月">' +
          '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>' +
        '<b>' + y + ' 年 ' + (m + 1) + ' 月</b>' +
        '<button type="button" class="cal-nav" id="calNext" aria-label="下个月">' +
          '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>' +
      '</div>' +
      '<div class="cal-week">' + WEEK.map((w) => '<span>' + w + '</span>').join('') + '</div>' +
      '<div class="cal-grid">' + cells + '</div>' +
      '<p class="cal-tip">选第 1 周的周一，点其他日期会自动对齐到那周的周一</p>' +
      '<div class="sheetbtns"><button class="btn primary" id="calDone">完成</button></div>';

    $('calPrev').addEventListener('click', () => {
      view = new Date(y, m - 1, 1); paint();
    });
    $('calNext').addEventListener('click', () => {
      view = new Date(y, m + 1, 1); paint();
    });
    $('sheetBody').querySelectorAll('[data-day]').forEach((b) => {
      b.addEventListener('click', () => {
        const picked = parseYmd(b.dataset.day);
        const monday = addDays(picked, -((picked.getDay() + 6) % 7));
        sel.setTime(monday.getTime());
        view = new Date(sel.getFullYear(), sel.getMonth(), 1);
        paint();
      });
    });
    $('calDone').addEventListener('click', () => {
      // 🔴 1.5.4：以前把新日期写进 input.value 后立刻 openSemesterSheet()
      //    重绘，那个 input 已经被销毁，值随之蒸发；重绘又从 CFG.startDate
      //    读回旧日期 —— 用户看到的就是「选了跟没选一样、学期调不了」。
      //    现在只写草稿，重绘时由 openSemesterSheet() 回显。
      SEM_DRAFT = SEM_DRAFT || semDraftInit();
      SEM_DRAFT.start = ymd(sel);
      openSemesterSheet();
    });
  };
  paint();
}

function openSemesterSheet() {
  // 🔴 这里改的永远是**当前学期**的校历，所以取默认值必须直接用 DATA / CFG，
  //    不能用 semesterName() / startDate() —— 那两个在看历史学期时会返回
  //    历史学期的名字和推算日期，一旦保存就把当前学期的设置污染了。
  //    症状很隐蔽：看完「大一上」的课表回到现在，周次整体差好几周。
  // 学期名可能是对象（江财那条链给的是 {id,name,xn,xq}），统一过 semText
  const curSem = semText(CFG.semester) || semText(DATA && DATA.semester);
  // 🔴 1.5.4：有草稿就用草稿（日历刚选完日期 / 用户正在编辑），没有才从
  //    落盘设置生成。别再从 CFG 直接读 —— 那是「选了跟没选一样」的根因。
  const d = SEM_DRAFT || semDraftInit();
  const cur = {
    label: curSem,
    year: d.year,
    start: d.start,
    weeks: d.weeks,
  };

  // 面板顶部先说人话：「现在是 大二上（按入学年份 2025 算出来的）」。
  // 🔴 用草稿里的年份算：编辑时头部要跟着输入框实时变，不能读落盘的旧值。
  const ct = academicTerm(curSem);
  const gl = gradeName(ct.y, ct.s, Number(cur.year) || 0);
  const head = gl
    ? '现在是 <b>' + esc(gl) + '</b>（按入学年份 ' + esc(String(cur.year || '—')) + ' 和「' +
      esc(curSem || '学期名未知') + '」算出来的）'
    : '「第几周」按开学第一周的周一算。';

  $('sheetBody').innerHTML =
    '<div class="sh-title">学期设置</div>' +
    '<div class="sh-sub">' + head + '</div>' +
    '<div class="setrows">' +
      // 🔴 2026-11-24：首行从「学期（教务系统原文）」换成「入学年份」——
      //   用户给的参考图里这一行就是手填的年级；学期原文是教务给的、算开学日期用，
      //   不再让人手改（改错整张课表周次全乱）。值写进 CFG.enrollYear，
      //   enrolledYear() 会优先读它重算「大几」。
      '<label class="setrow"><span class="sk">入学年份</span>' +
        '<input class="setinput" id="setName" type="number" min="1900" max="2100" ' +
        'inputmode="numeric" value="' + esc(String(cur.year || '')) + '" ' +
        'placeholder="例如 2025"></label>' +
      // 🔴 2026-11-24 U68：参考图里是「学期开始日」+ 点开的日历面板，
      // 不是原生 type=date 输入框。这里改成只读文本框 + 点击打开自定义日历；
      // 保留 id=meStartDate 及 .value，下面 preview / save 一行都不用改。
      '<label class="setrow"><span class="sk">学期开始日</span>' +
        '<button type="button" class="setinput setdate" id="meStartDate" ' +
        'value="' + cur.start + '">' + esc(cur.start) + '</button></label>' +
      '<label class="setrow"><span class="sk">学期总周数</span>' +
        '<input class="setinput" id="setWeeks" type="number" min="1" max="60" ' +
        'inputmode="numeric" value="' + cur.weeks + '"></label>' +
    '</div>' +
    '<div class="setpreview" id="setPreview"></div>' +
    '<div class="sheetbtns">' +
      '<button class="btn" id="setReset">恢复默认</button>' +
      '<button class="btn primary" id="setSave">保存</button>' +
    '</div>';
  $('sheetMask').hidden = false;

  /** 边填边算，让人当场看到「按这个日期今天是第几周」。 */
  const preview = () => {
    const box = $('setPreview');
    if (!box) return;
    const s = $('meStartDate').value;
    const n = Math.floor(Number($('setWeeks').value));
    if (!s) { box.textContent = '先选一个开学日期。'; return; }
    const d = parseYmd(s);
    if (isNaN(d.getTime())) { box.textContent = '日期填得不对。'; return; }
    const diff = Math.round((today0() - d) / 86400000);
    const w = Math.floor(diff / 7) + 1;
    const total = (n >= 1 && n <= 60) ? n : 0;
    let msg;
    if (w < 1) {
      msg = '按这个日期，今天还没开学（还有 ' + (-diff) + ' 天）。';
    } else if (total && w > total) {
      msg = '按这个日期，今天是第 ' + w + ' 周，已经超过你填的 ' + total + ' 周，检查日期或周数。';
    } else if (total) {
      msg = '按这个日期，今天是第 ' + w + ' 周（共 ' + total + ' 周，还剩 ' + (total - w) + ' 周）。';
    } else {
      msg = '按这个日期，今天是第 ' + w + ' 周（总周数填 1~60 之间）。';
    }
    box.textContent = msg;
    // 日期没落在周一，就提醒一句：不算错，但八成是选歪了
    if (d.getDay() !== 1) box.textContent += ' ⚠️ 这天不是周一。';
  };
  // 🔴 1.5.4：每改一项就把它写回草稿，否则点开日历再回来，刚改的年份/周数
  //    又会被重绘冲掉。preview() 仍只读 DOM，两边不冲突。
  const syncDraft = () => { SEM_DRAFT = semDraftFromDom(); preview(); };
  ['setName', 'meStartDate', 'setWeeks'].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener('input', syncDraft);
    if (el) el.addEventListener('change', syncDraft);
  });
  // U68：日期行点开自定义日历面板（不再用浏览器原生 date 控件）
  if ($('meStartDate')) $('meStartDate').addEventListener('click', () => {
    SEM_DRAFT = semDraftFromDom();
    openStartDateCalendar();
  });
  preview();

  $('setSave').addEventListener('click', () => {
    const year = Math.floor(Number(($('setName').value || '').trim()));
    const start = $('meStartDate').value;
    const n = Math.floor(Number($('setWeeks').value));
    if (!start) { toast('开学日期不能空'); return; }
    if (!(n >= 1 && n <= 60)) { toast('总周数请填 1~60'); return; }
    if (year && !(year >= 1900 && year <= 2100)) { toast('入学年份请填 1900~2100'); return; }
    // 入学年份留空 = 回到用户拍板的默认（2025）；不再清成 0 让学籍去推，
    // 免得学籍还没同步时算不出「大几」。学期原文仍用教务那份。
    CFG.enrollYear = year || SEM_DEFAULT.enrollYear;
    CFG.startDate = start;
    CFG.weeks = n;
    SEM_DRAFT = null;                  // 已落盘，草稿退役
    // 改的是当前学期的校历 ⇒ 顺手切回当前学期，否则用户还停在历史课表上，
    // 看不到刚改的结果（还会以为没保存成功）。
    TT = null;
    CFG.week = currentWeek();          // 日期变了，当前周要跟着重算
    store.set(KEY.settings, CFG);
    $('sheetMask').hidden = true;
    renderSchedule(); renderMe();
    toast('学期设置已保存，今天是第 ' + currentWeek() + ' 周');
  });

  $('setReset').addEventListener('click', () => {
    // 🔴 1.5.4 用户拍板：恢复默认就是回到截图里那套「2025 级 / 9-07 开学 /
    //    17 周」，**不是**清空让教务重算（教务给的是 24 周、学期名还认不出）。
    CFG.enrollYear = SEM_DEFAULT.enrollYear;
    CFG.startDate = SEM_DEFAULT.startDate;
    CFG.weeks = SEM_DEFAULT.weeks;
    SEM_DRAFT = null;
    TT = null;                          // 回到当前学期看结果
    CFG.week = currentWeek();
    store.set(KEY.settings, CFG);
    $('sheetMask').hidden = true;
    renderSchedule(); renderMe();
    toast('已恢复默认：2025 级 · 9 月 7 日开学 · 共 17 周');
  });
}

// 重新点开 = 开始一轮新编辑，丢掉上次没保存的草稿（关弹层时也会清）。
$('rowSemester').addEventListener('click', () => { SEM_DRAFT = null; openSemesterSheet(); });
$('rowProfile').addEventListener('click', openProfileSheet);

/* 「我的」里的校历。
   这条是给「不习惯点图标」的人准备的文字路径 —— 课表页顶部已经有入口，
   但校历那条以前是**点标题**，看不出能点。
   🔴 0.35.0：同源的「找空教室」删掉了。空教室在课表页顶部已经有一个带字
      的按钮，两处都能进只会让人猜「这是不是同一个地方」。 */
// 「我的」里那一行校历已撤（2026-11-23 用户要求），入口只剩课表页的「第 N 周 ▾」。
// 元素没了就不绑，别在启动时抛一条 TypeError。
if ($('rowCalendar')) $('rowCalendar').addEventListener('click', () => switchTab('calendar'));

// 「作业进日历」（0.52.3 v6）：从「学习」页搬过来，见 index.html 那段说明。
// 🔴 一个 id 一处监听。以前这条挂在「我的」那一行（#rowIcs）上，
//    那一行撤掉之后这里必须跟着换 —— 忘了换就是「按钮在、点了没反应」。
$('calIcs').addEventListener('click', exportDueIcs);

/* ---------------- 课程调整（加课 / 隐藏） ----------------
 *
 * 0.46.0 起这两件事合成一个弹层。以前只有「已隐藏的课程」，
 * 现在上面多一块「自己加的课」，共用同一个入口和同一套行样式。
 *
 * 🔴 弹层每次都从 CFG 重算、重画整块 —— 不要在行上就地改字。
 *    藏起来 / 恢复之后状态变了，就地改字只改了被点的那一行，
 *    上面那句「共 N 条」和入口那一行的副标题就都对不上了。
 */
function renderCourseAdjust() {
  const pend = pendingSlots();     // 只藏了某一节的课（待安排）
  const mine = myCourses();

  let html = '<div class="sh-title">课程调整</div>' +
    '<div class="sh-sub">仅调整本机课表显示。</div>';

  // ---- 自己加的课 ----
  html += '<div class="pickhead">自己加的</div>';
  if (mine.length) {
    html += '<div class="hidlist">';
    mine.forEach((c) => {
      const ps = c.slots.map((s) => s.period).sort((a, b) => a - b);
      const days = Array.from(new Set(c.slots.map((s) => s.day))).sort((a, b) => a - b);
      const sub = days.map((d) => '星期' + DAY_CN[d]).join('、') + ' ' +
        periodsText(ps) + ' · ' + compactWeeks(c.weeks) + ' 周' +
        (c.room ? ' · ' + c.room : '');
      html += '<div class="hidrow">' +
        '<div class="hidtxt"><div class="hidname">' + esc(c.name) + '</div>' +
        '<div class="hidsub">' + esc(sub) + '</div></div>' +
        '<button class="hidback" data-edit="' + esc(c.code) + '">修改</button>' +
        '</div>';
    });
    html += '</div>';
  } else {
    html += '<p class="cx-note">暂无</p>';
  }

  // ---- 待安排（只藏了某一节的课） ----
  // 0.51.0：这块原来混在「藏起来的」里，文案是「恢复」—— 读起来像「这节被我扔了」。
  // 用户要的是「先收着，之后挪到别的时间」，所以单独一块、单独一句话说清楚：
  // **现在不显示，但课还在**。每行两颗按钮，主按钮直接开一张填好的加课表单。
  html += '<div class="pickhead">待安排</div>';
  if (!pend.length) {
    html += '<p class="cx-note">暂无</p>';
  } else {
    html += '<div class="hidlist">';
    pend.forEach((it) => {
      const nm = it.known ? it.name : '（这门课已不在最新数据里）';
      const where = '原在 星期' + DAY_CN[it.day] + ' ' + periodsText(it.ps);
      html += '<div class="hidrow">' +
        '<div class="hidtxt"><div class="hidname">' + esc(nm) + '</div>' +
        '<div class="hidsub">' + esc(where) + ' · 现在不显示</div></div>' +
        '<div class="hidacts">' +
          '<button class="hidback" data-place="1" data-scode="' + esc(it.code) +
            '" data-day="' + it.day + '">排时间</button>' +
          '<button class="hidmini" data-scode="' + esc(it.code) + '" data-day="' + it.day +
            '" data-ps="' + it.ps.join(',') + '">放回原处</button>' +
        '</div></div>';
    });
    html += '</div>';
    html += '<p class="cx-note">「排时间」保留课程信息，只重选时间。</p>';
  }

  html += '<div class="sheetbtns">' +
    '<button class="btn primary block" id="myAdd">添加课程</button></div>' +
    // 长按那条路没有任何视觉提示，不写出来没人会去试。
    '<p class="tip note">或长按课表空白格添加</p>';

  $('sheetBody').innerHTML = html;
  $('sheetMask').hidden = false;

  $('myAdd').addEventListener('click', () => openMyCourseForm(''));
  $('sheetBody').querySelectorAll('.hidback, .hidmini').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.edit) { openMyCourseForm(btn.dataset.edit); return; }
      // 「排时间」：不猜时间，只把课名、老师、教室、周次带过去 ——
      // 原来那节之所以被藏，多半就是因为那个时间上不了。
      if (btn.dataset.place) {
        const it = pend.find((x) => x.code === btn.dataset.scode &&
                                   x.day === Number(btn.dataset.day));
        openMyCourseForm('', {
          fromPending: true,
          name: it ? it.name : '',
          teacher: it ? it.teacher : '',
          room: it ? it.room : '',
          weeks: it ? it.weeks : [],
        });
        return;
      }
      if (btn.dataset.scode) {
        const ps = String(btn.dataset.ps || '').split(',')
          .map(Number).filter((n) => !isNaN(n));
        setSlotsHidden(btn.dataset.scode, Number(btn.dataset.day), ps, false);
        renderCourseAdjust();
        toast('放回原处了');
      }
    });
  });
}

$('btnHidden').addEventListener('click', renderCourseAdjust);

/* ---------------- 提醒（通知） ----------------
 *
 * 用户 2026-11-07：「咱们APP可以做通知和小组件功能吗」。
 *
 * ## 分工：这边算时间，原生只管到点响
 *
 * 什么时候该提醒，只有这边知道 —— 课表、作息、开学日期、周次、作业截止、
 * 考试安排全在这儿。原生存不了这些，也不该存（存一份就是两个真相）。
 *
 * 所以每次打开 App / 同步完 / 改完设置，这边把未来两周的提醒点**一次算完**
 * 推给原生，原生把它们全排进系统闹钟（见 Remind.java）。
 * 应用之后可以完全不在内存里，到点由系统叫醒。
 *
 * 🔴 **不做后台轮询**。国产 ROM 的省电策略会清掉后台，而清掉之后
 *    「没有任何报错」—— 应用没崩、也没异常，它就是没被叫起来。
 *    用户看到的是「昨晚到现在一条提醒都没有」，还以为是自己没设置。
 *
 * ## 默认是关的
 *
 * 通知要先向系统要权限（Android 13 起），而要权限必须由用户点一下 ——
 * 开机就弹框，大部分人第一反应是拒绝，拒绝两次之后系统就不再弹了，
 * 等于永久失去机会。所以默认关着，用户自己打开时才顺便要权限。
 */

/** 一次最多排多少条。原生那边也有同名的 64 上限，这里取小一点留余量。 */
const REMIND_MAX = 60;
/** 往后算几天。14 天盖得住两个周末，用户一周开一次也断不了。 */
const REMIND_DAYS = 14;
/** 提前量可选值（分钟）。不给自由输入：5 分钟的输入框很容易被填成 500。 */
const REMIND_LEAD_OPTS = [10, 15, 20, 30, 45, 60];
/** 没选过的时候用哪一档。
 *  用户 2026-11-09：「上课通知默认改成提前 30 分钟吧」。10 分钟只够从宿舍走到楼下，
 *  发现忘带书、找不到教室就来不及了；30 分钟才真能改变他的行动。 */
const REMIND_LEAD_DEF = 30;
/** 作业截止提前多久。**两道**：一天前、两小时前。
 *
 *  🔴 2026-11-13（学 `study_assistant` 的做法）：只有「提前 2 小时」这一道
 *     是不够的。23:59 截止的作业，21:59 才响 —— 人可能在自习室、在上课、
 *     在车上，收到也来不及了。前一天那道才是「还能改计划」的那一道：
 *     今晚要不要把它排进去，取决于现在知不知道。
 *
 *  🔴 为什么不给用户自己加规则：`study_assistant` 支持「几小时几分钟」的
 *     任意条数。我们这个 App 里作业只是四件事之一（还有课表、签到、饮水），
 *     再加一个规则编辑器就是**第五个设置页**。两道覆盖了绝大多数情况，
 *     真需要第三条的人在读 README 之前就已经把作业交了。
 */
const REMIND_DUE_LEADS = [
  { ms: 24 * 3600 * 1000, word: '明天这个点截止', near: false },
  { ms: 2 * 3600 * 1000, word: '还有 2 小时', near: true },
];
/** 考试提前多久。12 小时，和「加进手机日历」里那条 .ics 的提醒一致。 */
const REMIND_EXAM_LEAD = 12 * 3600 * 1000;

/** 上课提醒开着吗。`=== true` 而不是 `!== false`：默认必须是关。 */
function remindOn() { return CFG.remindOn === true; }
/** 作业和考试提醒开着吗。 */
function remindDueOn() { return CFG.remindDue === true; }
function remindLead() {
  const n = Number(CFG.remindLead);
  return REMIND_LEAD_OPTS.indexOf(n) >= 0 ? n : REMIND_LEAD_DEF;
}

let remindWrap = null;

/**
 * 原生那个接口对象的**薄封装**。
 *
 * 🔴 为什么不让调用点直接写 `const api = remindApi(); api.apply(...)`：
 *    `check_bridge_methods.py` 靠正则抓 `AndroidRemind.方法名` 后面跟括号的写法，
 *    来跟 Reminder.java 的 @JavascriptInterface 对账。写成 `api.xxx` 它就抓不到 ——
 *    于是「Java 那边把 apply 删了」这种错会**静默漏过去**，
 *    表现是开关能点、界面正常、就是永远不提醒。
 *    所以下面每个方法都要写成 window.AndroidRemind 的完整调用，
 *    别为了少打几个字把它抽成变量。
 *
 * 顺带的好处：调用点不用每处都判 `window.AndroidRemind` 在不在。
 */
function remindApi() {
  if (!NATIVE || !window.AndroidRemind) return null;
  if (remindWrap) return remindWrap;
  remindWrap = {
    state() { return window.AndroidRemind.state(); },
    apply(j) { return window.AndroidRemind.apply(j); },
    clear() { return window.AndroidRemind.clear(); },
    ask() { return window.AndroidRemind.ask(); },
    openNotifySettings() { return window.AndroidRemind.openNotifySettings(); },
    openAlarmSettings() { return window.AndroidRemind.openAlarmSettings(); },
    pushWidget(j) { return window.AndroidRemind.pushWidget(j); },
    clearWidget() { return window.AndroidRemind.clearWidget(); },
  };
  return remindWrap;
}

/** 首页「上课时间」那一行的名字 —— 提醒就在这个弹层里，行名要点出来。 */
const REMIND_ROW_NAME = '上课时间和提醒';

/* ---------------------------------------------------------------- 后台自动 */

let autoWrap = null;

/** 后台自动检查那个接口对象的薄封装（0.50.0 v5）。
 *  🔴 和 remindApi 同一个道理：方法都写成 `window.AndroidAuto.xxx(...)` 的完整形式，
 *     别抽成变量 —— 那边有判据靠正则抓这些调用点跟 Java 对账。 */
function autoApi() {
  if (!NATIVE || !window.AndroidAuto) return null;
  if (autoWrap) return autoWrap;
  autoWrap = {
    state() { return window.AndroidAuto.state(); },
    apply(j) { return window.AndroidAuto.apply(j); },
    // 「现在试一次」：只排这一次，不动正在跑的那条（见 Auto.runNow）。
    runNow(k) { return window.AndroidAuto.runNow(String(k || 'wt')); },
    openBattery() { return window.AndroidAuto.openBattery(); },
  };
  return autoWrap;
}

/** 把设置推给 Android 排闹钟。**开关一改就调**，别攒到关弹层时再推 ——
 *  用户点完开关直接按返回键是很常见的，攒着就丢了。 */
function autoPush() {
  store.set(KEY.settings, CFG);
  const a = autoApi();
  if (!a) return '';
  try {
    return String(a.apply(JSON.stringify(CFG.auto || {})) || '');
  } catch (e) {
    return String((e && e.message) || e);
  }
}

/**
 * 开机把**两份设置**对齐一次。0.52.1 v22 加。
 *
 * 🔴 为什么会有两份：网页这份（`CFG.auto`，localStorage，管界面显示）和
 *    原生那份（`hyt_auto`，SharedPreferences，管真正排不排任务）是**两个地方**。
 *    这一页的注释自己写着「应用被系统清掉之后，只有原生那份还读得到」。
 *    但以前**只有点开关的那一下**才把网页这份推过去（`autoPush`）。
 *    于是只要两边岔开一次，界面就一直亮着「自动开着」，原生那边一直是关的，
 *    而后台一次都不会跑 —— 用户看到的就是「开了自启、也放开后台了，
 *    从来没自动做过」，面板上却一切正常，连一句错都没有。
 *
 *    会岔开的几种真实情形：清过应用数据（原生 SP 没了、localStorage 也被清，
 *    这时两边都是默认，没问题）、换过壳/从网页版搬过来（网页这份有、原生没有）、
 *    用旧版本开过开关而那时桥还不存在（`autoPush` 静默 return ''）。
 *
 * 方向怎么定 —— **以「真的在执行」的那份为准**，因为它是事实：
 *   · 原生开着、网页这份关着  ⇒ 说明网页那份丢了，用原生的回填（别把正在跑的任务关掉）；
 *   · 原生关着、网页这份开着  ⇒ 说明原生那份丢了，推一次让它按网页的排上。
 */
function autoBootSync() {
  const api0 = autoApi();
  if (!api0) return;
  let st = {};
  try { st = JSON.parse(api0.state() || '{}'); } catch (e) { return; }
  if (st.avail === false) return;
  const c = autoCfg();
  const javaOn = !!(st.cxOn || st.wtOn);
  const cfgOn = !!(c.cxOn || c.wtOn);
  if (javaOn && !cfgOn) {
    c.cxOn = !!st.cxOn;
    c.wtOn = !!st.wtOn;
    if (st.cxMin === 60 || st.cxMin === 120 || st.cxMin === 240) c.cxMin = st.cxMin;
    store.set(KEY.settings, CFG);
    autoRepaint();
  } else if (cfgOn && !javaOn) {
    autoPush();
  }
}

/** 「上次自动检查」说人话。**没跑过就说没跑过**，不拿「0 分钟前」糊过去。 */
function autoAgo(sec) {  if (!sec) return '';
  const d = Math.floor(Date.now() / 1000) - Number(sec);
  if (!(d >= 0)) return '';
  if (d < 90) return '刚刚';
  if (d < 3600) return Math.floor(d / 60) + ' 分钟前';
  if (d < 86400) return Math.floor(d / 3600) + ' 小时前';
  return Math.floor(d / 86400) + ' 天前';
}

/**
 * 未来两周的**上课**提醒点。
 *
 * 一个格子可能挤着两门课（同一节上两门不常见但确实有），
 * 合并成一条通知 —— 时间一样的两条会互相覆盖（同类共用一个通知 id），
 * 分开推等于后一条把前一条顶掉，用户只能看到其中一门。
 */
function remindClasses() {
  const out = [];
  const leadMin = remindLead();
  const tt = times();
  const units = curTT().unitCount || 10;
  const now = Date.now();
  const total = totalWeeks();
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  const byAt = {};

  for (let d = 0; d < REMIND_DAYS; d++) {
    const day = new Date(base.getTime() + d * 86400000);
    const week = weekOf(day);
    // 学期外的那几天不该排：寒假里排一堆「快上课了」是最典型的假提醒。
    if (!(week >= 1) || week > total) continue;
    const occ = occupancy(week);
    const di = (day.getDay() + 6) % 7;      // 周一 = 0，和 occupancy 的键一致
    for (let p = 0; p < units; p++) {
      const here = occ[di + ':' + p];
      if (!here || !here.length) continue;
      // 一次课通常是连着的两节（甚至三节）。用户 2026-11-09：
      // 「不要重复通知，只需要在每次课第一个课时开始前通知」。
      // 所以上一节要是**同一门课**，这一节就是连堂的后半截，直接跳过。
      // 🔴 认的是 code 不是课名：同一门课在教务数据里可能有好几条记录
      //    （不同教室、不同周次），课名一样但 code 不同 —— 那本来就是两门，
      //    该各提醒各的。
      const prev = p > 0 ? occ[di + ':' + (p - 1)] : null;
      if (prev && prev.some((x) => x && x.code
            && here.some((y) => y && y.code === x.code))) continue;
      const s = hhmmToMin(tt[p] && tt[p][0]);
      if (s === null) continue;              // 没配时间就别瞎算（沿用全项目的老规矩）
      const at = day.getTime() + s * 60000 - leadMin * 60000;
      if (at <= now + 30000) continue;       // 已经过去的、或者马上就要响的
      const key = String(at);
      if (!byAt[key]) {
        byAt[key] = {
          at: at, k: 'class', t: '快上课了', p: 'schedule',
          hm: pad2(Math.floor(s / 60)) + ':' + pad2(s % 60), names: [],
        };
      }
      here.forEach((c) => {
        const room = String(c.room || '').trim();
        byAt[key].names.push(c.name + (room ? ' ' + room : ''));
      });
    }
  }
  Object.keys(byAt).forEach((k) => {
    const it = byAt[k];
    it.b = it.hm + ' ' + it.names.join(' / ');
    delete it.names;
    delete it.hm;
    out.push(it);
  });
  return out;
}

/**
 * 作业截止提醒。数据来自本机那份精简缓存（见 KEY.due）。
 *
 * 🔴 `endAt` 缺失的**不排**。实测真有「未交但没写截止时间」的作业，
 *    给它编一个时间是假的；按「没写就是没截止」处理，宁可不提醒。
 */
function remindDues() {
  const c = store.get(KEY.due, null);
  const list = (c && Array.isArray(c.list)) ? c.list : [];
  const now = Date.now();
  const out = [];
  // 手动标了「我交过了」的作业不提醒。和列表里隐藏它是同一件事 ——
  // 只在列表里藏起来、通知照响，用户会以为没生效（2026-11-13）。
  list.forEach((it) => {
    const end = Number(it && it.e) * 1000;      // 那边存的是 unix 秒
    if (!(end > 0) || end <= now) return;
    if (dueMarked(it)) return;
    const who = it.c ? String(it.c) + ' · ' : '';
    const title = it.t || '有一项作业';
    REMIND_DUE_LEADS.forEach((lead) => {
      const at = end - lead.ms;
      // 已经过点的提醒排了也不响；「还剩不到两小时」那条过去之后，
      // 只剩「还有 2 小时」这一道 —— 那不是我们漏了，是它真的来不及提前说了。
      if (at <= now + 30000) return;
      out.push({
        at: at, k: 'due', p: 'exams',
        // near = 「两小时」那道。让位时它排在最前面（见 remindTrim）。
        near: !!lead.near,
        t: lead.near ? '作业快截止' : '明天要交',
        b: who + title + '，' + lead.word,
      });
    });
  });
  return out;
}

/**
 * 考试提醒。走的是考试页现成的 `examEvent()` —— 它已经把「时 间 未安排」
 * 这类占位、只给日期没给时间的场次都处理过了，这边不重复判一遍。
 */
function remindExams() {
  const ex = (DATA && DATA.exams) || null;
  const list = (ex && ex.list) || [];
  const now = Date.now();
  const out = [];
  list.forEach((e) => {
    const ev = examEvent(e);
    if (!ev) return;                            // 算不出日期的不排（跟「加日历」同一个门槛）
    const at = ev.begin - REMIND_EXAM_LEAD;
    if (at <= now + 30000) return;
    const when = [String(e.date || '').trim(), String(e.arrange || '').trim()]
      .filter(Boolean).join(' ');
    const room = blankField(e.room) ? '' : String(e.room).trim();
    out.push({
      at: at, k: 'due', p: 'exams',
      // exam 只给让位用（见 remindTrim）：考试排在作业「明天要交」前面 ——
      // 考试错过了就没有下一次。
      exam: true,
      t: '考试提醒',
      b: (when || '明天') + (room ? ' · ' + room : ''),
    });
  });
  return out;
}

/** 一份清单按「先保什么」截断。
 *
 *  🔴 2026-11-13：作业有了第二道提醒（前一天），条数几乎翻倍。原生那边
 *     上限 64 条（每条一个系统闹钟），而 14 天的课表就要占掉四十来条 ——
 *     不设让位规则的话，作业会把上课提醒挤掉，可上课提醒是每天都在用的那个。
 *
 *  顺序：上课全保 → 作业「还有 2 小时」→ 考试 → 作业「明天要交」。
 *  前三档都是「不提醒就真的会误事」，最后那档是「晚一点知道也还来得及」。
 *  🔴 只在超限时才让位。没超的时候一条都不该丢 —— 用户看不见这套规则，
 *     他只能看见「少了一条提醒」。
 */
function remindTrim(list) {
  if (list.length <= REMIND_MAX) return list.slice().sort((a, b) => a.at - b.at);
  const cls = [], near = [], exam = [], far = [];
  list.forEach((x) => {
    if (x.k === 'class') cls.push(x);
    else if (x.exam) exam.push(x);
    else if (x.near) near.push(x);
    else far.push(x);
  });
  const byTime = (a, b) => a.at - b.at;
  [cls, near, exam, far].forEach((a) => a.sort(byTime));
  const out = [];
  for (const bucket of [cls, near, exam, far]) {
    for (const x of bucket) {
      if (out.length >= REMIND_MAX) break;
      out.push(x);
    }
    if (out.length >= REMIND_MAX) break;
  }
  return out.sort(byTime);
}

/** 三路合成一份，按时间排好，截断。 */
function remindBuild() {
  const list = [];
  const add = (fn) => {
    // 单路算炸了不该让其他两路一起没了 —— 课表崩了，作业提醒照样该响。
    try { list.push.apply(list, fn()); } catch (e) { /* 这一路跳过 */ }
  };
  if (remindOn()) add(remindClasses);
  if (remindDueOn()) { add(remindDues); add(remindExams); }
  return remindTrim(list);
}

let remindTimer = 0;

/**
 * 把清单推给原生。
 *
 * `now` 为真时立刻推（用户点了开关，要马上看到结果）；
 * 否则合并 500ms 内的多次调用 —— 同步完、画完界面、切回前台会连着触发好几次，
 * 每次都整批重排太浪费（而且会不停 cancel/create 系统闹钟）。
 */
function remindPush(now) {
  const api = remindApi();
  if (!api) return;
  const go = () => {
    try {
      if (!remindOn() && !remindDueOn()) { api.clear(); return; }
      const list = remindBuild();
      api.apply(JSON.stringify(list.map((x, i) => ({
        i: i + 1, at: x.at, k: x.k, t: x.t, b: x.b, p: x.p,
      }))));
    } catch (e) {
      // 排不上不该影响别的功能。用户点开设置时 state() 会把实情报出来。
    }
  };
  if (now) { go(); return; }
  clearTimeout(remindTimer);
  remindTimer = setTimeout(go, 500);
}

/**
 * 桌面小组件要显示的东西：今天几节课 + 积分任务做到哪了。
 *
 * 只推「今天」而不是一整周：小组件那一格装不下，而且它的刷新是系统控制的
 * （半小时一跳，还不保证），推一周出去到了第二天就全是错的。
 *
 * 🔴 0.49.0 v4：**同一门课连上几小节要合并成一行**。
 *    用户 2026-11-07：「这两个课程明明是同一节课，你却把它分为两节课了」
 *    —— 课表数据里每小节是一个 slot，直接一行一节画出来就是两行一样的课名，
 *    还各占一个开始时间，看着像排重了。合并之后一行就是「一节课」，
 *    左侧写成 16:30~18:10 这种**整段**的时间。
 *    合并的判据是课程 code（教务给的课程代码 / 自己加的课用 my: 开头），
 *    不是课名 —— 两门同名不同班的课不能被并成一条。
 *    ⚠️ 中间隔了空档（午休、没排课的那一节）就不算连着上，必须断开。
 */
function widgetPush() {
  const api = remindApi();
  if (!api || !api.pushWidget) return;
  try {
    const day = new Date();
    const week = weekOf(day);
    const di = (day.getDay() + 6) % 7;
    const tt = times();
    const units = curTT().unitCount || 10;
    const occ = (week >= 1 && week <= totalWeeks()) ? occupancy(week) : {};

    const merged = [];
    let cur = null;
    for (let p = 0; p < units; p++) {
      const here = occ[di + ':' + p];
      const one = (here && here.length) ? here[0] : null;
      if (!one) { cur = null; continue; }        // 空档打断「连上」
      const key = one.code || one.name || '';
      if (cur && cur.key === key) {
        // 同一门课的下一小节：只把结束时间往后推，不新增一行
        const e = (tt[p] && tt[p][1]) || '';
        if (e) cur.end = e;
        cur.p1 = p;                    // U95⑨：连堂的结束节次跟着往后推
        continue;
      }
      cur = {
        key: key,
        start: (tt[p] && tt[p][0]) || '',
        end: (tt[p] && tt[p][1]) || '',
        // U95⑨（2026-11-28）：带上节次号（0-based，第 p+1 节）。连堂课合并时
        // p0 不随循环变（起始那节），p1 在下面合并分支里往后推。小组件靠它说
        // 「现在第几节 / 下节第几节」，不用自己猜作息表。
        p0: p,
        p1: p,
        c: one.name || '',
        r: String(one.room || '').trim(),
      };
      merged.push(cur);
    }

    // 🔴 这里**不再砍到 4 条**（2026-11-11）。原来 slice(0, 4) 是按「4×2 的
    //    110dp 只放得下四行」拍的；可用户会把小组件拉成 4×4（六行），
    //    拉高之后第 5、6 节永远不出现 —— 他看到的正是「显示不了当天完整课程」。
    //    现在全推，画几行交给 Java 按实际高度定（见 WidgetProvider.build）。
    //    上限 10 段：一天最多也就这么多（12 节连堂合并后不到 8 段）。
    const it = merged.slice(0, 10).map((x) => ({
      t: (x.start && x.end) ? (x.start + '~' + x.end) : (x.start || x.end || ''),
      c: x.c,
      r: x.r,
      p0: x.p0, p1: x.p1,   // U95⑨：节次号（0-based），给小组件算「现在第几节」
    }));

    // 🔴 0.49.0：积分任务进度。
    //    数字来自本机那份「今天做完了哪些」（见 wtDoneLoad），不是从服务端现算 ——
    //    小组件在 App 没打开的时候要显示东西，而那时一个请求都发不出去。
    //    ⚠️ 只在上次真读到过任务列表（total > 0）时才推 tn，否则 Java 那边
    //       会把任务行整个藏起来（那比显示一个假的 0/0 诚实）。
    const rec = wtDoneLoad();
    const tn = Number(rec.total) || 0;
    const td = tn > 0 ? Math.min(wtDoneCount(), tn) : 0;
    // 最近要交的作业 + 最近的考试（2026-11-14，最多两条：一条作业一条考试）。
    // 挑哪几条见 dueSoonList()；`du` 保留给老版小组件（它只认一条）。
    const du = dueSoon();
    const ds = dueSoonList().map((x) => ({ k: x.k, c: x.c, t: x.t, h: x.h }));

    api.pushWidget(JSON.stringify({
      d: '周' + DAY_CN[di], n: merged.length, it: it, td: td, tn: tn, du: du,
      ds: ds,
      // U95⑨：推送那天的日期（yyyy-MM-dd）+ 今天星期索引，给小组件判断
      // 「这份数据是不是今天的」——隔天没同步就不再说「现在第几节」。
      ts: day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') +
          '-' + String(day.getDate()).padStart(2, '0'),
      di: di,
    }));
  } catch (e) {
    // 小组件画不出来不影响 App 本身。
  }
}

/**
 * 把一处来源的作业截止时间精简一份并进缓存（提醒和课表刻度都用它）。
 *
 * 🔴 只留**还没过期**的，每个来源最多 60 条。整份扫描结果有几百 KB，
 *    塞进 localStorage 会跟课表抢空间（存储满了要牺牲公告缓存）。
 *
 * 🔴 `src` 是必需的，不是可选装饰：学习通和中国大学 MOOC 各自扫各自的，
 *    谁先扫完谁就先写。不按来源分，后扫完的那个会把前一个整体盖掉 ——
 *    两边的作业只留得下一边，而且不报错，看起来就像「有的作业没标出来」。
 *    老缓存没有 `s` 字段，一律当学习通（它是最早也是主要的来源）。
 *
 * 🔴 数据源只能是**带 endAt 的作业项**（`/api/cx/todo` 的 `data.items`、
 *    `/api/mooc/todo` 的 `data.items`）。`/api/todo` 那个接口给的是教务的
 *    「选课 / 评教 / 免听 / 免修」四项开放状态，里面根本没有 endAt ——
 *    0.47.8 起误接到这里，过滤后恒为空串，于是作业提醒一次都没响过、
 *    课表上一颗刻度也没有，而且全程不抛异常（2026-11-13 用户报「刷新了
 *    学习通还是没有」才翻出来）。别看着「todo」两个字就往回接。
 */
function dueCacheSave(items, src) {
  try {
    const now = Date.now() / 1000;
    const who = src === 'mooc' ? 'mooc' : 'cx';
    const keep = (items || []).filter((it) =>
      it && it.kind !== 'sign' && it.endAt && Number(it.endAt) > now
      // 已经交过的不要：两个来源都有 `state`（done / todo / expired），
      // 只按「没到截止」筛的话，交了但还没到期的作业照样会在课表上标一颗
      // 刻度、照样提前两小时提醒 —— 标了却不用交，比不标更让人不放心。
      // 没有 state 的老数据当「没交」留着（宁可多标一条，不丢）。
      && it.state !== 'done'
    ).slice(0, 60).map((it) => ({
      t: String(it.title || '').slice(0, 40),
      c: String(it.course || '').slice(0, 30),
      e: Number(it.endAt),
      // 0.52.0 v17：给「加到日历」用 —— 导出去要能分清是作业还是考试
      // （日历上写「作业 · 第 4 章…」比只写章节名有用）。
      // 老缓存没有这一项，读的时候按作业处理。
      k: it.kind === 'exam' ? 'exam' : 'work',
      s: who,
      // 2026-11-14：条目自己的页面地址（学习通给的，带 courseId/activeId）。
      // 课表上点开「这条作业」时拿它跳过去 —— 不带路径的话只能落到课程列表，
      // 用户还得自己翻到第几章，那等于没帮上忙。
      // 只在**学习通那一路**有；MOOC 和教务的考试留空。
      u: String(it.url || '').slice(0, 300),
    }));
    // 另一来源的、还没过期的原样留着（见上面「按来源分」那段）。
    const old = store.get(KEY.due, null);
    const other = ((old && old.list) || []).filter((it) =>
      it && (it.s || 'cx') !== who && Number(it.e) > now);
    const list = other.concat(keep).sort((a, b) => Number(a.e) - Number(b.e));
    store.set(KEY.due, { at: Math.floor(now), list: list.slice(0, 90) });
    // 课表那边的「哪天有截止」索引跟着作废（见 dueIndex）。
    try { _dueIdx = null; } catch (e) {}
    // 🔴 数据是**晚到**的：课表在开机那一瞬就画完了，`/api/todo` 要十几秒才回来。
    //    这里不重画的话，用户盯着的那一屏永远不会有刻度 —— 他会以为功能没开，
    //    然后翻遍设置找一个并不存在的开关（2026-11-13 用户就是这么报的）。
    //    只在这一页看得见的时候画：在别的页上重画纯属白费，还会把正在翻的
    //    那一页的滚动位置摇一下。
    if (CUR_PAGE === 'schedule') {
      // 后台那个隐藏页面（?bg=1）不画界面，只存数据 —— 在那儿重画纯属白费，
      // 而且那些元素本来就没初始化。判据放在 try 里：BG_MODE 是 const，
      // 在这儿写 typeof 会在 TDZ 里抛。
      let bg = false;
      try { bg = BG_MODE; } catch (e) { bg = false; }
      if (!bg) renderSchedule();
    }
    // 桌面小组件也有一份「最近要交」（2026-11-13）。不推的话卡片上永远停在
    // 开机那一刻 —— 而那次扫描通常还没回来，等于一直显示「没有作业」。
    setTimeout(widgetPush, 400);
  } catch (e) { /* 存不下就算了，下次查到再存 */ }
}

/**
 * 通知点进来 / 小组件点进来之后要落在哪一页。
 *
 * 由 MainActivity 调（URL 上的 `?p=` 和 `onNewIntent` 两处）。
 * 🔴 名字必须挂到 window 上：`evaluateJavascript` 只认全局作用域，
 *    局部函数它看不见，表现是「点了通知只打开 App，还停在首页」。
 */
window.__hytPage = function (name) {
  try {
    const n = String(name || '');
    // U95⑨补充：生活页（电费 / 快递卡片都在这儿）要从桌面组件直达。
    // 🔴 生活页的实际 id 是 page-campus（底栏那格写「生活」，但页面 id 叫 campus），
    //    别写成 switchTab('life')——没有那个页面，会跳到空白。
    if (n === 'life') {
      switchTab('campus');
      return;
    }
    if (n === 'exams' || n === 'me' || n === 'campus') {
      switchTab(n);
      return;
    }
    // 接水页不是独立的一屏，它是「校园」那一页的主体（0.52.0 v7 加的）
    if (n === 'water') {
      switchTab('campus');
      return;
    }
    switchTab('schedule');
  } catch (e) {
    // 页面还没画好就叫它跳：最坏停在首页，不该因为这个报错。
  }
};


/** 提醒区块里那几个开关和提前量。单独抽出来是为了**只重画这一块** ——
 *  用户拨开关时整个弹层重画的话，上面十行作息输入框里正在改的值会全没了。 */
function remindInnerHtml() {
  const api = remindApi();
  if (!api) {
    // 网页版：说清楚为什么没有，而不是藏起来装作这个功能不存在。
    // 🔴 压句子的时候别把标点一起压掉：「提醒仅在 App 内，网页关闭收不到课表、
    //    作业这些在这里照常能看」就是这么来的 —— 两句话粘成一句，读着像错的。
    return '<div class="ab-hd">提醒</div>'
      + '<div class="ab-note">提醒仅在 App 内，网页收不到；'
      + '课表、作业照常能看。</div>';
  }
  const on = remindOn();
  const due = remindDueOn();
  const sw = (id, v, label) => '<button class="switch' + (v ? ' on' : '') +
    '" id="' + id + '" role="switch" aria-checked="' + (v ? 'true' : 'false') +
    '" aria-label="' + label + '"></button>';
  return '<div class="ab-hd">提醒</div>'
    + '<div class="ab-sw">'
    + '<div class="ab-sw-t"><b>上课前提醒</b><span>下一节在哪个教室</span></div>'
    + sw('rmClass', on, '上课前提醒')
    + '</div>'
    + '<div class="rm-lead"' + (on ? '' : ' hidden') + ' id="rmLeadBox">提前'
    + '<select id="rmLead">' + REMIND_LEAD_OPTS.map((n) =>
        '<option value="' + n + '"' + (n === remindLead() ? ' selected' : '') +
        '>' + n + '</option>').join('') + '</select>分钟'
    + '</div>'
    + '<div class="ab-sw">'
    + '<div class="ab-sw-t"><b>作业和考试</b><span>作业前一天和两小时、考试前一天</span></div>'
    + sw('rmDue', due, '作业和考试提醒')
    + '</div>'
    + '<div class="rm-tip" id="rmTip"></div>';
}

/**
 * 把「提醒到底能不能响」如实摆出来。
 *
 * 🔴 这一段不是装饰。开关开着、系统权限被收走，是用户最常掉进去的坑：
 *    他记得自己开过，可它就是不响，而应用一声不响 —— 于是以为是软件坏了。
 *    四种情况必须分四句话说，压成一句「提醒已开」等于骗人。
 */
function remindTipPaint() {
  const tip = $('rmTip');
  if (!tip) return;
  const api = remindApi();
  if (!api || !api.state) { tip.innerHTML = ''; return; }

  let st = {};
  try { st = JSON.parse(api.state()); } catch (e) { tip.innerHTML = ''; return; }

  const want = remindOn() || remindDueOn();
  const allowed = st.on === true;
  const exact = st.exact !== false;
  const off = String(st.off || '');
  const n = Number(st.n) || 0;

  let html = '';
  if (!want) {
    html = '<span class="rm-mute">关闭后不再提醒</span>';
  } else if (!allowed) {
    html = '<span class="rm-bad">系统的通知权限没开，提醒发不出来。</span>'
      + '<button class="rm-go" id="rmGoNotify">去打开</button>';
  } else if (off) {
    html = '<span class="rm-bad">系统里这类通知已关闭，所以不会响。</span>'
      + '<button class="rm-go" id="rmGoNotify">去打开</button>';
  } else if (!exact) {
    // 「晚了十几分钟」对上课提醒等于没用，必须让人看见，不能只写「已开启」。
    html = '<span class="rm-warn">系统的「准时提醒」已关闭，可能晚十几分钟。</span>'
      + '<button class="rm-go" id="rmGoAlarm">去打开</button>';
  } else {
    html = '<span class="rm-ok">已排好 ' + n + ' 条提醒'
      + (n === 0 ? '（目前没有要提醒的事）' : '') + '。</span>';
  }
  tip.innerHTML = html;

  const go = $('rmGoNotify');
  if (go) go.addEventListener('click', () => {
    try { api.openNotifySettings(); } catch (e) { /* 打不开就算了，上面那句话已经说清楚了 */ }
  });
  const ga = $('rmGoAlarm');
  if (ga) ga.addEventListener('click', () => {
    try { api.openAlarmSettings(); } catch (e) { /* 同上 */ }
  });
}

function refreshRemindBox() {
  const box = $('rmBox');
  if (!box) return;
  box.innerHTML = remindInnerHtml();
  bindRemindBox();
}

function bindRemindBox() {
  const api = remindApi();
  if (!api) return;

  const cls = $('rmClass');
  if (cls) cls.addEventListener('click', () => {
    CFG.remindOn = !remindOn();
    store.set(KEY.settings, CFG);
    // 开的时候顺便要权限 —— 只能由用户的操作触发，不能开机就问。
    if (CFG.remindOn && api.ask) { try { api.ask(); } catch (e) {} }
    remindPush(true);
    refreshRemindBox();
    renderMe();
  });

  const due = $('rmDue');
  if (due) due.addEventListener('click', () => {
    CFG.remindDue = !remindDueOn();
    store.set(KEY.settings, CFG);
    if (CFG.remindDue && api.ask) { try { api.ask(); } catch (e) {} }
    remindPush(true);
    refreshRemindBox();
    renderMe();
  });

  const lead = $('rmLead');
  if (lead) lead.addEventListener('change', () => {
    const n = Number(lead.value);
    CFG.remindLead = REMIND_LEAD_OPTS.indexOf(n) >= 0 ? n : 10;
    store.set(KEY.settings, CFG);
    remindPush(true);
  });

  remindTipPaint();
  // 权限是**弹框之后**才变的：点完「允许」再查一次，不然界面还停在「没开」。
  if (remindOn() || remindDueOn()) setTimeout(remindTipPaint, 900);
}

/* 绑定完之后问一次要不要开提醒（2026-11-07 用户要求）。
 *
 * 为什么非要问：提醒默认是**关**的（宁可不说，也不能半夜弹一堆），
 * 而大多数人绑定完就直接去看课表了，不会自己翻到「我的」里找开关 ——
 * 结果就是这个功能做完了没人用。
 *
 * 只问一次（CFG.remindAsked）。已经开着的、或者当时点了「先不用」的，
 * 下次绑定不再弹 —— 反复问比不问更让人烦。
 */
function askRemindAfterBind() {
  if (!remindApi()) return;            // 网页版没有通知，问了也做不到
  if (CFG.remindAsked) return;
  if (remindOn() || remindDueOn()) return;
  // 🔴 先记下来再弹：弹层被遮罩点掉、被返回键关掉，也算问过了。
  //    不记的话，用户每同步一次就被问一次。
  CFG.remindAsked = true;
  store.set(KEY.settings, CFG);
  // 让「绑定成功」那句 toast 先说完：两个东西同时冒出来会互相盖住。
  setTimeout(showRemindAsk, 900);
}

function showRemindAsk() {
  const api = remindApi();
  if (!api) return;
  $('sheetBody').innerHTML =
    '<div class="sh-title">开启上课提醒？</div>' +
    '<div class="sh-sub">上课、作业、考试前提醒。</div>' +
    '<div class="sheetbtns">' +
    '<button class="btn" id="rmAskNo">暂不</button>' +
    '<button class="btn primary" id="rmAskYes">开启提醒</button></div>';
  $('sheetMask').hidden = false;

  $('rmAskNo').addEventListener('click', () => {
    $('sheetMask').hidden = true;
    renderMe();
  });

  $('rmAskYes').addEventListener('click', () => {
    CFG.remindOn = true;
    store.set(KEY.settings, CFG);
    // 🔴 先关弹层再要权限：系统的权限框会盖在弹层上面，用户在权限框上
    //    点完「允许」，底下的弹层还开着 —— 看着像没生效，会再点一次。
    $('sheetMask').hidden = true;
    // 要权限只能由用户的操作触发，这里正好是一次点击。
    if (api.ask) { try { api.ask(); } catch (e) {} }
    remindPush(true);
    refreshRemindBox();
    renderMe();
    toast('已开启');
  });
}

/* ---------------- 桌面小组件（怎么加） ----------------
 * 2026-11-07 用户：「小组件功能在哪，我没找到」。
 * 找不到是必然的：Android 的小组件**不在 App 里加**，得回桌面长按空白处。
 * App 里原来一句说明都没有 —— 做完了没人知道，等于没做。
 * 这一行不是开关，只讲步骤；真正的小组件在桌面上。
 */
$('btnWidget').addEventListener('click', () => {
  const has = !!(window.AndroidRemind && window.AndroidRemind.pushWidget);
  $('sheetBody').innerHTML =
    '<div class="sh-title">桌面小组件</div>' +
    '<div class="sh-sub">在桌面查看今天的课和下一节。</div>' +
    (has ? '' : '<p class="tip note bad">需安装 App 后使用。</p>') +
    '<ol class="howto">' +
    '<li>回到手机桌面，长按空白处（不要长按图标）</li>' +
    '<li>点「小组件」（部分手机叫「小部件」）</li>' +
    '<li>在列表里找「酱菜通」，按住拖到桌面上</li>' +
    '</ol>' +
    '<p class="tip note">找不到时先打开一次本应用。</p>' +
    '<div class="sheetbtns"><button class="btn primary" id="wgOk">知道了</button></div>';
  $('sheetMask').hidden = false;
  $('wgOk').addEventListener('click', () => { $('sheetMask').hidden = true; });
});

/* ---------------- 上课时间和提醒 ---------------- */
/* 2026-11-07（0.48.1）用户：「上课时间与提醒界面底部的每节课时间给去了吧，
 * 用户能直接在课程表页面看」。
 *
 * 那十行 input 是**编辑**控件，不是展示 —— 直接删掉的话，学校哪天调了作息
 * （寒暑假前后各一次很常见）就再也没地方改了，课表和提醒会一起错。
 * 所以改成：默认不展开，只留一行小字入口，点开才是原来那十行 + 保存。
 * 弹层一进来就是提醒，跟用户要的样子一致；功能也没丢。 */
$('btnTimes').addEventListener('click', () => {
  // 提醒放在作息**上面**：提醒只有三行，压在十行作息后面等于没人看到。
  const html = '<div class="sh-title">' + REMIND_ROW_NAME + '</div>' +
    '<div class="rm-box" id="rmBox">' + remindInnerHtml() + '</div>' +
    '<button type="button" class="pwdlost" id="timeEdit">' +
    '课表上的上课时间不对？点这里改</button>';
  $('sheetBody').innerHTML = html;
  $('sheetMask').hidden = false;
  bindRemindBox();
  $('timeEdit').addEventListener('click', openTimeEdit);
});

/** 展开作息编辑（原「上课时间和提醒」弹层的主体）。 */
function openTimeEdit() {
  const tt = times();
  let html = '<div class="sh-title">上课时间</div>' +
    '<div class="sh-sub">课表和提醒按此时间计算。</div>' +
    '<div class="timerows">';
  tt.forEach((t, i) => {
    html += '<div class="timerow"><span class="tn">第' + (i + 1) + '节</span>' +
      '<input type="time" data-i="' + i + '" data-k="0" value="' + (t[0] || '') + '">' +
      '<span class="tdash">—</span>' +
      '<input type="time" data-i="' + i + '" data-k="1" value="' + (t[1] || '') + '"></div>';
  });
  html += '</div><div class="sheetbtns">' +
    '<button class="btn" id="timeReset">恢复默认</button>' +
    '<button class="btn primary" id="timeSave">保存</button></div>';
  // 「返回」不是必须的：改错了直接点遮罩关掉，一个字符都不会存。
  $('sheetBody').innerHTML = html;
  // 🔴 弹层容器会记住上一次打开时的滚动位置：12 行一撑，标题就被顶出可视区
  // （用户 U67「这个 UI 好奇怪」）。行列表自己滚，容器每次打开都从头开始。
  const sheetEl = $('sheet');
  if (sheetEl) sheetEl.scrollTop = 0;
  const rows = $('sheetBody').querySelector('.timerows');
  if (rows) rows.scrollTop = 0;

  $('timeReset').addEventListener('click', () => {
    CFG.times = null;
    store.set(KEY.settings, CFG);
    $('sheetMask').hidden = true;
    renderSchedule(); renderMe();
    // 作息变了，提醒时间也要跟着变 —— 不重推的话，明天的提醒还是按旧作息算的。
    remindPush(true);
    toast('已恢复默认时间');
  });
  $('timeSave').addEventListener('click', () => {
    const out = [];
    $('sheetBody').querySelectorAll('input[type=time]').forEach((inp) => {
      const i = Number(inp.dataset.i), k = Number(inp.dataset.k);
      out[i] = out[i] || ['', ''];
      out[i][k] = inp.value;
    });
    CFG.times = out;
    store.set(KEY.settings, CFG);
    $('sheetMask').hidden = true;
    renderSchedule(); renderMe();
    remindPush(true);
    toast('已保存');
  });
}

/* 余额提醒：阈值 + 开关。
 *
 * 2026-10-22 用户要求从「我的 → 设置」搬进「校园」页的一卡通余额卡里。
 * 原来那句「校园页是看数据的，放开关会让人以为提示能点」的判断，用户推翻了 ——
 * 想调阈值的时候人正看着余额，却要跑去另一个页面找，那才是别扭。
 * 所以现在它就在余额卡里，和它管的那个数字同屏。
 */
$('yktAlert').addEventListener('click', () => {
  const on = !!CFG.alertOn;
  const cur = Number(CFG.alertLow) > 0 ? Number(CFG.alertLow) : 20;
  $('sheetBody').innerHTML =
    '<div class="sh-title">余额提醒</div>' +
    '<div class="sh-sub">余额低于此值时提醒。</div>' +
    '<label class="field"><span>阈值（元）</span>' +
    '<input id="alVal" type="number" inputmode="decimal" min="1" max="999" step="1" ' +
    'value="' + cur + '"></label>' +
    '<div class="sheetbtns">' +
    '<button class="btn" id="alToggle">' + (on ? '关闭提醒' : '恢复提醒') + '</button>' +
    '<button class="btn primary" id="alSave">保存</button></div>' +
    '<p class="tip" id="alTip"></p>';
  $('sheetMask').hidden = false;
  const tip = (s) => { $('alTip').textContent = s || ''; };
  $('alToggle').addEventListener('click', () => {
    CFG.alertOn = !on;
    store.set(KEY.settings, CFG);
    $('sheetMask').hidden = true;
    renderCampus(); renderMe();
    toast(CFG.alertOn ? '已开启余额提醒' : '已关闭余额提醒');
  });
  $('alSave').addEventListener('click', () => {
    const v = Number($('alVal').value);
    // 🔴 不兜底：填了个看不懂的值就说看不懂，别悄悄当成 20
    if (!isFinite(v) || v <= 0 || v > 999) { tip('填 1 到 999 之间的数'); return; }
    CFG.alertLow = v;
    CFG.alertOn = true;
    store.set(KEY.settings, CFG);
    $('sheetMask').hidden = true;
    renderCampus(); renderMe();
    toast('余额低于 ' + v + ' 元时提醒');
  });
});

/* ---------------------------------------------------------------- 账号管理
 *
 * 用户 2026-10-22：「把 教务系统，学习通，智慧门户 这些账号统一放在 我的 页面，
 * 做成 账号管理 界面」。
 *
 * 三套账号互不通用，以前散在三个地方 —— 教务在「我的」的绑定表单里、
 * 门户在「校园」的连接卡里、学习通在「学习」页里。想改某一套，
 * 得先知道它在哪儿。集中到这一屏，只回答两件事：连没连上、怎么连/怎么断。
 *
 * 🔴 这里**不重复业务入口**：作业在「学习」，余额在「校园」。
 *    上一版「我的 → 学习通」就是因为只是个快捷方式，被用户点名删掉 ——
 *    别再往这一屏塞「查看作业」之类的按钮。
 */

/** 三套系统的状态，只在这里归一，别在渲染里各判一遍。 */
function accState() {
  const bound = !!(DATA && DATA.profile && DATA.profile.studentId);
  return {
    jw: bound ? 'on' : 'off',
    // expired = 连过、门票过期。它还认这个人（身份证在），所以算「已连接」，
    // 只是要重新验一次 —— 别显示成「没连」，那会让人以为白连了。
    portal: CAMPUS.state === 'ok' ? 'on'
      : (CAMPUS.state === 'expired' ? 'expired'
        : (CAMPUS.state === 'none' ? 'off' : 'unknown')),
    cx: CX.state === 'ok' ? 'on' : (CX.state === 'none' ? 'off' : 'unknown'),
  };
}

// 2026-11-23：江财只有两套学校系统 —— 教务（Cookie）和学习通。
// 「智慧门户」删了：那是上游学校的统一门户，江财的信息门户只服务办事入口，
// App 这边没有对接，留着这一行只会永远显示「未连接」。
const ACC_SYS = [
  { id: 'jw', k: '教务系统', host: 'jwxt.jxufe.edu.cn' },
  { id: 'cx', k: '学习通', host: 'chaoxing.com' },
];

/* 慧生活那两个账号的状态是 `/api/water/state` 给的，以前只有进「功能」页
   才会去取。账号管理现在把它们的行和别的账号摆在一起，直接点进来时
   手里没有状态 —— 不上这一刀的话，登过的人会看到「还没登录」（假话）。
   60 秒内不重复问，和别处一样。 */
let wtStateAt = 0;
async function wtStateRefresh(force) {
  if (!force && wtStateAt && (Date.now() - wtStateAt) < 60000) return;
  let st;
  try {
    st = await api('/api/water/state');
  } catch (e) {
    // 读不到就按手里已知的画（未知不许兜底成「没登录」，见 renderAccounts）
    return;
  }
  const acc = (st && st.accounts) || {};
  WT.accounts = { device: acc.device || null, score: acc.score || null };
  // U87：慧生活平时只有失败会被 api() 记下来，成功就一直「还没有记录」。
  // 这里补一笔；`ok===false` 的契约失败留给 api() 那条，别覆盖。
  if (!(st && st.ok === false)) {
    diagSet('wt', true, (acc.device || acc.score)
      ? '设备已连' + (acc.score ? ' · 积分已连' : '') : '还没登录');
  }
  wtStateAt = Date.now();
  if (CUR_PAGE === 'accounts') renderAccounts();
  else paintAccCount();     // 慧生活两个账号也算「连着」，数字要跟着变
}

/** 账号这一屏的**唯一**数据源：一行一个账号。
 *
 *  🔴 2026-11-16 用户：「账号管理为什么还是已连三个？」——他连了四个（教务、
 *     学习通、门户、财务处），「我的」那一行却写「已连 3 个」。
 *     原因是那个数字自己写死了 `['jw','cx','portal']`，和这一屏的 `rows`
 *     是**两份口径**。加财务处、加完美校园的时候，数字不会跟着动，而且不报错。
 *     ⇒ 现在两边都从这里拿。这个函数里加一行，数字自动跟着变。
 */
function accRows() {
  const st = accState();
  const p = (DATA && DATA.profile) || {};
  // 每一行的「状态文字」和「按钮文字」。unknown 不写成「没连」——
  // 还没问到和确实没连是两件事（红线：不许把未知兜底成正常/异常）。
  const say = {
    jw: st.jw === 'on'
      ? '已绑定' + (p.name ? ' · ' + p.name : '') + (p.studentId ? ' · ' + p.studentId : '')
      : '还没绑定',
    cx: st.cx === 'on'
      ? '已登录' + (CX.user ? ' · ' + CX.user : '')
      : (st.cx === 'unknown' ? '还没查过' : '还没登录'),
    portal: st.portal === 'on'
      ? '已连接' + (CAMPUS.user ? ' · ' + CAMPUS.user : '')
      : (st.portal === 'expired' ? '已连接 · 登录过期了'
        : (st.portal === 'unknown' ? '还没查过' : '还没连接')),
  };
  const act = {
    jw: st.jw === 'on' ? '解绑' : '去绑定',
    cx: st.cx === 'on' ? '断开' : '连接',
    portal: st.portal === 'on' ? '断开' : (st.portal === 'expired' ? '重连' : '连接'),
  };

  /* 六行 = 三个学校系统 + 完美校园 + 慧生活的两个账号。
   *
   * 🔴 2026-11-13 用户原话：「账号管理改回类似 3/4 的样子，惠生活的两个登录
   *    视为两个账号」。以前慧生活那两行单独占一张卡、还带一句「两个账号各管一半」，
   *    看上去像「一个东西的两个部分」；其实它们是**两个独立账号**
   *    （设备账号管接水和余额、积分账号管积分任务），各有自己的登录和退出。
   *    现在和别的账号在同一张卡里，一行一个，各登各退。
   */
  const rows = ACC_SYS.map((s) => ({
    id: s.id, k: s.k,
    on: st[s.id] === 'on', warn: st[s.id] === 'expired',
    text: say[s.id], act: act[s.id],
  }));

  // 2026-11-23：财务处这一行删了 —— 那是上游学校的「校园统一支付平台」，
  // 江财的电费 / 网费在「智慧江财」微信小程序里，没有可对接的网页接口。
  // 一行永远「还没登录」的账号比没有这一行更让人困惑。

  // 2026-11-23：完美校园那一行删了 —— 江财学生不用它，
  // 一行永远「还没登录」的账号比没有这一行更让人困惑。

  // 慧生活：两个账号，各自独立
  const wtDev = (WT.accounts && WT.accounts.device) || null;
  const wtSco = (WT.accounts && WT.accounts.score) || null;
  const wtKnown = wtStateAt > 0 || !!wtDev || !!wtSco;
  rows.push({
    id: 'wt-device', k: '慧生活 · 设备',
    on: !!wtDev,
    text: wtDev ? wtMaskPhone(wtDev.phone || '') + ' · 已登录'
                : (wtKnown ? '还没登录 · 接水、余额要用它' : '还没查过'),
    act: wtDev ? '退出' : '登录',
  });
  // 财务处那行整行也能点（2026-11-16）：用户在那儿看到「已连接」，下一步
  // 想看的是欠费和用电明细，不是另一个「断开」按钮。按钮仍然只管断开。
  rows.push({
    id: 'wt-score', k: '慧生活 · 积分',
    on: !!wtSco,
    text: wtSco ? wtMaskPhone(wtSco.phone || '') + ' · 已登录'
                : (wtKnown ? '还没登录 · 积分、签到要用它' : '还没查过'),
    act: wtSco ? '退出' : '登录',
  });

  // 住理生活（2026-11-24 U75）：用户「账号管理里面新增一个住理生活」。
  // 它和上面两个慧生活账号一样是**独立账号**（住理自己的），只是用来读账单。
  // 🔴 密码不落盘，会话过期要重登 —— 所以这里也必须有「退出」这一下，
  //    否则用户换号时只能清缓存。
  const zlS = zlSess();
  rows.push({
    id: 'zl-account', k: '住理生活',
    on: !!zlS,
    text: zlS ? ((zlS.phone ? wtMaskPhone(zlS.phone) : '') + ' · 已登录')
              : '还没登录 · 读账单要用它',
    act: zlS ? '退出' : '登录',
  });

  return rows;
}

/** 把「已连 N 个」写上去。和账号页用**同一份** `accRows()`。
 *
 *  🔴 `warn` 也算「连过」：门户过期时账号页写的就是「已连接 · 登录过期了」，
 *     财务处读不出来那行也写着「记得你登过」。数字跟着这一屏的写法走，
 *     否则同一屏会出现「七行里四行说连着、摘要说三个」。
 *  🔴 0.38.0：原来写「已连 N / 3」，用户 2026-11-01 指出那看着像账号上限
 *     ⇒ 去掉分母。0 个时别写「已连 0 个」，那是句废话。
 */
function paintAccCount() {
  const el = $('meAccounts');
  if (!el) return;
  const nAcc = accRows().filter((r) => r.on || r.warn).length;
  el.textContent = nAcc ? ('已连 ' + nAcc + ' 个') : '还没连';
}

function renderAccounts() {
  const rows = accRows();
  $('accList').innerHTML = rows.map((r) => {
    // 一条一个状态记号：小圆点 + 墨色文字。不用彩色胶囊 ——
    // 六行里有一半是「连着的」，彩色会把这一屏染成花布。
    const quiet = r.act === '解绑' || r.act === '断开' || r.act === '退出';
    // U89：不再把「上次失败」画成红字 —— 用完就断开是这些接口的正常现象
    //（教务每次同步完都断），一行红字只会让人以为账号出了问题。
    return '<div class="acc-row" data-row="' + r.id + '">' +
      '<div class="acc-main">' +
      '<span class="acc-k">' + esc(r.k) + '</span>' +
      '<span class="acc-s"><i class="acc-dot' + (r.on ? ' on' : (r.warn ? ' warn' : '')) +
      '"></i>' + esc(r.text) + '</span>' +
      '</div>' +
      (r.act ? '<button class="acc-act' + (quiet ? ' quiet' : '') +
        '" data-acc="' + r.id + '">' + r.act + '</button>' : '') +
      '</div>';
  }).join('');
  // U94：诊断行删掉 —— 用户拍板「这个东西没有用」。账号页只剩六行账号，
  // 谁连着谁断着看圆点就够了。
  // 在这一屏登 / 断之后，「我的」那个数字也要跟着变（它就在上一页上，
  // 不刷的话退回去看到的是改动前的数）。
  paintAccCount();
}

$('accList').addEventListener('click', (e) => {
  const b = e.target && e.target.closest ? e.target.closest('[data-acc]') : null;
  if (!b) {
    // 财务处那行**整行可点**：点内容看欠费和明细，点右边按钮才断开。
    // 🔴 按钮优先判（上面那道 if）—— 点「断开」时不能顺手把明细弹出来。
    const row = e.target && e.target.closest ? e.target.closest('[data-row="cw"]') : null;
    if (row) cwOpenMine();
    return;
  }
  const who = b.dataset.acc;
  if (who === 'zl-account') {
    // 住理（U75）：已登录 → 退出；没登录 → 就地登（同慧生活那两行的手感）。
    if (zlSess()) {
      zlLogout();
      renderAccounts();
      renderLifeWidgets();
      toast('已退出住理账号');
    } else {
      zlLoginFlow().then(() => {
        renderAccounts();
        renderLifeWidgets();
      });
    }
    return;
  }
  if (who === 'wt-device' || who === 'wt-score') {
    // 已登录 → 退出；没登录 → 就地展开登录表（和以前那两个按钮同一个动作）
    wtAccTap(who === 'wt-score' ? 'score' : 'device');
    return;
  }
  if (who === 'jw') {
    // 未绑定时没有可解绑的东西 ⇒ 回「我的」让他在那张表单上绑
    if (accState().jw === 'on') unbindJw(); else switchTab('me');
    return;
  }
  if (who === 'cx') {
    if (CX.state === 'ok') { cxDisconnect().then(renderAccounts); return; }
    // 连接 = 去「学习」页的学习通段填账号。不在这儿再放一个登录表单 ——
    // 两个表单就是两套校验，改一处必漏一处（cxPaintLogin 已经踩过）。
    switchTab('exams');
    // 学习通落在导航条的第一格
    CFG.examView = 'cx';
    store.set(KEY.settings, CFG);
    renderExamView();
    return;
  }
  if (who === 'portal') {
    if (CAMPUS.state === 'ok') { unbindPortal(); return; }
    openPortalSheet();     // expired 也是这条路：重连只要一道验证码
  }
  if (who === 'cw') {
    // 已连接 → 断开（清掉本机存的财务处凭据）；没连 → 就地登录。
    // 🔴 不进另一屏：账号管理这一屏的目标就是「在这儿把账号管完」。
    if (CW.on) { cwDisconnect().then(renderAccounts); return; }
    cwLoginSheet(CW.broken ? '本机存着上次的登录，这次读不出来，请重新登录。' : '');
    return;
  }
  return;
});

$('rowAccounts').addEventListener('click', () => switchTab('accounts'));

/* ------------------------------------------------- 完美校园（校园卡，v15）
 *
 * 这里只做一件事：用**用户自己的账号**登一次，把「我是谁」显示出来。
 * 余额和流水不走这条路 —— 完美校园的账目接口没有公开，靠猜找不到；
 * 账单在通知里（消费/充值都会推一条，带金额和余额），见公告页那块。
 *
 * 🔴 网页版（浏览器）没有 window.Android ⇒ NativeApi.wx.state() 返回 null，
 *    整张卡片直接不显示。不能显示成「没登录」，那会让浏览器用户
 *    去点一个永远登不上的表单。
 */
function wxApi() {
  // 🔴 必须走 window.NativeApi 并判空：网页版里 native.js 整块**不执行**
  //    （它开头就是 `if (!window.Android) return;`），`NativeApi` 这个标识符
  //    根本不存在 —— 直接写 `NativeApi.wx` 会抛 ReferenceError，
  //    连带把 renderAccounts 一起打断，「账号」页在浏览器里就是白屏。
  const n = window.NativeApi;
  return (n && n.wx) ? n.wx : null;
}

/** 完美校园那一行现在是什么状态。
 *
 *  返回 null = 这个壳没有账号能力（网页版 / 老 APK）。这时那一行**仍然要画**，
 *  只是不给按钮、写「要在手机上登录」—— 不能放一个点了没反应的「登录」，
 *  更不能整行藏起来（网页版和 App 的页面高度就一样了，`check_one_screen`
 *  量到的才是真机的高度）。
 */
function wxRow() {
  const api = wxApi();
  // 🔴 判空不够，还要判**方法在不在**（2026-11-16）：老壳 / 测试替身里
  //    `NativeApi.wx` 可能是个 {}，直接 `api.state()` 会抛
  //    「api.state is not a function」，整屏账号管理跟着崩。
  //    而 `paintAccCount()` 每次都要过这里，等于把「我的」页也拖下水。
  const st = (api && typeof api.state === 'function') ? api.state() : null;
  if (!st) return { on: false, text: '要在手机上登录', act: '' };
  if (!st.on) return { on: false, text: '还没登录', act: '登录' };
  // 学号也摆出来：这是「真登上了」最直接的一条证据 ——
  // 只写一个名字的话，用户没法确认它拿到的是不是他那个人。
  return { on: true,
           text: '已登录' + (st.name ? ' · ' + st.name : '') +
                 (st.stuNo ? ' · ' + st.stuNo : ''),
           act: '查看' };
}

/* ---------------- 顶部两张小卡：饮水 / 宿舍电费（2026-11-16） ----------------
 *
 * 2026-11-13 这里原本是「饮水 / 校园卡」，用户 2026-11-16 换掉了右边那张：
 *   「把功能页面顶部那个校园卡余额默认隐藏在其他地方吧，太没用了，
 *     在酱菜通登录完美校园会和官方 APP 抢登录，把那个位置换成宿舍电费」。
 * ⇒ 校园卡入口只剩「我的 → 账号管理 → 完美校园」那一行（点「查看」进弹层），
 *   而且进页面时**不再自动查余额** —— 完美校园单会话，查一次就把用户手机上
 *   官方 App 顶下去。
 *
 * 🔴 这两张是**入口**，不是账本：一眼看到两个钱包各剩多少，点哪张进哪边。
 *    所以余额只在卡上写一个数，明细一律进弹层 —— 功能页已经很长，
 *    把消费记录再铺一张卡上去，用户又要滑三屏。
 * 🔴 完美校园的余额**当场查**、查完缓存 10 分钟：钱会变，缓存太久就是假话；
 *    但每次进页面都打一次接口也没必要（学校那边一次要一两秒）。
 * 🔴 查不到绝不写 ¥0.00，写「点开查看」/「没读到」。
 */
const WXC = { bal: null, err: '', at: 0, busy: false, tried: false };
const WXC_TTL = 10 * 60 * 1000;

/** 金额统一两位小数。原生的余额可能是个字符串（"123.4"），别 toFixed 到崩溃。 */
function money2(v) {
  const n = Number(v);
  return (isFinite(n) ? n : 0).toFixed(2);
}

function paintMiniWallets() {
  const wv = $('mcWaterV');
  if (!wv) return;
  const ws = $('mcWaterS');

  // ---- 饮水（慧生活798 的饮水钱包）----
  if (typeof WT.bal === 'number' && isFinite(WT.bal)) {
    wv.textContent = '¥' + WT.bal.toFixed(2);
    wv.className = 'mc-v';
    // 副标题写「多久之前更新的」——这个数是当场读回来的，不是存下来的，
    // 用户得知道它有多新。没读过就退回说这里点开是什么。
    ws.textContent = WT.loadedAt
      ? '接水 · ' + agoText(WT.loadedAt / 1000) + '更新'
      : '接水 · 消费记录';
  } else {
    // 「没登录」和「登录了但没读到」是两件事，该做的事相反。
    // 🔴 这里看的是**设备账号**（余额属于设备那个账号），不是「两个里有一个」：
    //    只登了积分账号时余额当然读不出来，但那是「没登这个账号」——
    //    要说「登录后看余额」，不能说「没读到」（用户会去刷新，回来还是空）。
    const dev = !!(WT.accounts && WT.accounts.device);
    wv.textContent = dev ? '没读到' : '未登录';
    wv.className = 'mc-v unknown';
    ws.textContent = dev ? '点开重试' : '登录后看余额';
  }
  // 2026-11-24：原来这里还有一张「电费·网费 / 智慧江财」小卡，
  // 用户说不属于慧生活这一栏，整张删了 —— 那格本来也不请求后端，只是指路。
}

/** 查一次校园卡余额（带缓存）。force=true 时无视缓存。 */
async function wxCardLoad(force) {
  const api = wxApi();
  if (!api || typeof api.card !== 'function') return;
  const st = api.state();
  if (!st || !st.on) { WXC.bal = null; WXC.err = ''; paintMiniWallets(); return; }
  if (WXC.busy) return;
  if (!force && WXC.tried && (Date.now() - WXC.at) < WXC_TTL) return;
  WXC.busy = true;
  try {
    const r = await api.card();
    WXC.tried = true;
    WXC.at = Date.now();
    if (r && r.ok) {
      const n = Number(r.balance);
      WXC.bal = isFinite(n) ? n : null;
      WXC.err = isFinite(n) ? '' : '余额那边回的不是数字';
    } else {
      WXC.bal = null;
      WXC.err = (r && r.msg) || '余额没查到';
    }
  } catch (e) {
    WXC.tried = true;
    WXC.at = Date.now();
    WXC.bal = null;
    WXC.err = (e && e.message) || '余额没查到';
  }
  WXC.busy = false;
  paintMiniWallets();
  // 弹层如果正开着，把里面的余额也刷成同一个数（别一处新一处旧）
  const v = $('wxBalV');
  if (v) {
    v.textContent = (typeof WXC.bal === 'number') ? '¥ ' + money2(WXC.bal) : '查不到';
    const tip = $('wxBalTip');
    if (tip && WXC.err) { tip.textContent = WXC.err; tip.hidden = false; }
  }
}

if ($('mcWater')) {
  $('mcWater').addEventListener('click', () => {
    // 还没登慧生活 → 直接把登录卡滚到眼前（那一块里写着去哪登）；
    // 登了就把「消费记录」那一行滚过来 —— 余额已经在这张卡上了，
    // 点开的下一步永远是「这个月花了多少」，不是再看一眼同一个数。
    const target = ($('waterOn') && !$('waterOn').hidden)
      ? ($('wtBillOpen') || $('waterOn')) : $('wtNeedLogin');
    if (target && target.scrollIntoView) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
}
/** 完美校园登进去之后能干什么。
 *
 *  🔴 只在那行写「已登录」等于什么也没给 —— 用户会问「然后呢」。
 *     这一层回答三件事：我是谁（学号/学校/班级）、卡里还剩多少钱、
 *     消费提醒在哪儿看。
 *
 *  🔴 余额是**当场查**的，不是登录时存下来的数：钱会变，存下来的那个数
 *     第二天就是假话。查的过程中写「查询中…」，查不到就写查不到 + 原因，
 *     绝不拿「0.00」兜底（那会让人以为卡里没钱）。
 */
function openWxInfo() {
  const api = wxApi();
  const st = (api && api.state()) || {};
  const row = (k, v) => (v
    ? '<div class="wxr"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>' : '');
  // 消费记录：完美校园自己推的校园卡通知（消费 / 充值）。
  // 🔴 原文照抄，不解析金额 —— 各校文案不一样，抠错一个数字就是假账。
  const notes = wanxiaoNotes();
  const notesHtml = notes.length
    ? '<div class="wxnlist">' + notes.slice(0, 8).map((it) =>
        '<div class="wxn"><span class="wxn-t">' + dingWhen(it.w) + '</span>' +
        '<span class="wxn-x">' + esc(String(it.x || it.t || '')) + '</span></div>').join('') +
      '</div>'
    : '';
  $('sheetBody').innerHTML =
    '<div class="sh-title">完美校园</div>' +
    '<div class="wxbal"><span class="wxbal-k">一卡通余额</span>' +
      '<b class="wxbal-v" id="wxBalV">查询中…</b></div>' +
    '<div class="wxinfo">' +
      row('姓名', st.name) + row('学号', st.stuNo) + row('学校', st.school) +
      row('班级', st.className) +
      row('绑定手机', st.phone4 ? '尾号 ' + st.phone4 : '') +
    '</div>' +
    '<div class="sh-h2">消费记录</div>' +
    (notesHtml ||
      '<p class="tip">还没有消费记录；在完美校园开启「消费通知」、' +
      '允许通知后，消费与充值记在这里（仅本机）</p>') +
    '<p class="tip wx-note">余额来自学校的校园卡查询；消费记录来自完美校园' +
    '推送的通知，都在本机，不上传。</p>' +
    '<p class="tip" id="wxBalTip" hidden></p>' +
    '<div class="sheetbtns">' +
      '<button class="btn" id="wxOut">退出登录</button>' +
      '<button class="btn primary" id="wxOk">好</button>' +
    '</div>';
  $('sheetMask').hidden = false;

  $('wxOk').addEventListener('click', () => { $('sheetMask').hidden = true; });
  $('wxOut').addEventListener('click', () => {
    const a = wxApi();
    if (a) a.logout();
    WXC.bal = null; WXC.err = ''; WXC.tried = false;
    $('sheetMask').hidden = true;
    renderAccounts();
    paintMiniWallets();
    toast('已退出');
  });

  const tv = $('wxBalV');
  const tip = $('wxBalTip');
  const say = (v, why) => {
    if (tv) tv.textContent = v;
    if (tip && why) { tip.textContent = why; tip.hidden = false; }
  };
  if (!api || typeof api.card !== 'function') {
    say('这个版本查不了', '');
    return;
  }
  // 10 分钟内查过的直接用（同一个数，别两处显示不一样），过期就当场重查。
  if (typeof WXC.bal === 'number' && WXC.tried &&
      (Date.now() - WXC.at) < WXC_TTL) {
    say('¥ ' + money2(WXC.bal), WXC.err);
    return;
  }
  wxCardLoad(true).then(() => {
    // wxCardLoad 自己会把结果写进 #wxBalV / #wxBalTip；这里只兜它没写的情形
    if (tv && tv.textContent === '查询中…') {
      say(typeof WXC.bal === 'number' ? '¥ ' + money2(WXC.bal) : '查不到',
          WXC.err || '余额没查到');
    }
  });
}

/** 完美校园推来的校园卡通知（只在本机）。没有能力时回空数组。 */
function wanxiaoNotes() {
  const api = dingApi();
  if (!api) return [];
  let items = [];
  try { items = api.list() || []; } catch (e) { return []; }
  return items.filter((it) => String(it.s || '') === 'wanxiao');
}

/** 登录弹层。
 *
 *  🔴 表单为什么不摆在这一页：账号页的硬约束是「一屏装下」，只剩 20px 余量。
 *     两个输入框加一条说明是 300px，摆上去这一页就要滑 —— 而这一页是
 *     「看一眼账号状态」的地方，不是登录页。
 */
function openWxSheet() {
  // 上一次可能停在验证码那一步：倒计时器别留着，重开就是新的一张表单。
  clearInterval(wxSmsTimer);
  wxSmsTimer = null;
  // 上次没成功是卡在哪一步。放在弹层最下面一行小字：用户重开弹层时
  // 先看到它，就知道这次该改的是网络、密码，还是等我们更新 ——
  // 而不是第五次原样重输。
  const s0 = wxApi() ? wxApi().state() : null;
  $('sheetBody').innerHTML =
    '<div class="sh-title">登录完美校园</div>' +
    '<div class="sh-sub">用注册手机号登录，不保存密码。</div>' +
    // 🔴 这句是实情，也是用户 2026-11-13 问的那件事的答案：那个平台
    //    **一次只认一台设备**，两边各自登录就互相顶。不写在这儿，
    //    他只会看到「余额又查不到了」，然后去怪这个按钮。
    '<p class="tip wx-note">一次只认一台设备：这里登录，手机上会退出；' +
    '那边登录，这边需重连；两边不能同时用</p>' +
    '<label class="field"><span>手机号</span>' +
    '<input id="wxPhone" type="tel" inputmode="numeric" autocomplete="tel" maxlength="11" ' +
    'placeholder="完美校园注册的 11 位手机号"></label>' +
    '<label class="field"><span>密码</span><span class="pwdbox">' +
    '<input id="wxPwd" type="password" autocomplete="current-password" ' +
    'placeholder="完美校园的登录密码">' + pwdEyeHtml('wxPwd') + '</span></label>' +
    '<div class="sheetbtns"><button class="btn primary" id="wxLogin">登录</button></div>' +
    '<p class="tip" id="wxTip"></p>' +
    '<p class="tip wx-last" id="wxLast"></p>';
  $('sheetMask').hidden = false;
  paintWxLast(s0);

  $('wxLogin').addEventListener('click', () => {
    const phone = ($('wxPhone').value || '').trim().replace(/\s+/g, '');
    const pwd = $('wxPwd').value || '';
    const tip = $('wxTip');
    const btn = $('wxLogin');
    tip.hidden = true;
    // 🔴 11 位手机号是主路径，但完美校园也认学号。只认手机号的话，
    //    拿学号登录的人会卡在「手机号得是 11 位数字」——那句提示还暗示
    //    他填错了地方，而真正的问题是我们在门口拦了他。
    // 🔴 完美校园是**全国**的平台，账号就是它自己注册的那个手机号；
    //    学号只在学校自己的系统（教务 / 智慧门户）里存在。
    //    以前这里也放行学号，用户拿学号一试就失败，还会以为密码错了 ——
    //    在门口拦下来，比让他白撞一次风控要好。
    if (!/^1\d{10}$/.test(phone)) {
      tip.textContent = '只认它注册的 11 位手机号，学号登不了';
      tip.hidden = false;
      return;
    }
    if (!pwd) {
      tip.textContent = '密码没填';
      tip.hidden = false;
      return;
    }
    const api = wxApi();
    if (!api) {
      tip.textContent = '这个版本还不支持，更新后再试';
      tip.hidden = false;
      return;
    }
    // 防连点：完美校园有风控，同一个账号短时间连撞几次会被锁。
    btn.disabled = true;
    btn.textContent = '登录中…';
    api.login(phone, pwd).then((r) => {
      if (!r || !r.ok) {
        // 🔴 新设备：密码是对的，完美校园要一次短信验证码才认这台手机。
        //    这不是失败到尽头，是流程多一步 —— 必须当场把下一步摆出来，
        //    不然用户会把它读成「密码错了」，然后一遍遍改那个没错的密码。
        if (r && r.needSms) { wxSmsStep(phone, r.phone4, r.msg); return; }
        tip.textContent = (r && r.msg) || '登录没成功，稍后再试';
        tip.hidden = false;
        // 原生的诊断是「卡在哪一步」，和上面那句服务端原话不是一回事：
        // 一句说原因，一句说位置。两句都摆出来，下次才不用猜。
        paintWxLast(api.state());
        return;
      }
      $('sheetMask').hidden = true;
      // 🔴 必须当场重画：弹层关了但那一行还是「还没登录」的话，用户会以为没登上。
      renderAccounts();
      // 刚登上的账号第一次能查余额：清掉上次的缓存，让顶上那张卡自己补数。
      WXC.bal = null; WXC.err = ''; WXC.tried = false;
      paintMiniWallets();
      wxCardLoad(true);
      toast('登上了');
    }).catch((e) => {
      tip.textContent = (e && e.message) || '登录没成功，稍后再试';
      tip.hidden = false;
    }).then(() => {
      btn.disabled = false;
      btn.textContent = '登录';
    });
  });
}

/** 「这台手机它没见过」那一步：短信验证码。
 *
 *  完美校园按设备号认设备，第一次登录一律要验证码（2026-11-13 真账号实测：
 *  「您正在新设备上使用完美校园，请使用验证码进行验证登录」）。
 *  验证过一次之后设备号就记在原生那边，以后不再问。
 *
 *  🔴 一个按钮只许发一次：服务端对发码有日限，连点换来的不是更快，
 *     是「今天没得发了」。所以发完就 60 秒倒计时，期间按钮真的禁用。
 */
let wxSmsTimer = null;

function wxSmsStep(phone, phone4, note) {
  clearInterval(wxSmsTimer);
  wxSmsTimer = null;
  const tail = phone4 ? ('尾号 ' + phone4 + ' 的手机') : '这台手机';
  $('sheetBody').innerHTML =
    '<div class="sh-title">输入验证码</div>' +
    '<div class="sh-sub">首次登录需短信验证，验证码发至 ' + esc(tail) + '。' +
      (note ? '<br>' + esc(note) : '') + '</div>' +
    '<label class="field"><span>验证码</span>' +
    '<input id="wxSms" type="tel" inputmode="numeric" autocomplete="one-time-code" ' +
    'maxlength="8" placeholder="短信里的数字"></label>' +
    '<div class="sheetbtns">' +
      '<button class="btn" id="wxResend">重新发送</button>' +
      '<button class="btn primary" id="wxSmsGo">登录</button>' +
    '</div>' +
    '<p class="tip" id="wxTip"></p>';
  $('sheetMask').hidden = false;

  const tip = () => $('wxTip');

  const countdown = () => {
    let left = 60;
    const rb = $('wxResend');
    if (!rb) return;
    rb.disabled = true;
    rb.textContent = left + ' 秒后可重发';
    clearInterval(wxSmsTimer);
    wxSmsTimer = setInterval(() => {
      const b = $('wxResend');
      if (!b) { clearInterval(wxSmsTimer); wxSmsTimer = null; return; }
      left -= 1;
      if (left <= 0) {
        clearInterval(wxSmsTimer); wxSmsTimer = null;
        b.disabled = false;
        b.textContent = '重新发送';
      } else {
        b.textContent = left + ' 秒后可重发';
      }
    }, 1000);
  };

  const send = async () => {
    const t = tip();
    const rb = $('wxResend');
    if (t) t.hidden = true;
    if (rb) { rb.disabled = true; rb.textContent = '发送中…'; }
    try {
      const r = await wxApi().sendSms(phone);
      if (!r || !r.ok) {
        if (t) { t.textContent = (r && r.msg) || '验证码未发出，请稍后再试'; t.hidden = false; }
        if (rb) { rb.disabled = false; rb.textContent = '重新发送'; }
        return;
      }
      if (t) { t.textContent = '验证码发出去了，收到就填进来'; t.hidden = false; }
      countdown();
    } catch (e) {
      if (t) { t.textContent = (e && e.message) || '验证码没发出去'; t.hidden = false; }
      if (rb) { rb.disabled = false; rb.textContent = '重新发送'; }
    }
  };

  const go = async () => {
    const code = ($('wxSms').value || '').trim();
    const t = tip();
    const btn = $('wxSmsGo');
    if (t) t.hidden = true;
    if (!/^\d{4,8}$/.test(code)) {
      if (t) { t.textContent = '验证码是短信里那几位数字'; t.hidden = false; }
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '登录中…'; }
    try {
      const r = await wxApi().loginSms(phone, code);
      if (!r || !r.ok) {
        if (t) { t.textContent = (r && r.msg) || '验证码不对'; t.hidden = false; }
        if (btn) { btn.disabled = false; btn.textContent = '登录'; }
        return;
      }
      clearInterval(wxSmsTimer); wxSmsTimer = null;
      $('sheetMask').hidden = true;
      renderAccounts();
      WXC.bal = null; WXC.err = ''; WXC.tried = false;
      paintMiniWallets();
      wxCardLoad(true);
      toast('登上了');
    } catch (e) {
      if (t) { t.textContent = (e && e.message) || '登录没成功'; t.hidden = false; }
      if (btn) { btn.disabled = false; btn.textContent = '登录'; }
    }
  };

  const rb = $('wxResend');
  if (rb) rb.addEventListener('click', send);
  const gb = $('wxSmsGo');
  if (gb) gb.addEventListener('click', go);
  // 进来就自动发一条：用户刚点了「登录」，再让他点一次「发送」是多一下。
  send();
}

/** 把「上次卡在哪一步」写进弹层最后那行小字。没有就留空、不占位。 */
function paintWxLast(st) {
  const el = $('wxLast');
  if (!el) return;
  const last = (st && st.last) || '';
  el.textContent = last ? ('上次没成功：' + last) : '';
  el.hidden = !last;
}

$('accBack').addEventListener('click', () => switchTab('me'));

/* ---------------------------------------------------------------- 学习通
 *
 * 只读：不签到、不刷课、不自动答题、不代交。
 * 那些是学术诚信红线；而且超星是分级风控 —— 首次警告 → 冻结 24 小时 →
 * 灰名单要人工申诉。脚本化操作真会被封，所以这条路只走「读」。
 *
 * 为什么是「检查一次」而不是实时：
 *   学习通没有「一次拿全部作业」的接口，作业挂在每门课下面，一门一门来。
 *   32 门课 = 64 个请求 = 40~60 秒。手机上每次进页面都跑这个不现实，
 *   所以是「点了才查 → 结果缓存 → 写明更新于什么时候」。
 *
 * 🔴 三件事不能省：
 *   1. 某门课读不到要如实说「N 门没查到」，不能让它悄悄变成「没有作业」；
 *   2. 没有倒计时的作业**不等于**已过期（实测真有「未交但没倒计时」的）；
 *   3. 断开连接要连缓存一起清，否则换个人拿这手机还能看到你的作业。
 */
/* 学习通列表首屏铺几条。正式版是 3；插件接管后这一页由插件画，
   这个值只影响「卸载插件后」的原生页。保持与正式版一致。 */
const CX_FIRST = 3;

const CX = {
  state: null,      // null 没问过 / 'none' 没登录 / 'ok'
  user: '',
  saved: false,     // 本机存着密码
  canRelink: false, // 账号+密码都在 ⇒ 登录态过期时能一键重连，不用再输
  scan: null,       // {state:'idle'|'scanning'|'done'|'error', i, n, course, err, kind}
  data: null,       // 上次扫描结果
  // 扫描前那一份 + 「这次新查到的」key 集合。用来在列表上打「新」标。
  // 🔴 必须存在 CX 上而不是 DOM 上：cxPaint 每次重画都换掉 #cxBody 的 innerHTML，
  //    存 DOM 里的话一重画就丢（和 signOpen 同一个理由）。
  prevData: null,
  newKeys: null,
  age: -1,          // 距今多少秒。-1 = 没查过
  busy: false,
  timer: 0,
  // 上次**自动**查失败的时刻（unix 秒）。0 = 没失败过。
  // 自动查是静默的：不记这笔账的话，一次抖动会让用户每次进页面都撞一次，
  // 而他只会看到「一进这一页就转圈」，还以为是自己网络的问题。
  autoFailAt: 0,
  // 轮询的两笔账（见 CX_POLL_FAIL_MAX / CX_STUCK_MS 的注释）：
  //   pollFails —— 连续几次没拿到 /api/cx/todo，拿到一次就清零
  //   sig/sigAt —— 进度指纹，以及这个指纹第一次出现的时刻
  pollFails: 0,
  sig: '',
  sigAt: 0,
  // 签到卡的「看全部」是否展开。放在这里而不是 DOM 上：cxPaint 每次重画
  // 都会换掉 #cxBody 的 innerHTML，展开状态存在 DOM 上就丢了。
  signOpen: false,
  // 0.33.0：列表**首屏**显示几条。用户要「内容都在一页内，不用上下滑」，
  // 而这一页天生是「N 门课里的一堆待办」—— 一条 79px，十条就是 790。
  // 给前 4 条 + 一颗「还有 N 条」最诚实：默认这一屏就是最紧急的那几条。
  // 🔴 换分类 / 换分组时要重置回 CX_FIRST（见 cxBind），否则「看完了全部」
  //    的状态会漏到另一个分类里，表现是「换了筛选还是老长一页」。
  // 条数只由 CX_FIRST 决定（实测 3 条；为什么不还回 4，见它上面那段实测记录）。
  // 这里写常量不写数字：改条数只改一处，别让两个地方各说各的
  // —— 2026-11-05 发现这里原来写着「还是 4」，而常量早就是 3 了。
  showN: CX_FIRST,
  // 「已完成的」那一段是否展开。和 showN / signOpen 一样必须存在 CX 上：
  // cxPaint 每次都换掉 #cxBody 的 innerHTML，存 DOM 上会一重画就丢。
  showDone: false,
  // 「已读（左滑收起）」那一段是否展开。和 showDone 同一个理由：必须存在 CX 上。
  showRead: false,
  // 学习通收件箱（网页端那个「通知中心」）。
  //   state: '' 没拉过 / 'loading' / 'ok' / 'error'
  //   at:    上次**拿到数据**的时刻（毫秒）。用来决定要不要再拉一次 ——
  //          后端也有 5 分钟缓存，这里再挡一道，免得离开这页又回来时
  //          在同一个 5 分钟里连问好几次。
  //   open:  展开的是哪一条（下标）。-1 = 都没展开。
  mail: { state: '', list: [], unread: 0, age: -1, err: '', kind: '', at: 0, open: -1 },
  /* 随堂练习快查（0.52.3 v6）—— 只查「今天有课的那 1~3 门」的活动列表。
   * 用户 2026-11-14：「很多随堂练习只有几分钟持续时间，当场刷新完全来不及」。
   * `items` / `signs` 只放此刻**还能做**的，渲染时置顶；它**不覆盖** d.items，
   * 全量扫描那份照旧是唯一的「全量」。 */
  live: { at: 0, items: [], signs: [], checked: 0 },
};

function cxStopPoll() {
  if (CX.timer) { clearInterval(CX.timer); CX.timer = 0; }
}

/** 轮询自己判定「这一场已经废了」，就地落 error 态。
 *
 *  为什么要前端自己造一个 error、而不是等后端回一个：后端那个线程可能还在跑，
 *  只是**我们这边收不到**（切了网、后端重启了）。等下去就是无限等。
 *  落 error 之后界面才有出口 —— error 态本来就有「重新检查」按钮。
 */
function cxPollGiveUp(msg) {
  cxStopPoll();
  CX.scan = Object.assign({}, CX.scan || {}, { state: 'error', err: msg, kind: '' });
  // 账要清掉：不清的话下一次扫描还带着「已失联 3 次」/「上个钟头的指纹」，
  // 一开跑就立刻再判一次 —— 修 bug 引入一个更快的 bug。
  CX.pollFails = 0;
  CX.sig = '';
  CX.sigAt = 0;
  toast('检查失败：' + msg);
  renderMe();
  cxPaint();
}

/** 分钟数说人话：「3 天 5 小时」「2 小时 10 分钟」。null 返回空串。 */
/** 这一条还剩多少分钟 —— **现在**算，不用扫描时冻住的那个数。
 *
 *  为什么要有这个函数：列表页只给「还剩 2 小时 10 分钟」，所以扫描那一刻
 *  把它换算成绝对时间存进 endAt（后端 parse_work / parse_exam 做的）。
 *  之后一律从 endAt 现算 —— 否则缓存放两小时，界面上还写着「还剩 2 小时」，
 *  而下面那行「截止 15:40」已经过去了，两个数自己打架。
 *  没有 endAt（老缓存 / 页面没给倒计时）就退回 leftMin。
 *
 *  🔴 返回**可以是负数**（已经过点了）。以前这里夹到 0，于是过期作业显示成
 *     「还剩 不到 1 分钟」还标红 —— 明明已经交不了了，界面还在催。
 *     学习通把「已过截止」的作业在列表里多留一阵（state 还是 todo），
 *     再加上缓存放几天，这条很容易真被看到。调用方见 `over` 分支。
 */
function cxMinLeft(it) {
  if (!it) return null;
  if (it.endAt) return Math.round((it.endAt - Date.now() / 1000) / 60);
  if (it.leftMin != null) return it.leftMin;
  // 🔴 0.46.0：只有开始时间的签到，窗口用 CX_SIGN_LIVE_SEC 推出来。
  //    以前这里到 `leftMin == null` 就返回 null，于是「能签、但算不出还剩多久」
  //    的那类签到，行上什么都不写，落到「已结束」那一支去 —— 和卡头的
  //    「N 个正在进行」直接打架。判据必须和 cxSignOpen 用同一个窗口。
  if (it.kind === 'sign' && it.startAt) {
    return Math.round((it.startAt + CX_SIGN_LIVE_SEC - Date.now() / 1000) / 60);
  }
  return null;
}

function cxLeft(min) {
  if (min == null) return '';
  if (min < 1) return '不到 1 分钟';
  if (min < 60) return min + ' 分钟';
  const h = Math.floor(min / 60); const m = min % 60;
  if (h < 24) return m ? h + ' 小时 ' + m + ' 分钟' : h + ' 小时';
  const d = Math.floor(h / 24); const hh = h % 24;
  return hh ? d + ' 天 ' + hh + ' 小时' : d + ' 天';
}

/** 剩余时间**粗一档**：4 天 / 5 小时 / 20 分钟。
 *
 *  只给桌面小组件用。列表里写「4 天 22 小时」是对的（那一行有的是地方），
 *  而小组件标题行右侧只有 60dp —— 写全了会把「周三 · 3 节」挤成「周三 · 3 …」。
 */
function cxLeftShort(ms) {
  const m = Math.max(0, Math.round(Number(ms) / 60000));
  if (m < 1) return '不到 1 分钟';
  if (m < 60) return m + ' 分钟';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' 小时';
  return Math.floor(h / 24) + ' 天';
}

/** 桌面小组件标题行右侧那条作业：**最近**要交的一条。
 *
 *  🔴 只给一条：那一格只有 60dp 宽，列三条就成了一片字。
 *  🔴 排除「我交过了」和已经过点的 —— 把一条早就交了的作业挂在桌面上，
 *     比不挂更让人不放心（他会以为它一直没交）。
 *  🔴 返回 null 时 Java 那边把这一格整个藏起来，不会留下一个空的「作业」。
 */
function dueSoon() {
  const one = dueSoonList()[0];
  if (!one) return null;
  return { c: one.c, h: one.h };
}

/** 桌面上要显示的那几条提醒：**最近的一条作业** + **最近的一场考试**（2026-11-14）。
 *
 *  用户：「作业截止和考试提醒也在小组件上添加一下，注意多尺寸适配」。
 *
 *  🔴 两类各取最近的一条，不是「总体上最近的两位」：全都堆成作业的时候，
 *     考试那条永远排不进去（考试本来就少），而它恰恰是最不该错过的。
 *  🔴 排序仍然是按时间 —— 谁先到谁排前面，Java 那边照顺序画，不重排。
 *  🔴 只要还没过点、没被标成「我交过了」的。挂在桌面上一条早就交了的，
 *     比不挂更让人不放心（他会以为它一直没交）。
 */
function dueSoonList() {
  const c = store.get(KEY.due, null);
  const list = (c && Array.isArray(c.list)) ? c.list : [];
  const now = Date.now();
  let work = null, exam = null;
  list.forEach((it) => {
    const end = Number(it && it.e) * 1000;
    if (!(end > now)) return;
    if (dueMarked(it)) return;
    const rec = {
      end: end,
      k: it.k === 'exam' ? 'exam' : 'work',
      c: String(it.c || '').slice(0, 8),
      t: String(it.t || '').slice(0, 16),
    };
    if (rec.k === 'exam') { if (!exam || end < exam.end) exam = rec; }
    else if (!work || end < work.end) work = rec;
  });
  const out = [work, exam].filter(Boolean)
    .sort((a, b) => a.end - b.end)
    .map((x) => ({ k: x.k, c: x.c, t: x.t, h: cxLeftShort(x.end - Date.now()) }));
  return out.slice(0, 2);
}

/** 「上次检查距今多久」。 */
function cxAgo(sec) {  if (sec == null || sec < 0) return '没查过';
  if (sec < 60) return '刚刚';
  if (sec < 3600) return Math.round(sec / 60) + ' 分钟前';
  if (sec < 86400) return Math.round(sec / 3600) + ' 小时前';
  return Math.round(sec / 86400) + ' 天前';
}

async function cxRefresh(silent) {
  try {
    const st = await api('/api/cx/status');
    CX.state = st.linked ? 'ok' : 'none';
    CX.user = st.user || '';
    CX.saved = !!st.saved;          // 本机存着密码
    CX.canRelink = !!st.canRelink;  // 账号+密码都在 ⇒ 能一键重连
    CX.scan = st.scan || null;
    const t = await api('/api/cx/todo');
    CX.scan = t.scan || CX.scan;
    CX.data = t.data;
    CX.age = typeof t.age === 'number' ? t.age : -1;
    // 读到就用：进「学习」页这一步拿到的就是学习通缓存，课表上的刻度和
    // 两小时前的提醒都靠这份（见 dueCacheSave 的数据源说明）。
    if (CX.data) dueCacheSave(CX.data.items, 'cx');
    renderMe();
    return true;
  } catch (e) {
    if (!silent) toast('读不到学习通状态：' + e.message);
    return false;
  }
}

/** 进「学习」页时调用。
 *
 *  🔴 第一次进来才问后端（CX.state === null），之后切 tab 只重画 ——
 *     学习通一次状态查询要打两个接口，来回切 tab 打得太密不合适。
 *     想强制刷新有「重新检查」按钮。 */
async function cxEnter() {
  // 等自动检查一起做（cxAutoCheckOnTab 里包含 cxRefresh + cxAutoScan），
  // 两条路共用一份状态，别各查一遍。
  await cxAutoCheckOnTab();
  cxPaint();
}

/** 切到「学习」tab 时的自动检查入口（U67）。
 *
 *  🔴 单飞（single-flight）：cxEnter 和 switchTab 两条路都会调它；
 *     CX.state 还是 null 时 cxRefresh 要打两个接口，并发两份就变成四份。
 *     这里把那次 Promise 存下来共用，未完成期间再进来直接复用。
 *  🔴 必须在 cxRefresh 之后才判断阈值 —— CX.data.at 是「上次扫完的时刻」，
 *     读回来之前判断会一律当成「没查过」。30 分钟的判据在 cxAutoScan 里。
 */
let cxTabCheckPromise = null;
function cxAutoCheckOnTab() {
  if (cxTabCheckPromise) return cxTabCheckPromise;
  cxTabCheckPromise = (async () => {
    try {
      if (CX.state === null) await cxRefresh(true);
      return cxAutoScan();
    } finally {
      cxTabCheckPromise = null;
    }
  })();
  return cxTabCheckPromise;
}

/** 到点了就自己查一次（0.39.0）。返回是否真的发了这一趟。
 *
 *  什么时候调：进「学习」页、从后台切回「学习」页、登录/重连成功后。
 *
 *  🔴 三条不做的事：
 *    1. **不弹 toast**。自动查是背景行为，弹一次「正在查」比不查更烦；
 *    2. **不打断正在进行的扫描**（CX.busy / scan.state==='scanning' 直接返回）；
 *    3. **不动登录态**。CX.state !== 'ok' 就返回 —— 别把用户刚打开的
 *       登录表单顶掉，也别替他决定要不要登录。
 */
function cxAutoScan() {
  if (CX.state !== 'ok') return false;
  if (CX.busy) return false;
  if (CX.scan && CX.scan.state === 'scanning') return false;
  // 上次自动查失败了 ⇒ 隔 CX_AUTO_RETRY 再试，别每次进页面都撞一次
  const nowSec = Date.now() / 1000;
  if (CX.autoFailAt && nowSec - CX.autoFailAt < CX_AUTO_RETRY) return false;
  // 判据用「上次扫完的时刻」，不用 CX.age ——
  //   age 是服务端算好的「距今多少秒」，它不会随时间自己长；
  //   用户在别的页面待了两小时再回来，age 还停在两小时前的那个数，永远不会触发。
  const lastAt = CX.data && CX.data.at ? Number(CX.data.at) : 0;
  if (lastAt && nowSec - lastAt < CX_AUTO_SEC) return false;
  cxScanStart(false, false, true);
  return true;
}

function cxPaint() {
  // 插件接管了这一页 ⇒ 整页交给它画，宿主下面那套一行都不跑。
  if (plgViewOwner('cx')) { plgViewPaint('cx'); return; }
  const box = $('cxBody');
  if (!box) return;
  if (CX.state === null) {
    box.innerHTML = '<p class="tip">正在读学习通状态…</p>';
  } else if (CX.state !== 'ok') {
    cxPaintLogin();
  } else {
    cxPaintTodo();
  }
  // 顶部「正在签到」和这一页同一个数据源：画完列表顺手对一次，不会两边打架。
  renderCxSignBar();
  // 签到独立页（U122）也吃这一份数据。它在前台时就顺手重画一次 ——
  // 不然扫描／快查回来了，那一页还停在「正在查…」。
  if (CFG.examView === 'sign') signPaint();
}

/** 当前该重画哪一页。
 *  🔴 2026-11-24 U73：签到不再是独立视图，`#cxBody` 是唯一的那一页 ——
 *     以前这里要分「作业页 / 签到页」，现在只有一个目标。 */
function cxRepaint() {
  cxPaint();
}

/* ---------------- 随堂练习快查（0.52.3 v6） ----------------
 *
 * 用户 2026-11-14：「很多随堂练习只有几分钟持续时间，当场刷新完全来不及」。
 *
 * 全量扫描四十秒起步，等它回来这一节已经下课了。而随堂练习只可能出现在
 * **今天正在上的那几门课**里 —— 拿教务课表算出今天有哪几门，只对这几门问
 * 活动列表，通常 1~3 个请求、两秒内回来。这条路只在**前台**跑，不进后台。
 *
 * 🔴 不顶进度条、不写扫描缓存、不改 CX.scan：它不是一次扫描，
 *    失败了也只是「这次没赶上」，页面上的数据照旧是上一轮全量那份。
 * 🔴 一分钟最多一次（切页来回点不该变成连发请求），和收件箱那条同一套思路。
 */
const CX_LIVE_GAP = 60 * 1000;
let cxLiveBusy = false;

/** 今天有课的那几门（课名 + 老师）—— 给快查收窄范围用。
 *  周次按本机开学日算（`currentWeek`），不看门户那个坏掉的周次。 */
function cxTodayNames() {
  const wk = currentWeek();
  const day = (new Date().getDay() + 6) % 7;      // 周一 = 0
  const out = [];
  ((DATA && DATA.courses) || []).forEach((c) => {
    if (!c || !c.name || !Array.isArray(c.slots)) return;
    if (!c.slots.some((s) => Number(s && s.day) === day)) return;
    // 有周次表就按周次判，没有就当天天有课（宁可多问一门，不能漏）。
    if (Array.isArray(c.weeks) && c.weeks.length && c.weeks.indexOf(wk) < 0) return;
    out.push({ name: c.name, teacher: c.teacher || '' });
  });
  return out.slice(0, 6);
}

/** 学习通自己说「已完成」的那批，按**归一化标题**做集合。
 *
 *  🔴 为什么不用 cxItemKey：快查（`/api/cx/live`）返回的条目没有 courseId，
 *     同一个练习在快查里和在扫描结果里 key 不一样 —— 拿 key 比会永远判成
 *     「两条」，于是做完的练习照样被顶上去。标题是两边唯一的共同点。
 *  🔴 按 CX.data 缓存一次：这个集合在每次重画里要被问几十次，逐条重建
 *     是 O(n²)，列表上百条时能拖出可感的卡顿。 */
let _cxDoneTitles = null;
let _cxDoneTitlesFor = null;
function cxDoneTitleSet() {
  const d = CX.data;
  if (_cxDoneTitles && _cxDoneTitlesFor === d) return _cxDoneTitles;
  const set = new Set();
  const rows = (d && Array.isArray(d.doneItems)) ? d.doneItems : [];
  rows.forEach((it) => {
    const k = cxTitleKey(it && it.title);
    if (k) set.add(k);
  });
  _cxDoneTitles = set;
  _cxDoneTitlesFor = d;
  return set;
}

/** 这条「正在进行」的练习还能不能算「现在就要做」。
 *
 *  用户 2026-11-15：「消息里面的随堂练习，有很多已经做完了，但老师没有手动
 *  结束，这种理应不再置顶」。
 *
 *  🔴 和签到同一个形状的毛病（见 cxSignOpen 那段）：`state === 'live'` 只是
 *     **老师没点结束**，不是「我还能做」。所以三条一起判：
 *       ① 我做过（学习通说已完成 / 我自己标过 / 它已经在那批「已完成」里）
 *          ⇒ 不再顶；
 *       ② 有截止时间就按截止时间；
 *       ③ 没有截止时间、只有开始时间：练习是几分钟的事，两个小时还挂着，
 *          一定是老师忘了关 —— 那时候还写「进行中」，等于替一个已经结束的
 *          活动继续催人。
 *  ⚠️ 两头都没有时间的，照旧算「正在进行」：没有任何证据说它结束了，
 *     这时候把「不知道」说成「结束了」，会让人漏做一场真的练习。 */
const CX_QUIZ_LIVE_SEC = 2 * 3600;

function cxQuizOpen(it) {
  if (!it) return false;
  if (it.state === 'done') return false;
  if (cxMarkedDone(it)) return false;
  const k = cxTitleKey(it.title);
  if (k && cxDoneTitleSet().has(k)) return false;
  if (it.state !== 'live') return false;
  const now = Date.now() / 1000;
  if (it.endAt) return it.endAt > now;
  if (it.startAt) return (now - it.startAt) < CX_QUIZ_LIVE_SEC;
  return true;
}

/** 快查回来的这条现在还值不值得顶到最上面。
 *  🔴 `state==='live'` 是扫描那一刻的说法，可能已经过了十几分钟 ——
 *     `cxSignOpen` 那套时间判断在这里同样适用，所以带 `leftMin` 的也看一眼。
 *     30 分钟是「一节课」的量级：练习就是这个尺度，作业不是。 */
function cxLiveOpen(it) {
  if (!it) return false;
  // 签到、练习各有一套「真的还能做吗」的判据（老师忘关的、我做完了的），
  // 这里直接借用 —— 三处（快查并表、消息弹层、这里的排序）必须是同一个答案。
  if (cxKindOf(it) === 'sign') return cxSignOpen(it);
  if (cxKindOf(it) === 'quiz') return cxQuizOpen(it);
  if (it.state === 'done' || cxMarkedDone(it)) return false;
  if (it.state === 'live') return true;
  const min = cxMinLeft(it);
  return min != null && min >= 0 && min <= 30;
}

/** 把快查到的「正在进行」并到列表最前面（去重按 cxItemKey）。
 *  返回新数组，不改入参 —— 调用方拿到的 all 还要用来算计数。 */
function cxWithLive(list) {
  const arr = Array.isArray(list) ? list : [];
  const live = ((CX.live && CX.live.items) || []).filter(cxLiveOpen);
  if (!live.length) return arr;
  const seen = {};
  arr.forEach((it) => { seen[cxItemKey(it)] = 1; });
  const extra = live
    .filter((it) => !seen[cxItemKey(it)])
    // 复制一份再打标：CX.live 里那份还要用来算「还开着吗」，不改它。
    .map((it) => Object.assign({}, it, { liveNow: 1 }));
  return extra.length ? extra.concat(arr) : arr;
}

/** 签到卡也要吃到快查的结果 —— 签到和一节课同寿，全量扫描那份常常是旧的。
 *
 *  🔴 2026-11-24 U68：修「一个签到活动被查成两个」。
 *     根因：cxItemKey = kind|courseId|title，而快查（cxLiveCheck）给的行只有
 *     `course` 课程名、**没有 courseId** ⇒ 同一场签到的 key 一边是
 *     `sign|123|二维码签到`、另一边是 `sign||应用密码学 · 二维码签到`，
 *     去重失败，卡片上就并排两条一模一样的「还剩 13 分钟」。
 *     修法：签到用自己的 key —— 课程名 + 标题 + 起止时间；courseId 有就用、
 *     没有就用课程名兜底。同时在卡片渲染处再按这个 key 去重一次
 *     （cxSignCardHtml），双保险，免得别处合并也漏。
 */
function cxSignKey(it) {
  const course = (it && (it.course || it.cname)) ||
                 ((it && it.courseId != null) ? ('id:' + it.courseId) : '');
  return 'sign|' + course + '|' + ((it && it.title) || '') +
         '|' + ((it && (it.startAt || it.endAt)) || '');
}
function cxSignsWithLive(d) {
  const base = (d && Array.isArray(d.signs)) ? d.signs : [];
  const live = ((CX.live && CX.live.signs) || []);
  if (!live.length) return base;
  // 同一份数据内部先去重（全量扫描偶尔也会因多教学班返回同一场签到两次）
  const out = [];
  const seen = {};
  base.concat(live).forEach((it) => {
    const k = cxSignKey(it);
    if (seen[k]) return;
    seen[k] = 1; out.push(it);
  });
  return out;
}

/** 跑一次快查。`force` 跳过一分钟节流。 */
async function cxLiveRun(force) {
  if (CX.state !== 'ok' || cxLiveBusy) return;
  if (!force && Date.now() - (CX.live.at || 0) < CX_LIVE_GAP) return;
  const names = cxTodayNames();
  if (!names.length) return;            // 今天没课，这门课就没练习
  cxLiveBusy = true;
  // 先记时刻：失败了也别在同一分钟里反复撞（学校服务器最烦的就是这个）。
  CX.live.at = Date.now();
  try {
    const r = await api('/api/cx/live', {
      names: names,
      semester: (DATA && DATA.semester) || '',
    });
    if (r && r.ok) {
      CX.live.items = Array.isArray(r.items) ? r.items : [];
      CX.live.signs = Array.isArray(r.signs) ? r.signs : [];
      CX.live.checked = Number(r.checked) || 0;
      if (CUR_PAGE === 'exams') cxPaint();
    }
  } catch (e) { /* 快查是加分项：失败就当没查，页面照旧 */ }
  cxLiveBusy = false;
}

/* ---------------- 中国大学 MOOC（0.45.0） ----------------
 *
 * 外部平台的第二个。以后接第三个、第四个学习网站，都往 EX_VIEWS 里加一项，
 * 这一块的结构不用动 —— 这正是用户说的「以后可能会适配更多平台」。
 *
 * 🔴 登录**不做我们自己的账号密码表单**，走 App 内嵌的官方登录页。
 *    原因（2026-11-04 实测）：MOOC 走网易通行证，点「获取验证码」之前要过
 *    `captcha.reg.163.com/v2` 的滑块，脚本过不去、也不该去过 ——
 *    硬破的话某次能用、下次就失效，还会因为频繁尝试把账号弄得更麻烦。
 *    改成「打开官方网页 → 你自己登（滑块的活你来）→ App 读 cookie」，
 *    这条路和智慧门户登录是同一套机制，合法且稳定。
 *
 * ⚠️ 网页版（NATIVE=false）连不了，而且是**物理上**连不了：
 *    cookie 在浏览器里、属于 icourse163.org 这个域，电脑上的 bridge.py
 *    读不到别的域的 cookie。不是没做，是做不到 —— 界面上如实说，
 *    不许显示成「还没登录」让人以为点一下就能连。
 */
const MOOC = {
  state: null,        // null 没问过 / 'none' 没登录 / 'ok'
  user: '',
  data: null,
  age: -1,
  err: '',
  busy: false,        // 正在读课程
  showDone: false,    // 是否连「已交」的一起看
  showRead: false,    // 「已读 N 条」那一段展开没有（2026-11-23，左滑收起用）
};

const MOOC_HOME = 'https://www.icourse163.org/';
const MOOC_LOGIN = 'https://www.icourse163.org/member/login.htm';
// 超过这么久就顺手重读一次。MOOC 一门课一个请求，几秒就完，
// 不像学习通要两分钟 —— 所以这里可以积极一点。
const MOOC_STALE = 600;

/** 读登录态 + 缓存；需要时顺手扫一遍。 */
async function moocRefresh(silent, force) {
  try {
    const st = await api('/api/mooc/status');
    MOOC.state = st.linked ? 'ok' : 'none';
    MOOC.user = st.user || '';
    if (MOOC.state !== 'ok') { MOOC.data = null; MOOC.age = -1; return true; }
    // 网页版拿不到 MOOC 的 cookie，后端会明说 webOnly
    if (st.webOnly) return true;
    const t = await api('/api/mooc/todo');
    MOOC.data = t.data || null;
    MOOC.age = (typeof t.age === 'number') ? t.age : -1;
    // 和进「学习」页拿到学习通那份一样：读到就并进截止缓存（按来源分开存，
    // 见 dueCacheSave —— 两个来源谁后到都不会把对方盖掉）。
    if (MOOC.data) dueCacheSave(MOOC.data.items, 'mooc');
    if (force || !MOOC.data || MOOC.age < 0 || MOOC.age > MOOC_STALE) {
      await moocScanNow();
    }
    return true;
  } catch (e) {
    MOOC.err = e.message || String(e);
    if (!silent) toast('读不到中国大学 MOOC：' + MOOC.err);
    return false;
  }
}

/** 真的去读一遍。失败要说清是「要重新登录」还是「网络或服务端出问题」。 */
async function moocScanNow() {
  MOOC.busy = true;
  try {
    const r = await api('/api/mooc/scan', {});
    if (!r.ok) {
      if (r.needLogin) { MOOC.state = 'none'; MOOC.data = null; return false; }
      throw new Error(r.error || '读取失败');
    }
    MOOC.data = r.data || null;
    MOOC.age = 0;
    MOOC.state = 'ok';
    MOOC.err = '';
    if (MOOC.data) dueCacheSave(MOOC.data.items, 'mooc');
    return true;
  } catch (e) {
    MOOC.err = e.message || String(e);
    return false;
  } finally {
    MOOC.busy = false;
  }
}

async function moocEnter() {
  // 网页版物理上连不了（读不到浏览器里另一个域的 cookie，见 bridge.py 那段注释）。
  // 🔴 先退出去再谈读数据：不然这里会白发两条请求 ——
  //    一条问状态、一条 404，然后画出来还是同一张说明卡。
  if (!NATIVE) { moocPaint(); return; }
  if (MOOC.state === null) {
    moocPaint();                 // 先出「正在读」，别让人对着空白等
    await moocRefresh(true, false);
  }
  moocPaint();
}

function moocPaint() {
  const box = $('moocBody');
  if (!box) return;
  moocBind();
  // 网页版先说清楚做不到，别让人对着一个点不动的按钮发呆
  if (!NATIVE) { box.innerHTML = moocWebOnlyHtml(); return; }
  if (MOOC.busy) { box.innerHTML = moocBusyHtml(); return; }
  if (MOOC.state === null) {
    box.innerHTML = '<p class="tip">正在读中国大学 MOOC 的状态…</p>';
    return;
  }
  if (MOOC.state !== 'ok') { box.innerHTML = moocLoginHtml(); return; }
  box.innerHTML = moocTodoHtml();
}

function moocWebOnlyHtml() {
  return '<div class="card cx-login">' +
    '<h2 class="cx-h">中国大学 MOOC</h2>' +
    // 不说「请在手机上使用」那种打发人的话 —— 说清楚为什么，
    // 用户才知道这不是坏了。
    '<p class="cx-p">要登录才能读课程，只能在手机 App 里完成。'
    + '手机上打开「学习 → 外部平台 → 中国大学 MOOC」</p>' +
    '</div>';
}

function moocBusyHtml() {
  return '<div class="card cx-login">' +
    '<h2 class="cx-h">正在读课程…</h2>' +
    '<div class="cx-bar"><i style="width:60%"></i></div>' +
    '<p class="cx-note">请稍候…</p>' +
    '</div>';
}

function moocLoginHtml() {
  return '<div class="card cx-login">' +
    '<h2 class="cx-h">连接中国大学 MOOC</h2>' +
    '<p class="cx-p">登录一次即可查看课程和作业。</p>' +
    '<button class="btn primary block" id="moocGo">去官方页面登录</button>' +
    '<p class="cx-note">换账号请退出后重新登录</p>' +
    '</div>';
}

/** MOOC 的条目 → 学习通那套渲染要的形状。
 *
 *  🔴 借 `cxItemHtml` 而不是另写一份：那一份已经把「还剩多久 / 绝对截止时间 /
 *     过期标灰 / 分类标」都调好了，另写必然两套观感、两处 bug。
 *     这里只把 state 翻译成人话状态。 */
function moocAsCxItem(it) {
  const left = it.endAt ? Math.round((it.endAt - Date.now() / 1000) / 60) : null;
  let status = '未交';
  if (it.state === 'done') status = '已交';
  else if (it.state === 'expired') status = '已过截止';
  return {
    kind: it.kind,
    title: it.title,
    course: it.course,
    status: status,
    state: it.state,
    endAt: it.endAt,
    leftMin: left,
    url: it.url,
  };
}

function moocTodoHtml() {
  const d = MOOC.data;

  if (!d || !Array.isArray(d.items)) {
    return '<div class="card cx-login">' +
      '<h2 class="cx-h">还没读到课程</h2>' +
      '<p class="cx-p">' + (MOOC.err ? esc(MOOC.err) : '点击一次读取一次。') + '</p>' +
      '<button class="btn primary block" id="moocRe">读一次</button>' +
      '</div>';
  }

  const all = d.items;
  // 🔴 已结课那几门里的「未完成」不算待交（2026-11-23）。
  //    用户原话：「我本来没有课的，读取错误了」—— 截图里 5 门课、
  //    待交 4 条，其实是往期课的期末考试：课程窗口早关了，
  //    那几条永远停在 todo，既交不了，也不该天天顶在「待交」里。
  //    判据用课程自己的 endAt（parse_courses 给的），不猜。
  const nowSec = Math.floor(Date.now() / 1000);
  const endedCourse = {};
  (d.courses || []).forEach((c) => {
    if (c && c.name && c.endAt && c.endAt < nowSec) endedCourse[c.name] = 1;
  });
  const inEnded = (it) => !!(it && it.course && endedCourse[it.course]);

  const todo = all.filter((it) => it.state === 'todo' && !inEnded(it));
  const over = all.filter((it) => it.state === 'expired');
  const done = all.filter((it) => it.state === 'done');
  const oldPast = all.filter((it) => it.state === 'todo' && inEnded(it));

  let html = '<div class="card cx-login">' +
    '<h2 class="cx-h">中国大学 MOOC' +
      (MOOC.user ? '<span class="cx-note"> · ' + esc(MOOC.user) + '</span>' : '') +
    '</h2>' +
    '<p class="cx-p">' +
      (d.courses ? d.courses.length + ' 门课 · ' : '') +
      '待交 ' + todo.length + ' 条' +
      (over.length ? ' · 已过截止 ' + over.length + ' 条' : '') +
      ' · 已交 ' + done.length + ' 条' +
    '</p>' +
    (MOOC.age >= 0
      ? '<p class="cx-note">' +
        timeAgo(Math.floor(Date.now() / 1000) - MOOC.age) + '</p>' : '') +
    (oldPast.length
      ? '<p class="cx-note">另有 ' + oldPast.length + ' 条往期考试未参加。</p>' : '') +
    (d.failed && d.failed.length
      ? '<p class="cx-note">有 ' + d.failed.length + ' 门课没读到：' +
        esc(d.failed.map((x) => x.course).join('、')) + '</p>' : '') +
    '<div class="cx-acts">' +
      '<button class="btn primary" id="moocRe">重新读一次</button>' +
      // 🔴 两颗按钮在 .cx-acts 里是 flex:1 1 0，360dp 上各分到 ~135px。
      //    「连已交的一起看」7 个字装不下，会折成两行（截图里就是
      //    「连已交的一起」/「看」）。这里压到 5 个字，两种状态都刚好一行。
      '<button class="btn" id="moocDone">' +
        (MOOC.showDone ? '只看没交的' : '算上已交的') + '</button>' +
    '</div>' +
    '</div>';

  const picked = MOOC.showDone ? all.slice() : todo.concat(over);
  // ---- 已读（左滑收起）和没读的分开（2026-11-23）----
  // 和学习通那边同一套：滑走的不是删掉，下面留一行「已读 N 条 · 点开看」。
  const readItems = picked.filter((it) => cxIsRead(it));
  const items = picked.filter((it) => !cxIsRead(it));
  if (!items.length) {
    html += '<div class="card cx-login"><p class="cx-p">' +
      (!picked.length
        ? (all.length ? '该交的都交了。' : '这几门课暂时没有作业和测验。')
        : '都收起来了，下面「已读」里能找回来。') +
      '</p></div>';
  } else {
    // 按紧急程度排；已交的沉到最后，不跟没交的抢注意力。
    const rank = (x) => (x.state === 'done' ? 1 : 0);
    items.sort((a, b) => (rank(a) - rank(b)) || ((a.endAt || 1e12) - (b.endAt || 1e12)));
    html += '<div class="cx-list">' +
      items.map((it) => cxItemHtml(moocAsCxItem(it), true, true)).join('') +
      '</div>';
  }
  if (readItems.length) {
    html += '<button class="cx-more cx-donemore" id="moocReadMore">' +
      (MOOC.showRead
        ? '收起已读的 ' + readItems.length + ' 条'
        : '已读 ' + readItems.length + ' 条 · 点开看') + '</button>';
    if (MOOC.showRead) {
      html += '<div class="cx-list cx-list-page cx-donelist cx-readlist">' +
        readItems.map((it) => cxItemHtml(moocAsCxItem(it), true, true, true)).join('') + '</div>' +
        '<button class="cx-more" id="moocReadAll">全部放回来</button>';
    }
  }
  return html;
}

function moocBind() {
  const box = $('moocBody');
  if (!box || box.dataset.moocBound) return;
  box.dataset.moocBound = '1';
  // 左滑「已读」：和学习通共用同一份手势（2026-11-23）。
  bindSwipeRead(box, moocPaint);
  box.addEventListener('click', async (e) => {
    // 刚左滑过的那一下不当成「点开课程」
    if (Date.now() - cxReadSwipeAt < 400) {
      e.preventDefault(); e.stopPropagation(); return;
    }
    // 「已读 N 条」展开 / 「全部放回来」
    const rd = e.target.closest ? e.target.closest('#moocReadMore,#moocReadAll') : null;
    if (rd) {
      if (rd.id === 'moocReadAll') {
        cxReadClear();
        toast('已读的都放回列表了');
      } else {
        MOOC.showRead = !MOOC.showRead;
      }
      moocPaint();
      return;
    }
    const btn = (e.target.closest ? e.target.closest('#moocGo,#moocRe,#moocDone') : null);
    if (btn) {
      if (btn.id === 'moocGo') {
        // 🔴 必须在这个 App 自己的网页里登录：登录态就是它的 cookie 罐，
        //    甩到系统浏览器去登，我们一点都读不到（2026-11-04 实测）。
        // 🔴 调的是 window.NativeApi：NATIVE 只是个布尔（见文件开头），
        //    写成 NATIVE.openWeb 会直接 TypeError —— 点一下什么都没发生。
        const api0 = window.NativeApi;
        if (!api0 || typeof api0.openWeb !== 'function') {
          toast('这个版本的 App 打不开内置网页，请更新后再试');
          return;
        }
        api0.openWeb(MOOC_LOGIN, '登录中国大学 MOOC', false);
        toast('登录完成后回到这个页面，会自动读');
        return;
      }
      if (btn.id === 'moocDone') {
        MOOC.showDone = !MOOC.showDone;
        moocPaint();
        return;
      }
      moocPaint();                       // 先切成「正在读」
      const ok = await moocScanNow();
      if (!ok && MOOC.err && MOOC.state === 'ok') toast(MOOC.err);
      moocPaint();
      return;
    }
    // 点条目 → 在 App 内打开那门课的作业页
    const it = (e.target.closest ? e.target.closest('.cx-item[data-url]') : null);
    if (it) {
      const u = it.getAttribute('data-url');
      if (u && window.NativeApi && typeof window.NativeApi.openWeb === 'function') {
        window.NativeApi.openWeb(u, it.getAttribute('data-title') || '中国大学 MOOC', false);
      }
    }
  });
}

// -- 未登录 --------------------------------------------------------
//
// 这里只在**从来没连过**时出现（后端的 linked 就是「本机有没有存过凭证」）。
// 「连过但登录态过期」不走这里，走 cxPaintTodo 里的「重连」按钮 ——
// 那种情况下账号密码都还在本机，让人再输一遍正是用户 2026-10-22 抱怨的事。

function cxPaintLogin() {
  $('cxBody').innerHTML =
    '<div class="card cx-login">' +
    '<h2 class="cx-h">连上学习通</h2>' +
    // 0.39.1：原来是「用你自己的账号。只读作业和截止时间 —— 不签到、不刷课、
    //    不自动答题、不代交。」那串排比是**写给我们自己安心**的，
    //    用户只需要知道一件事：登进去能看到作业，别的不会发生。
    '<p class="cx-p">只读作业和截止时间，不代交、不刷课</p>' +
    // 学习通也是**全国**的平台，账号是你在超星注册的那个手机号 ——
    // 学号只在学校自己的教务里有。写清楚，省得用户拿学号白试一次。
    '<p class="cx-p cx-hint">账号是你在学习通绑定的手机号，不是学号。</p>' +
    '<label class="field"><span>手机号</span>' +
    '<input id="cxUser" type="text" inputmode="numeric" autocomplete="username" ' +
      'placeholder="学习通绑定的手机号"></label>' +
    '<label class="field"><span>密码</span><span class="pwdbox">' +
    '<input id="cxPass" type="password" autocomplete="current-password" ' +
      'placeholder="学习通密码">' + pwdEyeHtml('cxPass') + '</span></label>' +
    pwdHelpHtml('cx') +
    '<button class="btn primary block" id="cxGo">连上</button>' +
    // 0.39.1：原来是「密码只用来换一次登录凭证，之后和门户密码一样加密存在
    //    这台手机里。存住以后登录态过期，点一下「重连」就行，不用再输。」
    //    —— 三句话说了一件事，还夹着「登录凭证」这种词。
    '<p class="cx-note" id="cxTip">密码仅存本机</p>' +
    '</div>';

  // 出错时把这行变红。默认是灰色说明 —— 一进来就红着，像在报错。
  const tip = (s, bad) => {
    const t = $('cxTip');
    if (!t) return;
    t.textContent = s || '';
    t.classList.toggle('err', !!bad);
  };

  const go = async () => {
    const user = ($('cxUser').value || '').trim();
    const pass = $('cxPass').value || '';
    // 密码可以留空（后端会用本机存的那份），账号必须填 ——
    // 后端要拿账号核对「存着的密码是不是这个人的」，对不上直接拒。
    if (!user) { tip('手机号要填', true); return; }
    if (!pass) { tip('密码要填', true); return; }
    const btn = $('cxGo');
    btn.disabled = true;
    btn.textContent = '连着…';
    tip('正在登录…');
    try {
      const r = await api('/api/cx/login', { user: user, pass: pass });
      if (!r.ok) {
        // 🔴 不重试：重试会把超星的 needVcode 撞成 1，之后要人做滑块
        tip(r.error || '登录没成功', true);
        if (r.pwdStale) CX.saved = false;
        btn.disabled = false;
        btn.textContent = '连上';
        return;
      }
      CX.state = 'ok';
      CX.user = r.user || user;
      CX.saved = true;
      CX.canRelink = true;    // 刚存下的账号+密码，下次过期能一键重连
      // 密码没存住要说出来 —— 静默失败的话，用户只会觉得「怎么又要输」
      if (r.saved) toast('连上了，但密码没能存下来（' + r.saved + '），下次还要再输一次');
      renderMe();
      cxPaint();
      // 连上就直接查一次，省得用户再点一下
      cxScanStart();
    } catch (e) {
      tip('登录出错：' + e.message, true);
      btn.disabled = false;
      btn.textContent = '连上';
    }
  };
  $('cxGo').addEventListener('click', go);
  $('cxPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
}

// -- 已登录：待办 --------------------------------------------------
//
// 两种看法，用户 2026-10-22 的原话：
//   「可以按照课程单独看其信息，也可以直接看所有课程的作业和考试，
//     按照结束时间快慢（也就是紧急程度）排序」
// ⇒ 「按紧急度」= 所有课混在一起，最急的排最前；
//    「按课程」= 先按课分堆，堆内部照样按急的排，堆之间按「这堆里最急的那条」排。
//    选哪个记进 CFG（cxGroup），下次进来还是那个。

// -- 分类（作业 / 考试 / 签到 / 讨论 / 通知）------------------------
//
// 用户 2026-10-22 的原话：
//   「学习通的作业信息也分成几种，比如主题讨论，签到信息，作业，考试」
// 后端给每条都打了 kind（见 mobile/chaoxing.py 的 KIND_BUCKET），
// 这里只负责筛选和显示。🔴 顺序和中文名跟后端 KIND_ORDER / KIND_NAME 对齐，
// 两边各写一份会漂移 —— 改一处记得搜另一处。

// 「练习」是 0.39.0 加的：随堂练习（type 42）和互动练习（68）以前落在「其他」里，
// 和「白板 / 教案 / PDF 文档」挤同一格 —— 那格是垃圾桶，真正的任务淹在里面
// 等于没提示。用户 2026-11-01 原话：「还很容易错过作业和考试，还有随堂练习」。
const CX_KINDS = ['work', 'exam', 'quiz', 'sign', 'topic', 'notice', 'other'];
const CX_KIND_NAME = {
  work: '作业', exam: '考试', quiz: '练习', sign: '签到',
  topic: '讨论', notice: '通知', other: '其他',
};

/** 一条属于哪类。
 *  🔴 0.12 及以前的数据没有 kind 字段（那时只有作业），兜底成 work ——
 *     兜成 other 会让老数据全跑到「其他」里，看着像坏了。 */
function cxKindOf(it) {
  const k = it && it.kind ? String(it.kind) : 'work';
  return CX_KINDS.indexOf(k) >= 0 ? k : 'other';
}

function cxKindCounts(items) {
  // 🔴 2026-11-09：以前这里手写 `{work:0, exam:0, sign:0, topic:0, notice:0, other:0}`
  //    —— **少了 quiz**。于是 `m['quiz'] += 1` 是 `undefined + 1` = NaN，
  //    而 NaN 在 `if (!c[k]) return;` / `counts[k] > 0` 里都是假 ⇒
  //    「练习」那颗药丸永远不出现，用户点不进随堂练习。
  //    这就是「学习通看不到随堂练习」的直接原因。
  //    以后加分类只改 CX_KINDS 一处，这个表自己跟着长，不会再漏。
  const m = {};
  CX_KINDS.forEach((k) => { m[k] = 0; });
  (items || []).forEach((it) => { m[cxKindOf(it)] += 1; });
  return m;
}

/** 当前选的分类。选了个已经没数据的（比如重查后考试都考完了）就退回「全部」。 */
function cxKindFilter(items) {
  const want = CFG.cxKind || 'all';
  if (want === 'all') return 'all';
  // 🔴 2026-11-28 U122：签到这颗药丸撤了 —— 签到有自己的整页（和学习通并列）。
  //    老配置里存过 cxKind='sign' 的人（U73~U121 之间选过那颗），进来一律落回
  //    「全部」，不然会停在一个再也点不出来的空视图上。
  if (want === 'sign') return 'all';
  const c = cxKindCounts(items);
  return (c[want] || 0) > 0 ? want : 'all';
}

/** 一场签到现在还能不能签。
 *
 *  `state` 是**扫描那一刻**学习通给的说法；时间和「签没签过」才是硬证据 ——
 *  缓存放一天，昨天那场签到还写着 live。卡片和顶部那句「签到在进行」
 *  必须用同一个判据，否则会一个说「正在进行」一个说「都清了」。
 *
 *  🔴 0.44.0：老师没点「结束」的签到要当成已结束。
 *     用户 2026-11-03：「有些签到似乎老师并没有截止，但事实上已经没用了
 *     或者签过了，应当视为已结束」。截图里那张卡的标题写着「1 个正在进行」，
 *     下面唯一一行却写着「已结束」—— 两句话自相矛盾，因为标题只看了
 *     `state === 'live'`，而那一行没有时间可用，落到了「已结束」。
 *     现在三条一起判，标题和行、顶部和卡片都用同一个答案：
 *       ① 已经签过的（signed === true）不算「正在进行」—— 签不了第二次，
 *          摆在「正在进行」里只会让人以为还有事没做；
 *       ② 有开始时间、但已经过去 CX_SIGN_LIVE_SEC 的，算结束。签到是当堂
 *          的事，过了一上午还挂着「进行中」，是老师忘了关；
 *       ③ 连开始时间都没有的一场 live，也不算能签 —— 没有任何证据说明
 *          它还没结束，这时候说「正在进行」就是把「不知道」说成了「知道」。
 *     ⚠️ 只有 endAt 的仍然照 endAt 判（那是老师真设了截止时间）。
 */
const CX_SIGN_LIVE_SEC = 4 * 3600;

function cxSignOpen(it) {
  if (!it) return false;
  // ① 签过了就是签过了。`signed` 认不出来时是 null，不能当成 false。
  if (it.signed === true) return false;
  // 🔴 只认 live。`pending`（未开始）**不算可签** —— 还没开始就点不进去，
  //    给一个「去签到」箭头等于给一个点开是空页面的按钮。
  //    （而且 showNotStartedActive=0 让 pending 压根不会返回，见 chaoxing.py。）
  if (it.state !== 'live') return false;
  const now = Date.now() / 1000;
  // 有终点就按终点算。这是唯一一个老师亲口设过的边界。
  if (it.endAt) return it.endAt > now;
  // ② 没有终点、只有起点：从起点起算一个「签到窗口」。
  if (it.startAt) return (now - it.startAt) < CX_SIGN_LIVE_SEC;
  // ③ 两头都没有：没有证据 ⇒ 不算能签。
  return false;
}

/** 学习页顶部那条「正在签到」（2026-11-28 U121）。
 *
 *  用户两句话：「签到……提到学习页顶部」「有签到就提醒」。
 *  数据不另打请求 —— 用的就是全量扫描 + 快查合并后的 signs，判据也复用
 *  cxSignOpen，所以**这条和签到卡永远说同一句话**。以前签到这块最常见的 bug
 *  就是两套判据打架（卡片说「1 个正在进行」、行里写「已结束」），别再开第二套。
 *
 *  🔴 只说不做：点它 = 点签到卡里那一行，打开学习通原页，自己签。
 *     不伪造位置、不代签、不碰验证码 —— 理由见 cxSignCardHtml 顶部那段。
 */
function cxSignLiveNow() {
  if (!CX.data || CX.state !== 'ok') return [];
  let list = [];
  try { list = cxSignsWithLive(CX.data); } catch (e) { list = []; }
  const seen = {};
  return (Array.isArray(list) ? list : []).filter((it) => {
    if (!cxSignOpen(it)) return false;
    const k = cxSignKey(it);
    if (seen[k]) return false;
    seen[k] = 1;
    return true;
  });
}

function renderCxSignBar() {
  const el = $('cxSignBar');
  if (!el) return;
  // 只在「学习通 / 作业」两屏出现：MOOC 和成绩跟签到没关系；
  // 签到那一页本身满页都是签到，再顶一条就是同一句话说两遍（U122）。
  const v = CFG.examView || 'cx';
  const live = (v === 'cx' || v === 'work') ? cxSignLiveNow() : [];
  if (!live.length) {
    if (!el.hidden) { el.hidden = true; el.innerHTML = ''; }
    return;
  }
  const it = live[0];
  const min = cxMinLeft(it);
  const left = (min != null && min >= 0) ? '还剩 ' + cxLeft(min) : '';
  const rest = live.length > 1 ? '还有 ' + (live.length - 1) + ' 个' : '';
  const tail = [left, rest].filter(Boolean).join(' · ');
  // 「签到」这两个字不重复写：标题已经写了，课程名后面的那半截就是它的名字。
  const name = it.course
    ? it.course + (it.title && it.title !== '签到' ? ' · ' + it.title : '')
    : (it.title || '签到');
  el.innerHTML =
    '<span class="cx-signbar-hd">正在签到</span>' +
    '<span class="cx-signbar-tx">' + esc(name) + '</span>' +
    (tail ? '<span class="cx-signbar-lt">' + esc(tail) + '</span>' : '') +
    '<svg class="cx-signbar-go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  el.hidden = false;
}

/* 点顶部那条：有直达地址就直接进那一场签到；
 * 快查拿到的行没有地址，就切到「签到」这一页，让他看到完整那一行。
 * 🔴 U122 起签到有自己的整页，「切到签到这一筛」= setExamView('sign')，
 *    不再是去学习通列表里改一颗药丸 —— 用户已经把它提拔成一级视图了。 */
$('cxSignBar').addEventListener('click', () => {
  const it = cxSignLiveNow()[0];
  if (!it) { renderCxSignBar(); return; }
  const u = String(it.url || '');
  if (u && window.NativeApi && typeof window.NativeApi.openWeb === 'function') {
    window.NativeApi.openWeb(u, '签到', false);
    return;
  }
  switchTab('exams');
  setExamView('sign');
});

/* ================= 签到整页（2026-11-28 U122） =================
 *
 * 用户：「把签到页和学习通还有中国大学 MOOC 并列」。
 * 于是签到从「学习通下面的三级筛选药丸」变成一级视图，有自己一整页。
 *
 * 🔴 三处必须永远说同一句话：这一页、学习页顶部那条、学习通里的签到卡。
 *    所以三条共用 cxSignsWithLive（合并快查）、cxSignOpen（能不能签）、
 *    cxSignKey（去重）—— 谁都不许自己再写一套判据。签到这块历史上
 *    最烦人的 bug 就是「卡头说 1 个正在进行、下面那行写已结束」。
 *
 * 🔴 还是只**看**不代签。这一页做的是「把话说明白」：
 *    现在要签哪几场、还剩多久、我签过什么、漏了哪次。
 *    不伪造位置、不替人点、不碰验证码 —— 理由见 cxSignCardHtml 顶部那段。
 */

/** 去重后的全部签到（含已结束的）。和签到卡同一套 key，同一场只算一条。 */
function signAll() {
  if (!CX.data || !Array.isArray(CX.data.signs)) return [];
  const seen = {};
  const out = [];
  CX.data.signs.forEach((it) => {
    const k = cxSignKey(it);
    if (seen[k]) return;
    seen[k] = 1;
    out.push(it);
  });
  return out;
}

/** 这一场的时间（用来排序）。endAt 优先，没有就 startAt。 */
function signStamp(it) {
  return Number((it && (it.endAt || it.startAt)) || 0);
}

/** 进「签到」这一页：先保证数据在，再画。
 *  🔴 2026-11-30 用户：「扫完签到之后就不要显示了，接下来只是学习通界面再扫一次作业」。
 *     所以这一页**只查签到**（`sgQuickRefresh`，一门一个请求），不在这儿抡整轮扫描：
 *     作业 / 考试那一趟归学习通页，进度也在那边显示。 */
async function signEnter() {
  signPaint();                       // 先把现有数据摆出来，别让人对着空白等
  if (CX.state === null) {
    await cxRefresh(true);
    signPaint();
    return;
  }
  if (CX.state !== 'ok') return;
  const lastAt = CX.data && CX.data.at ? Number(CX.data.at) : 0;
  // 2026-12-01：顶上还挂着「登录态过期」时，进这一页必须真查一次 ——
  // 用户可能刚在学习通页重连好了，20 分钟阈值内直接返回会让那条横幅一直挂着。
  if (lastAt && Date.now() / 1000 - lastAt < CX_AUTO_SEC && !(SG.msgBad && SG.retry)) return;
  sgQuickRefresh();
}

function signPaint() {
  const box = $('cxSignBody');
  if (!box) return;

  // 扫完了就把顶上那颗圈收回去（重查可能是自动查、也可能是别处触发的）。
  // 🔴 快扫（/api/cx/signscan）在飞的时候不能收：它不算 CX.busy，收早了圈会闪一下。
  if (SG.refreshing && !SG.qbusy && !(CX.busy || (CX.scan && CX.scan.state === 'scanning'))) {
    SG.refreshing = false;
  }

  // 2026-11-30：签到这一页归宿主自己画，不再留插件接管位。
  // 以前的「签到助手」插件已废弃，那一套连同兜底都拆掉了 ——
  // 少一条接管路，就少一个「装了插件反而看不见新界面」的坑。

  // ① 还在读登录态
  if (CX.state === null) {
    box.innerHTML = '<p class="tip">正在读学习通状态…</p>';
    return;
  }
  // ② 没连学习通：签到数据全在学习通里，这里只能请他先连上。
  //    按钮直接把人送到学习通那一格（那里有登录表单），不另做一份表单 ——
  //    同一件事只有一个入口，改密码逻辑时才不会漏掉第二份。
  if (CX.state !== 'ok') {
    box.innerHTML =
      '<div class="card cx-login">' +
        '<h2 class="cx-h">签到要连上学习通</h2>' +
        '<p class="cx-p">签到记录都在学习通里。连上之后，正在签的、签过的、漏了哪次，都能在这儿看到。</p>' +
        '<p class="cx-p cx-hint">账号是你在学习通绑定的手机号，不是学号。</p>' +
        '<button class="btn primary block" id="sgGoCx">去连学习通</button>' +
      '</div>';
    const go = $('sgGoCx');
    if (go) {
      go.addEventListener('click', () => {
        // 🔴 兜底：用户可能在上面的「筛选」里把学习通关掉了。这时候直接切过去
        //    会落到另一个视图上，按钮看着像没反应。先把学习通放回筛选表再切。
        if (exOn().indexOf('cx') < 0) {
          const cur = exOn().slice();
          cur.push('cx');
          CFG.exWidgets = EX_VIEWS.filter((k) => cur.indexOf(k) >= 0);
          store.set(KEY.settings, CFG);
        }
        setExamView('cx');
      });
    }
    return;
  }

  const all = signAll();
  // 🔴 2026-11-30 用户：「已经签完到的就不要再显示在最顶上占位置了」。
  //    正在签那一块只留**还没签**的；签掉的沉到下面「最近的签到」里，
  //    结果一眼就能看见，又不用占着最显眼的位置。
  const live = all.filter((it) => cxSignOpen(it) && !it.signed);
  const past = all.filter((it) => !cxSignOpen(it) || it.signed);
  // 正在签的：最急的排最前（老师设的截止时间是唯一可信的边界）。
  // 算不出时间的（只有 startAt 那种）沉到最后，不跟「还剩 2 分钟」抢位置。
  live.sort((a, b) => {
    const x = signStamp(a) || 1e12;
    const y = signStamp(b) || 1e12;
    return x - y;
  });
  // 历史：新的在上面。
  past.sort((a, b) => signStamp(b) - signStamp(a));

  let h = '';

  // 顶部一行：左边扫码入口，右边一颗小刷新。
  // 🔴 2026-12-01 用户：「这个刷新还是没有，不如直接在右边做一个刷新的小按钮」。
  //    下拉那一套（整页下拽 / 顶上圆盘）不再要了 —— 看不见的交互等于没有。
  //    刷新按钮只查签到（`sgQuickRefresh`），扫完那颗转着的箭头自己停下。
  h += '<div class="sg-toprow">' +
    '<button class="sg-scanentry" data-act="scanTop">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"' +
      ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2' +
      'M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M3 12h18"/></svg>' +
    '<span>扫描签到二维码快速跳转</span></button>' +
    '<button class="sg-rebtn' + (SG.refreshing ? ' on' : '') + '" data-act="refresh"' +
      (SG.refreshing ? ' disabled' : '') + ' aria-label="刷新签到">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"' +
        ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>' +
    '</button></div>';

  // 2026-12-01 用户：「第一次检查签到的时候，签到界面应该也要有进度条，
  // 第二次检查作业才没有」。所以这里有两种进度：
  //   ① 快扫（点右边小刷新 / 进页面自动查）：CX.scan.sign 是它的进度；
  //   ② 整轮扫描的第一段「先看签到」：phase 以「先看签到」开头时才显示。
  // 第二段补作业 / 考试时这一页什么都不显示（那是学习通页的事）。
  const sc = CX.scan || {};
  const qp = sc.sign;
  const prePhase = sc.state === 'scanning' &&
    String(sc.phase || '').indexOf('先看签到') === 0;
  if (SG.refreshing && qp && qp.n) {
    h += sgProgHtml('正在查签到', qp.i, qp.n, qp.course);
  } else if (SG.refreshing) {
    h += '<div class="sg-scan">正在扫描…</div>';
  } else if (prePhase && sc.n) {
    h += sgProgHtml('先看签到', sc.i, sc.n, sc.course);
  }

  // 刚才那一签的结果：成了、没成都说一句，别让人点完像没反应。
  if (SG.msg) {
    h += '<div class="sg-msg' + (SG.msgBad ? ' bad' : '') + '">' + esc(SG.msg) +
      (SG.retry ? '<button class="sg-msgbtn" data-act="gocx">去重连</button>' : '') + '</div>';
  }

  // ---- 正在签 ----
  if (live.length) {
    h += live.map(sgLiveHtml).join('');
  } else {
    h += '<div class="card sg-idle">' +
      '<b>现在没有要签的</b>' +
      '<p class="cx-p">老师发起签到后，这一页会自动出现，学习页顶上也会提醒。</p>' +
      '</div>';
  }

  // ---- 我签过什么 ----
  // 最多 30 条：这一页要看的是「最近」，不是账号历史全量。
  // 头部就是那颗「收起 / 展开」：整行都能点，指哪儿都算。
  const cap = 30;
  h += '<div class="card sg-hist">' +
    '<button class="sg-hd sg-fold" data-act="hist" aria-expanded="' +
      (SG.histOpen ? 'true' : 'false') + '">' +
      '<b>最近的签到</b>' +
      (past.length > cap ? '<i>只列最近 ' + cap + ' 次</i>' : '') +
      (SG.histOpen ? '' : '<i>已收起 ' + Math.min(past.length, cap) + ' 条</i>') +
      '<svg class="sg-chev' + (SG.histOpen ? ' on' : '') + '" viewBox="0 0 24 24"' +
        ' fill="none" stroke="currentColor" stroke-width="2"' +
        ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M6 9l6 6 6-6"/></svg>' +
    '</button>' +
    (past.length
      ? (SG.histOpen
          ? '<div class="cx-srows">' +
            past.slice(0, cap).map((it) => cxSignRowHtml(it, true)).join('') + '</div>'
          : '')
      : '<p class="cx-p">还没有签到记录。这学期第一节有签到的课之后，这里就会出现。</p>') +
    '</div>';

  h += '<p class="sg-foot">这一页只做扫码签到；手势、签到码、位置、拍照都在学习通里点。</p>';

  box.innerHTML = h;
  sgSyncQr(box);
}

/* ================= 签到页：App 内只做扫码签到（2026-12-01） =================
 *
 * 参考 ChaoxingSignFaker 的检查口径：活动列表只留 type 2（签到）/74（签退）、
 * status=1 且 startTime+20min 还没过的那几场；签到类型认数字 otherId
 * （0 拍照 / 2 二维码 / 3 手势 / 4 位置 / 5 签到码），不靠标题猜 —— 改一个字就签错。
 *
 * 🔴 2026-12-01 用户：「把手势签到删了，普通签到也不要，除了扫码签到，
 *    其他全都跳转学习通软件」。所以这一页在 App 内只剩一支：二维码。
 *    其余四类（拍照 / 手势 / 位置 / 签到码）一律开学习通原页，不代签、不造假位置。
 */

// 这一页只做一支：二维码扫码签到。别的类型一律开学习通原页
// （2026-12-01 用户：「把手势签到删了，普通签到也不要，除了扫码签到，其他全都跳转学习通」）。
const SG_TYPE_NAME = { '0': '拍照签到', '2': '二维码签到', '3': '手势签到',
                       '4': '位置签到', '5': '签到码签到' };
const SG_JT_HINT = {
  '0': '拍照签到要传照片，在学习通里拍一张',
  '3': '手势签到要照着老师画的线，在学习通里画',
  '4': '位置签到要用手机定位，在学习通里点一下',
  '5': '签到码签到要输老师报的数字，在学习通里输'
};
const SG = {
  busy: '',      // 正在签的那一场（key）
  msg: '',       // 最近一条结果
  msgBad: false,
  retry: 0,      // 结果条要不要挂「去重连」
  meta: {},      // 活动 key → 类型 / ext
  metaErr: {},   // 活动 key → 拉详情失败的原因
  qr: '',        // 二维码原文（粘贴或扫到的）
  refreshing: false,  // 正在查签到 —— 右边那颗小按钮转着、顶上说「正在扫描」
  qbusy: false,       // 「只看签到」那一趟在飞（不算 CX.busy，不能提前收圈）
  histOpen: true      // 「最近的签到」展开着没
};
try { SG.histOpen = store.get('zt.sgHistOpen', true) !== false; } catch (e) {}

/** 一场签到的稳定 key。和上面 signAll 去重用的是同一把。 */
function sgKeyOf(it) {
  try { return cxSignKey(it); } catch (e) { return String((it && it.title) || ''); }
}

/** 查签到的进度条（2026-12-01）。i 是 0 基的「正在查第几门」。
 *  🔴 宽度至少给 4%：第 1 门时纯 0% 看着像没动。 */
function sgProgHtml(label, i, n, course) {
  const cur = Math.min(n, i + 1);
  const pct = Math.max(4, Math.min(100, Math.round((i / n) * 100)));
  return '<div class="sg-prog">' +
    '<div class="sg-prog-t"><b>' + esc(label) + ' · 第 ' + cur + '/' + n + ' 门</b>' +
    (course ? '<span>' + esc(course) + '</span>' : '') + '</div>' +
    '<div class="sg-prog-bar"><i style="width:' + pct + '%"></i></div>' +
    '</div>';
}

function sgFind(k) {
  const all = signAll();
  for (let i = 0; i < all.length; i++) {
    if (sgKeyOf(all[i]) === k) return all[i];
  }
  return null;
}

/** 从活动地址里抠 courseId / classId / activeId / fid。 */
function sgIds(it) {
  const u = String((it && it.url) || '');
  const pick = (k) => {
    const m = new RegExp('[?&]' + k + '=([^&]*)').exec(u);
    return m ? decodeURIComponent(m[1]) : '';
  };
  return {
    courseId: pick('courseId') || pick('courseid'),
    classId: pick('classId') || pick('clazzid'),
    activeId: pick('activeId') || String((it && it.aid) || ''),
    fid: pick('fid')
  };
}

function sgTypeName(it) {
  const m = SG.meta[sgKeyOf(it)];
  if (m && SG_TYPE_NAME[m.otherId]) return SG_TYPE_NAME[m.otherId];
  const t = String((it && it.title) || '');
  if (t && t !== '签到') return t;
  return (it && it.kindName) ? String(it.kindName) : '签到';
}

/** 一张「正在签到」的卡。按钮说什么，取决于这一场是哪种签到。 */
function sgLiveHtml(it) {
  const k = sgKeyOf(it);
  const meta = SG.meta[k];
  const err = SG.metaErr[k];
  const busy = SG.busy === k;
  const min = cxMinLeft(it);
  const left = (min != null && min >= 0) ? '还剩 ' + cxLeft(min) : '';
  const nm = it.course || it.title || '签到';
  const bits = [sgTypeName(it)];
  const when = cxSignWhen(it);
  if (when) bits.push(when + ' 开始');

  let h = '<div class="card sg-live">' +
    '<div class="sg-live-hd"><i class="sg-dot"></i><b>正在签到</b>' +
      (left ? '<span class="sg-left">' + esc(left) + '</span>' : '') +
    '</div>' +
    '<div class="sg-course">' + esc(nm) + '</div>' +
    '<div class="sg-meta">' + esc(bits.join(' · ')) + '</div>';

  if (busy) return h + '<button class="btn primary block sg-go" disabled>正在签…</button></div>';

  // 还不知道类型：先让人点，点了去问一次活动详情（不在这儿瞎猜）。
  if (!meta) {
    return h + '<button class="btn primary block sg-go" data-act="meta" data-k="' +
      escAttr(k) + '">去签到</button>' +
      (err ? '<p class="sg-hint">' + esc(err) + '</p>' : '') + '</div>';
  }
  // 只有二维码这一支留在 App 里签；别的全去学习通
  // （2026-12-01 用户：「除了扫码签到，其他全都跳转学习通软件」）。
  if (meta.otherId === '2') return h + sgQrPanel(it, k) + '</div>';
  return h + '<button class="btn primary block sg-go" data-act="web" data-k="' +
    escAttr(k) + '">去学习通</button>' +
    '<p class="sg-hint">' + esc(SG_JT_HINT[meta.otherId] ||
      (sgTypeName(it) + '要在学习通里签，这一页只做扫码签到')) + '</p></div>';
}

/** 二维码那一支：扫老师屏幕上的码，或者把码里的文字粘进来。 */
function sgQrPanel(it, k) {
  return '<div class="sg-panel">' +
    '<p class="sg-tip">扫老师屏幕上那个码，或者把码里的文字粘进来。</p>' +
    '<div class="sg-btns">' +
      '<button class="btn primary" data-act="scan" data-k="' + escAttr(k) + '">扫一扫</button>' +
      '<button class="btn" data-act="paste" data-k="' + escAttr(k) + '">粘贴</button>' +
    '</div>' +
    '<label class="sg-f"><span>二维码内容</span>' +
      '<input class="sg-in" data-f="qr" value="' + escAttr(SG.qr) + '" placeholder="SIGNIN:aid=…">' +
    '</label>' +
    '<button class="btn primary block" data-act="signqr" data-k="' + escAttr(k) + '">二维码签到</button>' +
  '</div>';
}

/** 画完把输入框里那份和状态对齐（重画不能把用户粘好的码弄丢）。 */
function sgSyncQr(box) {
  const f = box.querySelector('[data-f="qr"]');
  if (f && f.value !== SG.qr) f.value = SG.qr;
}

/** 问一次这一场是哪种签到。拿到类型才能决定「直接签」还是「去学习通」。 */
async function sgMeta(it, force) {
  const k = sgKeyOf(it);
  if (!force && SG.meta[k]) return SG.meta[k];
  const ids = sgIds(it);
  if (!ids.courseId || !ids.classId || !ids.activeId) {
    SG.metaErr[k] = '这一场缺课程号，进学习通里自己点一下';
    return null;
  }
  let r = null;
  try {
    r = await window.NativeApi.handle('/api/cx/signinfo', {
      courseId: ids.courseId, classId: ids.classId,
      activeId: ids.activeId, fid: ids.fid
    });
  } catch (e) {
    SG.metaErr[k] = '问不到这一场的详情，稍后再试';
    return null;
  }
  if (r && r.ok) {
    SG.meta[k] = r;
    delete SG.metaErr[k];
    return r;
  }
  SG.metaErr[k] = (r && r.error) || '拿不到活动详情';
  if (r && r.needLogin) SG.retry = 1;
  return null;
}

/** 真签。extra 里放二维码带的 enc / code。 */
async function sgSign(it, extra) {
  const k = sgKeyOf(it);
  if (SG.busy) { toast('上一场还在签，等一下'); return; }
  const meta = SG.meta[k];
  if (!meta) { toast('还在读这一场的信息，等一下'); return; }
  SG.busy = k; SG.msg = ''; SG.retry = 0;
  signPaint();
  let r = null;
  try {
    r = await window.NativeApi.handle('/api/cx/sign', {
      courseId: meta.courseId, classId: meta.classId, activeId: meta.activeId,
      fid: meta.fid, otherId: meta.otherId, ext: meta.ext,
      code: (extra && extra.code) || '', enc: (extra && extra.enc) || ''
    });
  } catch (e) {
    SG.busy = '';
    SG.msg = '这次没签上：' + ((e && e.message) || e);
    SG.msgBad = true;
    signPaint();
    return;
  }
  SG.busy = '';
  if (r && r.ok) {
    SG.msg = '签到成功 · ' + (it.course || it.title || '');
    SG.msgBad = false;
    toast('签到成功');
    sgQuickRefresh(true);           // 刚签完必须重查一眼，不然卡上还挂着「正在签」
    signPaint();
    return;
  }
  // 结果怎么讲：先看学习通给的 kind（那几种能说成人话），再退回它自己的原话。
  SG.msg = ({ needqr: '这场要扫二维码，扫一下或者把码里的文字粘进来',
              signed: '这场已经签过了',
              expired: '这场签到已经结束了',
              dev: '学习通说这台设备已经签过了',
              deny: '这场你没有权限（不在这个班？）',
              gone: '这场在学习通里找不到了，可能已经结束',
              face: '这场要人脸识别，去学习通里自己过一下',
              cap: '要先过滑块验证，去学习通里签一下',
              auth: '学习通登录态过期了，去「学习通」那一页重连',
              net: '请求没发出去，检查一下网络' }[r && r.kind]) ||
           (r && (r.error || r.msg)) || '没签上，稍后再试';
  SG.msgBad = true;
  if (r && r.needLogin) SG.retry = 1;
  signPaint();
}

/** 只查签到的一次快扫：一门课一个请求，几秒钟就能把「现在有没有要签的」刷出来。
 *  🔴 2026-11-30 用户：「检查的速度还是太慢了」。签到页只关心签到，
 *     没必要每次都把几十门课的作业和考试一起拖一遍（那是全量扫描的活）。
 *  结果写回本机缓存（native 侧已经并好），所以之后整轮扫描 / 别的页看到的也是这份。 */
function sgActiveNames() {
  try { return cxActiveNames(); } catch (e) { return null; }
}

async function sgQuickRefresh() {
  if (SG.busy) return false;
  SG.qbusy = true;
  SG.refreshing = true;
  signPaint();                        // 右边那颗小按钮立刻转起来 + 「正在扫描」
  // 2026-12-01：快扫没有整轮那种轮询，进度得自己来取 ——
  // 每 600ms 读一次状态（/api/cx/todo 只读内存，不发网络请求），
  // 把「第几门 / 一共几门」画出来。查完就停。
  const tick = setInterval(async () => {
    if (!SG.qbusy) { clearInterval(tick); return; }
    try {
      const t = await api('/api/cx/todo');
      if (t && t.scan) CX.scan = t.scan;
    } catch (e) { /* 读不到就沿用上一格 */ }
    if (SG.qbusy && CFG.examView === 'sign') signPaint();
  }, 600);
  let r = null;
  try {
    r = await window.NativeApi.handle('/api/cx/signscan', {
      activeNames: sgActiveNames(),
      semester: (DATA && DATA.semester) || '',
      skip: cxSkipKeys(), allowOld: cxAllowOldKeys()
    });
  } catch (e) { r = null; }
  clearInterval(tick);
  SG.qbusy = false;
  SG.refreshing = false;
  if (r && r.ok && Array.isArray(r.signs)) {
    if (!CX.data) CX.data = { at: 0, items: [], signs: [] };
    CX.data.signs = r.signs;
    CX.data.at = r.at || Math.floor(Date.now() / 1000);
    // 2026-12-01 用户：「我都重新检查了还显示我过期」——
    // 查成了就把上一次的失败横幅收掉。只收失败的（msgBad），
    // 「签好了」那种成功提示留着，别把刚签完的反馈也抹了。
    if (SG.msgBad) { SG.msg = ''; SG.msgBad = false; SG.retry = 0; }
    signPaint();
    return true;
  }
  if (r && r.needLogin) {
    SG.msg = '学习通登录态过期了，去「学习通」那一页重连';
    SG.msgBad = true; SG.retry = 1;
  } else {
    SG.msg = (r && r.error) || '这次没查成，检查一下网络';
    SG.msgBad = true;
  }
  signPaint();
  return false;
}

/** 借宿主的取景框扫一次，解出来的原文交给 cb。 */
function sgScanOpen(cb) {
  if (!window.wtScanOpen || !$('wtScan')) return false;
  WT_SCAN.onText = cb;
  try { wtScanOpen(); return true; } catch (e) { return false; }
}

/** 二维码原文 → {aid, c, enc}。认不出就报「这不是签到码」，不瞎猜。 */
function sgParseQr(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('没读到二维码内容');
  const out = { aid: '', c: '', enc: '' };
  if (raw.indexOf('SIGNIN:') === 0) {
    raw.slice(7).split('&').forEach((kv) => {
      const i = kv.indexOf('=');
      if (i < 0) return;
      const k = kv.slice(0, i).trim().toLowerCase();
      const v = kv.slice(i + 1).trim();
      if (k === 'aid' || k === 'id') out.aid = v;
      else if (k === 'c' || k === 'code') out.c = v;
      else if (k === 'enc') out.enc = v;
    });
  } else {
    const q = raw.indexOf('?') >= 0 ? raw.slice(raw.indexOf('?') + 1) : '';
    q.split('&').forEach((kv) => {
      const i = kv.indexOf('=');
      if (i < 0) return;
      const k = kv.slice(0, i).toLowerCase();
      const v = decodeURIComponent(kv.slice(i + 1));
      if (k === 'enc') out.enc = v;
      else if (k === 'id' || k === 'aid') out.aid = v;
      else if (k === 'c') out.c = v;
    });
  }
  if (!out.enc && !out.c) throw new Error('这不是签到码');
  return out;
}

/** 扫到码之后：按 aid 认出那一场，再带上 enc/code 直接签。 */
async function sgQrFlow(text, it) {
  let q = null;
  try { q = sgParseQr(text); } catch (e) {
    SG.msg = e.message; SG.msgBad = true; signPaint(); return;
  }
  if (!it) {
    const live = signAll().filter(cxSignOpen);
    for (let i = 0; i < live.length && !it; i++) {
      const ids = sgIds(live[i]);
      if (q.aid && String(ids.activeId) === String(q.aid)) it = live[i];
    }
  }
  if (!it) {
    SG.msg = '没找到这场签到，看看是不是已经结束了';
    SG.msgBad = true; signPaint(); return;
  }
  const meta = await sgMeta(it);
  if (!meta) { signPaint(); return; }
  // 码里的 aid 和列表里的对不上时，以码为准（老师换过场次是常有的事）
  if (q.aid && String(q.aid) !== String(meta.activeId)) meta.activeId = String(q.aid);
  SG.qr = String(text || '').trim();
  sgSign(it, { enc: q.enc || '', code: q.c || '' });
}

/** 点开学习通原页（老版本 App / 网页版没有内置浏览时兜底）。 */
function sgOpenWeb(url, title) {
  const api = window.NativeApi;
  if (api && typeof api.openWeb === 'function') {
    api.openWeb(url, title || '签到', false);
    return;
  }
  toast('这个版本的 App 打不开内置网页，请更新后再试');
}

/** 「签到」这一页的动作表。按钮都走 data-act，一个监听器全接住。 */
const SG_ACT = {
  gocx() {
    if (exOn().indexOf('cx') < 0) {
      const cur = exOn().slice();
      cur.push('cx');
      CFG.exWidgets = EX_VIEWS.filter((k) => cur.indexOf(k) >= 0);
      store.set(KEY.settings, CFG);
    }
    setExamView('cx');
  },
  /* 「去签到」：先问一次这一场是哪种签到。
   * 🔴 2026-12-01 用户：「除了扫码签到，其他全都跳转学习通软件」。
   *    所以这里只有两个结局：二维码 ⇒ 当场展开扫码面板；别的一律开学习通。
   *    不再有「普通签到直接签」那一条了。 */
  async meta(el) {
    const k = el.getAttribute('data-k');
    const it = sgFind(k);
    if (!it) { SG.msg = '这一场已经不在了，点右上角刷新一下'; SG.msgBad = true; signPaint(); return; }
    if (SG.busy) { toast('上一场还在签，等一下'); return; }
    SG.busy = k; SG.msg = ''; signPaint();
    const meta = await sgMeta(it);
    SG.busy = '';
    if (!meta) {
      // 问不到详情：有地址就送进那一场，没地址就送进学习通首页，别把人堵在这一页上。
      const u = String(it.url || CX_HOME);
      SG.msg = '这一场问不到详情，已打开学习通，进去自己点一下';
      signPaint();
      sgOpenWeb(u, it.course || it.title || '签到');
      signPaint();
      return;
    }
    if (meta.otherId === '2') {
      signPaint();
      toast('这场要扫二维码，扫一下或者把码里的文字粘进来');
      return;
    }
    signPaint();
    sgOpenWeb(String(it.url || CX_HOME), it.course || it.title || '签到');
  },
  /* 不在 App 内签的：开学习通原页，由他在那儿点。 */
  web(el) {
    const it = sgFind(el.getAttribute('data-k'));
    if (!it) return;
    sgOpenWeb(String(it.url || CX_HOME), it.course || it.title || '签到');
  },
  /* 右上角那颗刷新：只查签到，扫完自己停。 */
  refresh() {
    if (SG.refreshing) return;
    sgQuickRefresh();
  },
  /* 二维码：先看输入框里那份（用户可能刚粘进来）。 */
  signqr(el) {
    const it = sgFind(el.getAttribute('data-k'));
    if (!it) { SG.msg = '这一场已经不在了，点右上角刷新一下'; SG.msgBad = true; signPaint(); return; }
    const box = $('cxSignBody');
    const f = box ? box.querySelector('[data-f="qr"]') : null;
    if (f) SG.qr = String(f.value || '').trim();
    if (!SG.qr) { SG.msg = '先扫码，或者把码里的文字粘进来'; SG.msgBad = true; signPaint(); return; }
    sgQrFlow(SG.qr, it);
  },
  scan(el) {
    const it = sgFind(el.getAttribute('data-k'));
    if (!it) return;
    if (!sgScanOpen((text) => { SG.qr = String(text || '').trim(); sgQrFlow(SG.qr, it); })) {
      SG.msg = '这台设备打不开相机，用「粘贴」那条路'; SG.msgBad = true; signPaint();
    }
  },
  /* 顶部入口：扫完按 aid 找那一场，找到就签。 */
  scanTop() {
    if (!sgScanOpen((text) => { sgQrFlow(String(text || ''), null); })) {
      toast('这台设备打不开相机');
    }
  },
  /* 「最近的签到」收起 / 展开。 */
  hist() {
    SG.histOpen = !SG.histOpen;
    try { store.set('zt.sgHistOpen', SG.histOpen); } catch (e) {}
    signPaint();
  },
  paste(el) {
    const box = $('cxSignBody');
    const f = box ? box.querySelector('[data-f="qr"]') : null;
    const done = (t) => {
      const v = String(t || '').trim();
      if (!v) return false;
      SG.qr = v;
      if (f) f.value = v;
      return true;
    };
    const nav = window.navigator;
    if (nav && nav.clipboard && typeof nav.clipboard.readText === 'function') {
      nav.clipboard.readText().then((t) => {
        if (!done(t)) { if (f) f.focus(); toast('剪贴板是空的，长按输入框粘贴'); }
      }, () => { if (f) f.focus(); toast('读不到剪贴板，长按输入框粘贴'); });
      return;
    }
    if (f) f.focus();
  }
};

/* 一个监听器接住整页的按钮；再挂下拉刷新和输入框。
 * 🔴 只绑一次（dataset 记着）—— 每次重画都绑会在点一下时跑好几遍动作。 */
if ($('cxSignBody') && !$('cxSignBody').dataset.sgBound) {
  const sgb = $('cxSignBody');
  sgb.dataset.sgBound = '1';
  sgb.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!b) return;
    const fn = SG_ACT[b.getAttribute('data-act')];
    if (!fn) return;
    e.preventDefault();
    fn(b);
  });
  sgb.addEventListener('input', (e) => {
    const f = e.target && e.target.getAttribute ? e.target.getAttribute('data-f') : '';
    if (f === 'qr') SG.qr = String(e.target.value || '').trim();
  });
}

/** 「签到」卡 —— 只**看**，不代签。
 *
 *  🔴 为什么不做「一键签到」：学习通的签到有五种形式，其中三种的「钥匙」
 *     在老师那块屏幕上（手势图案要照着画、二维码要扫、四位数字码要听），
 *     第四种要 GPS 坐标、第五种要拍照。也就是说，除了「伪造位置」这种
 *     等于替他撒谎说「人在教室」的做法，剩下的根本无从下手 —— 那不是
 *     技术难度问题，是不该做。
 *     能做的、也真有用的是：**现在有没有签到、我漏了哪几次**。
 *
 *  数据来自扫描时留下的 d.signs（含已结束的）——
 *  只留正在进行的，「查看签到」就等于什么都没查。
 */
function cxSignCardHtml(d, idSuffix) {
  // U72：签到页有自己的容器（#cxSignBody），和作业页同时存在于 DOM 里，
  // 内部按钮 id 必须带后缀区分，否则 getElementById 会先命中作业页那份。
  const sfx = idSuffix || '';
  let list = Array.isArray(d.signs) ? d.signs : [];
  if (!list.length) return '';
  // U68 双保险：同一个 key 只留第一条（详见 cxSignKey 的注释）。
  const skeySeen = {};
  list = list.filter((it) => {
    const k = cxSignKey(it);
    if (skeySeen[k]) return false;
    skeySeen[k] = 1; return true;
  });

  // 「正在签」= 状态是 live 且 endAt 还没过。未开始的不算（点了也签不了），
  // 已经结束的更不算。
  const live = list.filter(cxSignOpen);
  // 历史 = 其余全部（含「state 还说 live、但 endAt 已经过去」的），
  // 不能只写 state !== 'live' —— 那两条都不算，这场签到就凭空消失了。
  const past = list.filter((it) => !cxSignOpen(it));
  // 这里原来还数过「已签 / 漏了」两个数字，2026-11-10 跟着「不显示数量」一起撤了 ——
  // 首屏不再摆任何计数，明细展开就有。

  let h = '<div class="card cx-signcard">' +
    '<div class="cx-signhd"><b>签到</b>' +
    (live.length
      ? '<span class="cx-signlive">' + live.length + ' 个正在进行</span>'
      : '<span class="cx-signidle">现在没有要签的</span>') +
    '</div>';

  if (live.length) {
    h += '<div class="cx-srows">' +
      live.slice(0, 3).map((it) => cxSignRowHtml(it, false)).join('') + '</div>';
  }

  // 历史一律收起，只留一行摘要。
  // 🔴 0.47.0：以前「一条 signed 都认不出来」时会走兜底分支直接铺 8 行 ——
  //    用户 2026-11-06 的截图正是这个样子：签到卡下面挂了 8 条「已结束」，
  //    把整屏占满，真正要看的作业全被挤到下面。
  //    「已经结束一段时间了的就别显示了」—— 已结束的签到只有「我漏了哪次」
  //    的价值，默认收起、点开再看，不给它占首屏。
  // 🔴 一条状态都认不出来时**不给**「已签 0 / 漏了 0」：编个数字比不给更糟，
  //    那会让人以为真的一次没签过。这时只写「最近 N 次签到」。
  // 2026-11-10：用户「签到不要显示数量」。
  // 原来这里写「最近 118 次签到 · 已签 96 · 漏了 2」—— 三个数字。
  // 🔴 那个 118 是**这个账号历史上签到的次数**，属于用户自己的数据，
  //    不该摆在首屏（和「不写课程总数」是同一条口径）。
  //    而「已签 / 漏了」又只是「看全部」里那张表的汇总，点开就有，
  //    首屏留着它只是多一行比大小的数字。
  //    现在只留一句「最近的签到」，展开照样看明细。
  if (past.length) {
    h += '<button class="cx-signtot" id="cxSignMore' + sfx + '" aria-expanded="' +
      (CX.signOpen ? 'true' : 'false') + '">' +
      '<span>最近的签到</span>' +
      '<i>' + (CX.signOpen ? '收起' : '看全部') + '</i></button>';
    if (CX.signOpen) {
      // 最多列 12 条。签到记录能到几十条，全铺出来会把下面的作业
      // 一路挤到屏幕外 —— 那是这个页面真正要看的东西。
      const cap = 12;
      h += '<div class="cx-srows">' +
        past.slice(0, cap).map((it) => cxSignRowHtml(it, true)).join('') + '</div>';
    }
  }

  return h + '</div>';
}

/** 签到卡里的一行。hist=true 是历史明细，带日期、不带箭头。 */
function cxSignRowHtml(it, hist) {
  // 只有还没结束的才谈得上「还剩多久」。已结束的 endAt 在过去，
  // cxMinLeft 会给出负数 —— 写出来是「还剩 不到 1 分钟」，像马上要截止。
  const open = cxSignOpen(it);
  const min = open ? cxMinLeft(it) : null;
  const left = (min != null && min >= 0) ? '还剩 ' + cxLeft(min) : '';

  let tail;
  if (it.signed === true) tail = '已签到';
  else if (it.signed === false) tail = left ? '没签 · ' + left : '没签';
  else if (left) tail = left;
  // 🔴 0.44.0：`live` 但已经判成不可签的（老师没关、过了签到窗口、没有时间），
  //    一律写「已结束」。以前这里回落到 `it.status`，学习通偶尔给个
  //    「进行中」，于是卡头说「现在没有要签的」、这一行说「进行中」——
  //    同一张卡里两句话打架。
  //
  // 🔴 0.46.0：**这里必须以 `open` 为准，不能只看 `state === 'live'`**。
  //    2026-11-06 用户截图：卡头「签到 1 个正在进行」，下面唯一一行写着
  //    「已结束」还带着箭头 —— 同一张卡两句话又打起来了。
  //    根因是两套口径：进不进 live 区看的是 cxSignOpen（它认「有 startAt 且
  //    在 4 小时窗口内」），而这一行写什么看的是 cxMinLeft（它只认 endAt /
  //    leftMin）。那类只有开始时间的签到 ⇒ 能签、但算不出剩余 ⇒ left 为空
  //    ⇒ 落到这一支被写成「已结束」。
  //    ⇒ 口径统一到 open 一个判据上。
  else if (it.state === 'live') tail = open ? '进行中' : '已结束';
  else tail = String(it.status || '') || '已结束';

  // 只有还来得及签的才给链接。已结束的签到点进去是一张空页面，
  // 点了没反应比不给箭头更让人困惑。
  const link = (!hist && it.url) ? String(it.url) : '';
  // 「签退」和「签到」是两件事，只写课程名分不出来 —— 标题不是「签到」
  // 的时候补上，是「签到」就省掉（那是绝大多数情况，写出来只是噪声）。
  const label = (it.title && it.title !== '签到')
    ? (it.course ? it.course + ' · ' + it.title : it.title)
    : (it.course || it.title || '签到');
  const name = it.course ? it.course + ' · ' + (it.title || '签到') : (it.title || '签到');

  return '<div class="cx-srow' + (link ? ' tap' : '') + '"' +
    (link ? ' data-url="' + escAttr(link) + '" data-title="' + escAttr(name) + '"' : '') + '>' +
    (hist ? '<span class="cx-sdate">' + esc(cxSignWhen(it)) + '</span>' : '') +
    (CX.newKeys && CX.newKeys.has(cxItemKey(it))
      ? '<span class="cx-new">新</span>' : '') +
    '<span class="cx-scourse">' + esc(label) + '</span>' +
    '<span class="cx-sstate' + (it.signed === false ? ' miss' : '') + '">' +
      esc(tail) + '</span>' +
    (link ? '<svg class="cx-go" viewBox="0 0 24 24" aria-hidden="true">' +
            '<path d="M9 6l6 6-6 6"/></svg>' : '') +
    '</div>';
}

/** 签到发生的日期：10-22 08:05。
 *
 *  🔴 「没有时间」和「时间解析不了」不能共用一个返回值。
 *     以前是 `const sec = it.startAt || it.endAt` —— 只要 startAt **有值**就用它，
 *     哪怕那个值解析不出日期，于是 `new Date(NaN)` 直接返回空串，明明有 endAt 也不看。
 *     界面上那一条历史签到就成了「没有日期」，看着像「学习通压根没给时间」。
 *
 *     现在改成逐个试：startAt 拿不到**可用**的时间才回落 endAt；
 *     两个都拿不到可用时间，才是真的没有时间可显示（返回空串）。
 *     注意「有值」和「能用」是两件事 —— 空值、解析失败的字符串都算不能用。 */
function cxSignWhen(it) {
  const fmt = (sec) => {
    if (!sec) return '';
    const d = new Date(sec * 1000);
    // 有值但解析不了 —— 不是「没有时间」，是「这个值不能用」，交给调用处试下一个
    if (isNaN(d.getTime())) return '';
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
      p(d.getHours()) + ':' + p(d.getMinutes());
  };
  return fmt(it.startAt) || fmt(it.endAt);
}

/** 分类筛选条。只列有数据的类（+ 永远有「全部」）——
 *  一个「考试 0」摆在那儿只会让人以为加载失败了。
 *
 *  🔴 2026-11-11：药丸上**不再挂计数**（原来写「作业 2」）。
 *     一屏 6 类时每个数字要 18px，整行溢出 105px —— 药丸区被排序按钮
 *     挤到 276px，而内容要 381px，最后两颗各被切掉半个字
 *     （用户看见的是「讨」和「按紧急」）。而这一行唯一要做的事是
 *     「一眼看全有哪几类」。数字是统计，点进去就看得到，不值这 105px。
 *     要数数看它上面那行「N 条要交」。 */
function cxCatsHtml(items, group) {
  const c = cxKindCounts(items);
  const cur = cxKindFilter(items);
  const total = (items || []).length;
  // 2026-11-15：这一行原来是**和上面导航一模一样的药丸**，两排挤在一起，
  // 用户看不出哪排是「换页面」、哪排是「筛列表」——「界面太杂乱」说的就是这个。
  // 现在它退成一行灰字：前面挂「只看」两个字，按钮去掉边框和底色，
  // 选中的那个只是**变黑加粗**。视觉重量从「一排按钮」降到「一行说明」。
  // 🔴 2026-11-24 U71：用户圈出「只看」两个字要求去掉（这一排本身就是筛选，不用再解释）。
  let h = '<div class="cx-cats" id="cxCats">' +
    '<button class="cx-cat' + (cur === 'all' ? ' on' : '') + '" data-kind="all"' +
    ' aria-label="全部，共 ' + total + ' 条">全部</button>';
  // 🔴 2026-11-24 U73：用户「这个签到是放到三级标题的作业后面啊，就是全部，
  //    作业，其他那一排」。当时「作业 / 签到」两颗都常驻、固定在最前面。
  // 🔴 2026-11-28 U122：用户改主意 ——「把签到页和学习通还有中国大学 MOOC 并列」，
  //    签到成了一级视图，这一排里的「签到」就多余了（用户圈出来说「把这个删了」）。
  //    现在只「作业」一颗常驻；sign 还要显式过滤掉 —— CX_KINDS 里仍留着它
  //    （数据那边 type 2/74 还是签到，不能乱归到「其他」），但只要 items 里
  //    有签到条目它就会自己冒出来，所以这里得挡一道。
  const PINNED = ['work'];
  const order = PINNED.concat(CX_KINDS.filter((k) => PINNED.indexOf(k) < 0 && k !== 'sign'));
  order.forEach((k) => {
    if (PINNED.indexOf(k) < 0 && !c[k]) return;
    h += '<button class="cx-cat' + (cur === k ? ' on' : '') + '" data-kind="' + k + '"' +
      ' aria-label="' + CX_KIND_NAME[k] + '，共 ' + (c[k] || 0) + ' 条">' +
      CX_KIND_NAME[k] + '</button>';
  });
  h += '</div>';
  // 🔴 2026-11-11：「按紧急度」不再挤在这一行右边。
  //     药丸区只剩 276px（360dp 上 246px），而 6 颗药丸要 303px ——
  //     最后两颗被各切掉半个字，用户看见的是「讨」和「按紧急」。
  //     排序移去头部那行（`.cx-hd`）当一颗 11px 的文字按钮：那一行本来就
  //     「左边 N 条要交 / 右边 5 分钟前 · 3 门课」，它属于同一种元信息，
  //     而且 11px 不撑高那一行。药丸行从此独占整宽，6 类一屏看全。
  return h;
}

/** 排序切换。放在 `.cx-hd` 右端（见 cxPaintTodo）——
 *  它回答的是「这张表怎么排」，和「共几门课」是同一类元信息。 */
function cxSortHtml(group) {
  const byCourse = group === 'course';
  return '<button class="cx-sort' + (byCourse ? ' on' : '') + '" id="cxSort" type="button"' +
    ' aria-label="' + (byCourse ? '当前按课程排序，点击改为按紧急度'
                                : '当前按紧急度排序，点击改为按课程') + '">' +
    (byCourse ? '按课程' : '按紧急度') + '</button>';
}

/** 紧急度排序。
 *  🔴 没倒计时的**垫底**，但不能当 0 —— 那不等于已经过期。
 *     实测真有「未交但没写截止时间」的作业。 */
/** 三段排序的档位：0 还能赶上 / 1 没有截止时间 / 2 已经过期。
 *  🔴 以前直接按剩余分钟升序 —— 过期那条剩余是**负数**，负数最小 ⇒ 排最前面，
 *     一年前的通知占着首屏第一行，真要交的作业掉到第三屏。
 *     后端 open_items.sort 已经是三段，这里是「按课程分堆」之后的重排，
 *     两边口径必须一致，否则分堆视图又把过期项顶回来。 */
function cxSortRank(it) {
  const m = cxMinLeft(it);
  if (m == null) return 1;
  if (it.endAt && it.endAt < Date.now() / 1000) return 2;
  return 0;
}

function cxSortItems(items) {
  return items.slice().sort((a, b) => {
    const ra = cxSortRank(a); const rb = cxSortRank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 0) {
      const x = cxMinLeft(a); const y = cxMinLeft(b);
      return (x || 0) - (y || 0);
    }
    return String(a.course || a.title || '')
      .localeCompare(String(b.course || b.title || ''));
  });
}

/** 按课程分堆。堆的顺序看「这堆里最急的那条」——
 *  一门课有明天到期的，就该排在只有下周到期的课前面。 */
function cxGroupByCourse(items) {
  const map = new Map();
  items.forEach((it) => {
    const k = String(it.course || '') || '（没写课程名）';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(it);
  });
  const out = [];
  map.forEach((list, course) => {
    let min = null;
    list.forEach((it) => {
      const mm = cxMinLeft(it);
      if (mm != null && (min == null || mm < min)) min = mm;
    });
    out.push({ course: course, items: cxSortItems(list), min: min });
  });
  out.sort((a, b) => {
    if (a.min == null && b.min == null) return a.course.localeCompare(b.course);
    if (a.min == null) return 1;
    if (b.min == null) return -1;
    return a.min - b.min;
  });
  return out;
}

/** 一条待办。
 *  `showCourse` 为 false 时（按课程分组里）不再重复写课程名。
 *  `showKind` 只在「全部」里为 true —— 分类视图里标题栏已经写着是哪类了，
 *  每条再挂一枚「作业」标纯属噪声。
 *
 *  🔴 有 `url` 的条目可以点开（作业、考试都有详情页；签到/讨论/通知没有，
 *     活动是弹在课程页里的，没有独立地址）。点开走 App 内 WebView，
 *     因为**学习通和门户共用同一个 java.net cookie 罐子**，WebActivity
 *     会把它整个倒进 WebView —— 所以点进去是已登录状态，不用再登一次。
 *     走系统浏览器就不行了，那是第三个罐子。 */
/** 绝对截止时间：10-23 23:59。跨年才带年份（同一年的都省掉，短一些）。 */
function cxDueAt(sec) {
  if (!sec) return '';
  const d = new Date(sec * 1000);
  if (isNaN(d.getTime())) return '';
  const p = (n) => (n < 10 ? '0' + n : '' + n);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return (sameYear ? '' : d.getFullYear() + '-') +
    p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
    p(d.getHours()) + ':' + p(d.getMinutes());
}

/** 手动标了「我交过了」的作业（2026-11-13）。
 *
 *  为什么需要：我们判「交没交」只能看学习通自己翻没翻状态。实测有
 *  「在小程序里交了、网页状态还写着未交」的作业 —— 那条会一直挂在列表上、
 *  一直按点提醒、课表上一直挂一颗刻度。用户唯一的办法是卸载重装，
 *  而这明明是「他知道自己交了」这一件再简单不过的事。
 *
 *  🔴 key 是 `课程|标题`，值是标记那一刻的**截止秒**。
 *     存截止秒而不是 `true`：老师把截止时间改晚时这条应该复活 ——
 *     他并没有交那份新期限的作业。差 1 小时以内算同一次，
 *     因为学习通列表只给「剩余 90 小时」，每次反推都会差几秒。
 */
function cxMarkKey(it) {
  return String((it && it.course) || '') + '|' + String((it && it.title) || '');
}

function cxDoneMarks() {
  const v = store.get(KEY.cxDone, null);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return v;
}

function cxMarksSave(m) {
  const keys = Object.keys(m || {});
  if (!keys.length) { store.del(KEY.cxDone); return; }
  store.set(KEY.cxDone, m);
}

/** 这条被手动标成交过了吗。`endAt` 缺失的（没有截止时间）标了就认。 */
function cxMarkedDone(it) {
  const m = cxDoneMarks();
  const key = cxMarkKey(it);
  if (!Object.prototype.hasOwnProperty.call(m, key)) return false;
  const at = Number(m[key]) || 0;
  const end = Number(it && it.endAt) || 0;
  if (!at || !end) return true;
  return Math.abs(end - at) <= 3600;
}

/** 标记 / 取消标记。返回标记后的状态。
 *
 *  🔴 只改本地这一份，**不**去改学习通的任何状态（只读红线）。
 *     所以它不是「替他交作业」，只是「告诉他这条我不用再看见」。 */
function cxMarkDone(it, on) {
  const m = cxDoneMarks();
  const key = cxMarkKey(it);
  if (!key || key === '|') return false;
  if (on) m[key] = Number(it && it.endAt) || Math.floor(Date.now() / 1000);
  else delete m[key];
  cxMarksSave(m);
  // 三处要跟着变：列表（沉到已完成）、提醒（不再响）、课表刻度（那颗点消失）。
  // 🔴 少了任何一处，用户都会觉得「标了没用」—— 而这三处他每天都会看到。
  try { _dueIdx = null; } catch (e) { /* 还没初始化过就算了 */ }
  remindPush(true);
  widgetPush();          // 桌面上那条「最近要交」也要跟着变/消失
  if (CUR_PAGE === 'schedule') renderSchedule();
  if (CUR_PAGE === 'exams') cxPaint();
  renderMe();
  return on;
}

/* ---- 左滑「已读」（2026-11-23）--------------------------------------
 * 用户：「作业或者通知改为向左滑动变为已读（收起）」。
 * 这里是列表那一侧的全部逻辑：存 key、判断、清理。
 * 🔴 和「我交过了」（cxDone）是两件事，别合并：
 *    cxDone 是「这份我交了」，要沉到已完成、不再提醒；
 *    cxRead 只是「这条我看过了，先从我眼前收起来」，不影响任何提醒。 */

function cxReadMarks() {
  const v = store.get(KEY.cxRead, null);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return v;
}

/** 这个 key 被收起过吗。作业用 `课程|标题`，通知用 `mail:…` 前缀。 */
function cxKeyRead(k) {
  const key = String(k || '');
  if (!key || key === '|') return false;
  return Object.prototype.hasOwnProperty.call(cxReadMarks(), key);
}

/** 这条被左滑收起了吗。老数据里可能没有这个键，一律当「没读」。 */
function cxIsRead(it) {
  return cxKeyRead(cxMarkKey(it));
}

/** 通知（收件箱）那一条的 key。通知不落盘，靠这个前缀和作业的 key 分开记。 */
function cxMailKey(it) {
  const u = String((it && it.u) || '');
  const t = String((it && it.t) || '');
  return 'mail:' + (u || t);
}

/** 收起一条（按 key）。DOM 上只带 key，所以这条路是主力。 */
function cxMarkReadKey(key) {
  const k = String(key || '');
  if (!k || k === '|') return false;
  const m = cxReadMarks();
  const nowSec = Math.floor(Date.now() / 1000);
  m[k] = nowSec;
  // 攒太多就顺手清一轮：超过 60 天的 key 不再有意义（那条作业早就结束了）。
  // 不清理的话这个对象会一年一年地长下去，而它每次画列表都要读一遍。
  Object.keys(m).forEach((x) => {
    if (nowSec - (Number(m[x]) || 0) > 60 * 86400) delete m[x];
  });
  store.set(KEY.cxRead, m);
  return true;
}

/** 收起一条（按条目对象）。 */
function cxMarkRead(it) {
  return cxMarkReadKey(cxMarkKey(it));
}

/** 把一条从「已读」里放回去（2026-11-23，右滑「未读」用）。
 *  和 cxMarkRead 对称：只是把那个 key 从名单里删掉，条目下次重画就回到待办里。 */
function cxMarkUnreadKey(key) {
  const k = String(key || '');
  if (!k) return false;
  const m = cxReadMarks();
  if (!Object.prototype.hasOwnProperty.call(m, k)) return false;
  delete m[k];
  store.set(KEY.cxRead, m);
  return true;
}

/** 全部恢复（「已读」折叠段里那个「全部放回来」）。 */
function cxReadClear() {
  store.del(KEY.cxRead);
}

/** 从当前扫描结果里按 key 找回条目。标记按钮只带 key 出门（DOM 里存整个对象
 *  太重，而且重画之后旧对象就过期了）。
 *  🔴 必须把「收件箱捡回来的」也算进来（2026-11-15）：那几条不在 CX.data 里，
 *     只查扫描结果的话，它们身上的「我交过了」点了没反应 —— 而点了没反应
 *     正是用户上一轮抱怨的那件事。 */
function cxFindWork(key) {
  const d = CX.data;
  if (!key) return null;
  const rows = (d && Array.isArray(d.items)) ? d.items : [];
  for (const it of rows) {
    // 不再限定 kind==='work'：练习也有这颗药丸了（2026-11-15），
    // 只认 key 就够了 —— key 是「课程|标题」，本来就唯一。
    if (it && cxMarkKey(it) === key) return it;
  }
  for (const it of (Array.isArray(d && d.doneItems) ? d.doneItems : [])) {
    if (it && cxMarkKey(it) === key) return it;
  }
  for (const it of cxMailTodoItems()) {
    if (cxMarkKey(it) === key) return it;
  }
  return null;
}

/** 这条到底做完没有。返回 'done' / 'todo' / 'over'（来不及了）/ ''（这类没有「交没交」）。
 *
 *  用户 2026-11-09：「在每个作业和随堂练习旁边都加上已完成和未完成」。
 *
 *  🔴 为什么要在前端再算一遍，而不是直接用后端那个 state：
 *     后端 state 是三档（todo / done / ended），ended 混了「做完了」和
 *     「没做、时间过了」两种 —— 而这两件事对用户的含义完全相反。
 *     这里按「有没有截止且已经过了」拆开，说的才是他要的那句话。
 *  🔴 只给作业 / 考试 / 练习三类标：签到有自己的卡（签了没有写在卡上），
 *     讨论和通知没有「完成」这个概念 —— 硬标一个「未完成」等于凭空造出一个待办。
 */
function cxDoneOf(it) {
  const k = cxKindOf(it);
  if (k !== 'work' && k !== 'exam' && k !== 'quiz') return '';
  if (it.state === 'done') return 'done';
  // 手动标过「我交过了」的，和学习通自己说「已完成」一样对待 ——
  // 沉到已完成那一段，不再占「还有几条要交」的名额。
  if (cxMarkedDone(it)) return 'done';
  // 🔴 2026-11-15：练习的「做完没」和「这场活动结束了没」是两件事。老师没点
  //    结束的那场练习在活动列表里永远是 live，但它已经躺在「已完成」那批里
  //    （nameTwo 说已完成）—— 只看 state 的话，一条交过的练习会同时出现在
  //    「还能做」和最上面。这里按标题认一次，认出来就是已完成。
  if (k === 'quiz') {
    const t = cxTitleKey(it.title);
    if (t && cxDoneTitleSet().has(t)) return 'done';
  }
  const m = cxMinLeft(it);
  if (m != null && m < 0) return 'over';
  return 'todo';
}

const CX_DONE_TEXT = { done: '已完成', todo: '未完成', over: '已截止' };

function cxItemHtml(it, showCourse, showKind, inRead) {
  const min = cxMinLeft(it);
  const k = cxKindOf(it);
  const dn = cxDoneOf(it);
  const isDone = dn === 'done';
  // 已经过点了（学习通还会在列表里留一阵，缓存也会留更久）——
  // 这时候写「还剩 不到 1 分钟」还标红，是在催一件已经办不了的事。
  // 🔴 做完的不算「过点」：它的 endAt 当然在过去（做完了时间才走完），
  //    照 over 渲染会在一条「已完成」旁边写「已截止 11-08」——
  //    用户看了会以为「它说我超时了」，而其实早就交上去了。
  const over = min != null && min < 0 && !isDone;
  // 只有真·临近（一天以内）才标红。没倒计时的不标 —— 那不等于过期。
  const urgent = min != null && min >= 0 && min <= 1440;
  const link = it.url ? String(it.url) : '';
  const due = cxDueAt(it.endAt);

  // ---- 右边那**一句话**（2026-11-11 重做）----
  // 用户：「每个待做的作业条目都很丑」。
  // 原来是上下两行（「还剩 4 天」/「截止 11-15 19:07」）+ 左边一个圆点，
  // 一条作业里五段字，四种字号，右边缘还分成两行 —— 读起来像报错日志。
  // 现在压成一句：`4 天 22 小时 · 11-16 16:31`（还剩多久 · 几点截止）。
  //   · 去掉「还剩」两个字：它右边的数就是天数，不需要主语；
  //   · 去掉「截止」两个字：同一句话的第二个数字只能是截止时间；
  //   · 「已截止」保留 —— 那不是一个时间，是一个结论。
  // 一行字省下 16px，一屏多出一条作业；也才有地方把课程名写全。
  // 做完的不算倒计时：它的 endAt 当然在过去，照 over/还剩 渲染会写出
  // 「不到 1 分钟」这种吓人的假话。做完的只说截止的那一刻。
  // ⚠️ 只有这一支保留「截止」两个字：一条已完成旁边孤零零一个「11-08 21:49」，
  //    读完不知道那是交的时间还是截止的时间。待办那一支有倒计时领着，不用这两个字。
  // 🔴 红色只落在**倒计时**上，后面那个绝对时间一直是灰的：
  //    一整句都染红的话，页面上「急」的信号就从「还剩 20 分钟」扩散到一串日期，
  //    真正该被看见的那个数反而混进去了（DESIGN：红色只花在数据上，别花满一行）。
  // 只有作业能手动标「我交过了」：练习通常在课堂上就做完了、考试交了就是交了，
  // 它们的状态比我们准。多开两类只会多两种点错的机会。
  // 🔴 2026-11-15 改：练习也要能标。用户原话：「消息里面的随堂练习，有很多
  //    已经做完了，但老师没有手动结束，这种理应不再置顶」—— 老师不点结束，
  //    学习通就一直说这场活动在进行中，我们**没有任何别的证据**说明我做过了。
  //    能给他的是他自己知道的那一句「我交过了」，标完就不再顶在最上面。
  //    考试仍然不给：考试交没交，学习通从来没有认错过。
  // 从收件箱捡回来的（fromMail）不分类型都给一颗：它本来就没有「交没交」可查，
  // 那颗按钮的唯一意思是「这条我看过了，别再摆在这儿」—— 考试也一样。
  // 不给的话，一条捡来的考试会永远钉在待办里，没有任何办法收拾掉。
  // ---- 「我交过了」那颗药丸：2026-11-23 整块删掉 ----
  // 用户原话：「有了已读就把我交过了，给删掉」。
  // 两件事本来就重复：左滑「已读」管「这条我看过了、先收起来」，
  // 学习通自己给的「已完成 / 未完成」管「交没交」——
  // 中间那颗手动药丸既没人点对过，还占着第二行 60px。
  // 🔴 cxMarkedDone / cxMarkDone 这两个函数**留着**：日历、桌面提醒、
  //    旧数据里标过的条目都还在读它，删函数会让那些地方静默失效。
  // 药丸没了之后，第二行腾出 60px，绝对截止时间就写回来（不再 compact）。
  const compactWhen = false;
  const whenHtml = isDone
    ? (due ? '<span class="cx-l">截止 ' + due + '</span>' : '')
    : over
      ? '<span class="cx-l over">已截止' + (due ? ' ' + due : '') + '</span>'
      : (min != null
          ? '<span class="cx-l' + (urgent ? ' urgent' : '') + '">' + cxLeft(min) + '</span>' +
            (due && !compactWhen ? '<span class="cx-due">' + due + '</span>' : '')
          : (due ? '<span class="cx-l">' + due + '</span>' : ''));
  // 「我交过了」那颗药丸 2026-11-23 删了（理由见上面那段）。这里不再产出 markHtml。
  // data-read-key 给左滑手势用（见 attachSwipeRead）。
  // `.cx-item-in` 是真正滑动的那一层：外层不动，内层往左移，
  // 底下的「已读」标记才露得出来。
  const readKey = cxMarkKey(it);
  return '<div class="cx-item' + (link ? ' tap' : '') + (over ? ' cx-over' : '') + '"' +
    (readKey && readKey !== '|' ? ' data-read-key="' + escAttr(readKey) + '"' : '') +
    (link ? ' data-url="' + escAttr(link) + '"' +
            ' data-title="' + escAttr(it.title || '') + '"' : '') + '>' +
    // 「已读」段里的条目反过来：底下那层写「未读」，右滑才露出来（2026-11-23）。
    (inRead
      ? '<span class="cx-unreadtag" aria-hidden="true">未读</span>'
      : '<span class="cx-readtag" aria-hidden="true">已读</span>') +
    '<div class="cx-item-in">' +
    '<div class="cx-t">' +
    // 🔴 2026-11-11：标题里**已经写了类型**的就不再挂分类标。
    //    签到类后端给的 title 就叫「签到」，讨论类叫「第三章 栈和队列 讨论」——
    //    前面再挂一枚同名药丸，用户看见的是「签到 签到」「讨论 … 讨论」。
    //    类型看不出来的那几条（比如「实验报告一」）照旧挂标，那才是它要回答的问题。
    // 快查到的「现在就能做」（0.52.3 v6）：橙底那枚小标，压在所有分类标前面。
    // 用户要的就是「一眼看见、立刻点进去」—— 它出现的时候通常只剩几分钟。
    (it.liveNow ? '<span class="cx-k is-live">进行中</span>' : '') +
    (showKind && String(it.title || '').indexOf(CX_KIND_NAME[k]) < 0
      ? '<span class="cx-k">' + esc(CX_KIND_NAME[k]) + '</span>' : '') +
    (CX.newKeys && CX.newKeys.has(cxItemKey(it))
      ? '<span class="cx-new">新</span>' : '') +
    esc(it.title) +
    '</div>' +
    '<div class="cx-m">' +
    // 🔴 2026-11-09 用户要的「已完成 / 未完成」，一条一个结论，放最前面
    //    （课程名会被 ellipsis 吃掉，状态不能被吃）。
    //    2026-11-11 去掉了它前面那个小圆点：和右边的倒计时排在一起看，
    //    圆点像个走错位置的列表符号。
    (dn ? '<span class="cx-st ' + dn + '">' + CX_DONE_TEXT[dn] + '</span>' : '') +
    (showCourse ? '<span class="cx-c">' + esc(it.course) + '</span>' : '') +
    // 签到/讨论这类活动，学习通自己会给一句状态文字（「已签到」「待批阅」）。
    // 🔴 作业/考试/练习已经有「已完成 / 未完成」那个标了，再挂一句学习通的原话
    //    会变成「未完成 … 未交」—— 同一件事说两遍，还把课程名挤掉。
    // 🔴 通知不给时间位：它的 endTime 是**活动自己的生命周期终点**，不是待办截止。
    //    （后端 parse_active 已经把 notice 的 endAt/leftMin 置空，这里再兜一层。）
    (!dn && it.status ? '<span class="cx-s">' + esc(it.status) + '</span>' : '') +
    // 右端那一组（倒计时 / 标记 / 打开箭头）包成一块靠右对齐。
    // 分开排的话，没有倒计时的那几条里这颗药丸会飘在课程名后面 ——
    // 一列表的右边缘参差不齐，扫的时候要重新找位置。
    '<span class="cx-r">' +
    (k === 'notice' || !whenHtml ? '' : whenHtml) +
    (link ? '<svg class="cx-go" viewBox="0 0 24 24" aria-hidden="true">' +
            '<path d="M9 6l6 6-6 6"/></svg>' : '') +
    '</span>' +
    '</div></div></div>';
}

/** 点条目 → 在 App 内打开详情页。
 *
 *  ⚠️ 网页版（没有原生壳）没有 WebView，只能新开标签页 —— 那个罐子里
 *     没有学习通的 cookie，进去要重新登一次。这一点在按钮文案里说清楚。 */
function cxOpenItem(el) {
  const url = el && el.dataset ? el.dataset.url : '';
  if (!url) return;
  const name = (el.dataset && el.dataset.title) || '学习通';
  if (NATIVE && window.NativeApi && typeof NativeApi.openWeb === 'function') {
    let why = 'none';
    try { why = NativeApi.openWeb(url, name); }
    catch (e) { why = 'fail: ' + ((e && e.message) || e); }
    if (why === '') return;
    // 老 APK / 起不来 —— 退回浏览器，宁可多登一次也不能点了没反应
  }
  if (!openExternal(url)) toast('打不开浏览器，可以复制链接手动打开');
}

/** 登录态过期时的一条捷径。
 *
 *  用户 2026-10-22 的原话：「能不能把学习通的账号密码也存到本地，
 *  后续再看就不需要输入账号密码了」。
 *  账号密码在第一次登录时就加密存了，过期时只需要点一下 —— 密码留空，
 *  后端拿本机那份去换新凭证。**不自动重试**：超星的 needVcode 撞一次
 *  就要人做滑块，必须是人主动点的。
 */
function cxRelinkHtml() {
  const s = CX.scan || {};
  if (s.state !== 'error' || s.kind !== 'auth' || !CX.canRelink) return '';
  // 🔴 2026-11-23：这一颗是**次选**（用存着的密码再试一次），
  // 主按钮是下面那颗「检查一次」。两颗都写 primary 的话，卡片里并排两条
  // 一模一样的实心大按钮，没有任何主次 —— 用户说「这个 UI 都没建立好」。
  return '<button class="btn block" id="cxRelink">用存着的密码重连</button>';
}

async function cxRelink() {
  const btn = $('cxRelink');
  if (btn) { btn.disabled = true; btn.textContent = '重连中…'; }
  try {
    // pass 留空 = 用本机存的那份。账号照传，后端会核对是不是同一个人 ——
    // 对不上直接拒，免得拿别人的密码去撞学习通的风控。
    const r = await api('/api/cx/login', { user: CX.user, pass: '' });
    if (!r.ok) {
      toast(r.error || '重连没成功');
      if (r.pwdStale) CX.canRelink = false;   // 存的那份错了，已经删掉
      cxPaint();
      return;
    }
    CX.state = 'ok';
    CX.canRelink = true;
    toast('重连上了');
    cxScanStart();
  } catch (e) {
    toast('重连出错：' + e.message);
    cxPaint();
  }
}

/** 底部动作 + 断开。放在页面里，不再有「关闭弹层」那种东西。
 *
 *  0.33.0：三颗并成一行。以前「断开学习通」是单独一整行（44px + 12 上边距），
 *  在「一屏装下」的预算里它占了 56 —— 而它是三者里最不常用的一个。
 *  降成一行里的小字按钮，仍然带二次确认（`cxDisconnect` 的 askConfirm）。
 */
function cxFootHtml(withScan) {
  // 文案写「打开学习通」而不是「浏览器打开」：走的是 App 内 WebView，
  // 那边带着学习通的登录态（和门户共用一个 cookie 罐子），点进去是已登录的。
  // 交给系统浏览器就变成第三个罐子，每次都要重登一次。
  //
  // 🔴 0.39.1：这一行原来还有第三颗「断开」。用户 2026-11-01：
  //    「删除东西的功能你做的实在是显眼过头了……还容易让用户误触」。
  //    它紧挨着「打开学习通」—— 两个按钮相隔 8px，一个天天点、一个一学期
  //    点一次，还都是 44px 高。断开是**删凭证**，误触一次的代价是重新登录。
  //    现在只在「我的 → 账号管理 → 学习通 → 断开」。
  // 🔴 0.50.0 v8：这一排**只许有两颗**，都是「天天点」的。
  //    「后台自动」的入口曾经塞在这里当第三颗（v5），两处都不对：
  //    · 用户 2026-11-01 的教训是「一个学期点一次的东西不许挨着天天点的」，
  //      并排 8px、一样高，就是误触的来源；
  //    · `check_danger_quiet` 钉的就是这一排只剩常用动作 —— 它红得对。
  //    现在入口在「我的」标题行右边（`#meAuto`，见 autoRepaint）。
  return '<div class="cx-acts">' +
    (withScan ? '<button class="btn primary" id="cxScan">重新检查</button>' : '') +
    '<button class="btn" id="cxOpen">打开学习通</button>' +
    '</div>';
}

/** 后台开关一动就重画界面上对应的控件。
 *  2026-11-24：「我的」那个 #meAuto 按钮删了，这里只剩慧生活详情里的开关。 */
function autoRepaint() {
  wtPaintAutoRow();
}

/* ---------------- 学习通收件箱（通知中心） ----------------
 *
 * 用户 2026-11-13：「学习通的收件箱能不能也兼容进来，毕竟网页端有」。
 *
 * 它和学习页别的东西**不是一个来源**：作业/考试/签到来自「课程 → 活动」，
 * 收件箱是 notice.chaoxing.com 那个通知中心（老师发通知、平台公告）。
 * 所以单独拉、单独缓存、单独一张弹层 —— 不并进分类药丸，
 * 否则「作业 3 条」和「老师发了个通知」会混在同一张表里，
 * 而后者没有截止时间、也不该出现在「还有几条要交」里。
 *
 * 🔴 接口是纯逆向的（见 chaoxing.py 的 NOTICE_LIST），随时可能变。
 *    所以它坏了**绝不影响**学习页：拿不到就只是没有这一条入口，
 *    作业照样看、照样提醒 —— 用户不会因为收件箱挂了而用不了 App。
 */

/** 多久重拉一次。后端也有一份 5 分钟缓存，这里是对齐而不是另立一套：
 *  离开这页再回来时不该在同一个 5 分钟里连问好几次。 */
const CX_MAIL_TTL_MS = 5 * 60 * 1000;

/** 未读条数。
 *  🔴 `r` 是「已读」的布尔（后端把 `isread` 的 '0'/'1' 在那边就归一了）。
 *    这里千万别写 `!it.r` 之外的判断 —— 前后端各算一次未读必然对不上。 */
function cxMailUnread(list) {
  return (Array.isArray(list) ? list : []).filter((it) => it && it.r === false).length;
}

/** 拉一次收件箱。`force` 穿透后端的 5 分钟缓存（用户点「刷新」）。 */
async function cxMailLoad(force) {
  if (CX.state !== 'ok') return;                 // 没连学习通，不问
  if (CX.mail.state === 'loading') return;       // 已经在拉了
  CX.mail.state = 'loading';
  try {
    const r = await api('/api/cx/notices' + (force ? '?force=1' : ''));
    if (r && r.ok) {
      CX.mail.list = Array.isArray(r.list) ? r.list : [];
      CX.mail.unread = cxMailUnread(CX.mail.list);
      CX.mail.err = String(r.err || '');
      CX.mail.kind = String(r.kind || '');
      CX.mail.state = 'ok';
      // 读到了就顺手把里面「作业列表没有的」捡进待办（见 cxMailHarvest）。
      // 🔴 放在这里而不是画的时候：这一步要写盘，不能每次重画都写一遍。
      cxMailHarvest();
    } else {
      // 🔴 失败**不清空**上一次的列表：那会把「上次读到的 3 条」变成
      //    「一条都没有」，用户会以为老师没发。和作业那条「没读到 ≠ 没有」
      //    是同一件事。有旧数据就继续显示，只在弹层里说「这次没更新上」。
      CX.mail.err = String((r && r.error) || '读不到收件箱');
      CX.mail.kind = String((r && r.kind) || 'net');
      CX.mail.state = CX.mail.list.length ? 'ok' : 'error';
    }
  } catch (e) {
    CX.mail.err = '读不到收件箱';
    CX.mail.kind = 'net';
    CX.mail.state = CX.mail.list.length ? 'ok' : 'error';
  }
  // 🔴 成功失败都记时间。只在成功时记的话，失败会变成「每次重画都再拉一次」，
  //    这一页会因为一个挂掉的小接口不停发请求。
  CX.mail.at = Date.now();
  if (CX.mail.state === 'ok') CX.mail.unread = cxMailUnread(CX.mail.list);
  if (CUR_PAGE === 'exams') cxPaint();
}

/* ---------------- 作业 / 考试也进「消息」（2026-11-15） ----------------
 *
 * 用户：「各种作业之类的消息在发布和快结束时能直接在收件箱里面提示，
 * 能不能把收件箱也作为作业和考试的信息来源之一」。
 *
 * 学习通的收件箱里只有老师主动发的通知。而「新发了一份作业」「这份明天就截止」
 * 这两件事**从来不进通知**，偏偏是学生最怕漏的。所以这里不另发请求，
 * 直接拿**已经扫到的那份待办**合成两条提醒，摆在同一个弹层里。
 *
 * 🔴 合成的东西必须长得像合成的：这一段有小标题「作业与考试」，
 *    和学校发的通知分开排 —— 混在一起会让人以为老师真发了这么一条。
 * 🔴 各只取三条。列成十条就又变成「一个要读的列表」，
 *    而它本来只回答一件事：有没有新的事、有没有快到的。
 * 🔴 「新发布」只能按**我们第一次看见它**算：学习通不给发布时间。
 *    所以措辞是「新」，不是「刚刚发布」。
 */
const CX_EV_FRESH = 3 * 86400;    // 第一次见到它之后的 3 天内算「新」
const CX_EV_SOON = 24 * 60;       // 24 小时内截止算「快到了」
const CX_EV_MAX = 3;

function cxSeenMap() {
  const v = store.get(KEY.cxSeen, null);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return v;
}

/** 记下「第一次见到」的时刻，顺手清掉一周前的。**只在真有条目时才写盘。**
 *  每次扫到都要调一次（见 cxPaintTodo）—— 只在第一次画的时候记的话，
 *  用户装完之后第一眼看的那批全算「新」，第二天再装一次又全算「新」。 */
function cxSeenTouch(items) {
  const rows = Array.isArray(items) ? items : [];
  if (!rows.length) return;
  const m = cxSeenMap();
  const now = Math.floor(Date.now() / 1000);
  let dirty = false;
  rows.forEach((it) => {
    const k = cxMarkKey(it);
    if (!k || k === '|') return;
    if (m[k]) return;                     // 见过就不动它 —— 否则永远「新」
    m[k] = now;
    dirty = true;
  });
  Object.keys(m).forEach((k) => {
    if (now - (Number(m[k]) || 0) > 7 * 86400) { delete m[k]; dirty = true; }
  });
  if (dirty) store.set(KEY.cxSeen, m);
}

/** 合成出来的那两条提醒：新发布的 / 快截止的作业和考试。各最多三条。 */
function cxEvents() {
  const d = CX.data;
  const items = (d && Array.isArray(d.items)) ? d.items : [];
  const seen = cxSeenMap();
  const now = Math.floor(Date.now() / 1000);
  const fresh = [];
  const soon = [];
  items.forEach((it) => {
    if (!it) return;
    const k = cxKindOf(it);
    if (k !== 'work' && k !== 'exam' && k !== 'quiz') return;
    if (it.state === 'done' || cxMarkedDone(it)) return;   // 交过的别再提醒
    // 练习还要多看一眼「学习通那批已完成里有没有它」：老师没点结束的那场，
    // state 永远是 live（见 cxDoneOf 那段）。
    if (cxKindOf(it) === 'quiz') {
      const tk = cxTitleKey(it.title);
      if (tk && cxDoneTitleSet().has(tk)) return;
    }
    const min = cxMinLeft(it);
    if (min != null && min < 0) return;                    // 已经过了，说了也没用
    const t0 = Number(seen[cxMarkKey(it)]) || 0;
    if (t0 && now - t0 <= CX_EV_FRESH) fresh.push(it);
    if (min != null && min <= CX_EV_SOON) soon.push(it);
  });
  fresh.sort((a, b) =>
    (Number(seen[cxMarkKey(b)]) || 0) - (Number(seen[cxMarkKey(a)]) || 0));
  soon.sort((a, b) => (cxMinLeft(a) || 0) - (cxMinLeft(b) || 0));
  const f = fresh.slice(0, CX_EV_MAX);
  const s = soon.slice(0, CX_EV_MAX);
  return { fresh: f, soon: s, n: f.length + s.length };
}

/** 一条合成消息：`新` / `快` 一枚小标 + 标题 + 课程 · 还剩多久。 */
function cxEvRow(it, tag) {
  const url = String(it.url || '');
  const course = String(it.course || '');
  const min = cxMinLeft(it);
  const bits = [course, min != null ? cxLeft(min) : cxDueAt(it.endAt)].filter(Boolean);
  return '<div class="ml-evrow' + (url ? ' tap' : '') + '"' +
    (url ? ' data-ev="' + escAttr(url) + '"' +
           ' data-evtitle="' + escAttr(it.title || '') + '"' : '') + '>' +
    '<span class="ml-evk ' + (tag === '新' ? 'fresh' : 'soon') + '">' + tag + '</span>' +
    '<span class="ml-evt">' + esc(it.title || '') + '</span>' +
    '<span class="ml-evm">' + esc(bits.join(' · ')) + '</span>' +
    '</div>';
}

/* ---------------- 收件箱 → 作业 / 考试（2026-11-15） ----------------
 *
 * 用户：「收件箱可以作为一个信息获取渠道，如果发现收件箱里出现作业列表
 * 没有出现的，那就把它存进学习界面的作业或者考试里面，不要仅仅停留在收件箱」。
 *
 * 为什么真的会「有消息、没作业」：老师发通知时顺手挂一条任务，那条任务可能
 * 开在别的教学班、或者本来就只在消息里发（没走到作业列表那一页）。作业列表
 * 是「本学期这几门课的作业页」，消息是「老师按了什么」，两个集合本来就不重合。
 * 而漏掉一条的代价是扣分 —— 所以消息里认得出是作业/考试的，要捡回来。
 *
 * 🔴 只捡**带地址、且地址明显指向任务**的那几条：认不出来的（开会、放假、
 *    交材料）一条都不捡。把通知当作业塞进待办，用户会被一串假待办逼到
 *    不再看这一页 —— 那比漏一条更糟。
 * 🔴 捡回来的和扫到的长得不一样，所以带 `fromMail: 1`：课程那一格写「消息」，
 *    让人一眼知道**这条不是作业列表里的那一行**，我们没核对过它的截止时间。
 * 🔴 存根要落盘（见 KEY.cxMailTodo）：收件箱只有 5 分钟缓存，重启就更没了。
 *    不落盘的话，用户看到的还是「消息里有、作业里没有」—— 等于没做。
 * 🔴 去重按**归一化的标题**（去空格、书名号、标点）。扫描到同一条时以扫描
 *    那份为准，存根自己退场。
 */
const CX_MAIL_TODO_MAX = 40;      // 存根上限。再多就不是「漏了一条」了
const CX_MAIL_TODO_KEEP = 21 * 86400;   // 三周还没进作业列表 ⇒ 它大概真不是作业

/** 标题归一化：只用来比「是不是同一条」。学习通那两边写法常常差几个符号。 */
function cxTitleKey(s) {
  return String(s || '')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[《》<>「」『』【】\[\]（）()、，。：:；;！!？?·—\-_~"'`]/g, '')
    .toLowerCase();
}

/** 消息里那个地址指的是哪一类任务。认不出来返回空串（= 不捡）。
 *  `attachment` 里学习通自己写的 `examOrWork` 就在地址上，所以先认它。 */
function cxMailKindOf(u) {
  const s = String(u || '').toLowerCase();
  if (!s) return '';
  if (s.indexOf('examorwork') >= 0) {
    if (/examorwork=exam|examorwork%3dexam/.test(s)) return 'exam';
    if (/examorwork=work|examorwork%3dwork/.test(s)) return 'work';
    // 没带参数：地址本身就是 examApi 那条 —— 至少能分出「不是练习」
    if (s.indexOf('exam') >= 0 && s.indexOf('work') < 0) return 'exam';
    return 'work';
  }
  if (s.indexOf('quiz') >= 0) return 'quiz';
  if (s.indexOf('exam') >= 0 || s.indexOf('examid') >= 0) return 'exam';
  if (s.indexOf('dowork') >= 0 || s.indexOf('workid') >= 0 ||
      s.indexOf('/mooc2/work') >= 0 || s.indexOf('/work/list') >= 0) return 'work';
  return '';
}

function cxMailTodoLoad() {
  const v = store.get(KEY.cxMailTodo, null);
  return Array.isArray(v) ? v : [];
}

function cxMailTodoSave(rows) {
  const list = (rows || []).slice(0, CX_MAIL_TODO_MAX);
  if (!list.length) { store.del(KEY.cxMailTodo); return; }
  store.set(KEY.cxMailTodo, list);
}

/** 从当前这批消息里捡作业/考试，和存根合并。返回合并后的存根。 */
function cxMailHarvest() {
  const list = Array.isArray(CX.mail.list) ? CX.mail.list : [];
  const old = cxMailTodoLoad();
  const took = {};                 // 归一化标题 → 存根（本次结果）
  old.forEach((r) => {
    if (!r || !r.t) return;
    took[cxTitleKey(r.t)] = r;
  });
  list.forEach((it) => {
    if (!it) return;
    const u = String(it.u || '');
    const k = cxMailKindOf(u);
    if (!k) return;
    const title = String(it.t || '').replace(/\s+/g, ' ').trim();
    if (!title) return;
    const key = cxTitleKey(title);
    if (!key || took[key]) return;      // 已经有了（先到先得，旧的保留）
    took[key] = { k: k, t: title.slice(0, 80), u: u,
                  at: Number(it.at) || Math.floor(Date.now() / 1000) };
  });
  const now = Math.floor(Date.now() / 1000);
  const rows = Object.keys(took).map((k2) => took[k2])
    .filter((r) => r && r.at && (now - r.at) <= CX_MAIL_TODO_KEEP);
  // 最新的排前面，超上限的从最旧那头丢
  rows.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  cxMailTodoSave(rows);
  return rows.slice(0, CX_MAIL_TODO_MAX);
}

/** 存根 → 条目。和已经扫到的、或已经标记过的重复就不出现。 */
function cxMailTodoItems() {
  const rows = cxMailTodoLoad();
  if (!rows.length) return [];
  const d = CX.data;
  const have = {};
  ((d && Array.isArray(d.items)) ? d.items : []).forEach((it) => {
    if (!it) return;
    have[cxTitleKey(it.title)] = 1;
  });
  ((d && Array.isArray(d.doneItems)) ? d.doneItems : []).forEach((it) => {
    if (!it) return;
    have[cxTitleKey(it.title)] = 1;
  });
  const out = [];
  rows.forEach((r) => {
    if (!r || !r.t) return;
    if (have[cxTitleKey(r.t)]) return;        // 作业列表里已经有了 ⇒ 以那份为准
    const it = {
      kind: r.k || 'work', kindName: '消息',
      title: r.t, course: '消息', status: '',
      state: 'todo', left: '', leftMin: null,
      startAt: null, endAt: null, url: String(r.u || ''),
      fromMail: 1,
    };
    if (cxMarkedDone(it)) return;             // 标过「我交过了」的就不再出现
    out.push(it);
  });
  return out;
}

/** 把存根并进列表（不改入参）。 */
function cxWithMailTodo(list) {
  const arr = Array.isArray(list) ? list : [];
  const extra = cxMailTodoItems();
  if (!extra.length) return arr;
  return arr.concat(extra);
}

/** 从存根里删掉一条（按标题）。收件箱里捡回来的那条「处理完了」就这样退场。 */
function cxMailTodoDrop(title) {
  const key = cxTitleKey(title);
  if (!key) return;
  const old = cxMailTodoLoad();
  const rows = old.filter((r) => cxTitleKey(r && r.t) !== key);
  if (rows.length !== old.length) cxMailTodoSave(rows);
}

/** 学习页头部那行右端那颗「消息」。没有未读时也是普通灰字 ——
 *  入口不能只在有未读时才出现，否则用户永远不知道它存在。
 *
 *  🔴 2026-11-23：红点**只认未读消息**（用户：「这个消息不要一直冒红点」）。
 *     以前还并进了「新作业 / 快截止」那个计数，于是只要还有没到期的作业，
 *     红点就永远亮着 —— 那个信息列表里本来就看得到，挂在入口上等于常亮。 */
function cxMailHtml() {
  // 已经点开看过多少条。服务端的 unread 是**累计**的，点开看完它不会变小，
  // 所以这里按「比看过的多了几条」算 —— 有新消息照样亮，看过就灭。
  const seen = CX.mail.seenN || 0;
  const n = Math.max(0, (CX.mail.unread || 0) - seen);
  return '<button class="cx-sort cx-mail' + (n ? ' on' : '') + '" id="cxMail"' +
    ' type="button" aria-label="学习通消息' +
    (n ? '，' + n + ' 条未读' : '') + '">消息' +
    (n ? '<i class="cx-mdot"></i>' : '') + '</button>';
}

/** 一条消息的时间：11-13 10:22。没有时间就空着 —— 不要编。 */
function cxMailWhen(sec) {
  const t = Number(sec) || 0;
  if (!t) return '';
  const d = new Date(t * 1000);
  if (isNaN(d.getTime())) return '';
  const p = (n) => (n < 10 ? '0' + n : '' + n);
  return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
    p(d.getHours()) + ':' + p(d.getMinutes());
}

/** 收件箱弹层。
 *
 *  为什么用弹层而不是新一页：它是一次「看看有没有事」的扫视，看完就关；
 *  做成一级页面得加返回、加 tab 高亮，而它一周也开不了几次。 */
function cxMailOpen() {
  cxMailPaint();
  // 🔴 点开就算看过：把「已看过多少条」记下来，红点当场灭（2026-11-23
  //    用户：「这个消息不要一直冒红点」）。服务端那个 unread 不会因为
  //    我们看一眼就变小，不记这一笔的话红点永远亮着。
  const n = CX.mail.unread || 0;
  if (n > (CX.mail.seenN || 0)) {
    CX.mail.seenN = n;
    try { cxPaintTodo(); } catch (e) { /* 头部不在这一页就算了 */ }
  }
  // 打开这一下顺手更新一次，但**不**每次都拉：30 秒内刚拉过就直接看。
  if (Date.now() - (CX.mail.at || 0) > 30000) cxMailLoad(false);
}

/** 现在就能做的 —— 一条还在进行中的练习 / 签到。
 *
 *  用户 2026-11-14：「很多随堂练习只有几分钟持续时间，当场刷新完全来不及」。
 *  消息里那几颗「打开」是老师发通知时给的；而**正在进行的**我们本来就知道
 *  （扫过一次就在 CX.data.items 里，见 cxScanAll）。所以弹层一打开就先说
 *  这一句：现在有没有能做的、还剩多久、点哪儿。
 *
 *  🔴 只用本地已经有的那批数据，**不为它发请求**。打开弹层顺带跑一次 40 秒的
 *     扫描，等于把「看一眼消息」变成一次等待 —— 那正是用户抱怨的事。
 *  🔴 只认 quiz / sign：讨论和通知不赶时间，混进来会让这条横条不再意味
 *     「现在必须动手」。
 *  🔴 只画一条（最急的那条）。列成一串就又变回「一个要读的列表」。
 */
function cxMailLive() {
  const items = (CX.data && CX.data.items) || [];
  const quick = (CX.live && CX.live.items) || [];
  let best = null;
  const all = items.concat(quick);
  all.forEach((it) => {
    if (!it || !it.url) return;
    if (it.kind !== 'quiz' && it.kind !== 'sign') return;
    // 🔴 2026-11-15：这里原来只判 `it.state === 'live'`，于是「我做完了、
    //    老师没点结束」的练习会一直占着这一格 —— 用户看到的是「现在就能做」，
    //    点进去却是自己早就交过的那份。判据改成共用的那一个（cxLiveOpen）：
    //    做过的不算、老师忘关的不算。
    if (!cxLiveOpen(it)) return;
    // 没有剩余分钟数的（nameFour 为空）排在有数的后面 —— 拿不准就先不抢位置。
    const rank = (typeof it.leftMin === 'number') ? Math.max(0, it.leftMin) : 1e9;
    if (!best || rank < best.rank) best = { it: it, rank: rank };
  });
  return best ? best.it : null;
}

function cxMailPaint() {
  const list = CX.mail.list || [];
  // 🔴 2026-11-23：左滑收起的那几条不摆出来（用户要的「已读（收起）」）。
  //    key 带 `mail:` 前缀，和作业那套（`课程|标题`）分开记 —— 两者标题可能一样。
  const rows = list.map((it, i) => ({ it: it, i: i }))
                   .filter((x) => !cxKeyRead(cxMailKey(x.it)));
  const readN = list.length - rows.length;
  let h = '<div class="sh-title">学习通消息</div>';
  // 先说「现在能做什么」，再说「收到过什么」。顺序反过来，用户得先读完
  // 一串旧消息才看见那条还剩两分钟的练习。
  const lv = cxMailLive();
  if (lv) {
    const kd = lv.kind === 'sign' ? '签到' : '随堂练习';
    const left = String(lv.left || '').trim();
    h += '<div class="ml-live">' +
      '<div class="ml-live-h">' +
        '<span class="ml-live-k">' + esc(kd) + '</span>' +
        (left ? '<span class="ml-live-w">' + esc(left) + '</span>' : '') +
        '<button class="ml-go is-live" data-live="1" type="button">去作答' +
          '<svg viewBox="0 0 24 24" aria-hidden="true">' +
          '<path d="M9 6l6 6-6 6"/></svg></button>' +
      '</div>' +
      '<div class="ml-live-t">' + esc(String(lv.title || '').trim() || kd) + '</div>' +
    '</div>';
  }
  // 作业 / 考试的两种变化，摆在「现在就能做」下面、学校通知上面。
  // 位置的理由：上面那条是「立刻动手」，这一段是「知道有这么回事」，
  // 学校通知是「老师说的话」—— 三档不同的紧迫程度，从上到下。
  const ev = cxEvents();
  if (ev.fresh.length || ev.soon.length) {
    h += '<div class="ml-ev">' +
      '<div class="ml-ev-h">作业与考试<span>从待办里挑出来的</span></div>' +
      ev.fresh.map((it) => cxEvRow(it, '新')).join('') +
      ev.soon.map((it) => cxEvRow(it, '快')).join('') +
      '</div>';
  }
  if (CX.mail.state === 'error' && !list.length) {
    h += '<p class="tip note bad">' + esc(CX.mail.err || '读不到收件箱') +
      (CX.mail.kind === 'auth' ? '，请点下方「刷新」重新连接' : '') + '</p>';
  } else if (!rows.length) {
    h += readN
      ? '<p class="tip note">消息都收起来了（' + readN + ' 条）。</p>' +
        '<button class="btn block" id="mlReadAll">全部放回来</button>'
      : '<p class="tip note">' +
        (CX.mail.state === 'loading' ? '正在读…' : '暂时没有消息。') + '</p>';
  } else {
    // 有旧数据但这次没更新上：说一句，但不把列表拿掉。
    if (CX.mail.err) {
      h += '<p class="tip note bad">以下为上次记录。</p>';
    }
    h += '<div class="ml-list">' + rows.map((row) => {
      const it = row.it;
      const i = row.i;
      const open = CX.mail.open === i;
      const when = cxMailWhen(it.at) || String(it.when || '');
      const meta = [String(it.w || ''), when].filter(Boolean).join(' · ');
      // 这条消息指向的任务（作业 / 随堂练习）。空就是没有 —— 不长按钮，
      // 也不猜一个地址。见 native.js 的 cxNoticeUrl。
      const go = String(it.u || '');
      return '<div class="ml-item' + (it.r === false ? ' unread' : '') +
        (open ? ' open' : '') + '" data-ml="' + i + '"' +
        ' data-read-key="' + escAttr(cxMailKey(it)) + '">' +
        '<span class="ml-readtag" aria-hidden="true">已读</span>' +
        '<div class="ml-in">' +
        '<div class="ml-h"><span class="ml-t">' + esc(it.t || '（无标题）') + '</span>' +
        (go
          ? '<button class="ml-go" data-go="' + i + '"' +
            ' aria-label="打开这条消息里的任务">打开<svg viewBox="0 0 24 24"' +
            ' aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>'
          : '') +
        (it.r === false ? '<i class="ml-dot"></i>' : '') + '</div>' +
        (meta ? '<div class="ml-m">' + esc(meta) + '</div>' : '') +
        (open ? '<div class="ml-c">' + esc(it.c || '这条没有正文。') + '</div>' : '') +
        '</div></div>';
    }).join('') + '</div>';
    if (readN) {
      h += '<button class="cx-more" id="mlReadAll">已读 ' + readN + ' 条 · 全部放回来</button>';
    }
  }
  h += '<div class="sheetbtns">' +
    '<button class="btn" id="mlClose">关闭</button>' +
    '<button class="btn primary" id="mlRe">刷新</button>' +
    '</div>';
  $('sheetBody').innerHTML = h;
  $('sheetMask').hidden = false;
  $('mlClose').addEventListener('click', () => { $('sheetMask').hidden = true; });
  $('mlRe').addEventListener('click', async () => {
    CX.mail.open = -1;
    $('mlRe').textContent = '正在读…';
    await cxMailLoad(true);
    cxMailPaint();
  });
  const liveGo = $('sheetBody').querySelector('[data-live]');
  if (liveGo && lv) {
    liveGo.addEventListener('click', () => {
      if (!openApp(lv.url, lv.title || '学习通')) {
        toast('打不开浏览器，可以复制链接手动打开');
      }
    });
  }
  // 合成的作业 / 考试提醒：点整行 = 打开那条作业（和列表里同一套打开方式）。
  $('sheetBody').querySelectorAll('[data-ev]').forEach((el) => {
    el.addEventListener('click', () => {
      const u = String(el.dataset.ev || '');
      if (!u) return;
      if (!openApp(u, el.dataset.evtitle || '学习通')) {
        toast('打不开浏览器，可以复制链接手动打开');
      }
    });
  });
  $('sheetBody').querySelectorAll('[data-ml]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      // 「打开」那颗按钮和「展开这条」是两件事。先认按钮 ——
      // 落在它身上就只管跳转，别顺手把这条折起来（那一下会让按钮跑掉）。
      const hit = ev.target && ev.target.closest
        ? ev.target.closest('.ml-go') : null;
      if (hit) {
        ev.stopPropagation();
        const k = Number(hit.dataset.go);
        const it = (CX.mail.list || [])[k] || {};
        const u = String(it.u || '');
        if (!u) { toast('这条消息里没有能打开的任务'); return; }
        // 在 App 内打开（WebActivity 会把 cookie 倒进罐子，进去就是登录态）。
        // 起不来就退回浏览器 —— 宁可多登一次，也不能点了没反应。
        if (!openApp(u, '学习通')) toast('打不开浏览器，可以复制链接手动打开');
        return;
      }
      const i = Number(el.dataset.ml);
      CX.mail.open = (CX.mail.open === i) ? -1 : i;
      cxMailPaint();
    });
  });

  // 「已读 N 条 · 全部放回来」。只清 `mail:` 那批 —— 作业的已读不能跟着一起放。
  const mlAll = $('mlReadAll');
  if (mlAll) {
    mlAll.addEventListener('click', () => {
      const m = cxReadMarks();
      Object.keys(m).forEach((k) => { if (k.indexOf('mail:') === 0) delete m[k]; });
      store.set(KEY.cxRead, m);
      cxMailPaint();
    });
  }

  /* ---- 左滑收起通知（2026-11-23）----------------------------------
   * #sheetBody 是**固定容器**（每次换的只是 innerHTML），所以监听只能挂一次；
   * 挂多次的话一次手势会触发 N 遍。用 dataset 打标记，和 #cxBody 同一套。 */
  const sb = $('sheetBody');
  if (!sb.dataset.mlSwipe) {
    sb.dataset.mlSwipe = '1';
    let sx = 0, sy = 0, ax = '', row = null, at = 0;

    sb.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { row = null; return; }
      const el = e.target && e.target.closest
        ? e.target.closest('.ml-item[data-read-key]') : null;
      if (!el) { row = null; return; }
      row = el; sx = e.touches[0].clientX; sy = e.touches[0].clientY; ax = '';
    }, { passive: true });

    sb.addEventListener('touchmove', (e) => {
      if (!row || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - sx;
      const dy = e.touches[0].clientY - sy;
      if (!ax) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        ax = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'x' : 'y';
        if (ax === 'y') { row = null; return; }
      }
      if (ax !== 'x') return;
      const d = Math.max(-96, Math.min(0, dx));
      const inner = row.querySelector('.ml-in');
      if (inner) {
        inner.style.transition = 'none';
        inner.style.transform = 'translate3d(' + d + 'px,0,0)';
      }
    }, { passive: true });

    sb.addEventListener('touchend', () => {
      if (!row) return;
      const el = row; row = null;
      const inner = el.querySelector('.ml-in');
      if (!inner) return;
      const m = /translate3d\((-?[\d.]+)px/.exec(inner.style.transform || '');
      const dx = m ? Number(m[1]) : 0;
      inner.style.transition = '';
      if (dx > -56) { inner.style.transform = ''; return; }
      at = Date.now();
      cxMarkReadKey(el.dataset.readKey);
      inner.style.transform = 'translate3d(-100%,0,0)';
      setTimeout(() => { cxMailPaint(); }, 180);
    }, { passive: true });

    // 滑动之后浏览器补的那一下 click 要吞掉，否则「划走一条还顺手展开了它」。
    sb.addEventListener('click', (e) => {
      if (Date.now() - at < 400) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }
}

async function cxDisconnect() {
  const ok = await askConfirm('断开学习通',
    '将清除本机记录并退出登录', '断开');
  if (!ok) return;
  try { await api('/api/cx/logout', {}); } catch (e) { /* 本地清掉就行 */ }
  cxStopPoll();
  CX.state = 'none'; CX.user = ''; CX.data = null; CX.scan = null;
  CX.age = -1; CX.saved = false; CX.canRelink = false;
  // 🔴 收件箱一起清。不清的话换个人拿到这台手机，点开「消息」看到的
  //    还是上一个人的老师发的通知 —— 和作业缓存同一个道理。
  CX.mail = { state: '', list: [], unread: 0, age: -1, err: '', kind: '', at: 0, open: -1 };
  renderMe();
  cxPaint();
  toast('已断开学习通');
}

/** 重画之后重新挂事件。每次 innerHTML 都会把监听器一起冲掉，必须重挂。 */
// 上一次左滑收起的时刻（毫秒）。touchend 之后浏览器还会补一个 click，
// 靠它把那一脚吞掉 —— 不然会出现「划走一条，还顺手把详情页打开了」。
let cxReadSwipeAt = 0;

/** 给一个列表容器挂上「左滑 → 已读」，以及「已读段里右滑 → 未读」。
 *
 *  🔴 学习通（`#cxBody`）和中国大学 MOOC（`#moocBody`）共用这一份：
 *     两边的手感、阈值、反馈必须一模一样，各写一遍必然漂移。
 *  🔴 用 `dataset.swipeRead` 打标记：`#cxBody` 这个元素本身不随重画换掉，
 *     不打标记的话每次 cxBind 都会多挂一套监听。
 *  手势骨架照课表翻周那套：8px 起判、横向位移大于纵向 1.4 倍才接管 ——
 *  否则列表纵向滚动会被抢掉。滑动的是 `.cx-item-in`，外层 `.cx-item` 不动，
 *  底下那层标签才露得出来。
 *
 *  🔴 2026-11-23 两条新规矩：
 *    ① **长按不算滑动**。用户长按是想选字/复制，手指按住不动也会收到几个
 *      一两像素的 touchmove；超过 450ms 还没判定方向就直接放弃 ——
 *       否则「长按一下，右边蹦出『已读』两个字」（用户截图）。
 *    ② 「已读」段里的条目改成**右滑 → 未读**：滑出来的是左边那两个字，
 *       松手就把它放回待办列表（cxMarkUnreadKey）。 */
function bindSwipeRead(host, repaint) {
  if (!host || host.dataset.swipeRead) return;
  host.dataset.swipeRead = '1';
  let sx = 0, sy = 0, ax = '', row = null, t0 = 0, mode = 'left';

  host.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { row = null; return; }
    const el = e.target && e.target.closest
      ? e.target.closest('.cx-item[data-read-key]') : null;
    if (!el) { row = null; return; }
    row = el;
    // 在「已读」段里 → 只能往右滑（滑出来的是「未读」）；列表里 → 往左滑。
    mode = el.closest('.cx-readlist') ? 'right' : 'left';
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    ax = '';
    t0 = Date.now();
  }, { passive: true });

  host.addEventListener('touchmove', (e) => {
    if (!row || e.touches.length !== 1) return;
    // ① 长按：按住超过 450ms 还没分方向，就别抢这一下（选字、复制、系统菜单）
    if (!ax && Date.now() - t0 > 450) { row = null; return; }
    const dx = e.touches[0].clientX - sx;
    const dy = e.touches[0].clientY - sy;
    if (!ax) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      ax = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'x' : 'y';
      if (ax === 'y') { row = null; return; }   // 纵向滚动，交还给列表
    }
    if (ax !== 'x') return;
    // 最多露出 96px（底下那个标签的宽度）；方向由 mode 定死，不许反着滑
    const d = mode === 'left'
      ? Math.max(-96, Math.min(0, dx))
      : Math.min(96, Math.max(0, dx));
    const inner = row.querySelector('.cx-item-in');
    if (inner) {
      inner.style.transition = 'none';
      inner.style.transform = 'translate3d(' + d + 'px,0,0)';
    }
  }, { passive: true });

  const reset = () => {
    if (!row) return;
    const inner = row.querySelector('.cx-item-in');
    row = null;
    if (inner) { inner.style.transition = ''; inner.style.transform = ''; }
  };
  // 系统打断（来电、通知栏、切后台）时必须归位，否则那一条会停在半开状态。
  host.addEventListener('touchcancel', reset, { passive: true });

  host.addEventListener('touchend', () => {
    if (!row) return;
    const el = row;
    row = null;
    const inner = el.querySelector('.cx-item-in');
    if (!inner) return;
    const m = /translate3d\((-?[\d.]+)px/.exec(inner.style.transform || '');
    const dx = m ? Number(m[1]) : 0;
    inner.style.transition = '';
    const key = el.dataset.readKey;

    if (mode === 'left') {
      if (dx > -56) {                    // 没划够：弹回去
        inner.style.transform = '';
        return;
      }
      cxReadSwipeAt = Date.now();
      if (key) cxMarkReadKey(key);
      // 先把它划出去（有反馈），180ms 后重画列表 —— 直接重画会「啪」一下消失。
      inner.style.transform = 'translate3d(-100%,0,0)';
      toast('已收起，在下面「已读」里能找回来');
      setTimeout(() => { repaint(); }, 180);
      return;
    }

    // 右滑（只在「已读」段里）→ 放回待办
    if (dx < 56) { inner.style.transform = ''; return; }
    cxReadSwipeAt = Date.now();
    if (key) cxMarkUnreadKey(key);
    inner.style.transform = 'translate3d(100%,0,0)';
    toast('已放回列表');
    setTimeout(() => { repaint(); }, 180);
  }, { passive: true });
}

function cxBind() {
  // ⚠️ 必须用箭头函数转一层：直接把 cxScanStart 交给 addEventListener 的话，
  //    第一个参数是 Event 对象（真值），冷却判断会被当成「用户手点」——
  //    虽然结果正好对，但那是碰巧，不是本意。
  // 🔴 2026-11-09：第二参数从「没传」改成 true —— 「重新检查」必须重扫作业。
  //    以前是 `cxScanStart(true)`，force 是 undefined ⇒ 后端走「结课判定」，
  //    被判成结课的课只探一下签到，**作业列表一个请求都不发**。
  //    于是用户做完作业再点「重新检查」，看到的还是上一轮那份状态：
  //    「明明交了，还显示没完成」。这就是那句反馈的根因。
  //    用户手点这一下的意思本来就是「别信缓存，给我重查」——
  //    自动扫（进页面那条路）仍然 force=false，保持按课表收范围。
  if ($('cxScan')) $('cxScan').addEventListener('click', () => cxScanStart(true, true));
  if ($('cxRelink')) $('cxRelink').addEventListener('click', cxRelink);
  // 「往期课程 · 屏蔽设置」入口（2026-11-23）。每次重画都是新节点，必须重绑。
  if ($('cxSkipSet')) $('cxSkipSet').addEventListener('click', openCxSkipSheet);
  if ($('cxOpen')) $('cxOpen').addEventListener('click', () => {
    // 有原生壳就走 App 内 WebView（带着学习通登录态）；
    // 网页版没得选，只能新开标签页 —— 那边要重新登一次，所以文案分开写。
    if (NATIVE && window.NativeApi && typeof NativeApi.openWeb === 'function') {
      let why = 'none';
      try { why = NativeApi.openWeb(CX_HOME, '学习通'); }
      catch (e) { why = 'fail: ' + ((e && e.message) || e); }
      if (why === '') return;
    }
    if (!openExternal(CX_HOME)) toast('打不开浏览器，可以复制链接手动打开');
  });
  // 0.39.1：`#cxOut`（底栏那颗「断开」）已删，见 cxFootHtml 的说明。
  // 断开仍走 cxDisconnect，只是入口在「账号管理 → 学习通」。
  // 条目点开：事件委托挂一次就够，别每条都挂 —— 列表最多几十条，
  // 每条挂一个监听器会在每次重画时堆积。
  // 🔴 而且 #cxBody 这个**元素本身**不随重画换掉（换的只是它的 innerHTML），
  //    所以这里必须打标记，否则 cxBind 每调一次就多挂一个监听器，
  //    点一下会打开 N 个窗口。
  if ($('cxBody') && !$('cxBody').dataset.cxBound) {
    $('cxBody').dataset.cxBound = '1';
    $('cxBody').addEventListener('click', (e) => {
      // 刚左滑过的那一下不当成「点开详情」：touchend 之后浏览器会补一个
      // click，不吞掉就成了「划走一条、还顺手开了详情页」。
      if (Date.now() - cxReadSwipeAt < 400) {
        e.preventDefault(); e.stopPropagation(); return;
      }
      // 「我交过了」那颗药丸 2026-11-23 删了（用户：「有了已读就把我交过了，给删掉」），
      // 这里不再有 data-cxmark 分支。收起条目改走左滑「已读」。
      // 0.33.0：「还有 N 条没显示」—— 展开就是全铺（这时才需要滑，
      // 而且是用户自己点开的）。用体量而不是 true/false：
      // 换分类后这个数字就不对了，只能按条数放。
      if (e.target && e.target.closest && e.target.closest('#cxMore')) {
        CX.showN = 9999;
        cxPaint();
        return;
      }
      // 「已完成 N 条」—— 展开/收起做完的那一段。和「还有 N 条」同一个手势，
      // 但它不会把 showN 拉到全量：两件事各管各的。
      if (e.target && e.target.closest && e.target.closest('#cxDoneMore')) {
        CX.showDone = !CX.showDone;
        cxPaint();
        return;
      }
      // 「已读 N 条」—— 左滑收起的那一段，展开/收起。
      if (e.target && e.target.closest && e.target.closest('#cxReadMore')) {
        CX.showRead = !CX.showRead;
        cxPaint();
        return;
      }
      // 「全部放回来」：把左滑收起的全部恢复成待办。
      // 误滑几条之后，一条条右滑回来太慢 —— 这里给一个一次到位的出口。
      if (e.target && e.target.closest && e.target.closest('#cxReadAll')) {
        cxReadClear();
        toast('已读的都放回列表了');
        cxPaint();
        return;
      }
      // 收件箱。2026-11-13 加，理由见 cxMailOpen 上面那段。
      // ⚠️ 必须排在 `.cx-item.tap` 那条**前面**：它是 `.cx-hd` 里的一颗按钮，
      //    不在任何条目里，但顺序写反了以后一旦有人把药丸挪进列表就会串味。
      if (e.target && e.target.closest && e.target.closest('#cxMail')) {
        cxMailOpen();
        return;
      }
      // 签到卡里的行也是同一种「点开详情」，所以一起收在这里。
      const el = e.target && e.target.closest
        ? e.target.closest('.cx-item.tap, .cx-srow.tap') : null;
      if (el) cxOpenItem(el);
    });

    /* ---- 左滑收起（2026-11-23）--------------------------------------
     * 用户：「作业或者通知改为向左滑动变为已读（收起）」。
     * 手势本体在 bindSwipeRead 里 —— 学习通和 MOOC 共用那一份。 */
    bindSwipeRead($('cxBody'), cxPaint);
  }
  // 签到卡的「看全部」。展开状态存在 CX.signOpen 上 —— 重画时 DOM 会换掉。
  // 🔴 2026-11-24 U73：签到卡只在「签到」这颗药丸下渲染（仍在 #cxBody 里），
  //    所以这里的 id 就是不带后缀的那一份。
  if ($('cxSignMore')) {
    $('cxSignMore').addEventListener('click', () => {
      CX.signOpen = !CX.signOpen;
      cxRepaint();
    });
  }
  // 「这次新查到 N 条」上的「知道了」：收起提示，也把条目的「新」标一起去掉。
  // 两件事要一起做 —— 留着标记、只收起提示的话，用户会以为那些标还在提示什么。
  if ($('cxNewBarX')) {
    $('cxNewBarX').addEventListener('click', () => {
      CX.newKeys = null;
      cxPaint();
    });
  }
  if ($('cxCats')) {
    $('cxCats').querySelectorAll('.cx-cat').forEach((b) => {
      b.addEventListener('click', () => {
        const k = b.dataset.kind === 'all' ? 'all' : b.dataset.kind;
        if (k === (CFG.cxKind || 'all')) return;
        CFG.cxKind = k;
        CFG.cxKindTouched = true;   // U68：用户自己选过，切视图时不再替他重置
        CX.showN = CX_FIRST;   // 换了分类，首屏重新铺起
        store.set(KEY.settings, CFG);
        cxPaint();
      });
    });
  }
  // 排序：一颗按钮切两态。原来是「按紧急度 | 按课程」两个 seg 按钮，
  // 单占一行 48px，紧贴在分类药丸下面 —— 90px 只为了「筛」这一件事。
  if ($('cxSort')) {
    $('cxSort').addEventListener('click', () => {
      CFG.cxGroup = (CFG.cxGroup === 'course') ? 'all' : 'course';
      CX.showN = CX_FIRST;
      store.set(KEY.settings, CFG);
      cxPaint();
    });
  }
}

/** 「有东西没读到」那一块。
 *
 *  改之前长这样（用户 2026-10-23 的原话是「未找到入口什么的是什么意思」）：
 *      40 处没查到，这些课的作业/考试可能没列进来：
 *      · 作业：拿不到入口：20 门
 *      · 考试：这门课拿不到考试入口：20 门
 *
 *  三个毛病：
 *    1. 「入口」是内部说法 —— 他既不知道指什么，也不知道自己能做什么。
 *    2. 同一门课被数了两遍（作业一次、考试一次），20 门课显示成「40 处」。
 *    3. 「页面里没这个入口」（不用管）和「登录态失效」（要管）摆在一起，
 *       分不清轻重。
 *
 *  现在按 part 合并：同一批课缺作业 + 缺考试 ⇒ 一句话「没读到作业和考试」；
 *  数字按**课**算；原因分成「页面里没这个入口」（多半结课了）和
 *  「真的没读到」（登录/接口问题）两类，各自说清楚。
 */
/** 「结课 / 不再查」那一段：2026-11-10 起**什么都不画**。
 *
 * 用户原话：「底下的这学期没有 20 门课这一段也不要显示」。
 * 原来这里是「这学期没有 N 门课，不再查（…课名…）」+「全部重查一遍」。
 * 三个问题：① 把「这门课没在超星上发东西」当成一件要用户理解的事；
 * ② 一次列三个课名、灰底一压就是半屏，把下面真正要看的作业挤下去；
 * ③ 「不再查」说得像我们替他做了决定，可他根本没要求过这个判断。
 *
 * 🔴 删掉的那半句话（`cxPausedHead`，2026-10-24 到 2026-11-10 存在过）
 *    连同它的三种说法一起删了 —— 留一个没人调用的函数，等于留着一条
 *    「改回来就能上线」的路，而它的三种说法（「这学期没有」「很久没动静」
 *    「已结课」）各有各的前提，很容易被谁顺手接回去。
 * 🔴 功能没丢：`#cxAllScan`（「全部重查一遍」）也删了，因为它和「重新检查」
 *    调的是同一个 `cxScanStart(true, true)`（见 cxBind）。少一个入口而已，
 *    不是少一个能力。`check_cx_rest_ui.py` 里 [3] 现在就钉这件事。
 */
function cxPausedHtml(d) {
  void d;
  return '';
}

/** 把后端给的失败原因翻译成「用户能做什么」。
 *
 *  🔴 后端的 `why` 是**写给维护者看的**：「课程页返回 202（查得太密，被临时
 *     限流了 —— 过几分钟再试）」。它原样出现在界面上时，用户读到的是
 *     「202」「限流」这些词，还得自己想「那我该干嘛」。用户 2026-11-01：
 *     「用户能看见的一切文案都应该面向用户，不应该有冗余的解释性文案」。
 *
 *  只翻译认得出的几种；认不出来的**照原样显示**（截断到 24 字），
 *  绝不编一句像模像样的话 —— 那是把「不知道」说成了「知道」（红线）。
 */
function cxWhySay(why) {
  const s = String(why || '').trim();
  if (!s) return '没查到';
  if (/202|限流|太密|太频繁|请求过多/.test(s)) return '访问太频繁，被学习通拦了，过几分钟再试';
  if (/登录|失效|无效的用户|未登录/.test(s)) return '登录过期了，去账号管理重连';
  if (/超时|timeout|网络|连接/.test(s)) return '网络没连上';
  return s.length > 24 ? s.slice(0, 24) + '…' : s;
}

function cxFailHtml(failed, d) {
  const noEntry = { work: [], exam: [] };
  const other = new Map();
  // 课程页没打开的课：它的「作业没查」「考试没查」两条**不是另外两件事**，
  // 而是 course 那条失败的直接后果。
  // 🔴 2026-10-24 修：以前这两条会进 other，于是 17 门课被数成
  //    「课程页返回 202：17 门」+「课程页没打开，没查：34 门」——
  //    17 + 34 = 51，可用户总共只有 32 门课。同一件事数了两遍，
  //    而且第二个数字还是重复计数（一门课 work + exam 各一条）。
  const noCourse = new Set();

  failed.forEach((f) => {
    const why = String(f.why || '没查到').slice(0, 50);
    const part = String(f.part || '');
    const code = String(f.code || '');
    const course = String(f.course || '');
    // 0.15.0 之前扫的缓存没有 part —— 退回按 why 原文分组，别因此崩掉
    if (!part) {
      if (!other.has(why)) other.set(why, []);
      other.get(why).push(course);
      return;
    }
    if (code === 'nocourse') { noCourse.add(course); return; }
    if (code === 'noentry' && (part === 'work' || part === 'exam')) {
      if (noEntry[part].indexOf(course) < 0) noEntry[part].push(course);
      return;
    }
    if (!other.has(why)) other.set(why, []);
    other.get(why).push(course);
  });

  const w = noEntry.work; const e = noEntry.exam;
  // 少于 4 门才把课名写出来，多了写出来是一整屏，反而没人看
  const names = (arr) => (arr.length <= 3 ? '（' + arr.join('、') + '）' : '');

  // 🔴 0.47.2：`noentry` 这一批**不再写进界面**。
  //    code=noentry 的含义是「课程页打开了，但里面没有作业/考试入口」——
  //    结课归档的课就是这样，属于**常态**，不是这次出了什么事。
  //    用户 2026-11-06 的截图里那句
  //    「3 门课没查到作业和考试（…）多半已经结课。没查到不等于没有。」
  //    正是这一支，他明确说「这些不用显示」。
  //
  //    真正要报的是**读失败**（限流 / 登录过期 / 网络），那些进 other，一条不少。
  //    唯一的例外见下面 allDead：全部课一个入口都没有 ⇒ 那是改版或解析坏了，
  //    不是「都结课了」，必须吭一声（这条守的是「没读到 ≠ 没有」）。
  let out = '';
  const allDead = !!(d && Number(d.deep) > 0 && !(Number(d.total) > 0) &&
                     (w.length >= Number(d.deep) || e.length >= Number(d.deep)));

  // 其余原因（限流、登录过期、网络）翻译成人话，但**按课去重** ——
  // 一门课可能作业和活动一起挂，不能数两次。
  if (other.size) {
    // 去重后的课数。不能拿 other 里的条目数：一门课挂两处就算了两遍，
    // 那正是原来「20 门课显示成 40 处」的毛病。
    const uniq = [];
    other.forEach((courses) => courses.forEach((c) => {
      if (c && uniq.indexOf(c) < 0) uniq.push(c);
    }));
    const nOther = uniq.length;

    // 只有一种原因，且这一种就覆盖了全部课（绝大多数情况：一次限流全挂）⇒
    // 折成一句「31 门课没查到（学习通限流了，过几分钟再试）」。
    // 0.39.1 之前是「31 门课有东西没读到」+ 一条只有一项的列表 + 两句解释：
    // 一个原因写成三行，用户读到的是「202」这种我们内部的词。
    const groups = Array.from(other.entries());
    const onlyOne = groups.length === 1 &&
      new Set(groups[0][1].filter(Boolean)).size === nOther;

    if (onlyOne) {
      out += '<b>' + nOther + ' 门课没查到</b>' + esc(names(uniq)) +
        '<p>' + esc(cxWhySay(groups[0][0])) + '。</p>';
    } else {
      out += '<b>' + nOther + ' 门课没查到</b>';

      let rows = '';
      groups.forEach((g) => {
        // 按课去重。目前主要靠上面 `nocourse` 那道拦截保证不重复
        // （17 门课 × 作业/考试两条 = 34 条，不拦就会数成 34 门）；
        // 这层是兜底：同一个 why 下真出现重复时，也别把门数数大。
        const uq = Array.from(new Set(g[1].filter(Boolean)));
        rows += '<li>' + esc(cxWhySay(g[0])) + '：' + uq.length + ' 门' +
          esc(names(uq)) + '</li>';
      });
      out += '<ul>' + rows + '</ul>';
    }
    // 0.39.1：这里原来还有一句「其中 N 门课连课程页都没打开，作业和考试
    //    因此也没查 —— 那是「没读到」，不等于没有。」它解释的是**我们的
    //    数据是怎么缺的**，而用户已经知道「N 门没查到」了。删掉。
    //    noCourse 仍然照常收集：它保证上面的门数不重复计数。
    void noCourse;
    out += '<p class="cx-failsub">没查到不等于没有。</p>';
  }

  if (!out && allDead) {
    // 全部课都没有作业/考试入口，而且一条也没读到 ⇒ 不是「都结课了」，
    // 是学习通改版、或者我们解析坏了。这时候不能一声不吭 —— 那会把
    // 「没读到」说成「没有」。
    out = '<b>这次没读到数据</b><p>请稍后重试。</p>';
  }
  if (!out) return '';      // 常态（几门课结课归档）就什么都不显示

  return '<div class="cx-note cx-fail">' + out + '</div>';
}

/** 扫描中的细进度条。
 *
 *  🔴 摆法很关键：它挂在**旧数据上面**，不替换旧数据。
 *     用户在等的时候还能翻上次的列表、还能点开作业看 —— 这才叫「不用等」。
 *     整块换成进度卡是 0.15.2 及以前的行为（见 cxPaintTodo 里的说明）。
 */
function cxScanStripHtml(s) {
  const pct = s.n ? Math.round(s.i / s.n * 100) : 0;
  return '<div class="cx-strip">' +
    '<div class="cx-strip-h">' +
      '<span class="cx-strip-l"><i class="cx-dot"></i>正在更新</span>' +
      '<span class="cx-strip-p">第 ' + (s.i || 0) + '/' + (s.n || '?') + ' 门' +
        (s.course ? ' · ' + esc(s.course) : '') + '</span>' +
    '</div>' +
    '<div class="cx-strip-bar"><i style="width:' + pct + '%"></i></div>' +
    '<p class="cx-strip-t">以下是上次结果，扫完自动更新</p>' +
    '</div>';
}

/** 一条条目的身份。用来算「这次新查到的是哪些」。
 *
 *  为什么不用下标/顺序：扫描结果的顺序会变（按紧急度排），
 *  下标一比全都「变了」。用「类型 + 课程 + 标题」才是稳定的。
 */
function cxItemKey(it) {
  return (it && it.kind ? it.kind : '') + '|' +
         (it && it.courseId != null ? it.courseId : '') + '|' +
         (it && it.title ? it.title : '');
}

/** 一份扫描结果里所有条目的 key。签到也算 —— 「漏了一次签到」正是要看的东西。 */
function cxKeysOf(d) {
  const set = new Set();
  if (!d) return set;
  for (const field of ['items', 'signs', 'otherItems']) {
    const rows = Array.isArray(d[field]) ? d[field] : [];
    for (const it of rows) set.add(cxItemKey(it));
  }
  return set;
}

/** 这次比上次多了哪些。
 *
 *  🔴 三道「不知道就别报」，一条都不能少 —— 都是「宁可不说，也不能瞎说」：
 *
 *  ① 上一份没有 `failed` 字段 ⇒ 不报。
 *     0.15.2 及以前的缓存有 failed，但更老的（或别的客户端写的）没有。
 *     缺了它就没法判断「上次这门课读到没读到」，等于假装上次全读到了 ——
 *     上次漏掉的课会整门被报成「新」。
 *
 *  ② 上一份 items 是空的 ⇒ 不报。
 *     典型形态是「暑假扫过一次 0 条、开学再扫 76 条」，报「新查到 76 条」
 *     等于把整个列表说成新的，比不报更误导。
 *     看起来损失了「上次全交完、这次来了一条新作业」这种场景 ——
 *     但那种时候整屏就那么一两条，标不标「新」都看得见。
 *     （这条是南师侧 2026-10-23 提的，两边实现必须一致，否则同一份数据
 *      在网页版和 APK 上会显示不同的数字。）
 *
 *  ③ 上次或这次没读到某门课（failed 里有它）⇒ 那门课不报。
 *     这次所有条目对它来说都是「第一次见」—— 那不是新作业，
 *     是我们上次没看见。这条和「没读到 ≠ 没有」是同一个道理的两个方向。
 */
function cxDiffNew(prev, now) {
  const out = new Set();
  if (!prev || !now) return out;
  if (!Array.isArray(prev.failed)) return out;
  if (!Array.isArray(prev.items) || !prev.items.length) return out;

  const blind = new Set();
  for (const src of [prev, now]) {
    for (const f of (Array.isArray(src.failed) ? src.failed : [])) {
      if (f && f.course) blind.add(String(f.course));
    }
  }
  const oldKeys = cxKeysOf(prev);
  for (const field of ['items', 'signs', 'otherItems']) {
    const rows = Array.isArray(now[field]) ? now[field] : [];
    for (const it of rows) {
      if (blind.has(String(it.course || ''))) continue;
      const k = cxItemKey(it);
      if (!oldKeys.has(k)) out.add(k);
    }
  }
  return out;
}

/** 「这次新查到 N 条」的一条提示。点「知道了」就收起。 */
function cxNewBarHtml() {
  const n = CX.newKeys ? CX.newKeys.size : 0;
  if (!n) return '';
  return '<div class="cx-newbar">' +
    '<span>这次新查到 <b>' + n + '</b> 条</span>' +
    '<button class="cx-newbar-x" id="cxNewBarX">知道了</button>' +
    '</div>';
}

/** 头部右边那句「这次查了多少」。**只说实话**：
 *  · 0.47.2 起后端给 `scope` ⇒ 有课表时说「本学期 17 门」。
 *    以前写「37 门课里查了 17 门」：那 37 是学习通里**历史上过的全部教学班**，
 *    跟这学期没关系，摆在那儿只会让人以为范围没收窄（用户 2026-11-06 的原话）。
 *  · 老缓存没有 `scope` ⇒ 退回「N 门课」，绝不编一个数出来。
 *
 *  🔴 2026-11-11：去掉「共」和「查的」。这一行是
 *     `5 分钟前 · 3 门课 · 按紧急度`，三个片语一个档位、一个分隔符。
 *     原来写「5 分钟前查的 · 共 3 门课」，两个都是废话字：
 *     数据列表顶上的时间只能是「几时查的」，数字后面的「门课」已经说明单位。
 *     省下的 26px 正好让「按紧急度」也挤进来。 */
function cxScanScope(d) {
  const n = Number((d && d.courses) || 0);
  if (!n) return '';
  if ((d && d.scope) === 'term') return '本学期 ' + n + ' 门';
  return n + ' 门课';
}

function cxPaintTodo() {
  const s = CX.scan || {};
  const d = CX.data;
  let html = '';

  // 进这一页顺手拉一次收件箱（5 分钟一次，后端也有一份同样长的缓存）。
  // 🔴 放在这里而不是 boot：没连学习通的人不该为一个用不上的接口发请求。
  // 🔴 不 await、不挡渲染：收件箱比作业次要得多，它慢或挂都不该让列表晚出现。
  if (CX.state === 'ok' && Date.now() - (CX.mail.at || 0) > CX_MAIL_TTL_MS) {
    cxMailLoad(false);
  }

  // 🔴 2026-10-23 改：扫描时**不再盖掉已有数据**。
  //    以前只要 state === 'scanning' 就把整个 #cxBody 换成一张进度卡，于是
  //    「想看新发的作业」= 盯着进度条等 90 秒，这期间连旧列表都看不见。
  //    用户原话：「学习通每次想看新发的作业都需要全量读取一遍，效率太低了」。
  //    现在：有旧数据就照常显示（只在顶上挂一条细进度），扫完原地替换。
  //    真没数据时才显示整块进度卡 —— 那种情况下本来也没有东西可看。
  const scanning = s.state === 'scanning';

  if (scanning && !d) {
    const pct = s.n ? Math.round(s.i / s.n * 100) : 0;
    html =
      '<div class="card cx-login">' +
      '<h2 class="cx-h">正在检查…</h2>' +
      '<p class="cx-p">第 ' + (s.i || 0) + ' / ' + (s.n || '?') + ' 门课' +
        (s.course ? '（' + esc(s.course) + '）' : '') + '</p>' +
      '<div class="cx-bar"><i style="width:' + pct + '%"></i></div>' +
      (s.phase ? '<p class="cx-note">正在查：' + esc(s.phase) + '</p>' : '') +
      '<p class="cx-note">约需 2 分钟，可稍后回来查看。</p>' +
      '</div>';
    $('cxBody').innerHTML = html;
    return;
  }

  if (!d) {
    // 标题必须跟着状态走（2026-11-23）：上一条是「还没查过」+ 正文「上次出错」，
    // 自相矛盾 —— 用户看到的第一眼就是「这个 UI 都没建立好」。
    const failed = s.state === 'error';
    html =
      '<div class="card cx-login">' +
      '<h2 class="cx-h">' + (failed ? '上次没查成' : '还没查过') + '</h2>' +
      '<p class="cx-p">' +
        (failed ? '上次出错：' + esc(s.err || '') + '。<br>' : '') +
        '大约要 2 分钟。查完会存下来，下次打开直接看。</p>' +
      '<button class="btn primary block" id="cxScan">检查一次</button>' +
      cxRelinkHtml() +
      '</div>' + cxFootHtml(false);
    $('cxBody').innerHTML = html;
    cxBind();
    return;
  }

  // ---- 有数据 ----
  // 记下「第一次见到」的时刻：收件箱里那两条合成提醒（新发布 / 快截止）靠它。
  // 🔴 放在这里而不是扫描完成那一刻：缓存恢复、前后台切回来都会走到这一句，
  //    而扫描完成的回调有三条路（原生 / Python / 恢复），漏一条就少记一批。
  cxSeenTouch(d.items);
  // 快查到的「正在进行」并到最前面（0.52.3 v6，见 cxWithLive）。
  // 🔴 并在这里而不是并进 CX.data：全量扫描那份是唯一真相，不能拿快查去改它。
  // 收件箱捡回来的那几条（0.53.0，见 cxMailTodoItems）也在这里并进来 ——
  // 它们不在扫描结果里，但必须出现在这一页，「消息里有、作业里没有」才叫修好。
  const all = cxWithLive(cxSortItems(
    cxWithMailTodo(Array.isArray(d.items) ? d.items : [])));
  const kind = cxKindFilter(all);
  // 🔴 U122 起没有「签到」这一筛了（签到整页自己画），所以 shown 不需要再为它开空支。
  const shown = kind === 'all' ? all
             : all.filter((it) => cxKindOf(it) === kind);
  // 🔴 2026-11-23：左滑收起的那几条不再摆在这里（用户要的「收起」）。
  //    它们没消失 —— 列表下面有一颗「已读 N 条 · 点开看」，点开能找回来。
  //    和「我交过了」分开：那个沉到已完成段，这个只是收起来。
  const readItems = shown.filter(cxIsRead);
  const items = shown.filter((it) => !cxIsRead(it));
  const group = CFG.cxGroup === 'course' ? 'course' : 'all';

  // 分类各有多少条，下面那排药丸上写着，不在这里重复。
  // 计数按「还用看的」算（已读的那几条不占数），药丸上的数字才和列出来的条数对得上。
  const counts = cxKindCounts(items);
  // 只有「混着好几类」才给每条挂分类标。全是作业的时候挂 4 个「作业」标
  // 纯属噪声 —— 那本来就是绝大多数情况。
  const showKind = kind === 'all' &&
    CX_KINDS.filter((k) => counts[k] > 0).length > 1;
  const dueN = (counts.work || 0) + (counts.exam || 0);
  // 这次**没读到**的课。必须在算头部大字之前就拿到 —— 下面「都清了」和
  // 「所有课的作业都交了」两句话都要先问它。
  // 🔴 2026-10-27 修（南师侧同一处）：以前这两句话完全不管 failed，
  //    于是「登录态过期、一门都没查成」的页面上会写着「都清了」，
  //    紧接着下面又列出 20 门没查到 —— 两句话互相打架，而前一句是假话。
  //    「没读到」被说成「没有」，正是这个产品最不能犯的错。
  // ⚠️ noentry（课程页里根本没这个入口）不算没查成：多半是已结课归档。
  //    算进来的话，学期中每门结课课都会让这句话天天挂着，
  //    用户三天就学会无视它 —— 那比不提示更糟。
  const failed = Array.isArray(d.failed) ? d.failed : [];
  const missedN = new Set(failed
    .filter((f) => String(f.code || '') !== 'noentry')
    .map((f) => String(f.course || ''))).size;
  // 签到已经从待办里摘出去了，所以「作业考试都清了」的时候 all 是空的。
  // 这时候如果还有签到在等，头部不能写「都清了」—— 它会和下面那张
  // 「2 个正在进行」的签到卡直接打架。
  // 🔴 U73：签到卡回到这一页（作为「签到」这颗药丸的内容），列表和头部
  //    都吃同一份合并过快查结果的数据，不再各算一遍。
  //    必须在算头部大字**之前**拿到 —— 下面 isSignView 那支要读 liveSigns。
  const signList = cxSignsWithLive(d);
  const liveSigns = signList.filter(cxSignOpen).length;
  let headMain, headWord;
  if (kind !== 'all') {
    headMain = items.length;
    headWord = ' 条' + CX_KIND_NAME[kind];
  } else if (dueN) {
    headMain = dueN;
    headWord = ' 条要交';
  } else if (items.length) {
    headMain = items.length;
    headWord = ' 条动态';
  } else {
    headMain = 0;
    headWord = '';
  }

  // 🔴 0.49.0：**自动扫不顶进度条**。
  //    用户 2026-11-07：「学习界面每次打开都会在上方出现个进度条并迅速显示
  //    查不到」。那一次扫描不是他发起的，页面上的数据照旧摆着，
  //    头部那行「N 分钟前查的」已经说清是旧的 —— 再顶一条进度条只是噪点。
  //    扫完原地换掉，没有任何痕迹。
  //    ⚠️ 没旧数据时照旧出（包括自动扫）：整页空着又没有进度，
  //       用户只会以为点坏了。手动点「重新查」也照旧出 —— 那是他要看的。
  const quiet = scanning && CX.autoScan;
  // 这次没更新上（自动扫失败），在头部副标题里说，不再占一整行红字。
  const stale = s.state === 'error';
  html = (scanning && !quiet ? cxScanStripHtml(s) : '') + cxNewBarHtml() +
    '<div class="cx-hd">' +
    (headMain ? '<b>' + headMain + '</b>' + headWord
              // 这里**不带数字**：签到有自己那一页，隔一行把同一个数字说两遍
              // 什么都不多，只让人觉得哪儿重复了。
              : (liveSigns ? '签到在进行'
                           : (missedN ? '没查全' : '都清了'))) +
    '<span class="cx-hdm">' + cxAgo(CX.age) + ' · ' +
      (stale ? '这次没更新上' : cxScanScope(d)) + '</span>' +
    // 排序挂在这行右端（2026-11-11 从药丸行搬过来的，理由见 cxCatsHtml）。
    // 收件箱（2026-11-13）排在排序**前面**：两个都是 11px 蓝字，并排时
    // 谁在后面谁就贴着屏幕边缘 —— 未读那个红点贴边会被系统手势区吃掉。
    // `all.length` 为 0 时整条列表都没有，排序没有意义，不出现；
    // 但**消息照样出**：作业全交完了照样可能有一条「老师把作业延期了」的
    // 公告，那正是最该看到的时候。
    // 2026-11-15：两颗动作收进 `.cx-hda` 靠右 —— 原来它们和
    // 「5 分钟前 · 3 门课」一起挤在右半边（那一行四样东西），
    // 左边「3 条要交」后面留一大片空白。现在左边是一整句信息、右边是动作。
    '<span class="cx-hda">' + cxMailHtml() +
    (all.length ? cxSortHtml(group) : '') + '</span>' +
    '</div>';

  // 🔴 0.49.0：失败提示分两种，不再一律顶一条红字。
  //    · 登录态过期（kind=auth）：**必须说**，而且要带一个能点的重连按钮 ——
  //      这是用户唯一能自己解决的那种，光沉默等于让他干等。
  //    · 其他（平台改版 / 网络抖动）：在头部副标题写「这次没更新上」就够了。
  //      每次打开都甩一条红字，只会让人以为 App 坏了 —— 而列表其实是好的。
  if (stale && s.kind === 'auth') {
    html += '<p class="cx-note err">登录已过期，以下为上次记录。</p>' +
            cxRelinkHtml();
  }

  // 🔴 2026-11-24 U71：用户「签到改成列在作业后面」—— 签到卡从顶部移到待办列表之后。
  //    原来它压在首屏最上面，作业反而被挤下去；现在先看作业，签到沉到底部。
  //    （卡片内容与「最近的打卡」展开逻辑不动，只挪位置，见本函数末尾。）

  // 「N 门课已结课，这次没查」—— 摆在列表上面。
  // 放这里而不是塞进失败提示：它不是「出错了」，是「我们主动省了事」，
  // 混在错误里会让人以为扫描坏了。
  html += cxPausedHtml(d);

  // 「往期课程 N 门 · 屏蔽设置」—— 用户 2026-11-23 要的屏蔽入口。
  // 摆在结课提示的位置：它解释的正是同一件事（这些课这轮没细查）。
  html += cxSkipEntryHtml(d);

  // 🔴 0.40.0：排序从「一行两个 seg 按钮」变成分类药丸行右边的一颗切换。
  //    原来那是上下两行（34 + 40 + 两个间距 = 90px），一行分类、一行排序，
  //    做的事却只有一件「筛」。合成一行之后省下 48px，而且更像一件事。
  // 🔴 2026-11-24 U73：签到是这一排里的筛选药丸，不再有独立视图容器。
  // 🔴 2026-11-28 U122：签到药丸撤了，签到自己一整页。这一排只在**真有待办**
  //    时出现 —— 原来靠「有签到数据」也把它撑出来，于是「暂无待办」上面顶着
  //    一排没有东西可筛的药丸（用户截图里就是这个样子）。
  if (all.length) html += cxCatsHtml(all, group);

  // 0.33.0：首屏只铺前 `CX.showN` 条。
  // 这一页天生是长列表（一条 84px），十条就 840px —— 不截的话必须滑。
  // 截断只影响**渲染**，不动 items：分类计数、失败提示、跳过统计还是全量的。
  const cap = Math.max(1, CX.showN || CX_FIRST);
  const shownItems = items.slice(0, cap);

  // 🔴 2026-11-24 U73：「签到」这颗药丸的内容就是原来那张签到卡。
  // 🔴 2026-11-28 U122：签到有自己一整页了（signPaint），学习通这页不再画签到卡 ——
  //    同一件事在两处显示，用户分不清哪边是「真的」。
  if (!items.length) {
    html += '<p class="cx-note">' +
      (all.length ? '暂无'
                  : (missedN
                      ? '有 ' + missedN + ' 门课没读到，结果可能不全。'
                      : '暂无待办')) +
      '</p>';
  } else if (group === 'course') {
    html += '<div class="cx-list cx-list-page">' +
      cxGroupByCourse(shownItems).map((g) =>
        '<div class="cx-grp">' +
        '<div class="cx-grph"><span class="cx-grpn">' + esc(g.course) + '</span>' +
        '<span class="cx-grpc">' + g.items.length + ' 条</span></div>' +
        g.items.map((it) => cxItemHtml(it, false, showKind)).join('') +
        '</div>').join('') + '</div>';
  } else {
    html += '<div class="cx-list cx-list-page">' +
      shownItems.map((it) => cxItemHtml(it, true, showKind)).join('') + '</div>';
  }

  // 🔴 2026-11-24 U68：「调整已完成/已读的位置，减少当前区域占用」。
  //     原来两颗各占一整行、各 44px，中间还夹着空列表提示，孤零零挂在页面中间。
  //     现在把两颗收进同一个横排容器，各占一半、压到 34px —— 一行抵原来两行。
  let doneLineOpen = false;
  const openDoneLine = () => {
    if (doneLineOpen) return;
    html += '<div class="cx-donelines">'; doneLineOpen = true;
  };
  const closeDoneLine = () => {
    if (!doneLineOpen) return;
    html += '</div>'; doneLineOpen = false;
  };
  // 「还有 N 条」也进这一排（2026-11-30）：原来它自己占一整行 44px，
  //    卡片和「已完成」中间被它隔开，看着像两条互不相干的东西挂在页面中间。
  //    并进同一排后，一排胶囊紧跟卡片，和正式版那一排一个位置。
  //    数字仍然说出来 ——「还有 14 条」比光说「展开」有用，能判断值不值得点。
  if (items.length > shownItems.length) {
    openDoneLine();
    html += '<button class="cx-more" id="cxMore">还有 ' +
      (items.length - shownItems.length) + ' 条没显示</button>';
  }
  // ---- 已完成的那一批（2026-11-09）----
  // 用户要「每个作业和随堂练习旁边都有已完成 / 未完成」。待办里天生只有
  // 未完成的，做完的那些被 open_items 滤掉了 —— 不在这里摆出来，
  // 「已完成」这个标就永远没有地方落，用户也就没法核对
  // 「我明明交了，它到底认没认」。
  // 默认收起：这一页的主角是「还要做什么」。点开才铺，和「还有 N 条」同一种手势。
  const doneList = Array.isArray(d.doneItems) ? d.doneItems : [];
  const doneShown = (kind === 'all' ? doneList
                                    : doneList.filter((it) => cxKindOf(it) === kind));
  if (doneShown.length) {
    openDoneLine();
    html += '<button class="cx-more cx-donemore" id="cxDoneMore">' +
      (CX.showDone
        ? '收起已完成的 ' + doneShown.length + ' 条'
        : '已完成 ' + doneShown.length + ' 条 · 点开看') + '</button>';
    // 不在这里收口：下面「已读」若也有，两颗并同一行。
  }

  // ---- 已读（左滑收起）的那一批（2026-11-23）----
  // 和「已完成」分开一段：那个是「我交了」，这个只是「我看过了」。
  // 收起的条目不是消失 —— 不在这里留个口子，左滑就成了「删掉」，
  // 而误滑一下的代价不该是「这条再也找不回来」。
  if (readItems.length) {
    // 两颗挨着时让它们并到同一行；只有一颗时那一行就是它自己。
    if (!doneLineOpen) openDoneLine();
    html += '<button class="cx-more cx-donemore" id="cxReadMore">' +
      (CX.showRead
        ? '收起已读的 ' + readItems.length + ' 条'
        : '已读 ' + readItems.length + ' 条 · 点开看') + '</button>';
  }
  // 🔴 2026-11-24：先收口那行按钮，再把展开的列表写在容器**外面**。
  //    原来列表写在 .cx-donelines 里当 flex item —— 一展开整行被撑开，
  //    「收起」按钮被挤到看不见。收起按钮本身必须一直留在这一行。
  closeDoneLine();

  if (doneShown.length && CX.showDone) {
    // 按课程分组视图里也照样写课程名 —— 这一段是「核对用」的，
    // 分开的时候少写课程名，反而认不出是哪门课的哪一条。
    html += '<div class="cx-list cx-list-page cx-donelist">' +
      doneShown.map((it) => cxItemHtml(it, true, showKind)).join('') + '</div>';
  }
  if (readItems.length) {
    if (CX.showRead) {
      html += '<div class="cx-list cx-list-page cx-donelist cx-readlist">' +
        readItems.map((it) => cxItemHtml(it, true, showKind, true)).join('') + '</div>' +
        '<button class="cx-more" id="cxReadAll">全部放回来</button>';
    }
  }

  // 只有「已完成」没有「已读」时，上面的横排容器也要收口。
  closeDoneLine();

  // 🔴 2026-11-24 U72：签到已独立成二级 tab（作业页不再重复一张签到卡）。
  //    用户要的是「签到按钮放到作业后面」，不是我上一版那样把卡片挪到列表底部。

  // 有东西没读到时要说话；但「这门课没有作业入口」那种常态不说了
  // （见 cxFailHtml：自己会返回空串）。
  if (failed.length) html += cxFailHtml(failed, d);

  // 被筛掉的那些也要交代清楚。🔴 「没显示」不等于「不存在」——
  //    已交/已结束/状态认不出来，三种原因分开说，别揉成一句。
  //    只在「全部」里说：这些数字是整个扫描的全局统计，
  //    摆在「只看考试」里会读成「考试里有 86 条已交」，那是错的。
  //
  // 0.39.1：只留「认不出的」。「已交或已考完 442 条、已结束 442 条」是
  //    全库统计，对用户没有任何可做的事 —— 用户 2026-11-01：
  //    「不应该有冗余的解释性文案」。认不出的那几条要留着：它是**不确定**，
  //    不写出来就成了「悄悄丢掉」，两种性质完全不一样。
  const sk = d.skipped || {};
  if (kind === 'all') {
    const odd = sk.odd || d.other || 0;
    if (odd) {
      html += '<p class="cx-note">另有 ' + odd + ' 条未显示。</p>';
    }
  }

  html += cxFootHtml(true);
  $('cxBody').innerHTML = html;
  cxBind();
}

// -- 扫描 ----------------------------------------------------------

/** 本学期教务课表里在修的课名 —— 给学习通扫描当「别降频」的白名单。
 *
 *  为什么需要它：0.39.0 起「最新内容三个月前 ⇒ 这门课不常扫了」。
 *  那是个猜，猜错就漏作业。教务课表是「这门课现在真的在上」的唯一权威来源，
 *  拿它兜住：课表里有的课**永不降频**。
 *
 *  🔴 拿不到就返回空数组，后端见空数组**一律不降频**（宁可慢）。
 *     绝不能因为「没绑教务」就退化成「全都当历史课」—— 那会把用户正在上的
 *     课全档住，而他甚至没做错什么。
 */
function cxActiveNames() {
  // 0.47.0：从「一串课名」升级成「课名 + 老师」。
  // 为什么非要老师：光靠课名分不清哪一门是本学期的 —— 实测这个账号的
  // 「高等数学（理工类）」同时挂着 25-26-1 / 25-26-2 / 非当前 三个教学班，
  // 课名一模一样，只有老师不一样。老师名是学习通班级名里唯一能对上的东西
  // （「25计科1-3班-于占军-大物2」）。
  //
  // 课表里同一门课会出现很多行（一个时段一行），所以按「课名+老师」去重；
  // 同一门课挂了两个老师的，把老师名并起来当一个词用。
  const byName = new Map();
  ((DATA && DATA.courses) || []).forEach((c) => {
    const n = c && c.name ? String(c.name).trim() : '';
    if (!n) return;
    const t = String((c && c.teacher) || '').trim();
    if (!byName.has(n)) { byName.set(n, []); }
    if (t) byName.get(n).push(t);
  });
  const out = [];
  byName.forEach((ts, n) => {
    // 「张强,苏博」拆成两条独立记录 —— 后端是拿**整串**去班级名里找的，
    // 拼成一条「张强苏博」永远也匹配不上。
    const parts = [];
    ts.forEach((x) => String(x).split(/[,，、;；\/]+/).forEach((y) => {
      const v = y.trim();
      if (v && parts.indexOf(v) < 0) parts.push(v);
    }));
    if (!parts.length) { out.push({ name: n, teacher: '' }); return; }
    parts.forEach((t) => out.push({ name: n, teacher: t }));
  });
  return out;
}

// ---- 屏蔽的课程（2026-11-23）--------------------------------------
// 用户：「学习里面更新太慢了，有些前面几个学期的课也会检查，加一个屏蔽按钮」。
// 存的是 "courseId:classId"，和后端 rest 的 key 同口径（一个 courseId 下
// 可能挂着不同学期的班，只按 courseId 屏蔽会把本学期的也一起挡掉）。

function cxSkipKeys() {
  return Array.isArray(CFG.cxSkip) ? CFG.cxSkip : [];
}

function cxSkipHas(key) {
  return cxSkipKeys().indexOf(String(key)) >= 0;
}

/** 勾上/取消一门课。只改设置，不触发扫描 —— 下次检查才生效。 */
function cxSkipToggle(key, on) {
  const k = String(key);
  const arr = cxSkipKeys().slice();
  const i = arr.indexOf(k);
  if (on && i < 0) arr.push(k);
  if (!on && i >= 0) arr.splice(i, 1);
  CFG.cxSkip = arr;
  store.set(KEY.settings, CFG);
}

/* 往届课：名字开头的学年比今年早（26 年 ⇒ 25/24/23/22，四位写法「2025…」也认）。
 * 🔴 只认开头，不认中间 —— 「大学英语25周年」那种不该被当成往届课。
 *    和 native.js 的 cxOldYearPrefixes 同口径，那边扫、这边画。 */
function cxOldYearPrefixes() {
  const y = new Date().getFullYear();
  const out = [];
  for (let i = 1; i <= 4; i++) {
    const yy = y - i;
    if (yy < 2000) continue;
    if (yy % 100 >= 10) out.push(String(yy % 100).padStart(2, '0'));
    out.push(String(yy));
  }
  return out;
}

function cxIsOldCourseName(name) {
  const n = String(name || '').replace(/^\s+/, '');
  if (!n) return false;
  return cxOldYearPrefixes().some((p) => n.indexOf(p) === 0);
}

/** 用户手动「照常检查」的往届课（"courseId:classId"）。 */
function cxAllowOldKeys() {
  return Array.isArray(CFG.cxAllowOld) ? CFG.cxAllowOld : [];
}

function cxAllowOldHas(key) {
  return cxAllowOldKeys().indexOf(String(key)) >= 0;
}

function cxAllowOldToggle(key, on) {
  const k = String(key);
  const arr = cxAllowOldKeys().slice();
  const i = arr.indexOf(k);
  if (on && i < 0) arr.push(k);
  if (!on && i >= 0) arr.splice(i, 1);
  CFG.cxAllowOld = arr;
  store.set(KEY.settings, CFG);
}

/** 这一门现在到底查不查。显式屏蔽优先；往届课默认算屏蔽，点开过的除外。 */
function cxCourseOff(key, name) {
  if (cxSkipHas(key)) return true;
  return cxIsOldCourseName(name) && !cxAllowOldHas(key);
}

/** 「已屏蔽 N 门课 · 屏蔽设置」那一行。
 *  🔴 一直显示（只要查过）：用户要的是「一个能点的屏蔽按钮」，
 *     只在有往期课时才冒出来，他会以为这功能不存在。
 *  2026-11-23：表里已经是**全部课程**，所以没屏蔽时不再写「往期课程 N 门」，
 *  直接给一句「检查太慢？」当入口 —— 那才是点它的人心里的问题。 */
function cxSkipEntryHtml(d) {
  if (!d) return '';
  const off = cxCourseOffCount(d);
  const label = off ? '已屏蔽 ' + off + ' 门课' : '检查太慢？';
  return '<button class="cx-skipentry" id="cxSkipSet">' +
    '<span>' + label + '</span>' +
    '<span class="cx-skipgo">屏蔽课程' +
      '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></span>' +
    '</button>';
}

/** 现在一共几门课不查（显式屏蔽 + 往届默认屏蔽，去掉重叠和已点开的）。 */
function cxCourseOffCount(d) {
  const all = Array.isArray(d && d.allCourses) ? d.allCourses : [];
  let n = 0;
  const seen = {};
  all.forEach((c) => {
    if (!c) return;
    const key = String(c.courseId) + ':' + String(c.classId);
    if (seen[key]) return;
    seen[key] = 1;
    if (cxCourseOff(key, c.course)) n++;
  });
  // 还没扫过（没有 allCourses）时，只能数显式屏蔽的那份。
  if (!all.length) return cxSkipKeys().length;
  return n;
}

/** 屏蔽弹层：**列出全部教学班**，一行一个开关。
 *
 *  🔴 2026-11-23 用户：「这个屏蔽课程直接改成遍历所有，所有课程都能屏蔽」。
 *     原来的口径是只列往期/结课（tier=act / skip），本学期的课（tier=deep）不列 ——
 *     理由是「屏蔽本学期的课没意义」。实际用起来恰好相反：用户想临时甩掉
 *     某一门正在上的课（老师不上传、作业刷屏），也得有这个开关；
 *     而且各学期同名的课很多，只列一部分会让人找不到自己要的那门。
 *     ⇒ 现在不分学期、不分状态，扫到的每一门都列出来。
 */
function openCxSkipSheet() {
  const d = CX.data || {};
  const all = Array.isArray(d.allCourses) ? d.allCourses : [];
  // 全部课程都列（含本学期）。老缓存里没有 allCourses 时退回 paused ——
  // 那份记的是「这轮没细查的往期课」，至少能把表列出来一部分。
  let rows = all.filter((c) => c && (c.course || c.courseId));
  if (!rows.length && Array.isArray(d.paused)) {
    rows = d.paused.map((p) => ({ course: p.course, courseId: p.courseId,
                                  classId: p.classId, tier: 'act' }));
  }
  // 一门都还没有：说明还没扫过（或缓存被清了），照实说。
  if (!rows.length) {
    $('sheetBody').innerHTML =
      '<div class="sh-title">屏蔽课程</div>' +
      '<div class="sh-sub">先在「学习」页检查一次。</div>' +
      '<div class="sheetbtns"><button class="btn" id="skipClose">知道了</button></div>';
    $('sheetMask').hidden = false;
    $('skipClose').addEventListener('click', () => { $('sheetMask').hidden = true; });
    return;
  }
  // 同一门课可能挂多个班（不同学期），名字一样 —— 按 key 去重，名字重复不合并，
  // 否则用户没法判断该屏蔽哪一个。
  const seen = {};
  const list = [];
  rows.forEach((c) => {
    const key = String(c.courseId) + ':' + String(c.classId);
    if (seen[key]) return;
    seen[key] = 1;
    const name = String(c.course || '（没名字）');
    list.push({ key: key, name: name, old: cxIsOldCourseName(name) });
  });
  // 顺序照课程列表原本的排布（新的在上面），不把往届单独挑到前面。
  const oldN = list.filter((x) => x.old && cxCourseOff(x.key, x.name)).length;

  $('sheetBody').innerHTML =
    '<div class="sh-title">屏蔽课程</div>' +
    '<div class="sh-sub">往届课默认不查' + (oldN ? '（现在挡着 ' + oldN + ' 门）' : '') +
      '，开关关掉的照常检查。</div>' +
    '<div class="setrows cx-skiplist">' +
      list.map((x) =>
        '<div class="setrow">' +
          '<span class="sk">' + esc(x.name) + '</span>' +
          '<button class="switch' + (cxCourseOff(x.key, x.name) ? ' on' : '') + '" ' +
            'data-skip="' + escAttr(x.key) + '" data-old="' + (x.old ? '1' : '0') + '" ' +
            'role="switch" ' +
            'aria-checked="' + (cxCourseOff(x.key, x.name) ? 'true' : 'false') + '" ' +
            'aria-label="屏蔽 ' + escAttr(x.name) + '"></button>' +
        '</div>').join('') +
    '</div>';
  $('sheetMask').hidden = false;
  // 每次打开都是新节点，只能在这里绑
  $('sheetBody').querySelectorAll('[data-skip]').forEach((b) => {
    b.addEventListener('click', () => {
      const off = b.getAttribute('aria-checked') === 'true';
      const key = b.dataset.skip;
      const isOld = b.getAttribute('data-old') === '1';
      // 关掉（照常检查）：显式屏蔽名单里删掉；往届的再记一笔「这门口已开」，否则下轮又被年份规则挡回去。
      if (off) {
        cxSkipToggle(key, false);
        if (isOld) cxAllowOldToggle(key, true);
      } else {
        // 打开（不再检查）：进显式屏蔽名单；往届的那条「已开」记录同时抹掉。
        cxSkipToggle(key, true);
        if (isOld) cxAllowOldToggle(key, false);
      }
      b.classList.toggle('on', !off);
      b.setAttribute('aria-checked', off ? 'false' : 'true');
      // 头部那行「已屏蔽 N 门」跟着变（重画的是 #cxBody，不碰这个弹层）
      cxPaintTodo();
    });
  });
}

async function cxScanStart(manual, force, auto) {
  if (CX.busy) return;
  // 自动查（cxAutoScan 发起的那条路径）失败时不弹 toast —— 见 cxPoll。
  CX.autoScan = !!auto;
  // 🔴 90 秒冷却，只挡**用户手点**（manual=true）。
  //    一次全量扫描要 60~90 秒、几十个请求；刚扫完马上再点，学校的 WAF 会直接
  //    403（2026-10-23 南师侧实测：一分钟内再点必 403）。403 不是权限问题，
  //    是「查得太密」—— 挡在客户端，比让用户撞上去看一句看不懂的报错好。
  //    ⚠️ 自动查不挡：那条路径自己按 CX_AUTO_SEC 挡着（30 分钟），
  //       比 90 秒严得多，再叠一层只会让「刚扫完切个页面回来」被无谓拒绝。
  if (manual) {
    const lastAt = CX.data && CX.data.at ? Number(CX.data.at) : 0;
    const waited = Date.now() / 1000 - lastAt;
    if (lastAt && waited < CX_COOL_SEC) {
      toast('刚扫过，' + Math.ceil(CX_COOL_SEC - waited) +
            ' 秒后再试 —— 查太频繁会被学校网站临时拦下');
      return;
    }
  }
  CX.busy = true;
  // 记下扫描前的样子 —— 扫完要拿它算「这次新查到了什么」。
  // 「新」标记也一起清掉：那是上一轮的结论，不该跟着新结果继续挂着。
  CX.prevData = CX.data || null;
  CX.newKeys = null;
  try {
    const r = await api('/api/cx/scan', { force: !!force,
                                          activeNames: cxActiveNames(),
                                          // 被用户屏蔽的课（往期为主）。后端直接跳过，
                                          // 一个请求都不发 —— 这是「扫得慢」的主要来源。
                                          skip: cxSkipKeys(),
                                          // 往届课默认不查；用户点开的那几门在这儿，后端不会再挡。
                                          allowOld: cxAllowOldKeys(),
                                          // 教务给的当前学期。后端拿它判「学习通这个班
                                          // 是不是别的学期开的」—— 课名只能说明是同一门课，
                                          // 说明不了是不是这个学期的。
                                          semester: (DATA && DATA.semester) || '' });
    if (!r.ok) {
      CX.busy = false;
      // 🔴 只有**服务端确认会话没了**（needLogin）才退回登录态。
      //    限流/断网（kind=net）时保持「已登录」不动 —— 那种情况登录态是好的，
      //    把界面退回登录页会让人白输一遍密码。
      if (r.needLogin) {
        CX.state = 'none';
        CX.scan = null;
        // CX.data **不清**：重连之后还能立刻把上次的结果摆出来，
        // 清掉的话用户重连完还得再等一整轮扫描才有东西看。
        cxPaint();
      }
      reportProblem('cx_scan', r.kind || (r.needLogin ? 'needLogin' : ''), r.error, 'exams');
      toast(r.error || '启动失败');
      return;
    }
    CX.scan = r.scan || { state: 'scanning', i: 0, n: 0, course: '' };
    // 🔴 能开始扫 ⇒ 会话是活的。界面可能还停在登录表单上 ——
    //    两种来路：① 刚从「打开学习通」那个 WebView 里登录回来，
    //    cookie 已经回灌进罐子，但本页的 CX.state 还是旧的 'none'；
    //    ② cookie 名跟我们的判据对不上，可服务器认。
    //    不补这一步，用户会看到「明明能查，界面却让我再登一次」。
    if (CX.state !== 'ok') {
      CX.state = 'ok';
      cxPaint();
    }
    cxPaint();
    cxStopPoll();
    // 🔴 开始新一轮前清旧账。不清的话：sigAt 还是上个钟头的时刻，
    //    第一次轮询就判「卡住了」；pollFails 还带着上一场的失败次数，
    //    新一场第一次抖动就直接落 error。
    CX.pollFails = 0;
    CX.sig = '';
    CX.sigAt = 0;
    // 后端是后台线程跑的，前端只轮询进度。1.2 秒一次，别打太密。
    CX.timer = setInterval(cxPoll, 1200);
  } catch (e) {
    toast('启动失败：' + e.message);
  } finally {
    CX.busy = false;
  }
}

async function cxPoll() {
  // 已经收尾（done / error）之后又被叫了一次 —— 比如上一个定时器的回调
  // 正好在收尾那一瞬间排上队。这时候**不许再动状态**：把 done 改成 error
  // 等于把刚查到的结果作废，用户会看到「这次没查成」而其实查成了。
  const cur = (CX.scan || {}).state;
  if (cur === 'done' || cur === 'error') { cxStopPoll(); return; }
  let t;
  try {
    t = await api('/api/cx/todo');
  } catch (e) {
    // 一次抖动不算故障（切 WiFi、息屏、后端正好在忙都会这样）。
    // 连续 CX_POLL_FAIL_MAX 次都拿不到才判失联 —— 不判的话界面会永远停在
    // 「正在检查」，而那是没有任何出口的。
    CX.pollFails = (CX.pollFails || 0) + 1;
    if (CX.pollFails >= CX_POLL_FAIL_MAX) {
      cxPollGiveUp('跟后台失去联系（连续 ' + CX_POLL_FAIL_MAX + ' 次没回应）');
    }
    return;
  }
  CX.pollFails = 0;
  CX.scan = t.scan || CX.scan;
  CX.data = t.data || CX.data;
  CX.age = typeof t.age === 'number' ? t.age : CX.age;
  const s = CX.scan || {};

  // ---- 卡住判定：进度指纹一直不变 ----
  // 四个字段都要进指纹，理由各不相同：
  //   i      —— 最直观
  //   course —— 后端先写 i 再换 course，同一门上停住时两个都不变
  //   phase  —— 扫描刚开始那段 i/n 都是 0（还在拿课程列表），只看 i 的话
  //             从第一秒起就在攒「没变」的时间
  //   n      —— 换一场扫描（25 门 → 26 门）i 可能碰巧相同
  if (s.state === 'scanning') {
    const sig = [s.i, s.n, s.course, s.phase].join('|');
    const now = Date.now();
    if (sig !== CX.sig) {
      CX.sig = sig;
      CX.sigAt = now;
    } else if (CX.sigAt && now - CX.sigAt > CX_STUCK_MS) {
      cxPollGiveUp('检查卡住了，两分钟没动静');
      return;
    }
  }

  if (s.state === 'done' || s.state === 'error') {
    cxStopPoll();
    if (s.state === 'error') {
      // 自动查是静默的，失败也静默 —— 但要记一笔，让 cxAutoScan
      // 隔 CX_AUTO_RETRY 再试（见 CX.autoFailAt 的注释）。
      CX.autoFailAt = Date.now() / 1000;
      diagSet('cx', false, s.err || '检查失败');   // U87：诊断里要能看到原因
      // 🔴 自动查失败**不弹 toast**。用户没点任何东西，突然一条「检查失败」
      //    只会让他以为 App 坏了；而真实情况往往是「这会儿没网」，
      //    十有八九他自己也看不出来。界面上那张错误卡已经写清楚了（cxPaint）。
      if (!CX.autoScan) toast('检查失败：' + (s.err || ''));
    } else {
      // 扫成了才谈得上「新」。失败那次一条都没读到，拿它当基线
      // 会把整份列表都说成「新查到」—— 那正是 cxDiffNew 要挡的事。
      CX.newKeys = cxDiffNew(CX.prevData, CX.data);
      CX.autoFailAt = 0;
      // 整轮查成了 ⇒ 会话是活的。签到页若还挂着上一次的「登录态过期」，收掉。
      if (SG.msgBad && SG.retry) { SG.msg = ''; SG.msgBad = false; SG.retry = 0; }
      diagSet('cx', true, '查完 ' + ((CX.data && CX.data.items && CX.data.items.length) || 0) + ' 条');
      // 刚扫完这一份才是最新的：存进去，课表刻度和两小时前的提醒立刻跟上
      // （`done` 之后 cxStopPoll 不再轮询，这里只会跑一次）。
      if (CX.data) dueCacheSave(CX.data.items, 'cx');
    }
    renderMe();
  }
  cxPaint();
}

/* 「我的」里那一行学习通 2026-10-22 删掉了（用户：跟现有功能重复）。
   账号相关的事现在统一在「账号管理」页，见 renderAccounts()。 */

// ------------------------------------------------------------------ 绑定 / 同步

/** 解读 /api/login 回来的 `saved` 字段。
 *
 *  空串      → 存好了（网页版走 Windows DPAPI，APK 走 Android Keystore）
 *  'soft'    → 存好了，但用的是备用密钥（Keystore 不可用，退到 ANDROID_ID 派生）
 *  'fail: x' → 没存上，x 是原因
 *  undefined → 这个数据层没有 remember 机制（老版本），按「存好了」处理，
 *              否则老服务配新界面会天天弹「密码没存住」
 *
 *  🔴 以前这里是 `res.saved === false` 的布尔判断，而**重新输密码那条路
 *     根本没看这个字段**，于是「提示已保存 → 下次又要重输」能一直存在。
 *     所以这里统一成一个入口，两条路都必须走它。
 */
function credSaved(res) {
  const v = res ? res.saved : undefined;
  if (v === undefined || v === null) return { ok: true, soft: false, why: '' };
  // 老版本 bridge（布尔值）还在跑的时候也要认，别因为契约变了就误报「没存住」
  if (v === true) return { ok: true, soft: false, why: '' };
  if (v === false) return { ok: false, soft: false, why: '数据层报告保存失败（没有给原因）' };
  const s = String(v);
  if (!s) return { ok: true, soft: false, why: '' };
  if (s === 'soft') return { ok: true, soft: true, why: '' };
  return { ok: false, soft: false, why: s.replace(/^fail:\s*/, '') || '未知原因' };
}

function setBusy(btn, busy, text) {
  if (busy) {
    btn.dataset.old = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span>' + (text || '处理中…');
  } else {
    btn.disabled = false;
    btn.textContent = btn.dataset.old || text || '完成';
  }
}

async function doBind() {
  const user = $('inUser').value.trim();
  const pass = $('inPass').value;
  const tip = $('bindTip');
  tip.textContent = '';
  if (!user || !pass) { tip.textContent = '学号和密码都要填'; return; }

  const btn = $('btnBind');
  setBusy(btn, true, '正在登录教务系统…');
  try {
    // 🔴 一律 remember: true。以前跟着勾选框走，取消勾选后就会出现
    //    「明明登录成功了，刷新却说没绑定」—— 数据在、密码没存，界面看不出来。
    //    密码怎么存：网页版走 Windows DPAPI，APK 走 Android Keystore，都是密文。
    const res = await api('/api/login', { username: user, password: pass, remember: true });
    if (!res.ok) {
      // 上报「哪一档失败」。⚠️ 只报分类和**已经是我们写给用户看的那句话**，
      // 不报用户名 —— 学号在用户名框里，一个字节都不许带出去。
      reportProblem('eams_bind', reportCode(res), res.error, 'me');
      tip.textContent = res.error || '绑定失败';
      // 二次验证 / 验证码：这两档不是「账号密码错」，脚本也确实过不去，
      // 给一条「在网页里登录一次」的出口（见 jxPullWebCookie）。
      jxShowWebBtn(res.kind === 'mfa' || res.kind === 'captcha');
      // 🔴 这里**不要**顺手去网页罐子里捞一次（2026-11-23）。
      //    以前这里会立刻 `jxPullWebCookie()`，结果两件事一起坏：
      //      ① 网页罐子里多半躺着一个**上次失败的死 JSESSIONID**，
      //         捞出来一注入，界面就写「凭证已失效，请重新登录后复制新的
      //         cookie」—— 用户还没点「在网页里登录一次」，就先被报了一次假错；
      //      ② 那句 pull 会把 jxWebLoginPending 清掉，等用户真去网页登完回来，
      //         标记已经是 false，回来那一下什么都不做。
      //    现在的规则：这条出口只在**用户真的从网页回来之后**才触发。
      return;
    }
    // APK 的江财数据层把同步结果包在 payload 里（和原来 Cookie 登录那条
    // /api/login 是同一个契约），网页版 bridge.py 则直接展开在顶层。
    // 两种都认，后面统一用 p —— 否则 APK 上会「登录成功但课表是空的」。
    const p = res.payload || res;
    applyPayload(p, true);
    $('inPass').value = '';
    jxShowWebBtn(false);
    const sv = credSaved(res);
    if (sv.ok) {
      BOUND = true;
      CRED_STATE = 'ok';
      CRED_ERR = '';
    } else {
      // 🔴 没存住就是没存住，不能把 BOUND 置 true 蒙过去。
      //    置 false 之后「我的」里那张补密码的卡片会直接出现，
      //    用户当场就能再试一次，而不是等下次打开才发现白输了。
      BOUND = false;
      CRED_STATE = 'none';
      CRED_ERR = sv.why;
    }
    switchTab('schedule');
    renderMe();
    // applyPayload 里的 prefetchExams() 是同步跑到第一个 await 的，
    // 所以这时 prefetchTotal 已经知道有几个学期要补。告诉用户一声 ——
    // 不然他以后切学期时那一下等待还是没来由的。
    const more = prefetchTotal ? '，正在补齐其他学期的考试' : '';
    // 🔴 课表没读到 ≠ 绑定失败。学号密码是对的（登录已经过），成绩/考试/计划
    //    都是好的；只是课表这一页学校没给。以前这种情况整次绑定都算失败，
    //    用户只能一遍遍重输密码（2026-11-06 截图）。
    //    顺序要紧：密码没存住比课表没读到更急 —— 前者下次就要重输。
    if (!sv.ok) {
      toast('登录成功，但密码没存住：' + sv.why + '。下次打开要重新输入', 6000);
    } else if (p.timetableError) {
      // 绑上了但课表没读到 —— 这是那几天最费解的一类（辅修那次就是它）。
      reportProblem('eams_timetable', '', p.timetableError, 'me');
      toast('绑定成功了，但课表这次没读到：' + p.timetableError +
            '。成绩和考试照常能看', 7000);
    } else if (sv.soft) {
      toast('绑定成功，已同步 ' + p.courses.length + ' 条课程安排' + more + '（密码用了备用加密方式）', 4000);
    } else {
      toast('绑定成功，已同步 ' + p.courses.length + ' 条课程安排' + more);
    }
    // 只有课表真读到了才问。没课表就没有「哪节课、在哪上」，
    // 这时候问「要不要提醒你上课」是句空话。
    if (sv.ok && !p.timetableError) askRemindAfterBind();
  } catch (e) {
    reportProblem('eams_bind', 'throw', e.message, 'me');
    tip.textContent = e.message || envText('连不上电脑上的服务', '连不上教务系统，请检查网络后重试');
  } finally {
    setBusy(btn, false, '绑定并同步');
  }
}

async function doSync(goSchedule) {
  // 🔴 全局单飞。现在有四个入口能触发整份同步（我的→同步教务处数据、
  //    成绩页刷新、考试页刷新、课表页刷新），连点两下就是两次登录 ——
  //    学校那边要 3 秒防抖，还会把「点太快」当成登录失败。
  if (syncing) { toast('正在同步，请稍候'); return; }
  syncing = true;
  if ($('schRefresh')) $('schRefresh').classList.add('busy');
  const btn = $('btnSync');
  const v = $('meSyncTime');
  btn.disabled = true;
  const old = v.textContent;
  v.textContent = '同步中…';
  try {
    const res = await api('/api/sync', {});
    if (!res.ok) {
      // U87：`/api/sync` 不在 diagOfPath 的前缀表里，失败不会自动留痕。
      // 教务是最大的一个连接，这里显式写一笔，诊断面板才说得出「卡在哪」。
      diagSet('jw', false, res.needBind ? '还没连过教务'
        : (res.authFail ? '登录过期，要重新扫码' : (res.error || '同步失败')));
      if (res.needBind) {
        // 「没凭据」不等于「没绑定」。数据在的时候说「还没绑定账号」，
        // 用户看着满屏课表会觉得这软件在胡说 —— 而且他也找不到重连的地方。
        BOUND = false;
        // 🔴 2026-11-23：这里必须把 reauthX 清掉。上一版叉掉那张卡之后，
        //    再点刷新就再也不出来了（用户：「叉掉之后再点刷新就出不来了」）——
        //    因为标记一直留着，而只有 authFail 那条路会重置它。
        reauthX = false;
        renderMe();
        // 直接亮扫码按钮：密码那条路已经不用了，别再把「重新输一次」当引导。
        jxShowWebBtn(true);
        const t = jxTipEl();
        if (t) t.textContent = '教务系统那边的登录没了，点下面用「喜鹊儿」扫码重新连一次';
        toast(DATA ? '登录已失效，扫码重新连一次' : '还没连过教务，扫码登录一次', 3200);
        switchTab('me');                   // 直接把重连入口摆到眼前
        v.textContent = old;
        return;
      }
      // 凭据存着但教务系统不认了（改过密码、会话过期）⇒ 让用户重连。
      // 🔴 2026-11-23：这里以前只弹一句「请重新输入」，然后把人丢到「我的」那张
      //    学号密码卡上 —— 而那个页面填什么都进不去（学校的账号登录早就停了），
      //    用户只能自己发现「得去扫码」。现在直接把扫码那颗按钮亮出来。
      if (res.authFail) {
        BOUND = false;
        reauthX = false;          // 真的失败了，把叉掉的那张卡重新摆出来
        renderMe();
        jxShowWebBtn(true);
        const t = jxTipEl();
        if (t) t.textContent = '教务系统那边的登录过期了，点下面「用喜鹊儿扫码登录」重新连一次';
        toast('教务登录过期了，扫码重新连一次', 3600);
        switchTab('me');
        v.textContent = old;
        return;
      }
      reportProblem('eams_sync', reportCode(res), res.error, 'me');
      toast(res.error || '同步失败', 2600);
      v.textContent = old;
      return;
    }
    applyPayload(res);
    BOUND = true;
    diagSet('jw', true, '同步完成' +
      ((res.timetableError || res.profileError) ? '（有缺项，仍是上次数据）' : ''));
    // 🔴 2026-11-13：同步「成功」不等于每一块都读到了。没读到的那几块
    //    会把本机上一份留着（见 applyPayload），但必须当面说一声 ——
    //    不然用户以为这就是最新的，或者反过来以为数据丢了。
    if (res.timetableError || res.profileError) {
      const what = [res.timetableError ? '课表' : '',
                    res.profileError ? '个人信息' : ''].filter(Boolean).join('和');
      toast('同步完成，但' + what + '这次没读到，仍为上次数据，请稍后刷新', 5000);
    } else {
      toast('同步完成');
    }
    if (goSchedule) switchTab('schedule');
  } catch (e) {
    diagSet('jw', false, e.message || '连不上教务系统');
    reportProblem('eams_sync', 'throw', e.message, 'me');
    toast(e.message || envText('连不上电脑上的服务', '连不上教务系统，请检查网络后重试'), 2600);
    v.textContent = old;
  } finally {
    syncing = false;
    if ($('schRefresh')) $('schRefresh').classList.remove('busy');
    btn.disabled = false;
    renderMe();
  }
}

function applyPayload(res, isBind) {
  // 换账号了就别留着上一个人的「其他学期考试」缓存。
  // 同一个人的话留着：切来切去不用重新打教务系统。
  const oldSid = (DATA && DATA.profile && DATA.profile.studentId) || '';
  const newSid = (res.profile && res.profile.studentId) || '';
  const keepBySem = (oldSid && oldSid === newSid && DATA && DATA.examsBySem) || {};
  // 同步回来的是**当前学期**：正在看历史学期的话，收回当前学期。
  // 否则下面 `CFG.week = currentWeek()` 会按历史学期算（恒为 1），
  // 而界面还挂着旧的那张历史课表，用户点刷新会看到「没反应」。
  TT = null;

  /* 🔴 2026-11-13：**没读到 ≠ 没有，更不代表本地要跟着清空。**
   *
   * 有人报「课表和个人信息都没了」，他并没有辅修专业 —— 跟「一个人挂多个
   * 编号」那条路无关。真正发生的事是：学校那一次没给出内容（空响应 / 网关页 /
   * 参数不对被弹回），后端把这一块兜成空，前端**照单全收**写回本机，
   * 于是屏幕上原本好好的课表和学籍一起空了。
   *
   * 现在的规矩：只要这一块带回来的是「没读到」（timetableError / profileError /
   * grades.error / exams.error），而本机有一份好的，就**留着本机那份**，
   * 另外把这几个标记挂上去，让界面说清「这次没读到，显示的是上次的」。
   * 只有**真读到了空表**（没有 error）才接受空 —— 新学期的空课表必须能显示出来。
   */
  const prev = DATA;
  const keepTT = !!res.timetableError &&
    !!(prev && prev.courses && prev.courses.length);
  // 学籍这条多一道闸：**只有能确认是同一个人**才留。
  // 绑的是另一个账号、而这次学籍又没读到时，留着上一个人的姓名/学号
  // 比空着更糟 —— 屏幕上会出现别人的名字。
  const sameGuy = !!oldSid && (newSid === oldSid || (!newSid && !isBind));
  const keepPF = (!!res.profileError || !newSid) && sameGuy &&
    !!(prev && prev.profile && prev.profile.studentId);
  const keepGR = !!(res.grades && res.grades.error) &&
    !!(prev && prev.grades && prev.grades.courses && prev.grades.courses.length);
  const keepEX = !!(res.exams && res.exams.error) &&
    !!(prev && prev.exams && prev.exams.exams && prev.exams.exams.length);

  DATA = {
    profile: (keepPF ? prev.profile : res.profile) || {},
    semester: keepTT ? prev.semester : res.semester,
    unitCount: keepTT ? prev.unitCount : res.unitCount,
    totalWeeks: keepTT ? prev.totalWeeks : res.totalWeeks,
    courses: keepTT ? prev.courses : res.courses,
    grades: keepGR ? prev.grades : res.grades,
    // 考试可能整块缺失（老版本服务、或后端兜底失败）—— 存 null 而不是 {}，
    // 让 renderExams 能区分「没这块数据」和「查了但学校没排考」
    exams: (keepEX ? prev.exams : res.exams) || null,
    // 按学期缓存的考试（考试页切学期用），只存取成功的
    examsBySem: keepBySem,
    syncedAt: res.syncedAt,
    // 课表这次**没读到**的原因（学校没给 / 没分班 / 没读到）。
    // 没有这个键 = 读到了。空课表 + 这个键 ⇒ 界面要说「没读到」，不能说「没课」。
    timetableError: res.timetableError || '',
    profileError: res.profileError || '',
    // 这几块是**上一次读到的那份**（这次没读到）。界面据此加一句「显示的是上次的」。
    keptFrom: (keepTT || keepPF || keepGR || keepEX) ? (prev.syncedAt || 0) : 0,
    keptWhat: [keepTT ? '课表' : '', keepPF ? '个人信息' : '',
               keepGR ? '成绩' : '', keepEX ? '考试' : ''].filter(Boolean).join('、'),
  };
  // 新同步回来的就是当前学期 ⇒ 选中项回到默认，旧错误清掉
  examTerm = '';
  Object.keys(EXAM_ERR).forEach((k) => { delete EXAM_ERR[k]; });
  // 换了人就把上一位的空教室查询结果扔掉。同一人重新同步则留着：
  // 空教室查一次要打一次学校服务器，没换人就没必要再查一遍。
  if (oldSid !== newSid) resetRooms();
  store.set(KEY.data, DATA);
  if (migrateStartDate(DATA.semester)) { /* 旧默认值已纠正 */ }
  // 🔴 1.5.4：APP_VERSION 补空迁移后这里基本不会触发；真触发了（老数据被
  //    清过）也回用户拍板的 9-07，别再退回「今天所在周一」那种漂移值。
  if (!CFG.startDate) CFG.startDate = SEM_DEFAULT.startDate;
  CFG.week = currentWeek();
  store.set(KEY.settings, CFG);
  renderSchedule(); renderGrades(); renderExams(); renderMe();
  // 该办的事在后台查（十几秒），不挡住首屏。12 小时内不重复查。
  loadTodo(false);
  // 不 await：课表先画出来。补取是给「考试页切学期」铺路的，
  // 用户可能压根不去考试页，不能为它挡住首屏。
  prefetchExams();
}

$('btnBind').addEventListener('click', doBind);

/* ---- 「在网页里登录一次」（2026-11-23）--------------------------------
 * 统一身份认证有时候要过**安全手机 / 扫码 / 验证码**，这几步只能人来点，
 * 脚本硬闯会触发风控（今天破了明天就失效）。这条出口的做法是：
 *   在 App 内置网页里打开 CAS 登录页 → 用户自己过验证 →
 *   回到 App 的 visibilitychange 那一下，把 WebView 罐子里的 JSESSIONID
 *   抄进 java.net 罐子（/api/cookie/fromweb）→ 照常同步。
 * 🔴 只有密码登录返回 kind=mfa / captcha 时才把这个按钮露出来 ——
 *    平时藏着，不让它变成第二个「登录方式」把界面搞复杂。 */
const JX_CAS_WEB = 'https://ssl.jxufe.edu.cn/cas/login?service=' +
  encodeURIComponent('https://jwxt.jxufe.edu.cn/cas/login.action');
let jxWebLoginPending = false;

/** 打开内置网页登录。两颗按钮（绑定卡 / 重输密码卡）共用这一条。 */
function jxOpenWebLogin() {
  const api0 = window.NativeApi;
  const tip = $('bindTip') || $('reauthTip');
  if (!api0 || typeof api0.openWeb !== 'function') {
    if (tip) tip.textContent = '这个版本的 App 打不开内置网页';
    return;
  }
  jxWebLoginPending = true;
  const rr = api0.openWeb(JX_CAS_WEB, '登录教务系统', false);
  // openWeb 是**同步**返回字符串的（''/fail: xxx/none），不是 Promise。
  // 起不来就别把旗子留着 —— 否则用户下次回到 App 会白跑一次请求。
  if (rr && rr !== '') {
    jxWebLoginPending = false;
    if (tip) tip.textContent = '打不开登录页：' + rr;
    return;
  }
  if ($('bindTip')) $('bindTip').textContent = '在弹出的页面里用「喜鹊儿」扫码，登完回来自动读取';
  if ($('reauthTip')) $('reauthTip').textContent = '在弹出的页面里用「喜鹊儿」扫码，登完回来自动读取';
}

/** 这个提示该落在哪张卡片上：有重输密码卡就写那儿，否则写绑定卡。 */
function jxTipEl() {
  if ($('reauthCard') && !$('reauthCard').hidden) return $('reauthTip');
  return $('bindTip');
}

/** 两颗「用喜鹊儿扫码登录」一起控制显隐 —— 用户看到的永远只有其中一颗。
 *  说明那行也跟着走：只露按钮不解释，人还是会去试学号密码。 */
function jxShowWebBtn(on) {
  ['btnWebLogin', 'btnWebLogin2'].forEach((id) => {
    const b = $(id);
    if (b) b.hidden = !on;
  });
  if ($('webLoginHint')) $('webLoginHint').hidden = !on;
}

['btnWebLogin', 'btnWebLogin2'].forEach((id) => {
  if ($(id)) $(id).addEventListener('click', jxOpenWebLogin);
});

/* 扫码就是唯一的登录方式（2026-11-23 用户：「既然是直接扫码登录，为什么还必须要
   输个密码？直接留个扫码登录的选项」）。
 *  APK 里统一身份认证强制二次验证，密码这条路本来就走不通 —— 留着输入框只会让人
 *  先老老实实输一遍、失败、再被引导去扫码。所以干脆只留扫码。
 *  🔴 只对 APK（NATIVE）生效：网页版直连 bridge.py，那条路**真的**用账号密码，
 *     删了就把网页版废了。 */
function scanOnlyLogin() {
  ['inUser', 'inPass', 'inPass2'].forEach((id) => {
    const el = $(id);
    const f = el && el.closest ? el.closest('.field') : null;
    if (f) f.hidden = true;
  });
  ['btnBind', 'btnReauth'].forEach((id) => { if ($(id)) $(id).hidden = true; });
  document.querySelectorAll('.pwdlost, .pwdhint').forEach((el) => { el.hidden = true; });
  if ($('bindH2')) $('bindH2').textContent = '连接教务系统';
  if ($('bindSub')) $('bindSub').textContent = '用学校的「喜鹊儿」App 扫一次码，之后自动同步。';
  ['btnWebLogin', 'btnWebLogin2'].forEach((id) => {
    if ($(id)) $(id).classList.add('primary');
  });
  jxShowWebBtn(true);
}
if (NATIVE) scanOnlyLogin();

/** 从内置网页的登录态里捞一次 cookie 并同步。
 *
 *  🔴 失败必须**说出来**（2026-11-23，用户：「我登陆完成回来之后也没有用啊」）。
 *     上一版这里失败是 `return`，界面上一个字都没有 —— 用户只能看到「没反应」，
 *     连是没登上、还是登上了但没读出来都分不清。现在把原因原样写在按钮下面，
 *     并且按钮继续留着让他再点一次。 */
async function jxPullWebCookie() {
  if (!jxWebLoginPending) return;
  jxWebLoginPending = false;
  // 同步要连着打好几个请求（每个之间还隔着 1.2 秒的礼貌间隔），
  // 十几秒里界面上总得有个动静，否则用户又以为「没反应」。
  const tipEl = jxTipEl();
  if (tipEl) tipEl.textContent = '正在读取教务数据…';
  let r = null;
  try {
    r = await api('/api/cookie/fromweb');
  } catch (e) {
    if (tipEl) tipEl.textContent = '读网页登录态失败：' + ((e && e.message) || '网络错误');
    return;
  }
  if (!r || !r.ok) {
    // 用户可能只是把网页退出来了，还没登完。按钮留着，让他再点一次。
    if (tipEl && r && r.error) tipEl.textContent = r.error;
    return;
  }
  const p = r.payload || r;
  if (!p || !p.profile) {
    if (tipEl) tipEl.textContent = '登录态读到了，但教务没给数据，请稍后再试一次';
    return;
  }
  applyPayload(p, true);
  const sv = credSaved(r);
  BOUND = !!sv.ok;
  CRED_STATE = sv.ok ? 'ok' : 'none';
  CRED_ERR = sv.ok ? '' : sv.why;
  if ($('bindTip')) $('bindTip').textContent = '';
  if ($('reauthTip')) $('reauthTip').textContent = '';
  jxShowWebBtn(false);
  switchTab('schedule');
  renderMe();
  toast('登录成功，已同步');
}

/* 从 WebActivity 回来的**原生信号**（见 MainActivity.onResume）。
 * visibilitychange 在部分机型上不会触发（宿主没调 web.onPause），
 * 少了这一下，「在网页里登录一次」就是一条发不动的链。 */
window.__appResume = function () {
  // 内置 WebActivity 返回时 WebView 的尺寸/滚动位置常被改过 —— 先复位再干活。
  resetViewportShift();
  setTimeout(resetViewportShift, 120);
  if (typeof jxPullWebCookie === 'function') jxPullWebCookie();
  try {
    renderLifeWidgets();
  } catch (e) { /* 生活页还没渲染过就算了 */ }
  return 1;
};

/** 叉掉「需要重新输入密码」那张卡（状态见顶部 reauthX 的声明）。 */
if ($('reauthClose')) {
  $('reauthClose').addEventListener('click', () => {
    reauthX = true;
    $('reauthCard').hidden = true;
  });
}

/** 有数据但本机没存住密码时的补救入口：学号已知，只补一个密码。 */
$('btnReauth').addEventListener('click', async () => {
  const tip = $('reauthTip');
  const pass = $('inPass2').value;
  const sid = (DATA && DATA.profile && DATA.profile.studentId) || '';
  tip.textContent = '';
  if (!pass) { tip.textContent = '请输入密码'; return; }
  if (!sid) { tip.textContent = '本地没有学号，请用「解除绑定」后重新绑定'; return; }

  const btn = $('btnReauth');
  setBusy(btn, true, '正在登录…');
  try {
    const res = await api('/api/login', { username: sid, password: pass, remember: true });
    if (!res.ok) {
      tip.textContent = res.error || '登录失败';
      // 二次验证 / 验证码：脚本过不去，得人去网页里走一遍。
      // 这颗按钮就在**这张卡**里（见 index.html 的 btnWebLogin2）——
      // 以前它只在「绑定并同步」那张卡里，而那种情况下那张卡是藏着的，
      // 提示让人「点下面」，下面根本没有东西可点。
      jxShowWebBtn(res.kind === 'mfa' || res.kind === 'captcha');
      return;
    }
    applyPayload(res);
    $('inPass2').value = '';
    // 🔴 这条路径以前**根本不看 res.saved**，登录成功就喊「已保存」。
    //    存不进去的时候照样报喜，用户下次打开又看到这张卡片 ——
    //    这正是「每次都要输密码」的由来。现在和绑定那条路走同一个判断。
    const sv = credSaved(res);
    if (!sv.ok) {
      BOUND = false;
      CRED_STATE = 'none';
      CRED_ERR = sv.why;
      renderMe();
      tip.textContent = '密码还是没存住：' + sv.why;
      toast('同步成功，但密码没存住', 5000);
      return;                              // 停在「我的」，别把用户送去课表
    }
    BOUND = true;
    CRED_STATE = 'ok';
    CRED_ERR = '';
    toast(sv.soft ? '已保存（备用加密方式），下次打开会自动同步' : '已保存，下次打开会自动同步');
    switchTab('schedule');
  } catch (e) {
    tip.textContent = e.message || envText('连不上电脑上的服务', '连不上教务系统，请检查网络后重试');
  } finally {
    setBusy(btn, false, '保存并同步');
  }
});
$('btnSync').addEventListener('click', doSync);
// 主题色：先把变量铺上去，再画那排色卡（顺序反了会闪一下默认色）
renderThemeColors();
applyTheme();

/* 🔴 2026-11-23：课表页和学习页右上角的两颗刷新都删了（用户要求）。
   同步入口只剩「我的 → 同步教务处数据」这一条 —— 它本来就是整份同步，
   挂在两个子页面上一是挤顶栏，二是让人以为那是「只刷这一页」。
   元素没了，绑定前必须先判存在，否则启动就抛错。 */
if ($('schRefresh')) {
  $('schRefresh').addEventListener('click', () => {
    if (!DATA) { toast('先绑定账号'); return; }
    doSync();
  });
}
if ($('examRefresh')) {
  $('examRefresh').addEventListener('click', () => {
    if (!DATA) { toast('先绑定账号'); return; }
    if (CFG.examView === 'grade') { doSync(); return; }
    const curId = (DATA.exams && DATA.exams.semesterId) || '';
    if (examTerm && examTerm !== curId) {
      delete EXAM_ERR[examTerm];
      if (DATA.examsBySem) delete DATA.examsBySem[examTerm];
      loadExamTerm(examTerm);
      return;
    }
    doSync();
  });
}

/* ---------------- 清本地缓存 ----------------
 *
 * 🔴 这里原来只清 `zt.data`（课表/成绩）。0.7.0 加了三个新缓存键之后，
 *    按钮说的和做的就对不上了：用户点「清除本机缓存」，一卡通和公告还是旧的那份。
 *
 * 分两个层次，别混：
 *   · **清缓存**（`clearLocalCaches`）：只扔「能重新拉回来」的数据，
 *     **保留登录状态** —— 清个缓存不该逼人重新输密码。
 *   · **解绑**：在清缓存的基础上，**再清登录状态**（教务 + 门户）。
 *     解绑的确认框写着「会删掉……缓存数据」，而 `resetRooms()` 早就在做
 *     「把别人的数据全扔掉」这件事了 —— 门户不跟着清就不一致。
 */
function clearLocalCaches() {
  cancelPrefetch();
  // 在飞的那几个请求回来时看见代数变了，就不会把数据写回缓存（见 CACHE_GEN）。
  CACHE_GEN += 1;
  // 在用户点进校园页之前，别自动把那几个缓存又取回来 ——
  // 「清除」之后立刻自己写回，按钮就等于摆设（见 loadCampus 开头）。
  CAMPUS.noAuto = true;
  DATA = null;
  store.del(KEY.data);
  store.del(KEY.card);
  store.del(KEY.apps);
  store.del(KEY.notice);
  examTerm = '';
  Object.keys(EXAM_ERR).forEach((k) => { delete EXAM_ERR[k]; });
  resetRooms();

  // 内存里的也要跟着清：只删 localStorage 的话，屏幕上那份还在，
  // 用户会以为「清了个寂寞」，直到下次重启才变。
  CAMPUS.bal = null; CAMPUS.rows = []; CAMPUS.total = 0;
  CAMPUS.apps = []; CAMPUS.at = 0; CAMPUS.fromCache = false;
  NT.all = []; NT.total = 0; NT.sources = 0; NT.at = 0;
  NT.failed = []; NT.err = ''; NT.tried = false; NT.fromCache = false;

  renderSchedule(); renderGrades(); renderExams(); renderMe();
  renderCampus();
  // 公告：tried=false 时 ntPaintState 会整块收起来（不当成「没有记录」），
  // 下次点进公告 tab 会自己重新取。
  renderNotice();
}

/* 解绑教务。抽成具名函数是为了让「账号管理」页也能调它 ——
   抄第二份的话，以后改确认文案/清理范围必定漏一处。 */
async function unbindJw() {
  // 🔴 这里原来写的是 `if (!confirm(...)) return;` —— 在 APK 里 confirm()
  //    不弹框直接返回 false，于是整段代码从来没执行过（按钮形同虚设）。
  //    换成自绘确认框，原因见 askConfirm 上面那段。
  const ok = await askConfirm('解除绑定',
    '将清除本机数据并断开连接',
    '解除绑定');
  if (!ok) return;
  // 🔴 先停后台补取，再去打网络。以前这句放在 await 后面，
  //    而 /api/unbind 一个来回要几百毫秒 —— 这期间补取还会再发下一个学期的
  //    请求，等于「用户已经点了解绑，后台还在拿他的凭据打学校服务器」。
  cancelPrefetch();
  try { await api('/api/unbind', {}); } catch (e) { /* 服务没开也要能解绑本地 */ }
  // 门户单独一套凭据，`/api/unbind` 不管它。这里必须自己断 ——
  // 不断的话，换个人用这台手机，打开「校园」页看到的还是上一个人的一卡通。
  try { await api('/api/portal/logout', {}); } catch (e) { /* 同上，尽力而为 */ }
  CAMPUS.state = 'none'; CAMPUS.user = ''; CAMPUS.open = false;
  CAMPUS.saved = false; CAMPUS.savedUser = '';   // 解绑连门户密码一起清
  clearLocalCaches();
  // 🔴 1.5.4：解绑后校历回用户拍板的那套默认，别清成 '' 又让教务推算
  //    （那会退回 24 周 / 认不出的开学日）。
  CFG.enrollYear = SEM_DEFAULT.enrollYear;
  CFG.startDate = SEM_DEFAULT.startDate;
  CFG.weeks = SEM_DEFAULT.weeks;
  store.set(KEY.settings, CFG);
  probeBound();                  // 电脑上已经不绑了 ⇒「直接同步」得跟着消失
  toast('已解除绑定');
  renderAccounts();
}
// 0.39.1：这一行原来挂的是「我的」页那个整行红按钮 `#btnUnbind`。
// 入口已收进「我的 → 账号管理 → 教务系统 → 解绑」（那里调的是同一个 unbindJw）。

/** 手机上的存储占用。网页版没有这个接口，返回 null。
 *
 *  为什么要问原生：装完五十多 MB，真正的大头是 WebView 在磁盘上的资源缓存
 *  （办事入口那些学校页面），网页里数不出来 —— localStorage 只有几十 KB，
 *  而且浏览器根本不让 JS 看磁盘。 */
function storageUsage() {
  try {
    if (!window.Android || typeof Android.storageInfo !== 'function') return null;
    const o = JSON.parse(Android.storageInfo() || '{}');
    if (!o || typeof o !== 'object' || !(o.data > 0)) return null;
    return o;
  } catch (e) {
    return null;
  }
}

/** 「清除本机缓存」确认框的正文。有真实占用就把数摆出来 ——
 *  「占 52 MB，其中 48 MB 是缓存」比「会删掉课表」更能让人明白点的是哪一件事。 */
function clearCacheTip(u) {
  if (!u) return '清除缓存，账号保留。';
  const cache = (Number(u.webview) || 0) + (Number(u.cache) || 0);
  const apk = Number(u.apk) || 0;
  const all = Number(u.total) || (Number(u.data) || 0) + apk;
  if (cache < 1024 * 1024) return '当前占用 ' + fmtBytes(all) + '。清除后账号保留。';
  return '当前占用 ' + fmtBytes(all) + '，其中缓存 ' + fmtBytes(cache) +
    '。清除后账号保留。';
}

/** 清本机缓存。
 *
 *  2026-11-10 晚（第三版）从「我的」第一屏搬进「关于本项目」弹层最底下。
 *  用户原话：「别把清理本机缓存和反馈放到一块了，清理本机缓存平常很少用，
 *  你放深一些」。搬不是删：课表错乱、页面样式没更新时，它还是唯一的路。
 */
async function clearCacheAsk() {
  // 同上：confirm() 在 WebView 里不弹框，换成自绘的
  // 标题和按钮同名（按钮是「清除本机缓存」）。差一个字会让人怀疑
  // 点的是不是同一件事 —— 而这两个按钮就在同一页上下两行。
  const ok = await askConfirm('清除本机缓存', clearCacheTip(storageUsage()), '清除');
  if (!ok) return;
  // 🔴 必须走 clearLocalCaches()，不能在这儿手抄一遍删除语句 ——
  //    0.7.0 加了三个缓存键，抄漏了按钮就名不副实（清完一卡通还是旧的）。
  //    这里**不清登录状态**：清缓存不该逼人重新输密码。
  clearLocalCaches();
  // 0.43.0：再清磁盘上那几十 MB。以前这里只删 localStorage（几十 KB），
  // 用户点完「清除缓存」到系统设置里一看，占用一点没变 —— 按钮名不副实。
  // 不动 cookie / localStorage，所以不会掉登录，只是下次打开学校页面要重下资源。
  let freed = false;
  try {
    if (window.Android && typeof Android.clearWebCache === 'function') {
      Android.clearWebCache();
      freed = true;
    }
  } catch (e) { /* 清不掉就说没清缓存，别谎报 */ }
  toast(freed ? '已清除，空间会在几秒后释放' : '已清除，下次进来会重新同步');
}

$('goBind').addEventListener('click', () => switchTab('me'));
$('goBind2').addEventListener('click', () => switchTab('me'));
$('goBind3').addEventListener('click', () => switchTab('me'));
$('goBind4').addEventListener('click', () => switchTab('me'));
$('exRetry').addEventListener('click', () => {
  const sid = examTerm;
  delete EXAM_ERR[sid];
  loadExamTerm(sid);
});

// -- 空闲教室
$('rmGo').addEventListener('click', () => queryRooms());
$('rmRefresh').addEventListener('click', () => {
  if (!DATA) { toast('先绑定账号'); return; }
  queryRooms();
});
$('rmRetry').addEventListener('click', () => queryRooms());
$('rmFilterRow').addEventListener('click', () => {
  ROOM.filterOpen = !ROOM.filterOpen;
  renderRoomFilter();
  // 展开的时候顺手把筛选项拉回来（上次可能因为没网失败了）
  if (ROOM.filterOpen && !ROOM.opts) loadRoomOptions();
});
$('rmDate').addEventListener('change', () => {
  const v = $('rmDate').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;   // 用户点了取消
  if (v === ROOM.date) return;
  ROOM.date = v;
  roomChanged();
});

// ------------------------------------------------------------------ 已绑探测

/** 学号打码：2023123456 -> 2023****56
 *  屏幕可能被别人看到，也避免截图外传，所以只露头尾。
 *  （能拿到 token 的人本来就有权限，打码只是防「路过看一眼」）
 */
function maskUid(s) {
  s = String(s || '');
  if (s.length <= 6) return s ? s.slice(0, 1) + '****' : '';
  return s.slice(0, 4) + '****' + s.slice(-2);
}

/** 按运行环境替换文案。
 *
 *  HTML 里用 data-web / data-app 两个属性写两套说法，这里挑一套塞回去。
 *  为什么不用两套 HTML：两边共用一份界面，改一次就够，不会漂。
 */
function applyEnvTexts() {
  if (!NATIVE) return;                     // 网页版就用 HTML 里默认那套
  document.querySelectorAll('[data-app]').forEach((el) => {
    el.textContent = el.dataset.app;
  });
}

/** 问一下本地数据层：这台机器绑过账号没有。
 *
 *  场景：换了手机、清了浏览器缓存 —— 手机里没数据了，但电脑上的凭据还在。
 *  以前这种情况只能把密码再输一遍，其实没必要。
 *
 *  🔴 这里问的是「本机存住凭据了吗」，和「本地有课表数据吗」是两件事。
 *     两者可能不一致：数据在、密码没存（Keystore 失败 / 老版本没存）。
 *     所以结果存进 BOUND，让 renderMe 决定要不要提示「重新输入密码」。
 */
async function probeBound() {
  let st = null;
  try {
    st = await api('/api/state');
  } catch (e) {
    BOUND = null;                            // 服务没开：状态未知，别乱提示
    CRED_STATE = null;
    return;
  }
  BOUND = !!(st && st.ok && st.bound);
  // 服务没给 credState（老版本 bridge）⇒ 只知道自己没绑，不知道是哪种没绑
  CRED_STATE = (st && st.credState) ? String(st.credState) : (BOUND ? 'ok' : null);
  if (BOUND) CRED_ERR = '';                  // 存住了，上一次的失败原因就没意义了
  document.querySelectorAll('.quickbox').forEach((el) => { el.hidden = !BOUND; });
  if (BOUND) {
    document.querySelectorAll('.qwho').forEach((el) => { el.textContent = maskUid(st.username); });
  }
  // 🔴 0.46.0：课表空态要跟着重画一次。
  //    probeBound 是**不 await** 的（别挡住首屏），所以首屏 renderSchedule 跑的时候
  //    BOUND 还是 null，空态只能按「没绑」画 —— 于是已绑定的人第一眼看的是
  //    「还没绑定教务处账号 / 去绑定」。等这里问回来，必须让那一屏重算一遍，
  //    否则它就一直停在错的那句话上（用户 2026-11-06 报的就是这个）。
  if (CUR_PAGE === 'schedule') renderSchedule();
  renderMe();                                // 凭据状态变了，提示卡要跟着变
}

$('btnQuick').addEventListener('click', () => { doSync(true); });
$('goQuick').addEventListener('click', () => { switchTab('me'); doSync(true); });

/* ---------------- 「我的 → 清除本机缓存」(2026-11-23) ----------------
 *
 * 「关于本项目」整块删掉了，原来寄生在那个弹层里的两件事要有个去处：
 *   · 清除本机缓存 —— 全项目唯一的清理入口，必须留；
 *   · 匿名问题上报开关 —— 用户明确说「不要」，连同上报一起停掉（见下面 reportProblem）。
 * 只剩一颗按钮，就不再套一层弹层了，直接点直接确认。 */
$('rowMisc').addEventListener('click', clearCacheAsk);

/* ================= 关于（我的 → 关于，2026-11-25）=================
 * 用户：「把这个问题反馈换成关于，关于里面和这个页面差不多，新增 APP 版本，
 * 每次一进软件就会自动检查是否有新版本要更新，QQ群 1135309695，GitHub 不要了」。
 * 所以这一页四件事：版本号（可手动重查）、更新日志、QQ 群（复制）、没有 GitHub。
 * 🔴 版本号检查是**只读公开清单**，不弹失败框、不写红字（用户不要红字）。
 */
const ABOUT_QQ = '1135309695';

/**
 * 更新日志（2026-11-28 用户要求单独一页展示）：内容**内置在 App 里**，不联网。
 * 为什么内置：测试版（NO_UPDATE）不做更新检查，如果日志依赖网络清单，测试包里
 * 就是空的、没法验；写成常量则正式版 / 测试版都能看，且不访问任何外部地址。
 * 🔴 以后每发一版：把新版本内容加到数组**最前面**，和构建脚本的 VERSION_NAME 一起改。
 * 文案是正常软件话术，一句一件事，不写接口 / 版本号机制这类内部说法。
 */
const BUILTIN_CHANGELOG = [
  { v: '1.0.8', date: '2026-12-01', groups: [
      { t: '签到', items: [
          '这一页只能扫码签到；手势、签到码、位置、拍照都在学习通里签',
          '顶上左边扫码，右边小刷新，点一下只重查签到，列表原地不动',
          '签过的挪进「最近的签到」；往届课默认不查，想查哪门去「屏蔽课程」打开'
      ]},
      { t: '提醒', items: [
          '签到、上课前、作业和考试都在后台提醒，App 关着也响',
          '同一场签到只提醒一次'
      ]},
      { t: '插件市场', items: [
          '多了「我的插件」，连不上 GitHub 也看得见、删得掉',
          '详情能看作者写的「这次更新了什么」'
      ]},
      { t: '学习助手', items: [
          '能直接问这周要交什么作业，读本机已扫到的结果，不用再跑一遍',
          '输入框上方三颗快捷问句，点一下就发',
          '设置页能换服务商的地址、模型和思考程度',
          '出错留诊断日志，关于页可一键复制'
      ]},
      { t: '速度', items: [
          '签到这一页只查签到，几秒就回来',
          '整轮检查两路并行，先过完签到再补作业；撞上限流会自动停手',
          '检查间隔固定 20 分钟'
      ]}
  ]},
  { v: '1.0.6', date: '2026-11-29', groups: [
      { t: '插件市场更省事', items: [
          '插件详情里的截图能看清了：按屏幕高度铺满，横着滑，下面写着「第几张 / 共几张」',
          '插件文件不再限制大小，主题图大一点的插件也能装上',
          '「去更新」会先看两个下载地址哪个快，从快的那个下'
      ]}
  ]},
  { v: '1.0.5', date: '2026-11-29', groups: [
      { t: '插件市场', items: [
          '点插件卡片能看详细介绍：作者、版本、大小、更新时间、装没装',
          '插件可以带样例截图，卡片露第一张，详情里能横着滑（最多 5 张）',
          '「我也做一个」下面写清了模板和截图放哪'
      ]},
      { t: '更好用', items: [
          '「+ 组件」改回打勾显示 / 隐藏，勾掉不用的就收起来',
          '学习助手的「撤销」变成右上角那颗按钮，关掉软件再打开也能撤',
          '学习助手开着时按返回键，先收起助手回课表，不再直接退出软件'
      ]}
  ]},
  { v: '1.0.4', date: '2026-11-28', groups: [
      { t: '新功能', items: [
          '学习页顶上多了「签到」，和「学习通」「中国大学 MOOC」并排',
          '老师一发起签到，学习页顶上出来一条「正在签到」，点一下直接进那一场',
          '「我的」多了插件市场（在课程调整和权限中间）：插件在 GitHub 上下载，能更新、能删除',
          '市场底部「我也做一个」，点了直接去 GitHub 交插件'
      ]},
      { t: '插件再放开', items: [
          '插件不再只管自己那张卡：能调 App 的路由、页面、底部导航、设置，也能用原生能力',
          '插件可以给自己加一整页，也可以往底部加一格，点了直接切过去',
          '删掉插件的时候，它写过的设置、加过的页面、改过的地方都会清干净，回到装它之前的样子'
      ]},
      { t: '学习助手', items: [
          '改课表能辨别周了',
          '能开热水，查电费网费，跳转淘宝等',
          '回答更短，不再来回说「正在查询」'
      ]},
      { t: '聊天气泡优化', items: [
          '对话改成左右气泡，自己说的在右边，它答的在左边',
          '气泡跟着字数走，一句话就一小块'
      ]}
  ]},
  { v: '1.0.3', date: '2026-11-28', groups: [
      { t: '新功能', items: [
          '课表顶栏加入学习助手，问一句就能查课表、查电费；密钥只保存在本机'
      ]},
      { t: '优化与修复', items: [
          '精简各处提示文字，界面更清爽',
          '修复部分手机上课表挤在一行、个别周次课程不显示的问题',
          '开水结果按设备的实际状态提示'
      ]}
  ]},
  { v: '1.0.2', date: '2026-11-28', groups: [
      { t: '新功能', items: [
          '教务、学习通、住理生活、智慧江财四大服务收进一个界面',
          '发现新版本会提醒，点一下就能下载安装',
          '只读查询、数据留在本机，没有广告'
      ]},
      { t: '修复', items: [
          '修好更新检查：以前受旧版本号影响收不到新版提醒，现在正常了'
      ]}
  ]},
  { v: '1.0.0', date: '2026-11-25', groups: [
      { t: '新功能', items: [
          '全新版本重新出发，课表、成绩、考试、作业都能在手机上查',
          '「我的」页换成「关于」，能看到版本、更新日志和交流群'
      ]}
  ]}
];

/** 版本号字符串比大小：能被 parseInt 就按数字，否则按点分段比。 */
function updNewer(remote, cur) {
  const rc = Number(remote.code || 0);
  if (rc > 0 && rc > APP_CODE) return true;
  const a = String(remote.version || '').replace(/^v/i, '').split('.');
  const b = String(cur || APP_VERSION).replace(/^v/i, '').split('.');
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = parseInt(a[i], 10) || 0;
    const y = parseInt(b[i], 10) || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

/* 2026-11-29：双源下载的选路。清单里可能带 urls（新格式），也可能只有 url
 * （1.0.5 及更早的老清单）—— 两种都得能走。
 * probed 是 /api/update/probe 的结果；测不到就退回清单原顺序，
 * 绝不能让「测速失败」把「去更新」变成不可点。 */
function updSourceOrder(info, probed) {
  const base = [];
  const add = (u) => {
    const s = String(u || '').trim();
    if (!/^https:\/\//i.test(s) || base.indexOf(s) >= 0) return;
    base.push(s);
  };
  const src = (info && Array.isArray(info.urls) && info.urls.length) ? info.urls : [info && info.url];
  src.forEach(add);
  const ranked = (Array.isArray(probed) ? probed : [])
    .filter((x) => x && x.url && base.indexOf(x.url) >= 0)
    .sort((a, b) => (a.ok === b.ok
      ? (Number(a.ms) || 0) - (Number(b.ms) || 0)
      : (a.ok ? -1 : 1)))
    .map((x) => x.url);
  const out = [];
  ranked.forEach((u) => { if (out.indexOf(u) < 0) out.push(u); });
  base.forEach((u) => { if (out.indexOf(u) < 0) out.push(u); });
  return out;
}

/** 按顺序试下载，第一个返回 'ok' 就停；返回真正开始下载的那个地址，全败返回 ''。
 *  独立成函数是为了能在 tests/update-source.test.js 里直接测「首选失败换下一个」。 */
async function updDownloadAll(urls, name, dl) {
  const list = Array.isArray(urls) ? urls : [];
  for (let i = 0; i < list.length; i++) {
    let r = 'none';
    try { r = dl(list[i], name); } catch (e) { r = 'fail'; }
    if (r === 'ok') return list[i];
  }
  return '';
}

/** 查一次更新。`silent` = 启动时自动查：有新版本只标状态、不弹窗打扰。 */async function checkUpdate(silent) {
  if (NO_UPDATE) return { state: 'none', at: Date.now() };   // 测试版：绝不发请求
  if (!NATIVE) return UPDATE_LAST;          // 网页版没有这条数据通道
  const setStatus = (text) => {
    const el = $('aboutUpdateState');
    if (el) el.textContent = text;
  };
  if (!silent) setStatus('正在检查更新…');
  let r = null;
  try {
    r = await api('/api/update/check', { urls: UPDATE_JSON_URLS });
  } catch (e) { r = null; }
  if (!r || !r.ok || !r.info) {
    UPDATE_LAST = { state: 'fail', at: Date.now() };
    setStatus(silent ? '' : '暂时检查不了更新，稍后再试');
    return UPDATE_LAST;
  }
  const info = r.info;
  const has = updNewer(info, APP_VERSION);
  UPDATE_LAST = Object.assign({ state: has ? 'new' : 'none', at: Date.now() }, info);
  setStatus(has ? ('发现新版本 v' + info.version) : '已是最新版本');
  const dot = $('aboutVerDot');
  if (dot) dot.hidden = !has;
  if (has && !silent) openUpdateSheet(info);
  if (has && silent) toast('发现新版本 v' + info.version + '，到「关于」查看');
  return UPDATE_LAST;
}

/** 把缓存的检查结果写进关于弹层（打开时立即有字，不用等网络）。 */
function paintAboutUpdate() {
  const st = $('aboutUpdateState');
  const dot = $('aboutVerDot');
  if (!st) return;
  const u = UPDATE_LAST;
  if (!u) { st.textContent = '正在检查更新…'; return; }
  if (u.state === 'fail') { st.textContent = '暂时检查不了更新，稍后再试'; return; }
  const has = u.state === 'new';
  st.textContent = has ? ('发现新版本 v' + u.version) : '已是最新版本';
  if (dot) dot.hidden = !has;
}

function openAboutSheet() {
  // 更新日志（2026-11-28）已从关于弹层里拆成独立弹层，这里只留一行入口。
  // 两处都要有：更新日志是本机内置内容、不联网，测试版装机也看得见。
  const logRow =
    '<button type="button" class="about-row" id="aboutLogBtn">' +
      '<span class="ak">更新日志</span>' +
      '<span class="about-arrow" aria-hidden="true">›</span>' +
    '</button>';
  // 测试版（NO_UPDATE）：没有更新状态，也没有项目链接 —— 不访问仓库；
  // 但「更新日志」是本机内容，照常留入口。
  const verCard = NO_UPDATE
    ? '<div class="about-card">' +
        '<div class="about-row">' +
          '<span class="ak">App 版本</span>' +
          '<span class="av">v' + esc(APP_VERSION) + ' 测试版</span>' +
        '</div>' +
        logRow +
      '</div>'
    : '<div class="about-card">' +
        '<button type="button" class="about-row" id="aboutVerBtn">' +
          '<span class="ak">App 版本</span>' +
          // 🔴 2026-11-25：状态从版本号下面那一行挪到同一行右侧 —— 原来单独占
          //    一行把弹层撑高，用户：「放他下面太占位置了，可以放右边」。
          '<span class="av">v' + esc(APP_VERSION) +
            '<span class="about-state" id="aboutUpdateState"></span>' +
            '<span class="about-refresh" aria-hidden="true">↻</span></span>' +
        '</button>' +
        logRow +
      '</div>';
  // 2026-11-27：两个项目入口都保留 —— Gitee 老仓库 + GitHub 新仓库。
  // 文案是正常软件话术（不出现「发我 / 找我」），点一下直接在浏览器打开。
  // 🔴 测试版（NO_UPDATE）不放这些链接：测试包不访问 GitHub/Gitee。
  const starHtml = NO_UPDATE
    ? ''
    : '<button type="button" class="about-row about-star" id="aboutStarGiteeBtn">' +
        '<span class="ak">觉得这款软件好用？去 Gitee 点个 Star 支持一下</span>' +
        '<span class="about-arrow" aria-hidden="true">›</span>' +
      '</button>' +
      '<button type="button" class="about-row about-star" id="aboutStarGithubBtn">' +
        '<span class="ak">也欢迎去 GitHub 点个 Star</span>' +
        '<span class="about-arrow" aria-hidden="true">›</span>' +
      '</button>';
  $('sheetBody').innerHTML =
    '<div class="sh-title">关于</div>' +
    verCard +
    '<div class="about-card">' +
      '<div class="about-row about-qqrow">' +
        '<span class="ak">QQ群</span>' +
        '<span class="av">' +
          '<b class="fbqq-num" id="fbQqCopy">' + ABOUT_QQ + '</b>' +
          '<button type="button" class="qq-join" id="fbQqJoin">加入</button>' +
        '</span>' +
      '</div>' +
      '<div class="about-hint">交流反馈，加群备注「酱菜通」</div>' +
      // 崩溃留痕（#7）：一键把版本 / 机型 / 最近日志 / 原生崩溃堆栈复制走，
      // 用户粘到 QQ 群就是完整现场，不用再拿截图猜。
      '<button type="button" class="about-row" id="aboutDiagBtn">' +
        '<span class="ak">复制诊断信息</span>' +
        '<span class="about-arrow" aria-hidden="true">›</span>' +
      '</button>' +
    '</div>' +
    starHtml;
  $('sheetMask').hidden = false;
  // 给外壳打标，CSS 用 .sheet.about-sheet 收紧留白（比 :has 兼容老 WebView）。
  const shell = $('sheetBody').parentElement;
  if (shell) shell.classList.add('about-sheet');
  if (!NO_UPDATE) {
    paintAboutUpdate();
    $('aboutVerBtn').addEventListener('click', () => checkUpdate(false));
  }
  // 更新日志：正式版 / 测试版都开同一个内置弹层，不再内联展开。
  const logBtn = $('aboutLogBtn');
  if (logBtn) logBtn.addEventListener('click', openLogSheet);
  const qq = $('fbQqCopy');
  if (qq) qq.addEventListener('click', () => {
    if (wtCopy(ABOUT_QQ)) toast('群号已复制');
    else toast('群号是 ' + ABOUT_QQ);
  });
  const diag = $('aboutDiagBtn');
  if (diag) diag.addEventListener('click', () => {
    if (wtCopy(diagText())) toast('诊断信息已复制，粘到 QQ 群即可');
    else toast('复制失败，请重试');
  });
  const join = $('fbQqJoin');
  if (join) join.addEventListener('click', () => {
    // 先把群号放剪贴板（QQ 里搜群号即可加入），再拉起 QQ。
    if (wtCopy(ABOUT_QQ)) toast('群号已复制，在 QQ 里搜索加入');
    let r = 'none';
    if (NATIVE && NativeApi && typeof NativeApi.openApp === 'function') {
      r = NativeApi.openApp('com.tencent.mobileqq');
    }
    if (r === 'notinstalled') toast('还没装 QQ，群号是 ' + ABOUT_QQ, 5000);
    else if (r === 'deny' || r === 'none') toast('群号已复制，打开 QQ 搜索加入', 4000);
  });
  const starGitee = $('aboutStarGiteeBtn');
  if (starGitee) starGitee.addEventListener('click', () => {
    if (!openExternal(PROJECT_HOME_GITEE)) toast('打开失败，项目地址：' + PROJECT_HOME_GITEE, 5000);
  });
  const starGithub = $('aboutStarGithubBtn');
  if (starGithub) starGithub.addEventListener('click', () => {
    if (!openExternal(PROJECT_HOME_GITHUB)) toast('打开失败，项目地址：' + PROJECT_HOME_GITHUB, 5000);
  });
  // 打开就查一次：用户点进来就是想看有没有新版本。
  if (NATIVE) checkUpdate(false);
}

/**
 * 更新日志独立弹层（2026-11-28）：从「关于」里拆出来，大标题 + 大字号全宽条目。
 * 数据来自内置常量 BUILTIN_CHANGELOG —— 不联网，测试版也能看。
 * 外壳仍走 openSheet 那套（#sheetMask / #sheetBody / 右上角叉），并打 .log-sheet
 * 标记让 CSS 撑开留白（关掉时由 closeSheet 撤掉）。
 */
function openLogSheet() {
  const shell = $('sheetBody').parentElement;
  if (shell) shell.classList.add('log-sheet');
  // 「当前版本」按真实 APP_VERSION 找，不再固定贴第一条 —— 否则 beta 装的是
  // 1.1.0，日志第一条却是 1.0.2 时会标错。找不到就不标（如测试版临时号）。
  const curIdx = BUILTIN_CHANGELOG.findIndex((e) => e.v === APP_VERSION);
  const verBlocks = BUILTIN_CHANGELOG.map((entry, idx) => {
    const groups = (entry.groups || []).map((g) =>
      '<div class="log-gt">' + esc(g.t) + '</div>' +
      (g.items || []).map((s) =>
        '<div class="log-li">' + esc(s) + '</div>').join('')
    ).join('');
    return '<div class="log-ver-block' + (idx === curIdx ? ' log-latest' : '') + '">' +
      '<div class="log-ver">' + esc(entry.v) +
        (idx === curIdx ? '<span class="log-tag">当前版本</span>' : '') + '</div>' +
      '<div class="log-date">' + esc(entry.date) + '</div>' +
      groups +
    '</div>';
  }).join('');
  $('sheetBody').innerHTML =
    '<div class="sh-title">更新日志</div>' +
    '<div class="log-wrap">' + verBlocks + '</div>';
  $('sheetMask').hidden = false;
}

/* ===== 更新之后第一次打开：弹一次「这次改了什么」（2026-11-28 U126）=====
 *
 * 用户原话：「还有每次更新后做一个弹窗，提示这次的改动」。
 *
 * 判断靠本机记的「上次打开时的版本号」：跟当前不一样 = 刚升级过。
 * 🔴 全新安装（本机没有记录）**不弹** —— 他第一次用，没有任何东西「变了」，
 *    一开就弹一屏更新说明只会让他以为装错了版本。
 * 🔴 只弹当前这一版，不弹历史：把 BUILTIN_CHANGELOG 全列出来是「关于 →
 *    更新日志」那一页的活，升级弹窗只该说这一次的几行。
 * 🔴 先记账再弹：用户中途杀掉进程，下次打开不该再被同一份说明烦一遍。
 */
const KEY_SEEN_VER = 'zt.seenVer';

function whatsNewCheck() {
  const cur = String(APP_VERSION || '');
  if (!cur) return;
  let seen = '';
  try { seen = String(store.get(KEY_SEEN_VER, '') || ''); } catch (e) { seen = ''; }
  if (seen === cur) return;
  try { store.set(KEY_SEEN_VER, cur); } catch (e) { /* 存不了也能看 */ }
  if (!seen) return;                          // 全新安装，不弹
  const entry = BUILTIN_CHANGELOG.filter((e) => e.v === cur)[0];
  if (!entry) return;                         // 这一版没写日志，不弹空的
  // 首屏还在动（开屏动画、后台检查）时弹出来像抢屏。等一下；
  // 如果那会儿正开着别的弹层，再让一步 —— 但最多让三次，不能永远不出现。
  let waits = 0;
  const show = () => {
    const mask = $('sheetMask');
    if (mask && !mask.hidden && waits < 3) { waits++; setTimeout(show, 2200); return; }
    openWhatsNew(entry);
  };
  setTimeout(show, 900);
}

function openWhatsNew(entry) {
  const shell = $('sheetBody').parentElement;
  // wn-sheet：固定高度 + flex 一列（见 app.css）。只给这一个弹层，
  // 「关于 → 更新日志」那一页没有按钮，不需要定高。
  if (shell) shell.classList.add('log-sheet', 'wn-sheet');
  const groups = (entry.groups || []).map((g) =>
    '<div class="log-gt">' + esc(g.t) + '</div>' +
    (g.items || []).map((s) => '<div class="log-li">' + esc(s) + '</div>').join('')
  ).join('');
  $('sheetBody').innerHTML =
    '<div class="sh-title">已经更新到 v' + esc(entry.v) + '</div>' +
    '<div class="sh-sub">这次改的是这些。以前的版本在「关于 → 更新日志」里。</div>' +
    '<div class="log-wrap">' + groups + '</div>' +
    '<div class="sheetbtns"><button class="btn primary" id="wnOk">知道了</button></div>';
  $('sheetMask').hidden = false;
  $('wnOk').addEventListener('click', closeSheet);
}

/** 发现新版本时的弹层：只给「去更新」一条路，不写「关闭」（上面已有叉）。 */function openUpdateSheet(info) {
  const notes = (info.notes || []).map((s) =>
    '<div class="about-logline">' + esc(s) + '</div>').join('');
  $('sheetBody').innerHTML =
    '<div class="sh-title">发现新版本 v' + esc(info.version) + '</div>' +
    '<div class="sh-sub">当前版本 v' + esc(APP_VERSION) + '</div>' +
    '<div class="about-log">' + (notes || '<div class="about-logline">修复一些问题</div>') + '</div>' +
    '<div class="sheetbtns"><button class="btn primary" id="updGo">去更新</button></div>';
  $('sheetMask').hidden = false;
  $('updGo').addEventListener('click', async () => {
    // U125：先让 App 自己下载、自己起名，下完直接弹安装。
    // 🔴 不能交给浏览器：Gitee 的附件一律回 application/zip（文件其实是 .apk），
    //    手机下载器据此补后缀，用户下到的是「压缩包」，点开装不上。
    //    国内网络读不到 GitHub、落到 Gitee 备援的人躲不开这一步。
    // 2026-11-29：清单里可能给了多条地址。先各探 64KB 测速，快的先试；
    //    测速这条路挂了就按清单原顺序 —— 按钮任何时候都能点。
    const ver = String(info.version || APP_VERSION).replace(/[^0-9.]/g, '') || 'latest';
    const name = 'jiangcaitong-' + ver + '.apk';
    let order = updSourceOrder(info, null);
    try {
      const probed = await api('/api/update/probe', { urls: order });
      if (Array.isArray(probed) && probed.length) order = updSourceOrder(info, probed);
    } catch (e) { /* 探不到就按原顺序，不拦用户 */ }
    if (!order.length) order = [info.url];
    const dl = (window.NativeApi && typeof NativeApi.downloadApk === 'function')
      ? (u, n) => NativeApi.downloadApk(u, n) : null;
    if (dl) {
      const used = await updDownloadAll(order, name, dl);
      if (used) {
        toast('正在下载，完成后会弹安装（没弹就点通知栏那一条）', 4000);
        return;
      }
    }
    // 全部失败（旧壳、存储满了、被系统拦）：退回浏览器打开兜底地址。
    const fallback = order[0] || info.url;
    const ok = (window.NativeApi && typeof NativeApi.openUrl === 'function')
      ? NativeApi.openUrl(fallback) : false;
    if (!ok) {
      if (wtCopy(fallback)) toast('下载地址已复制，用浏览器打开即可');
      else toast('下载地址：' + fallback, 6000);
    }
  });
}

$('rowFb').addEventListener('click', openAboutSheet);

/* ================= 权限自检（我的 → 权限，2026-11-15） =================
 *
 * 用户：「在我的界面加一个能看酱菜通需要的权限是否都打开的界面，方便查看」。
 *
 * 为什么需要这一页：这个 App 最要紧的两件事 —— 到点提醒、后台自动跑 ——
 * 全靠系统放行。而国产 ROM 的省电策略会在装完几天后把它悄悄掐掉，
 * 用户唯一的症状是「今天怎么没提醒我」，App 里没有任何地方能看出是这个原因。
 *
 * 🔴 只**读**状态、只**跳**设置，绝不替用户改：没有任何公开 API 能打开
 *    自启动或关掉省电限制，偷偷绕过去的做法不能用在要上架的 App 里。
 * 🔴 读不到的项写「看不出来」，绝不写「没开」—— 这两句话对用户的意思相反，
 *    而「没读到」被说成「没有」正是这个项目最不能犯的错。
 */
function permApi() {
  const n = window.NativeApi;
  if (!n || typeof n.permState !== 'function') return null;
  try { return n.permState(); } catch (e) { return null; }
}

/** 这一页上的几行。`state` 只有三种：ok / bad / unk（看不出来）。 */
function permRows(st) {
  const rows = [{
    k: '通知',
    state: st.notify === true ? 'ok' : 'bad',
    text: st.notify === true ? '能收到提醒' : '收不到作业提醒和签到通知',
    w: 'notify', btn: '去打开',
  }];
  // 精确闹钟只有 Android 12 起才有这个开关。没有这一项的系统不画 ——
  // 画一行「已开启」等于替系统说了一句它没说过的话。
  if (st.alarmKnown) {
    rows.push({
      k: '精确闹钟',
      state: st.alarm === true ? 'ok' : 'bad',
      text: st.alarm === true ? '到点准点响' : '提醒可能晚几分钟',
      w: 'alarm', btn: '去打开',
    });
  }
  rows.push({
    k: '省电限制',
    state: st.battery === true ? 'ok' : 'bad',
    text: st.battery === true ? '不会在后台被停' : '系统可能在后台把它停掉',
    w: 'battery', btn: '去设置',
  });
  // 自启动查不到（没有公开 API，厂商各写各的）。这一行只说两件事：
  // 我们看不出来、去哪儿自己看。
  rows.push({
    k: '自启动',
    state: 'unk',
    text: '系统不公开，要自己去确认',
    w: 'auto', btn: '去设置',
  });
  // 后台任务：和上面几条不是一回事 —— 权限全开、开关没开也照样一次不跑。
  // 这一项直接问系统（JobScheduler 里还有没有我们的一单），比看配置可信。
  rows.push({
    k: '后台任务',
    state: st.job === true ? 'ok' : (st.jobCx === false && st.jobWt === false ? 'bad' : 'unk'),
    text: st.job === true ? '已排上' : '没排上 · 到「我的 → 后台」打开',
    w: '', btn: '',
  });
  return rows;
}

function renderPerm() {
  const box = $('permBody');
  if (!box) return;
  const st = permApi();
  if (!st) {
    box.innerHTML = '<p class="tip note">请在 App 内查看。</p>';
    if ($('permFoot')) $('permFoot').hidden = true;
    return;
  }
  const rows = permRows(st);
  const bad = rows.filter((r) => r.state === 'bad').length;
  let h = '<div class="perm-sum ' + (bad ? 'has' : 'ok') + '">' +
    (bad ? '<b>' + bad + '</b> 项没开' : '该开的都开了') +
    '<span>改动都在手机设置里，回来时会重新看</span></div>';
  h += rows.map((r) => '<div class="perm-row">' +
    '<span class="perm-k">' + esc(r.k) + '</span>' +
    '<span class="perm-s ' + r.state + '">' + esc(r.text) + '</span>' +
    // 已经开着的那几行不再挂「去打开」：那一行没有可做的事，
    // 挂一颗按钮只会让人以为还有哪一步没完成。
    (r.w && r.state !== 'ok'
      ? '<button class="perm-go" data-perm="' + r.w + '">' + esc(r.btn) + '</button>' : '') +
    '</div>').join('');
  box.innerHTML = h;
  box.querySelectorAll('[data-perm]').forEach((b) => {
    b.addEventListener('click', () => {
      const why = permOpen(b.dataset.perm);
      if (why) toast(why);
    });
  });
}

function permOpen(what) {
  const n = window.NativeApi;
  if (!n || typeof n.permOpen !== 'function') return '这个版本打不开系统设置';
  let why = 'none';
  try { why = String(n.permOpen(what) || ''); }
  catch (e) { why = '打不开系统设置'; }
  if (why === 'none') return '这个版本打不开系统设置';
  return why;
}

/** 「我的」页那颗「权限」入口。只在能读到状态的壳里出现 ——
 *  网页版点了只会得到一句「看不到」，那不如不出现。 */
function renderPermEntry() {
  const b = $('rowPerm');
  if (!b) return;
  b.hidden = !permApi();
}

$('rowPerm').addEventListener('click', () => { renderPerm(); switchTab('perm'); });
// 插件市场（U118）：和「权限」同一张卡的第一行，点开就是市场。
// U119：点开的不再是弹层，而是单独一页（#page-plugins）。
$('rowPlugin').addEventListener('click', () => { openPluginMarket(); });
$('plgBack').addEventListener('click', () => { switchTab('me'); });
$('plgReload').addEventListener('click', () => { pluginPaintList(true); });
$('plgSubmit').addEventListener('click', () => { openPluginSubmit(); });
$('permBack').addEventListener('click', () => { switchTab('me'); });
// 从系统设置回来 ⇒ 重新看一遍。不重看的话，用户明明刚打开通知，
// 回来这一页还写着「收不到提醒」—— 那会让他以为设置没生效。
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && CUR_PAGE === 'perm') renderPerm();
});

/* U94：「问题反馈」整页随发送地址一起删干净了（见 index.html）。
   现在只有「我的 → 问题反馈」那一行，点了弹 QQ 号。 */

// 这一行右边的灰字在**开机时**就要对：用户可能先看到「我的」页，
// 再决定点不点进去。等打开弹层才更新的话，那里会先显示「参考的项目与链接」，
// 然后在他眼前变成「… · 联系方式」—— 一次没必要的跳动。
// 办事入口默认折着（19 个一年用不了几次）。展开状态不存盘：
// 下次进来还是折着 —— 它本来就是低频的东西，记住了反而让首页变长。
$('cpAppsToggle').addEventListener('click', () => {
  const box = $('cpAppsBox');
  const open = box.hidden;
  box.hidden = !open;
  $('cpAppsToggle').setAttribute('aria-expanded', open ? 'true' : 'false');
});
// 2026-11-23：进「校园服务」的那一行入口删了（江财没有智慧门户，
// 一卡通余额和 19 个办事入口都取不到）。页面本身还在，只是没有人能进来 ——
// 这条绑定跟着入口一起删，留着会对 null 调 addEventListener。
$('svBack').addEventListener('click', () => { switchTab('campus'); });
// 二级页的刷新只管门户那一半（一卡通 / 办事）。接水那半在这一页看不见，
// 刷它等于白打一次服务器 —— 功能页右上角那颗才两样都刷。
$('svRefresh').addEventListener('click', () => {
  if (CAMPUS.busy) return;
  $('svRefresh').classList.add('busy');
  loadCampus(true).catch(() => {}).then(() => {
    $('svRefresh').classList.remove('busy');
  });
});

/* ---------------- 要去微信里办（2026-11-16） ----------------
 *
 * 用户：「我们学校还有很多功能是分布在公众号上的，去看看能不能把他们也
 * 找出来，然后兼容进来」。
 *
 * 2026-11-16 清点了一遍，结论是**这四件事接不进来**，原因各不相同：
 *   · 空调电费 —— 缴费走微信公众号内的微信支付，没有对外的查询接口；
 *   · 宿舍报修 —— 同样在公众号里登录（学号 + 初始密码），系统是 SPA，
 *                只在维修那几天用一次；
 *   · 图书馆座位 —— 「高校鸿芒」平台，签到要扫馆内屏幕的**动态二维码**，
 *                而且取消关注公众号会直接释放座位 ⇒ 只能在微信里用；
 *   · 图书馆借阅 —— 门户是动态渲染的站点，登录接口要逆向它的前端包，
 *                图书馆系统改版又频繁，接了也是每个月修一次。
 *
 * 🔴 所以这里**不假装成功能**：点开是步骤，不是数据。
 *    写「电费还剩 12.4 元」会是编的 —— 我们根本没有这个接口。
 * 🔴 为什么不干脆不做：这四件事以前**连去哪办都没地方看**，用户只能翻
 *    聊天记录找公众号。写清「搜什么、点哪一步」已经解决了大半问题，
 *    而且零维护、零风控。
 * 🔴 图书馆那行是唯一能直接打开的：官网 https 可访问，走 openWeb。
 *    其余三行的地址在微信里，浏览器打不开，给「复制公众号名」比给链接有用。
 */
function dirSheet(title, sub, steps, copyName) {
  let h = '<div class="sh-title">' + esc(title) + '</div>' +
          '<div class="sh-sub">' + esc(sub) + '</div>' +
          '<ol class="howto">';
  steps.forEach((s) => { h += '<li>' + esc(s) + '</li>'; });
  h += '</ol>';
  if (copyName) {
    h += '<button class="btn block" id="dirCopy">复制公众号名</button>';
  }
  h += '<div class="sheetbtns">' +
       '<button class="btn primary" id="dirOk">知道了</button></div>';
  $('sheetBody').innerHTML = h;
  $('sheetMask').hidden = false;
  if (copyName) {
    $('dirCopy').addEventListener('click', () => {
      // 🔴 复制不上要说怎么手动来。只说「复制失败」，用户下一步还是不知道搜什么。
      if (wtCopy(copyName)) toast('已复制，去微信搜索框粘贴');
      else toast('复制不了，手动输入：' + copyName, 3200);
    });
  }
  $('dirOk').addEventListener('click', () => { $('sheetMask').hidden = true; });
}

// ---- 缴费平台（2026-11-16 下午补；2026-11-23 起已无入口）----------------
// 下面这段是原项目接的「校园统一支付平台」（学费/住宿费/房间电费）。
// 江财的电费、网费在「智慧江财」微信小程序里，没有对应的网页端接口，
// 所以「功能」页那一格已经改成一句指路提示，不再请求任何后端。
// 🔴 代码和 PAY_URL 先留着（还有一处引用，删了要连带改），但它是**占位**：
//    真要恢复缴费，得先按江财的站点重新接一遍，不能直接用这个地址。
const PAY_URL = 'https://www.jxufe.edu.cn/';   // 占位：江财无网页缴费接口

/* ---------------- 财务处：查欠费、查电费（2026-11-16） ----------------
 *
 * 公众号「学生缴费」点开的就是这个平台，而且它有**对外接口**（`mobile/cwcfw.py`
 * 与 native.js 的 `CwApi` 各一份）。所以这一格不再是「教人翻公众号」，
 * 而是直接给出那个数：`欠 800.00` / `没有欠费`。
 *
 * 🔴 只读。充值、下单、支付一律不做 —— 那是真钱。「去缴费」是把官方页面打开，
 *    不是我们代付。
 * 🔴 「没读到」不许写成 0：查失败就保留上一次的数并说出来，绝不能显示「没有欠费」。
 *    这条比好看重要：一个假的 0 会让人以为不用交钱。
 * 🔴 这一格的小字是**唯一**放欠费金额的地方。弹层里只列明细，不再重复合计 ——
 *    同一个数在两处出现，用户会以为看到的是两笔。
 */

const CW = { on: false, st: null, at: 0, busy: false, broken: false };

function cwCell() {
  return $('dirPay') && $('dirPay').querySelector('span');
}

/** 把 `欠 800.00` 写到格子的小字上。没登录 / 没读到就维持「直接打开」。 */
function cwPaintCell(warn) {
  const el = cwCell();
  if (!el) return;
  const b = CW.on && CW.st && CW.st.bill;
  if (!b) { el.textContent = '直接打开'; return; }
  const n = parseFloat(b.total);
  // 🔴 只有真读到 0 才写「没有欠费」；读失败走不到这里（CW.st.bill 保持原样）。
  el.textContent = (n > 0) ? ('欠 ' + b.total) : '没有欠费';
  if (warn) el.textContent += ' · 没刷新';
}

/** 读本机状态。60 秒内不重复读（切进切出服务页很频繁）。 */
async function cwStateRefresh(force) {
  if (!force && Date.now() - CW.at < 60000) { cwPaintCell(); return; }
  try {
    const r = await api('/api/cw/state');
    CW.at = Date.now();
    CW.on = !!(r && r.state === 'ok');
    // 🔴 2026-11-16：「存着但这次读不出来」必须和「没登录」分开。
    //    用户原话「财务处登录状态为什么不保存，再次打开还是要重新登陆」——
    //    读不回来的时候，界面写的是「还没登录」，等于把他上次登录这件事
    //    从记忆里抹掉了，还一句解释都不给。
    CW.broken = !!(r && r.state === 'broken');
    CW.st = CW.on ? r : null;
  } catch (e) {
    // 读状态失败不改结论：留上次的，别让数字忽然消失
  }
  cwPaintCell();
}

/** 弹层底下那行字。**默认灰色**，只有真出错才转红。
 *
 *  🔴 `.tip` 这个类天生是红字（给报错用的）。财务处这两屏一开始全用它，
 *     于是「密码只存在这台手机里」和「学费和住宿费都交了」都是红的 ——
 *     一句话明明是好消息，颜色却在报警，看着像这儿出了问题。
 */
function cwTipSet(txt, bad) {
  const p = $('cwTip');
  if (!p) return;
  p.textContent = txt;
  p.className = 'tip note' + (bad ? ' bad' : '');
}

function cwLoginSheet(msg) {
  // 🔴 2026-11-16：两个框里各写一句「填什么」。用户原话「账号就是学号，
  //    密码默认是身份证号后六位」—— 这句话不写出来，第一次用的人只会拿
  //    教务那套密码去试，试错几次平台就开始要图形验证码，比不填提示更糟。
  //    提示写成框下面的小字而不是 placeholder：placeholder 一输入就没了，
  //    而这个信息输到一半也还要看。
  $('sheetBody').innerHTML =
    '<div class="sh-title">查学费和住宿费</div>' +
    '<div class="sh-sub">只查，不扣钱。</div>' +
    '<label class="field"><span>学号</span>' +
    '<input id="cwXh" inputmode="numeric" autocomplete="username" ' +
    'placeholder="学号"></label>' +
    '<p class="tip cwhint">和教务登录用的是同一个号。</p>' +
    '<label class="field"><span>密码</span><span class="pwdbox">' +
    '<input id="cwPwd" type="password" autocomplete="current-password" ' +
    'placeholder="财务处的密码">' + pwdEyeHtml('cwPwd') + '</span></label>' +
    // 密码这句要把「财务处的」也带上：账号和教务同一个，密码**不是** ——
    // 只说「默认身份证后六位」，改过教务密码的人会以为这里是教务那套。
    '<p class="tip cwhint">默认身份证号后六位。</p>' +
    '<div class="sheetbtns"><button class="btn primary" id="cwGo">登录</button></div>' +
    '<p class="tip note' + (msg ? ' bad' : '') + '" id="cwTip">' +
    esc(msg || '密码仅存本机。') + '</p>';
  $('sheetMask').hidden = false;
  $('cwGo').addEventListener('click', () => cwDoLogin());
  $('cwPwd').addEventListener('keydown', (e) => { if (e.key === 'Enter') cwDoLogin(); });
}

/** 断开财务处：清掉服务端存的那份（cookie + 密码），本机状态一起归零。
 *
 *  🔴 别只清 `CW` 不调接口 —— 那样下次进页面 `cwStateRefresh` 又会把
 *     服务端那份读回来，"断开"看起来毫无作用。
 */
async function cwDisconnect() {
  try { await api('/api/cw/logout', {}); } catch (e) { /* 清不掉也照样归零 */ }
  CW.on = false;
  CW.st = null;
  CW.broken = false;
  CW.at = Date.now();
  cwPaintCell();
  if (typeof paintMiniWallets === 'function') paintMiniWallets();
}

async function cwDoLogin() {
  const xh = ($('cwXh').value || '').trim();
  const pwd = $('cwPwd').value || '';
  if (!xh || !pwd) { cwTipSet('学号和密码都要填。', true); return; }
  if (CW.busy) return;
  CW.busy = true;
  $('cwGo').textContent = '登录中…';
  try {
    const r = await api('/api/cw/login', { xh, pwd });
    if (!r || !r.ok) {
      cwTipSet((r && r.error) || '登录没通过：学号或密码不对。', true);
      return;
    }
    CW.on = true; CW.st = r; CW.at = Date.now(); CW.broken = false;
    cwPaintCell();
    if (typeof paintMiniWallets === 'function') paintMiniWallets();
    // 🔴 后端存完会当场回读一次（`kept`）。存不住就在这里说 ——
    //    以前要等用户下次打开、发现又要登录才知道，那时已经没法归因了。
    //    本次会话照常可用（凭据在内存里），只是别让他以为已经记住了。
    if (r && r.kept === false) {
      toast('这次登录没记在本机，下次打开要再登一次', 4500);
    }
    // 从「账号管理」登进来的：人等的是「这一行变成已连接」，不是一张账单。
    // 账单要看得从电费那张小卡进 —— 那里本来就是它的位置。
    if (CUR_PAGE === 'accounts') {
      $('sheetMask').hidden = true;
      renderAccounts();
      return;
    }
    await cwBillSheet(r);
  } catch (e) {
    cwTipSet('登录失败：' + ((e && e.message) || e), true);
  } finally {
    CW.busy = false;
    const g = $('cwGo');
    if (g) g.textContent = '登录';
  }
}

function cwOpenPay() {
  if (NATIVE && window.NativeApi && typeof NativeApi.openWeb === 'function') {
    let why = 'none';
    // 🔴 第三个参数（warn）必须是 false，2026-11-16 用户原话：
    //    「咱们 APP 里打开的页面看着这么老，还需要图形验证码，微信里打开就不需要」。
    //    warn 不只是「要不要提示登录已过期」—— WebActivity 里它同时决定**电脑版**：
    //    `applyMode(saved == 1 || (saved == -1 && warn && !isChaoxing(url)))`
    //    ⇒ 传 true 就换成桌面 UA，平台那头给的是 PC 版登录页（`/xysf/`，
    //    老 ASP.NET 界面，带 `txt_yzm` 图形验证码）；手机 UA 拿到的是移动版
    //    H5（Angular，两个输入框，没有验证码）。
    //    缴费平台跟门户登录态没有关系，本来也不该弹「登录已过期」。
    try { why = NativeApi.openWeb(PAY_URL, '缴费', false); }
    catch (e) { why = 'fail: ' + ((e && e.message) || e); }
    if (why === '') return;
  }
  if (openExternal(PAY_URL)) return;
  paySheet();
}

// 平台整个开不出来时（老 APK 没有 openWeb、网页版弹窗被拦）的兜底：
// 至少让人知道公众号里怎么走，不卡在原地。
function paySheet() {
  dirSheet(
    '去平台交钱',
    '在学校缴费平台用学号和财务处密码登录。',
    ['微信搜索「江西财经大学财务处」并关注',
     '点底部「学生缴费」',
     '登录后点「生活缴费」→「电费充值」',
     '选自己的房间，付款'],
    '江西财经大学财务处');
}

/** 账号页点「财务处」那一行：已连接就给欠费和明细，没连接就地登录。
 *
 *  用户 2026-11-16 连问了三个问题，其中两个都指向这里：他在账号管理里
 *  看到「财务处 · 已连接」，下一步想看欠费和用电，但那行除了「断开」
 *  没有第二个动作，明细入口藏在电费小卡的弹层里 —— 等于没放。
 */
function cwOpenMine() {
  if (!CW.on) {
    cwLoginSheet(CW.broken ? '本机存着上次的登录，这次读不出来，请重新登录。' : '');
    return;
  }
  cwBillSheet(CW.st);
}

async function cwBillSheet(st) {
  const b = (st && st.bill) || { total: '0.00', count: 0, items: [] };
  const items = b.items || [];
  const owed = parseFloat(b.total) > 0;

  let h = '<div class="sh-title">待缴费用</div>' +
    '<div class="sh-sub">' + (st && st.name ? esc(st.name) + ' · ' : '') +
    (owed ? '共 ' + b.count + ' 笔' : '没有欠费') + '</div>';

  if (items.length) {
    h += '<ul class="cwlist">';
    items.forEach((it) => {
      h += '<li><span class="n">' +
        esc((it.period ? it.period + ' · ' : '') + it.name) + '</span>' +
        '<b>' + esc(it.due) + '</b></li>';
    });
    h += '</ul>';
    // 明细比合计少的时候要说明，别让用户以为就这些
    if (b.count > items.length) {
      h += '<p class="tip note">另有 ' + (b.count - items.length) + ' 笔未读到。</p>';
    }
  } else if (owed) {
    // 合计有、明细没有：只报合计，不编项目名
    h += '<p class="tip note">合计 ' + esc(b.total) + ' 元，明细没读到。</p>';
  } else {
    h += '<p class="tip note">学费和住宿费都交了。</p>';
  }

  const rm = (st && st.room) || null;
  // 🔴 2026-11-16 用户：「右边那个『换』为什么不用『更换』」。
  //    同一个字在弹层里既当动词又当量词，读起来像「换一份」。按钮写全称。
  // 这一行叫「宿舍电量」而不是「宿舍电费 · 剩余电量」：这个数是**度**，
  // 叫电费再跟一个「度」是两套单位撞在一起；「电量 + 度」自己就说明白了。
  h += '<div class="cwrow"><span class="k">宿舍电量</span>' +
    (rm ? '<b class="v">' + esc(rm.balance) + ' 度</b>' : '') +
    '<button class="linkbtn" id="cwRoom">' + (rm ? '更换' : '选房间') + '</button></div>';
  if (rm && rm.label) h += '<p class="tip note cwroom">' + esc(rm.label) + '</p>';

  // 记录入口（2026-11-16）：购电和用电在平台那头是两张表，这里合成一个弹层。
  // 🔴 不写「充值」两个字 —— 那会让人以为这儿能充钱（只读，判据也咬这条）。
  //    平台自己的用词是「购电」，照它说。
  // 🔴 **入口常在**。以前只在 `rm.cxid` 有值时才画，而 cxid 要选过房间才有
  //    ⇒ 第一次进来的人根本看不到这个入口，用户当天就问「用电和缴费明细
  //    你又放哪去了」。没房间也能点，点开再引导他去选。
  // 🔴 原来叫「缴费 · 用电明细」：`缴费` 和 `用电` 并列，看着像两件事，
  //    点开却是一张表的两个分段。改成一个名字「电费记录」，分段放在里面。
  h += '<div class="cwrow"><span class="k">电费记录</span>' +
    '<button class="linkbtn" id="cwRec">查看</button></div>';

  h += '<div class="sheetbtns">' +
    '<button class="btn" id="cwGoPay">去缴费</button>' +
    '<button class="btn primary" id="cwOk">知道了</button></div>' +
    '<p class="tip note" id="cwTip"></p>';

  $('sheetBody').innerHTML = h;
  $('sheetMask').hidden = false;
  $('cwOk').addEventListener('click', () => { $('sheetMask').hidden = true; });
  $('cwGoPay').addEventListener('click', () => cwOpenPay());
  $('cwRoom').addEventListener('click', () => cwPickRoom());
  if ($('cwRec')) $('cwRec').addEventListener('click', () => cwRecordsSheet('pay'));
}

/** 电费记录：购电（钱）和用电（度）两张表，一个弹层两个分段。
 *
 *  🔴 两个口径**不能混**：购电是元、用电是度。混在一张表里，
 *     用户会把「这个月充了 50」看成「这个月用了 50 度」。
 *  🔴 只显示平台给的第一页（近 10 条），多的说清楚「去平台看」。
 *     不写「本月」—— 日期条件我们没传，窗口是平台自己定的，不能替它说。
 */
async function cwRecordsSheet(kind) {
  const rm = (CW.st && CW.st.room) || null;
  if (!rm || !rm.cxid) {
    // 🔴 以前这里是 `toast(...); return;` —— 人点进来只被说一句「先选房间」，
    //    然后就站在原地。现在直接开工：选完房间、读完电量，自己回到这张表。
    toast('记录按房间算，请先选房间');
    cwPickRoom('rec');
    return;
  }
  const k = kind === 'use' ? 'use' : 'pay';
  // 读的过程中换来换去：只认最后一次点的那张表，早回来的丢掉。
  const mine = (cwRecordsSheet.seq || 0) + 1;
  cwRecordsSheet.seq = mine;

  $('sheetBody').innerHTML =
    '<div class="sh-title">电费记录</div>' +
    '<div class="sh-sub">' + esc(rm.label || '宿舍电费') + '</div>' +
    '<div class="cwsegs">' +
    '<button type="button" data-k="pay" class="' + (k === 'pay' ? 'on' : '') + '">购电</button>' +
    '<button type="button" data-k="use" class="' + (k === 'use' ? 'on' : '') + '">用电</button>' +
    '</div>' +
    '<ul class="cwlist" id="cwRecList"><li><span class="n">正在读…</span></li></ul>' +
    '<p class="tip note" id="cwRecTip" hidden></p>' +
    '<div class="sheetbtns"><button class="btn primary" id="cwRecOk">知道了</button></div>';
  $('sheetMask').hidden = false;
  $('cwRecOk').addEventListener('click', () => { $('sheetMask').hidden = true; });
  $('sheetBody').querySelectorAll('.cwsegs button').forEach((b) => {
    b.addEventListener('click', () => cwRecordsSheet(b.dataset.k));
  });

  let r = null;
  let err = '';
  try {
    r = await api('/api/cw/records', { kind: k });
    if (!r || !r.ok) err = (r && r.error) || '记录没读到';
  } catch (e) {
    err = '记录没读到：' + ((e && e.message) || e);
  }
  if (cwRecordsSheet.seq !== mine) return;      // 已经换了另一张表
  const list = $('cwRecList');
  if (!list) return;                            // 弹层已经关了

  const tip = $('cwRecTip');
  if (err) {
    list.innerHTML = '';
    if (tip) {
      tip.hidden = false;
      tip.className = 'tip note bad';
      tip.textContent = err;
    }
    return;
  }
  const items = (r && r.items) || [];
  if (!items.length) {
    list.innerHTML = '<li><span class="n">' +
      (k === 'use' ? '还没有用电记录' : '还没有购电记录') + '</span></li>';
    return;
  }
  list.innerHTML = items.map((it) => {
    // 购电带订单号（对账要用），用电只有日期和度数。
    const sub = (k === 'pay' && it.sn)
      ? '<i class="cwsub">订单 ' + esc(it.sn) + '</i>' : '';
    return '<li><span class="n">' + esc(it.at || '') + sub + '</span>' +
      '<b>' + esc(it.num || '') + (k === 'use' ? ' 度' : ' 元') + '</b></li>';
  }).join('');
  if (tip && r && r.more) {
    tip.hidden = false;
    tip.className = 'tip note';
    tip.textContent = '只显示最近 10 条。';
  }
}

/** 选楼栋 → 选房间 → 记住。两个都走应用自己的单选弹层（原生 <select> 太丑）。
 *
 *  `next` 是选完之后要去的地方：不给就回账单弹层；`'rec'` 表示人是从
 *  「缴费 · 用电明细」点进来的，选完直接落到那张表上（别让他再点一次）。
 */
async function cwPickRoom(next) {
  let bs;
  try {
    bs = await api('/api/cw/elec/options', {});
  } catch (e) { toast('楼栋没读出来：' + ((e && e.message) || e)); return; }
  if (!bs || !bs.ok) { toast((bs && bs.error) || '楼栋没读出来'); return; }
  const bid = await openPick('选楼栋', '电费按房间算，先选宿舍楼', [{
    items: (bs.options || []).map((o) => ({ id: o.value, name: o.label })),
  }], '');
  if (!bid) return;

  let rs;
  try {
    rs = await api('/api/cw/elec/options', { buildid: bid });
  } catch (e) { toast('房间没读出来：' + ((e && e.message) || e)); return; }
  if (!rs || !rs.ok) { toast((rs && rs.error) || '房间没读出来'); return; }
  const rid = await openPick('选房间', '选你住的那间', [{
    items: (rs.options || []).map((o) => ({ id: o.value, name: o.label })),
  }], '');
  if (!rid) return;

  const label = ((rs.options || []).find((o) => String(o.value) === String(rid)) || {}).label || '';
  try {
    const got = await api('/api/cw/elec', { buildid: bid, roomid: rid, label });
    if (!got || !got.ok) { toast((got && got.error) || '电费没读出来'); return; }
    if (CW.st) CW.st.room = got.elec;
    if (next === 'rec') { await cwRecordsSheet('pay'); return; }
    await cwBillSheet(CW.st);
  } catch (e) {
    toast('电费没读出来：' + ((e && e.message) || e));
  }
}

$('dirPay').addEventListener('click', () => {
  // 登录过就直接给数；没登录就当场登录（不另开一屏，账号页已经满了）
  if (CW.on) { cwBillSheet(CW.st); return; }
  cwLoginSheet(CW.broken ? '本机存着上次的登录，这次读不出来，请重新登录。' : '');
});

$('dirFix').addEventListener('click', () => dirSheet(
  '宿舍报修',
  '水管、门窗、灯具报修，可查看进度。',
  ['微信搜索「江财后勤」并关注',
   '点底部「微服务」→「在线报修」',
   '用学号登录，初始密码是六个 1',
   '填楼栋和故障，可以传照片'],
  '江财后勤'));

$('dirSeat').addEventListener('click', () => dirSheet(
  '图书馆座位',
  '在馆外先约好，到馆扫屏幕上的码签到。',
  ['微信搜索「江财图书馆」并关注',
   '点底部「座位使用」→「预约系统」',
   '第一次要绑学号和借书密码（默认同学号）',
   '到馆后扫阅览室屏幕上的码签到，离座要点退座'],
  '江财图书馆'));

// 图书馆官网是 http（证书不全，https 打开会卡住），能直接在应用内打开。
// 进去再点「我的图书馆」，用学号和借书密码登录 —— 那一步要输密码，交给网页自己做。
const LIB_URL = 'http://lib.jxufe.edu.cn/';
$('dirLib').addEventListener('click', () => {
  if (NATIVE && window.NativeApi && typeof NativeApi.openWeb === 'function') {
    let why = 'none';
    try { why = NativeApi.openWeb(LIB_URL, '图书馆', false); }
    catch (e) { why = 'fail: ' + ((e && e.message) || e); }
    if (why === '') return;
  }
  if (!openExternal(LIB_URL)) toast('打不开浏览器，可以复制链接手动打开');
});
// 2026-11-23：公告入口删了（6 个源全是上游学校的站，江财的要重写解析）。
// 通知页本身还在文件里，但已经没有入口，这条绑定跟着一起删。
// 没登慧生活时那颗按钮：账号在「我的 → 账号管理」，直接把人送过去并展开设备登录。
$('wtGoLogin').addEventListener('click', () => {
  // 「重试」= 这一页没读到登录状态，重读一次就行，别把人拖去登录页
  if ($('wtGoLogin').dataset.act === 'retry') { renderWater(); return; }
  // 记住从哪来：登完要送回这一页（见 wtLogin）。这里必须**先记再切** ——
  // 切过去之后 CUR_PAGE 就是 'accounts' 了，那时再问「从哪来」只会得到
  // 「账号管理」，人就永远回不去功能页。
  WT.loginBack = CUR_PAGE;
  switchTab('accounts');
  if (!WT.accounts.device) wtOpenLogin('device');
});
$('wtCapNew').addEventListener('click', () => { wtNewCaptcha(); });
// 点图也能换一张。图和「看不清？换一张」是同一个动作 —— 用户看图第一反应
// 是点图，不是找链接。
$('wtCapImg').addEventListener('click', () => { wtNewCaptcha(); });
// 图挂了也要给个交代：静默失败的话用户看到的是一个空框，不知道是网慢还是坏了。
// 🔴 这里**不能**自动重新拉 —— 会和 wtNewCaptcha 打成一个循环（每张图都挂就
//    无限请求）。只提示，让用户自己点。
$('wtCapImg').addEventListener('error', () => {
  $('wtCapImg').classList.add('bad');
  wtTip('图形验证码未加载，点击更换', true);
});
$('wtSend').addEventListener('click', () => { wtSendSms(); });
$('wtLogin').addEventListener('click', () => { wtLogin(); });
// 慧生活的两行现在和别的账号在同一张卡里（见 renderAccounts 的
// `data-acc="wt-device|-wt-score"`），点击统一走 #accList 那条监听。
$('wtLoginCancel').addEventListener('click', () => { wtCancelLogin(); });
// 刷新 = 刷新**这一页**（余额设备 + 积分 + 任务 + 账单），不是只刷余额。
// 只刷一半的话，用户看到「余额变了、积分还是刚才那个数」，会以为积分不更新。
// 0.27.0 起页头只有一颗刷新（直饮水并进功能页了），它两样都刷。
$('wtOpenApp').addEventListener('click', () => { openWater(); });
// 0.39.1：「退出登录」整行删了，改由「账号管理」里设备/积分各自的「退出」承担
// （`wtAccTap` → `wtLogout(kind)`）。这一页只留常用动作。
// 「重新登录」不跳别处，就在本页把表单换出来 —— 手机号还在，只要再收条短信。
$('wtRelogin').addEventListener('click', () => { wtOpenLogin(WT.expiredKind || 'device'); });
// 0.24.0：一键完成任务 / 加载更多账单 / 停止接水（2026-11-10 起「停止」
// 不再是一颗固定按钮 —— 它就是设备行上那颗「接水」变成的，见 wtPaintDevs）
$('wtRunAll').addEventListener('click', () => { wtRunAll(); });
// 2026-11-24：这一行改成就地开关（原来点开是「后台运行」那一大屏，用户要删）。
// 打开前那道风险告知一条不能少 —— 开了开关就是允许后台动账号。
if ($('wtAuto')) {
  $('wtAuto').addEventListener('click', () => {
    const a = autoCfg();
    if (!a.wtOn && !store.get(WT_TERMS_KEY, false)) {
      const ok = wtNeedTerms(() => {
        a.wtOn = true;
        const why = autoPush();
        if (why) toast(why);
        autoRepaint();
      });
      if (!ok) return;
    }
    a.wtOn = !a.wtOn;
    if (a.wtOn) {
      const r = remindApi();
      if (r) { try { r.ask(); } catch (e) { /* 老系统没这个权限 */ } }
    }
    const why = autoPush();
    if (why) toast(why);
    autoRepaint();
  });
}
// 0.33.0：任务明细默认收起（一屏的预算），点标题行展开。
// 🔴 只折叠**明细**，不折「一键完成」—— 收起不是让操作多一步。
$('wtTaskOpen').addEventListener('click', () => {
  const box = $('wtTaskBox'), hd = $('wtTaskOpen');
  const open = box.hidden;
  box.hidden = !open;
  hd.setAttribute('aria-expanded', open ? 'true' : 'false');
});
// 「停下」只置标记，真正退出发生在下一个检查点 —— 不打断正在飞的那一个请求
// （打断了服务端可能已经收下，我们却当成没发，下次还会再发一次）。
$('wtRunStop').addEventListener('click', () => {
  WT.runStop = true;
  toast('正在停…（正在提交的那一个会走完）');
});
$('wtBillMore').addEventListener('click', () => { wtLoadBills(true); });
// ---- 积分兑换余额（0.27.1）----
// 默认收起：这一页已经很长，不兑换的人不该先看一堆控件。
$('wtExOpen').addEventListener('click', () => {
  WT.ex.open = !WT.ex.open;
  WT.ex.qty = 1;                 // 每次打开从 1 份开始，别记住上一次的份数
  $('wtExMsg').hidden = true;
  wtExPaint();
});
$('wtExUnits').addEventListener('click', (e) => {
  const b = e.target.closest('.wtchip');
  if (!b) return;
  WT.ex.unit = Number(b.dataset.unit);
  WT.ex.qty = 1;                 // 换档位时份数归 1 —— 留着旧份数会突然变成「积分不够」
  wtExPaint();
});
// 份数的上下限：下限 1，上限 = 可用积分买得起的份数（和 wtExTotalOf 同一个判据）
$('wtExMinus').addEventListener('click', () => {
  WT.ex.qty = Math.max(1, WT.ex.qty - 1);
  wtExPaint();
});
$('wtExPlus').addEventListener('click', () => {
  const avail = (WT.score && typeof WT.score.valid === 'number') ? WT.score.valid : null;
  const max = avail == null ? 1 : Math.floor(avail / WT.ex.unit);
  WT.ex.qty = Math.min(Math.max(1, max), WT.ex.qty + 1);
  wtExPaint();
});
// 多个钱包时点「兑换到」换一个（只有一个钱包时这颗按钮是 disabled 的）
$('wtExTo').addEventListener('click', async () => {
  const ws = Array.isArray(WT.ex.wallets) ? WT.ex.wallets : [];
  if (ws.length < 2) return;
  const cur = wtExCurWallet();
  const id = await openPick('兑换到哪个钱包', '', [{
    items: ws.map((w) => ({ id: w.endpointId, name: w.name })),
  }], cur ? cur.endpointId : '');
  if (id == null) return;        // 取消 = 不换
  WT.ex.eid = id;
  wtExPaint();
});
$('wtExGo').addEventListener('click', () => { wtExGo(); });
// 「全部兑换」：份数顶到上限，然后走**同一条**提交路径。
// 🔴 必须复用 wtExGo，不能另写一份「一次提交到底」：那等于把「只提交一次、
//    失败不重试、拿到账单号还要核 status」这一整套再抄一遍，抄漏一句就是
//    重复扣分。这里只负责把份数按到最大。
$('wtExMax').addEventListener('click', () => {
  const avail = (WT.score && typeof WT.score.valid === 'number') ? WT.score.valid : null;
  const max = wtExMaxQty(WT.ex.unit, avail);
  if (max < 1) return;
  WT.ex.qty = max;
  wtExPaint();
  wtExGo();
});
// 「做完自动换成余额」的开关（0.44.0，默认开）。
$('wtAutoEx').addEventListener('click', () => {
  // 老配置里没有这个键 —— 没有就是「开」（用户要的默认值）。
  CFG.wtAutoEx = !(CFG.wtAutoEx !== false);
  store.set(KEY.settings, CFG);
  wtPaintAutoEx();
});
$('wtDevAdd').addEventListener('click', () => { wtAddDevStart(); });
// 0.37.0：手动输入编号（不碰相机）。两颗图标各管一条路，
// 有相机也不影响这一颗 —— 用户点了「手动输入」就是不想扫。
$('wtDevType').addEventListener('click', () => { wtAddDev(); });
// 0.52.0 v7：碰一碰。机器上贴了我们写的贴纸时，贴一下就能到这台机器，
// 不用扫码、不用输编号。
$('wtDevNfc').addEventListener('click', () => { wtNfcOpen(); });
// 「已隐藏 N 台 · 恢复」：一次全恢复，不做二级页面（一共最多几十台）
$('wtDevShow').addEventListener('click', async () => {
  const n = wtHiddenCount();
  if (!n) return;
  const ok = await askConfirm('恢复 ' + n + ' 台？',
    '将重新显示在列表中。', '恢复', false);
  if (!ok) return;
  wtUnhideAll();
  wtPaintDevs();
});
// 消费记录默认收起：这一页先回答「还有多少钱」，明细是偶尔翻的。
$('wtBillOpen').addEventListener('click', () => {
  const open = $('wtBillBox').hidden;
  $('wtBillBox').hidden = !open;
  $('wtBillOpen').setAttribute('aria-expanded', open ? 'true' : 'false');
});
$('wtScanClose').addEventListener('click', () => { wtScanStop(); });
// 相机用不了时的退路：先关相机（不然灯一直亮），再走粘贴那条老路。
$('wtScanPaste').addEventListener('click', () => {
  // 🔴 2026-11-24 U74：扫码浮层现在是**共用**的 —— 加饮水机和记录住理的热水表
  //    都在用它。以前这里一律走 wtAddDev（饮水机），于是住理那条路点「粘贴」
  //    会被当成设备编号校验掉，用户看到的就是「扫码没用」。
  //    有 onText 的调用方（住理）把原文交给它自己去处理。
  const cb = WT_SCAN.onText;
  wtScanStop();                       // 顺带把 onText 清掉
  if (cb) {
    openInput('粘贴二维码内容',
      '粘贴热水表二维码内容。',
      '二维码内容 / 链接', '下一步').then((v) => {
      if (v == null) return;
      const s = String(v).trim();
      if (!s) { toast('没读到内容，再贴一次'); return; }
      cb(s);
    });
    return;
  }
  wtAddDev();
});
// 2026-11-10：原来这里给 `#wtStop`（顶部那条上的按钮）挂监听。
// 那条已经删了 —— 「停止」现在就是设备行上那颗「接水」变的，
// 监听在 wtPaintDevs 里跟着重画一起重新绑（见那里的注释）。
$('wtTermsOk').addEventListener('click', () => { wtTermsOk(); });

/** 安卓返回键：先关浮层，再回课表，最后才退出 App。
 *
 *  不加这个的话，课程详情弹着的时候按返回会直接把 App 退掉，
 *  下次进来还得重新找那门课 —— 安卓上这属于「手感不对」。
 *  返回 true 表示「我处理了」，原生那边就不退出。
 */
window.appBack = function () {
  /* 学习助手（2026-11-29）：它是 ai.js 动态建的浮层，不改 CUR_PAGE，
   * 所以以前走到最后一行就被当成「已经在课表了」，原生直接 finish() 退出软件。
   * 顺序：设置页 → 对话层 → 才轮到下面那些浮层。 */
  if ($('aiSettingsRoot') && !$('aiSettingsRoot').hidden) {
    if (window.AI && typeof AI.closeSettings === 'function') AI.closeSettings();
    else $('aiSettingsRoot').hidden = true;
    return true;
  }
  if ($('aiChatRoot') && !$('aiChatRoot').hidden) {
    if (window.AI && typeof AI.close === 'function') AI.close();
    else $('aiChatRoot').hidden = true;
    return true;
  }
  // 生活组件详情弹层：它盖在生活页上，返回先收它（点 ✕ / 点遮罩同样效果）。
  if (!$('lifeDetailMask').hidden) { closeLifeDetail(); return true; }
  // 扫码浮层在最上面。返回键必须先把相机**关掉**再收浮层 —— 只藏浮层的话
  // 相机轨道还在跑，指示灯常亮，下次再开还会报「被占用」。
  if (!$('wtScan').hidden) { wtScanStop(); return true; }
  // 免责声明层在最上面，先关它。**不记「已读」** —— 没点「我知道了」就
  // 不算读过，下次进来还得看。挂着的那个动作也一起丢掉：用户按返回就是不想做了。
  if (!$('wtTerms').hidden) { $('wtTerms').hidden = true; wtPending = null; return true; }
  // 弹层开着 ⇒ 按返回 = 取消。走 closeSheet（它负责把挂着的 Promise 结掉）
  if (!$('sheetMask').hidden) { closeSheet(); return true; }
  // 子页（校历 / 空教室 / 账号管理）先回它所属的那个 tab；
  // 不在子页就先回课表，再按一次才退出
  if (SUBPAGES.indexOf(CUR_PAGE) >= 0) {
    switchTab(SUB_PARENT[CUR_PAGE] || 'schedule');
    return true;
  }
  if (CUR_PAGE !== 'schedule') { switchTab('schedule'); return true; }
  return false;
};

const fmtBytes = (n) => {
  const v = Number(n);
  if (!(v > 0)) return '';
  if (v < 1024 * 1024) return Math.round(v / 1024) + ' KB';
  return (v / 1024 / 1024).toFixed(1) + ' MB';
};
/** 交给外部打开：APK 里走系统浏览器，网页版新开一个标签页。 */
function openExternal(url) {
  if (NATIVE && window.NativeApi && typeof window.NativeApi.openUrl === 'function') {
    try { if (window.NativeApi.openUrl(url)) return true; } catch (e) { /* 落到下面 */ }
  }
  try {
    const w = window.open(url, '_blank');
    if (w) return true;
  } catch (e) { /* 被拦截 */ }
  return false;
}

/* ---- 直饮水（慧生活798）----------------------------------------------
   喝水和门户、一卡通是**三个**系统：门户管余额和办事，一卡通管食堂刷卡，
   饮水机是慧生活798（长沙云多啦）自己一套，跟学校账号不通。
   ⇒ 所以这张卡和百科一样留在 #cpOff / #cpOn 外面（没连门户也接得了水）。

   🔴 我们**只做入口，不搬它的功能**。它的接口地址和签名密钥在开源仓库里
      是被 secrets.properties 排除掉的，仓库里只有 your_salt_here 这种占位符；
      硬搬等于把别人的密钥写进我们仓库，推 CNB 就是公开 —— 不做。
      （第三方客户端 nocookies111/life-798 是 MIT，代码可以读，
        但密钥不在里面，从它的 APK 里能挖出来 —— 那更不该写进我们的仓库。）

   两个包名都试，因为同学装的可能不是同一个：
     com.cloudora.android  慧生活798 官方
     com.water.widget      WaterWidget，第三方客户端
   ⚠️ 这两个包名必须和 AndroidManifest 的 <queries>、NativeBridge.ALLOWED_APPS
      三处一致。少一处都**不报错**，只是「装了却说没装」或「点了没反应」。
*/
const WATER_APPS = [
  ['com.cloudora.android', '慧生活798'],
  ['com.water.widget', 'WaterWidget'],
];
// 没装时跳这里。用小米应用商店的页面：国内能直接打开，而且是官方渠道。
// ⚠️ 别换成 GitHub 的 release 页 —— 那个域名在国内经常打不开，
//    点了就是「白屏 → 退回来」，比不给入口还糟。
const WATER_STORE = 'https://app.mi.com/details?id=com.cloudora.android';

/** 装了哪几个（按 WATER_APPS 顺序）。网页版 / 没有这个接口的老 APK 返回空。 */
function waterTargets() {
  const out = [];
  if (!NATIVE || !window.NativeApi || typeof NativeApi.hasApp !== 'function') return out;
  WATER_APPS.forEach((a) => {
    if (NativeApi.hasApp(a[0]) === '1') out.push(a);
  });
  return out;
}

/** 打开慧生活798 客户端。
 *
 *  0.23.0 起它不再是「宿舍接水」那一行的去向 —— 那一行现在进我们自己的
 *  `#page-water`（查余额 / 列设备 / 接水）。这里只负责页内那行
 *  「打开慧生活798」：充值、签代扣协议、绑一卡通都得在那边做。
 *
 *  装了就直接切过去；没装就跳商店 —— 不在这里弹窗问「要不要装」：
 *  想接水的人本来就得有那个 App，多一层选择只是多一次点击。
 */
function openWater() {
  const got = waterTargets();
  if (got.length) {
    const r = NativeApi.openApp(got[0][0]);
    if (r === 'ok') return;                  // 已经切过去了，这边不用再做任何事
    // 起不来的原因要说一句，但**别停在这里** —— 用户要的是接水，不是错误码
    if (r !== 'notinstalled') toast('打不开' + got[0][1] + '，请到应用商店安装');
  }
  if (!openExternal(WATER_STORE)) {
    toast('应用商店搜「慧生活798」');
  }
}

/* ==================================================================
   直饮水页（#page-water）
   ------------------------------------------------------------------
   现在做的是：查余额 / 列设备 / 接水 / 停止 / 积分 / 账单 / 积分任务 /
   签到 / 两套账号。0.26.0 这里写着「别扩张，积分任务要签名盐值」——
   那个前提是错的（盐在官方 APK 里，2026-10-30 取到了，见 water.py 开头）。

   🔴 界面硬规矩（改这一页之前先读）：
     1. `start` 是**唯一**会真的出水扣钱的调用 ⇒ 二次确认。
        任务 / 签到也有副作用（动账号），同样要确认。
     2. 余额 `null` ≠ `0`。接口改字段名和「真的没钱了」看起来一模一样，
        但该做的事相反 ⇒ `null` 显示「没读到」，绝不显示 ¥0.00
     3. 出错按 `kind` 说话，不许一律「操作失败」
     4. 批量提交之间**至少 30 秒**，而且要能停（原版限流器就是 30 秒）
   🔴 登录失败**绝不自动重试**（尤其验证码）：错一次就换一张图，
        让用户重新读。自动重试会把账号试锁。
   ================================================================== */
const WT = {
  key: '',      // 图形验证码的会话串（服务端按它认这张图）
  busy: false,  // 有请求在飞 —— 防连点，不是防重复提交
  cd: 0,        // 短信倒计时还剩几秒
  timer: 0,
  phone: '',
  bal: null,    // null = 没读到（**不是 0**）
  balErr: '',
  devs: [],
  devErr: '',
  lastErr: '',   // U107：最近一次启动失败的原因，给学习助手转述用
  loadedAt: 0,  // 余额最后一次读到的时间（ms）
  expired: false, // 登录态过期了 —— 过期卡已经解释过，别再在别处重复

  // ---- 0.24.0：积分 / 积分任务 / 消费记录 ----
  score: null,       // {valid,total}；null = 没读到（**不是 0 分**）
  scoreErr: '',
  // [{refId,name,score,limit,used,left}]
  // 🔴 是 refId 不是 adId —— 响应里就叫 refId，只有请求 body 里才叫 adId
  //    （2026-10-30 查原项目 5.5.0 源码确认）。0.25.0 按 adId 找，所以
  //    真机上一直报「找不到带 adId 的数组」。
  missions: [],
  missionErr: '',
  missionSkipped: 0, // 列表里被跳过的条数（没 refId / 属于「不做的类别」）
  daily: null,       // 签到状态 {adId,score,week,weekday,signed,rewards}；null=没这功能
  run: {},           // refId -> 'wait'|'ok'|'bad'，这一轮跑出来的状态
  running: false,    // 批量任务正在跑（和 busy 分开：busy 是防连点）
  cur: '',           // 正在跑的那个 refId，界面上高亮那一行

  // ---- 0.26.2：两套账号 ----
  // 设备登录（1,1）管接水/余额/设备；积分登录（1,5）管积分/任务/签到。
  // 两个 token 互不通用，任务列表按平台各返回一份。
  accounts: { device: null, score: null },
  // 🔴 0.40.0：设备账号没登时，余额 / 消费记录 / 积分 / 今日任务四张卡
  //    各说一遍「没读到：要用「设备登录」那个账号……」—— 同一个原因说四遍，
  //    加起来近百像素，真机上这一页就装不下。置真之后各卡不再重复原因，
  //    只在页顶说一次（见 wtPaintOffNote）。
  offNote: false,
  loginKind: '',     // '' = 不显示登录表单；'device' / 'score' = 正在登哪个
  lanes: null,       // {device:'ok'|'missing'|'error', score:…}；null = 还没读
  laneErr: {},       // 平台 -> 读失败的原因
  runStop: false,    // 用户点了「停」—— 跑任务时每一轮都要看它
  runGap: 0,         // 两次提交之间的间隔（ms），0 = 用默认 30 秒
  runDone: 0,        // 这一轮已经提交了几次（不是几个任务）
  runTotal: 0,       // 这一轮一共要提交几次
  // 这一轮**到目前为止挣到的分**（按任务列表里写的分值累加）。
  // 只用来在跑的时候把「可用」显示成 `35+25`；跑完以服务端读回来的为准。
  // 🔴 它是**估的**：平台给不给、给多少，只有重读积分才知道 —— 所以它
  //    只活在跑的这一段时间里，跑完立刻清零（见 wtRunAll 末尾）。
  runGain: 0,
  // 「+25」前面那个 35 —— 开跑那一刻读到的可用积分，**冻结住**。
  // 🔴 必须冻：`WT.score` 会被任何一次重读（切页、点刷新、后台回来）
  //    换成服务端的新数，而那个新数里可能已经含了这一轮的一半分。
  //    基准和增量不同源 = 屏幕上出现 `30+25`，用户读成 55 分
  //    （2026-11-12 用户报的）。基准跟着增量一起冻，两者才是一笔账。
  //    null = 没有基准（开跑时就没读到），那就不显示「+N」。
  runBase: null,
  bills: [],         // 消费记录（翻页是往里追加，不是替换）
  billErr: '',
  billsPage: 0,
  billsMore: false,
  billsLoaded: false,
  live: null,        // {did,name,at} 本地记的「刚才你启动了」——**不是**服务端状态
  last: null,        // {did,name,at,money|null} 刚停完那一次的结算（内存，不落盘）

  // ---- 0.27.1：积分兑换余额 ----
  ex: {
    open: false,     // 兑换那块默认收起（这一页已经很长）
    unit: 100,       // 档位，只有 100 / 1000（原版 amounts）
    qty: 1,          // 份数
    eid: '',         // 选中的钱包端点 id（空 = 用第一个）
    wallets: null,   // null = 还没读；[] = 确实没有钱包
    err: '',         // 读钱包失败的原因
    busy: false,     // 提交中（防连点，不是防重复提交）
  },
};

/** 把 kind 翻译成「用户下一步该做什么」。
 *  原样抛 `msg` 等于什么都没说 —— 每条错误用户要做的事都不一样。 */
function wtErrText(kind, msg) {
  const m = msg || '操作失败';
  if (kind === 'limit') return m + '。请勿立即重试，等待几分钟后再操作。';
  if (kind === 'net') return m + '。请更换网络后重试。';
  if (kind === 'sign') return m;
  return m;
}

/** 页内提示。说明用灰字（.note），出错才加 .bad。
 *  🔴 光写 `class="tip"` 是红字居中 —— 那是错误样式，不是提示样式。 */
function wtTip(msg, bad) {
  const el = $('wtTip');
  if (!msg) { el.hidden = true; el.textContent = ''; el.classList.remove('bad'); return; }
  el.hidden = false;
  el.textContent = msg;
  el.classList.toggle('bad', !!bad);
}

/** 换一张图形验证码。
 *  🔴 服务端按 `s=key` 认这张图，所以**必须**先拿到新 key 再换 src，
 *     不能只改 src 上的时间戳 —— 那样图变了、key 还是旧的，发短信必错。 */
async function wtNewCaptcha() {
  const img = $('wtCapImg');
  try {
    const r = await api('/api/water/captcha');
    if (!r || !r.ok) { wtTip((r && r.error) || '没取到图形验证码', true); return; }
    WT.key = r.key;
    img.classList.remove('bad');
    img.src = r.url;
    $('wtGraph').value = '';
  } catch (e) {
    wtTip('没取到图形验证码：' + e.message, true);
  }
}

/** 短信倒计时。倒计时里按钮是禁用的 —— 不禁用的话用户会连点，
 *  服务端按 202 限流，报出来是「请求太频繁」，看着像我们坏了。 */
function wtCountdown(sec) {
  clearInterval(WT.timer);
  const btn = $('wtSend');
  let n = sec;
  const paint = () => {
    if (n <= 0) {
      clearInterval(WT.timer);
      WT.timer = 0; WT.cd = 0;
      btn.disabled = false;
      btn.textContent = '发送';
      return;
    }
    WT.cd = n;
    btn.disabled = true;
    btn.textContent = n + 's';
    n -= 1;
  };
  paint();
  WT.timer = setInterval(paint, 1000);
}

function wtShowOff(reason) {
  WT.expired = false;      // 卡要藏起来了，标记必须一起清（见 wtExpire 注释）
  // 🔴 账号卡在两种状态下都要显示 —— 它是「哪半功能缺账号」的唯一说明处。
  //    藏起来的话，用户只看到「没登录」，不知道该登哪个。
  wtPaintAccounts();
  $('waterOff').hidden = !WT.loginKind;   // 只有点了某一行才展开表单
  $('waterOn').hidden = true;
  $('wtExpired').hidden = true;
  // 这一页的主体是直饮水，没登录时给一句「还没登录 + 去登录」，
  // 登录表在「我的 → 账号管理 → 慧生活账号」。
  $('wtNeedLogin').hidden = !!WT.loginKind;
  // 🔴 「没登过」和「这次没读到登录状态」是两件事（reason='unknown'）。
  //    后者说成「还没登录」，人照着去登一遍，回来还是同一句 —— 白折腾。
  const unknown = (reason === 'unknown');
  $('wtNeedTitle').textContent = unknown ? '这次没读到登录状态' : '还没登录慧生活';
  $('wtNeedSub').textContent = unknown
    ? '网络无响应，账号不会丢，点下面重试'
    : '接水、余额、积分任务都要先登录。';
  $('wtGoLogin').textContent = unknown ? '重试' : '去登录';
  $('wtGoLogin').dataset.act = unknown ? 'retry' : '';
  // 进这一页就该看见一张能读的图。没有 key 才去要 —— 有 key 就说明
  // 刚才那张还没用过，换掉反而让用户白读一次。
  if (WT.loginKind && !WT.key) wtNewCaptcha();
}

/** 直饮水「还没连上」的那一行。
 *  🔴 只讲**要做的事**：去哪登、登完能看什么。四张卡里各自那句
 *     「没读到：要用「设备登录」那个账号……」是同一件事的四个副本，
 *     它们占的高度正是这一页在真机上要滑的那 50px。 */
function wtPaintOffNote() {
  const el = $('wtOffNote');
  if (!el) return;
  const off = !WT.accounts.device;
  WT.offNote = off;
  el.hidden = !off || WT.expired;
  el.textContent = off
    ? '饮水还没连，去「账号管理」登设备账号。'
    : '';
}

function wtShowOn() {
  WT.expired = false;
  wtPaintAccounts();
  wtPaintOffNote();
  $('waterOff').hidden = !WT.loginKind;
  $('waterOn').hidden = false;
  $('wtNeedLogin').hidden = true;
  $('wtExpired').hidden = true;
  // 手机号打码：屏幕可能被别人看到，截图也会外传。露头尾够自己认就行
  // （和 maskUid 同一个理由）。
  const dev = WT.accounts.device;
  WT.phone = (dev && dev.phone) || '';
  // 右边这格是「这个号」。没登设备账号时写「未登录」，不写「—」：
  // 一个破折号在这一行看起来像「功能坏了」，而它其实是「还没登」。
  $('wtPhoneShown').textContent = WT.phone ? wtMaskPhone(WT.phone) : '未登录';
  // 生活页那张慧生活组件的底部状态跟着账号变（可能用户就在那一页上）。
  if (typeof renderLifeWidgets === 'function' && CUR_PAGE === 'campus') renderLifeWidgets();
}

/** 慧生活的两个账号各自的状态变了 → 重画「账号管理」那一页。
 *
 *  🔴 2026-11-13：惠生活的两个登录**改回和别的账号同一种行**（用户：
 *     「账号管理改回类似 3/4 的样子，惠生活的两个登录视为两个账号」）。
 *     所以这里不再自己画一张卡，只把活交给 renderAccounts ——
 *     两份「账号长什么样」迟早会走岔，而那时屏幕上会出现两个不一致的状态。
 */
function wtPaintAccounts() {
  if (typeof wtPaintOffNote === 'function') wtPaintOffNote();
  if (typeof renderAccounts === 'function' && CUR_PAGE === 'accounts') renderAccounts();
}

/** 138****5678。太短的不打码（打完全看不出是什么了）。 */
function wtMaskPhone(p) {
  const s = String(p || '').replace(/\s+/g, '');
  if (s.length < 7) return s;
  return s.slice(0, 3) + '****' + s.slice(-4);
}

/** 登录过期。数据留着（能留的都留着），只把「要重登」这件事摆到最上面 ——
 *  整块换成登录表单的话，用户看到的是「数据没了」，其实只是票过期了。
 *
 *  🔴 **这一张卡是唯一的声音**：不把服务端那句「登录状态过期了，要重新登录
 *     一次」再拼进来 —— 拼出来是「…要重新登录一次。重新登录一次就行…」，
 *     同一句话说两遍。而且余额和设备那两处也不再加红字，否则同屏三遍。
 *     固定的文案写在 index.html 的 `.sub` 里，这里只管显示。 */
function wtExpire(kind) {
  WT.expired = true;
  // 🔴 必须点名是哪个账号。两个账号各管一半：只写「登录过期了」，
  //    用户重登了另一个回来还是这一句 —— 2026-11-08 就是这么转圈的。
  WT.expiredKind = (kind === 'device' || kind === 'score') ? kind : '';
  const k = WT.expiredKind;
  const name = k === 'device' ? '设备账号' : (k === 'score' ? '积分账号' : '');
  $('wtExpiredTitle').textContent = name ? (name + '登录过期了') : '登录过期了';
  $('wtExpiredSub').textContent = name
    ? (k === 'device'
        ? '接水、余额需要它，重新登录即可。'
        : '积分、任务需要它，重新登录即可。')
    : '一段时间后会失效，重新登录。';
  $('wtRelogin').textContent = name ? ('重新登录' + name) : '重新登录';
  $('wtExpired').hidden = false;
}

/** 画余额。🔴 `null` 走「没读到」，绝不兜底成 0。 */
function wtPaintBal() {
  const tip = $('wtBalTip');
  // 🔴 2026-11-13：余额这个数**只画一处** —— 顶上那张「饮水」小卡（`#mcWaterV`）。
  //    这里原来还有 `<div id="wtBalV">` 的大字，和顶上那张写的是同一个数；
  //    真机 360×712 上功能页本来只剩 36px 余量，并排两张小卡一加就溢出 48px。
  //    同一个数在一屏上出现两遍，用户还会问「以哪个为准」。
  //    所以大字撤了，这里只留「没读到的原因」——它平时 hidden，占 0px。
  if (tip) {
    if (WT.balErr && !WT.expired && !WT.offNote) {
      tip.hidden = false;
      tip.classList.add('bad');
      tip.textContent = '余额没读到：' + WT.balErr;
    } else {
      tip.hidden = true;
      tip.classList.remove('bad');
      tip.textContent = '';
    }
  }
  // 顶上那张「饮水」小卡跟着这个数走（余额的唯一落点）。
  if (typeof paintMiniWallets === 'function') paintMiniWallets();
}

/** 画设备列表。🔴「一台都没有」和「没读到」必须分开说：
 *  前者要去慧生活798 里绑一台，后者是网络/接口问题 —— 该做的事完全不同。 */
/* --------------------------------------- 手动添加的设备（0.28.1）
 * 场景：教学楼的机器不在「我的设备」里，扫一下二维码就知道它是哪台。
 *
 * 🔴 归一是照原版 `DeviceIdParser.normalize()` **逐条**抄的：
 *      · 先 URL-decode 一次（二维码里常常是编码过的）
 *      · 键值形式：`?did=xxx` / `&deviceId:xxx` / `{"id":"xxx"}`
 *      · hnkzy.com 的路径里取最后一段 8~32 位纯数字
 *      · 路径里有 device/did/bind/q/qr 这类标记时，取标记**之后**那段
 *        （6~64 位字母数字，而且**必须含数字** —— 纯字母的 "bind" 不算编号）
 *      · 都没有就把整串当设备号
 *    ⚠️ `_lab/out/check_device_id.py` 拿一张表钉着这套规则，改一边必须改另一边。
 *
 * 🔴 **不扫相机**：WebView 读相机要额外的二维码解码库 + 相机权限（那会在
 *    第一次接水时弹一个「允许使用相机」，为了一件偶尔才做的事不值得），
 *    而系统相机本来就会读二维码，复制过来是同一个结果。
 */
const WT_DEV_KEY = 'wt.devs.local';
/* 0.37.0：自己起的名字。服务端那几台的名字是慧生活798 里的设备名（常常是
   「3号机」这种），楼里好几台都叫这个。这里存的是**本机别名**，只覆盖显示，
   不发给服务端 —— 我们没有改名的接口，假装改了只会让下次刷新白回来。 */
const WT_NAME_KEY = 'wt.names.local';
/* 0.37.0：「在本机隐藏」。服务端绑的那几台删不掉（删了下次刷新又回来），
   但用户可能就是想让它别占这一行 —— 记在本地，不画出来，随时能恢复。 */
const WT_HIDE_KEY = 'wt.hide.local';
/* 0.52.1：贴纸编号 → 设备编号。
   机器上那张蓝环贴纸里是 `nfc.html?q=<贴纸芯片的序列号>`，不是设备号 ——
   用户 2026-11-11 两头都给了：贴纸上是 1D893A12171080（7 字节，正是 NFC
   标签 UID 的长度），酱菜通里这台机器是 869810053542983。两个换算不出来，
   只有慧生活的服务器认那个对应关系。
   所以：第一次碰见这张贴纸时问一句「是哪台」，记在这儿，以后一碰就出水。 */
const WT_TAG_KEY = 'wt.tags.local';

function wtLocalDevs() {
  const a = store.get(WT_DEV_KEY, []);
  return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : [];
}

/** 本机别名表。键是设备编号，值是最多 20 字的显示名。 */
function wtNames() {
  const o = store.get(WT_NAME_KEY, {});
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  const out = {};
  Object.keys(o).forEach((k) => {
    if (typeof o[k] === 'string' && o[k]) out[k] = o[k];
  });
  return out;
}

function wtSetName(id, name) {
  const o = wtNames();
  if (name) o[id] = String(name).slice(0, 20);
  else delete o[id];
  store.set(WT_NAME_KEY, o);
}

function wtHidden() {
  const a = store.get(WT_HIDE_KEY, []);
  return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : [];
}

function wtHideDev(id) {
  const a = wtHidden();
  if (a.indexOf(id) < 0) a.push(id);
  store.set(WT_HIDE_KEY, a.slice(-50));
}

function wtUnhideAll() {
  store.set(WT_HIDE_KEY, []);
}

/** 贴纸编号 → 设备编号（见 WT_TAG_KEY 上的说明）。认不出来的形状一律当空。 */
function wtTagMap() {
  const o = store.get(WT_TAG_KEY, {});
  return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
}

/** 记住「这张贴纸是哪一台」。只留最近 20 张 —— 这是用过的机器，不是通讯录。 */
function wtTagBind(code, did) {
  const o = wtTagMap();
  o[String(code)] = String(did);
  const ks = Object.keys(o);
  if (ks.length > 20) ks.slice(0, ks.length - 20).forEach((k) => { delete o[k]; });
  store.set(WT_TAG_KEY, o);
}

/** 从本机列表里撤掉一条（不碰服务端名单）。
 *  只给「临时记上、结果没接成」那一趟用，见 wtNfcStart 末尾。 */
function wtDropLocalDev(id) {
  store.set(WT_DEV_KEY, wtLocalDevs().filter((x) => x !== id));
}

function wtSaveLocalDev(id) {
  const a = wtLocalDevs();
  if (a.indexOf(id) < 0) a.push(id);
  // 只留最近 20 个：这是「快捷入口」，不是通讯录。旧的不清会一直涨。
  store.set(WT_DEV_KEY, a.slice(-20));
  // 重新加回来的时候顺手从「已隐藏」里摘掉 —— 不然加了却看不见，
  // 用户只会以为「加失败了」（这两件事都不报错）。
  const h = wtHidden().filter((x) => x !== id);
  store.set(WT_HIDE_KEY, h);
}

function wtDevFromUrl(value) {
  let u = null;
  try { u = new URL(value); } catch (e) { return ''; }
  const scheme = String(u.protocol || '').replace(':', '').toLowerCase();
  if (scheme !== 'http' && scheme !== 'https' && scheme !== 'ilife'
      && scheme !== 'hyt') return '';
  const dec = (v) => { try { return decodeURIComponent(v); } catch (e) { return v; } };
  const segs = String(u.pathname || '').split('/')
    .map(dec).map((x) => x.trim()).filter(Boolean);
  if (!segs.length) return '';
  // 我们自己的贴纸（0.52.0 v7）：jct://water/<编号>。
  // 不走下面那套「找关键词、再找 8~32 位数字」的启发式 —— 这个地址是我们
  // 自己写上去的，格式确定，按确定格式解比猜准。机器上的二维码那种
  // 各家平台格式不一，才需要猜。
  if (scheme === 'hyt') {
    if (String(u.hostname || '').toLowerCase() !== 'water') return '';
    return String(segs[segs.length - 1] || '').slice(0, 64);
  }
  const strong = (v) => /^\d{8,32}$/.test(v);
  const flex = (v) => /^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$/.test(v) && /\d/.test(v);
  const host = String(u.hostname || '').toLowerCase();
  if (host === 'hnkzy.com' || host.endsWith('.hnkzy.com')) {
    for (let i = segs.length - 1; i >= 0; i -= 1) if (strong(segs[i])) return segs[i];
  }
  const MARK = ['device', 'devices', 'did', 'bind', 'binding', 'q', 'qr'];
  let idx = -1;
  for (let i = segs.length - 1; i >= 0; i -= 1) {
    if (MARK.indexOf(segs[i].toLowerCase()) >= 0) { idx = i; break; }
  }
  if (idx >= 0) {
    for (let i = segs.length - 1; i > idx; i -= 1) if (flex(segs[i])) return segs[i];
  }
  const last = segs[segs.length - 1];
  return strong(last) ? last : '';
}

/** 二维码内容 / 手动输入 → 设备编号。认不出就返回空串（**不编一个**）。 */
function wtNormDevice(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  try { s = decodeURIComponent(s); } catch (e) { /* 不是编码过的，原样用 */ }
  const KEY = /(?:[?&#;,\s{]|^)["']?(?:did|deviceId|device_id|id)["']?\s*(?:=|:)\s*["']?([^&#\/,}\s"']+)/i;
  const m = KEY.exec(s);
  let got = m ? m[1] : '';
  if (!got) got = wtDevFromUrl(s);
  if (!got) got = s;
  got = got.trim();
  // 原版是 removeSurrounding("\"") 再 removeSurrounding("'")：**两端都有**才去掉，
  // 只有一端不动；而且两步是**先后**做的（'"abc"' 会先掉双引号再掉单引号）。
  const rm = (v, q) => (v.length >= 2 && v[0] === q && v[v.length - 1] === q)
    ? v.slice(1, -1) : v;
  got = rm(rm(got, '"'), "'");
  // 同样两步、同样区分大小写：原版只认 "did:" 和 "DID:" 这两种写法。
  if (got.slice(0, 4) === 'did:') got = got.slice(4);
  else if (got.slice(0, 4) === 'DID:') got = got.slice(4);
  return got.slice(0, 160);
}

/** 服务端设备 + 本机手动添加的，按 id 去重（服务端优先，名字更准）。
 *  0.37.0：再过两道本机的闸 —— 别名覆盖、已隐藏的不画。 */
function wtDevRows() {
  const server = Array.isArray(WT.devs) ? WT.devs : [];
  const names = wtNames(), hide = wtHidden();
  const out = [], seen = {};
  server.forEach((d) => {
    const id = String((d && d.id) || '').trim();
    if (!id || seen[id]) return;
    seen[id] = 1;
    out.push({ id: id, name: names[id] || (d && d.name) || '', local: false });
  });
  wtLocalDevs().forEach((id) => {
    if (seen[id]) return;
    seen[id] = 1;
    out.push({ id: id, name: names[id] || '', local: true });
  });
  return out.filter((d) => hide.indexOf(d.id) < 0);
}

/** 被隐藏了几台。**只数还在列表里的那些** —— 设备早就不在服务端了
 *  （在慧生活798 里解绑了），隐藏记录还留着的话，这个数会一直虚高。 */
function wtHiddenCount() {
  const hide = wtHidden();
  if (!hide.length) return 0;
  const alive = {};
  (Array.isArray(WT.devs) ? WT.devs : []).forEach((d) => {
    const id = String((d && d.id) || '').trim();
    if (id) alive[id] = 1;
  });
  wtLocalDevs().forEach((id) => { alive[id] = 1; });
  return hide.filter((id) => alive[id]).length;
}

/** 机器上那张蓝环贴纸（慧生活/支付宝铺的）里写的是什么。
 *
 *  用户 2026-11-11 碰了一下饮水机，我们弹「这不是饮水机的卡」，
 *  原文是 `https://i.ilife798.com/nfc.html?q=1D893A12171080`。
 *  —— 那**是**饮水机，只是它写着慧生活的地址：`q` 就是这台机器的编号。
 *
 *  🔴 只认这一个地址形态，别的一概不看：
 *     · host 必须**正好**是 ilife798.com 或它的子域。写成
 *       `indexOf('ilife798.com') >= 0` 的话，`evil.com/?x=ilife798.com`
 *       也能骗到我们 —— 那是一条能塞任意编号的链接。
 *     · 路径必须是 /nfc.html，参数里必须有 q；q 还得过 wtDevIdOk。
 *       认不出就返回空串，让上层说「这不是饮水机的卡」—— **不猜**。
 */
function wtVendorCode(raw) {
  const s = String(raw == null ? '' : raw).trim();
  const m = /^https?:\/\/(?:[A-Za-z0-9-]+\.)*ilife798\.com\/nfc\.html\?(.*)$/i.exec(s);
  if (!m) return '';
  const segs = m[1].split('&');
  for (let i = 0; i < segs.length; i += 1) {
    const eq = segs[i].indexOf('=');
    const k = eq < 0 ? segs[i] : segs[i].slice(0, eq);
    if (decodeURIComponent(k) !== 'q') continue;
    const v = eq < 0 ? '' : segs[i].slice(eq + 1);
    let got = v;
    try { got = decodeURIComponent(v); } catch (e) { got = v; }
    got = got.trim();
    return wtDevIdOk(got) ? got : '';
  }
  return '';
}

/** 存之前再看一眼：这一串**像不像**设备编号。
 *
 *  🔴 只挡「明显不是」的三种：整条链接（含 `/`）、一句话（含空白）、
 *     长得离谱（>64）。不设「至少几位数字」这种门槛 —— 门槛是编出来的，
 *     真设备号多长我们并不知道；而接水时服务端认不认，本来就是最终判据。
 *     之所以要挡，是因为扫到「官网二维码」时归一的结果就是整条 URL，
 *     存进去之后接水才报错，用户会以为是我们的问题。 */
function wtDevIdOk(id) {
  const s = String(id || '');
  if (!s || s.length > 64) return false;
  if (/[\/\s]/.test(s)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(s);
}

/** 「扫码」那枚图标：有相机就扫码，没有就直接给输入框。
 *  没有 `getUserMedia`（桌面浏览器、http 的网页版）时弹一个永远黑的浮层
 *  是最糟的选择 —— 用户只会以为坏了。 */
function wtAddDevStart() {
  if (wtScanReady()) { wtScanOpen(); return; }
  wtAddDev();
}

/** 「手动输入」那枚图标（0.37.0）：**不进相机**，直接要编号。
 *  和扫码分开是有必要的 —— 扫码那条路在没相机时会退化成输入框，但反过来
 *  不行：用户明确点了「手动输入」，再给他弹一次相机权限是答非所问。
 *  机器身上印的编号、同学发来的一串数字、二维码里的整段内容，都走这里。 */
async function wtAddDev() {
  const raw = await openInput('添加设备',
    '输入设备编号或粘贴二维码内容',
    '设备编号', '添加');
  if (raw == null) return;                    // 点了取消
  const id = wtNormDevice(raw);
  if (!id) { toast('没读到内容，再贴一次'); return; }
  if (!wtDevIdOk(id)) { toast('这不是设备编号'); return; }
  wtSaveLocalDev(id);
  wtPaintDevs();
  toast('已添加');
}

/* ---- 扫码（0.31.0） --------------------------------------------------
   为什么自己解：系统相机确实能读二维码，但要用户「拍照→回相册→复制文字
   →切回来粘贴」，四步。这里点一下、对着码停半秒就好了。
   解码用 jsQR（见 jsqr.js），相机用 getUserMedia —— WebView 从 5.0 起就支持，
   前提是原生那边把相机权限批给网页（MainActivity.onPermissionRequest）。

   🔴 三条容易踩的：
     ① 关浮层必须 stop 轨道，否则相机一直开着、指示灯常亮，下次再开还会
        报「被占用」（NotReadableError）。
     ② 打开相机是异步的，等的过程中用户可能已经把浮层关了 ⇒ 拿到流之后
        要再确认一次浮层还在，不在就立刻掐掉。
     ③ 视频还没出画面时 videoWidth 是 0，往 canvas 上画会得到空图 ⇒ 每帧
        先看 videoWidth，画布尺寸也按它算。 */

const WT_SCAN = { stream: null, timer: 0, waitT: 0, last: '', cv: null,
  // 非空时表示「这一轮扫码的原文交给它」，而不是当饮水机编号处理（U73）。
  onText: null };

/** 能不能扫。少任何一样都给粘贴那条路，不硬来。
 *  ⚠️ 这里**不再检查 `window.jsQR`** —— 它现在按需加载，点开扫码之前
 *     本来就不在。真正用之前会 `await wtLoadJsQR()`（见 wtScanOpen）。 */
function wtScanReady() {
  return !!(navigator.mediaDevices
    && typeof navigator.mediaDevices.getUserMedia === 'function'
    && typeof document.createElement('canvas').getContext === 'function');
}

/** 把 jsQR 那个 250KB 的解析器装上。**只在点扫码时调**。
 *
 *  为什么从 <script> 里挪走（0.42.0）：它原来在首屏同步加载，于是每次冷启动
 *  都要先解析完这 250KB 才能继续 —— 而它只在「扫码加饮水机」用过一次。
 *  挪走之后启动少一段主线程时间；代价是第一次点扫码要多等它装一下，
 *  用「正在打开相机…」那句遮住就够了（相机本身也要几百毫秒才出画面）。
 *
 *  🔴 同一个 Promise 复用：连点两下不能注入两个 <script>。
 *     失败要**清掉缓存的 Promise**，否则一次失败之后永远不再重试。 */
let jsqrPromise = null;
function wtLoadJsQR() {
  if (window.jsQR) return Promise.resolve(true);
  if (jsqrPromise) return jsqrPromise;
  jsqrPromise = new Promise((done) => {
    const s = document.createElement('script');
    s.src = 'jsqr.js';
    s.async = true;
    s.onload = () => { done(!!window.jsQR); };
    s.onerror = () => { jsqrPromise = null; done(false); };
    document.head.appendChild(s);
  });
  return jsqrPromise;
}

function wtScanSay(msg) { $('wtScanTip').textContent = msg; }
/** 取景器正中间那句话。同一条信息放这儿比放底部 hint 更靠眼睛，
 *  但只放**状态**；怎么解决写在底部 hint 里。 */
function wtScanWait(msg) { $('wtScanWaitT').textContent = msg; }

/** 相机起不来时统一收尾：撤掉取景框，图标转红，把话说清楚。 */
function wtScanFail(head, why) {
  $('wtScan').classList.add('bad');
  $('wtScanWait').hidden = false;
  wtScanWait(head);
  wtScanSay(why);
}

async function wtScanOpen() {
  if (!$('wtScan').hidden) return;
  WT_SCAN.last = '';
  $('wtScan').hidden = false;
  $('wtScan').classList.remove('bad');
  $('wtScanWait').hidden = false;
  wtScanWait('正在打开相机…');
  wtScanSay('把二维码放进框里');

  // 解码器现在按需装（见 wtLoadJsQR 的注释）。**先装再开相机**：
  // 反过来就是相机已经亮了、却发现解不了码，用户会以为是相机坏了。
  // 装不上也不报「出错」—— 说清楚还有另一条路就行。
  if (!(await wtLoadJsQR())) {
    if (!$('wtScan').hidden) {
      wtScanFail('这台设备现在扫不了码', '用下面「粘贴二维码内容」添加，效果一样。');
    }
    return;
  }
  // 装脚本这段时间用户可能已经把浮层关了。相机不许开（开了也没人看，
  // 还亮着指示灯）。
  if ($('wtScan').hidden) return;

  // 🔴 5 秒没动静就把话说清楚。
  //    有些机器上 getUserMedia 会**一直不 resolve**（系统权限框被吞掉、
  //    WebView 没把请求交出去），表现就是永远停在「正在打开相机…」。
  //    这里**不 reject、也不放弃**：用户之后点了「允许」，画面照样会来；
  //    只是别让他在那 5 秒之后还以为「再等等就好」。
  const slow = setTimeout(() => {
    if (WT_SCAN.stream) return;
    wtScanFail('相机还没起来', '可能没给相机权限。用不了就点下面粘贴。');
  }, 5000);

  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },   // 手机上有后置就用后置
      audio: false,
    });
  } catch (e) {
    clearTimeout(slow);
    // 「没给权限」和「没有相机」要说不同的话：一种能去设置里打开，
    // 另一种只能换个办法。
    const n = (e && e.name) || '';
    if (n === 'NotAllowedError' || n === 'SecurityError') {
      wtScanFail('没给相机权限',
        '去「设置 → 应用 → 酱菜通」开相机，或粘贴');
    } else if (n === 'NotFoundError') {
      wtScanFail('这台设备没有相机', '用「粘贴二维码内容」添加，效果一样。');
    } else {
      wtScanFail('相机打不开',
        '可能被其他 App 占用，关闭后重试或粘贴');
    }
    return;                                     // 浮层留着，「粘贴」在下面
  }
  clearTimeout(slow);

  // ① 等相机的这段时间里浮层可能已经被关了
  if ($('wtScan').hidden) {
    stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
    return;
  }

  WT_SCAN.stream = stream;
  const v = $('wtScanV');
  v.srcObject = stream;
  try { await v.play(); } catch (e) { /* 静音自动播放；个别 WebView 仍会拒，下面按帧等画面 */ }

  // ② 拿到流 ≠ 有画面（有些机器要一两秒才出第一帧）。
  //    以 videoWidth 为准再撤占位层，不然会先闪一下黑，再出现那个大三角。
  const show = () => {
    if (WT_SCAN.stream !== stream) return;
    if (!v.videoWidth) return;
    $('wtScanWait').hidden = true;
    $('wtScan').classList.remove('bad');
    wtScanSay('把二维码放进框里');
    if (WT_SCAN.waitT) { clearInterval(WT_SCAN.waitT); WT_SCAN.waitT = 0; }
  };
  show();
  WT_SCAN.waitT = setInterval(show, 120);

  WT_SCAN.timer = setInterval(wtScanTick, 160);
}

/** 关相机。**幂等**：没开的时候调用什么也不做。 */
function wtScanStop() {
  WT_SCAN.onText = null;      // 用户中途关掉浮层时，别让回调留给下一次扫码
  if (WT_SCAN.timer) { clearInterval(WT_SCAN.timer); WT_SCAN.timer = 0; }
  if (WT_SCAN.waitT) { clearInterval(WT_SCAN.waitT); WT_SCAN.waitT = 0; }
  const s = WT_SCAN.stream;
  WT_SCAN.stream = null;
  if (s) {
    try { s.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); } catch (e) {}
  }
  const v = $('wtScanV');
  try { v.pause(); } catch (e) {}
  try { v.srcObject = null; } catch (e) {}
  $('wtScan').hidden = true;
  // 下一次打开要回到干净状态：失败态的「bad」不能带过去，
  // 否则第二次点「添加设备」会先闪一屏红字。
  $('wtScan').classList.remove('bad');
  $('wtScanWait').hidden = false;
  wtScanWait('正在打开相机…');
  WT_SCAN.last = '';
  wtScanSay('把二维码放进框里');
}

/** 每帧：缩到 640 宽再解。手机原图 1280 宽，jsQR 要扫全部像素，
 *  不缩的话低端机上会掉到每秒几帧、还费电；二维码不需要那么细。 */
function wtScanTick() {
  const v = $('wtScanV');
  if (!v || !v.videoWidth) return;              // ③ 还没出画面
  const w = v.videoWidth, h = v.videoHeight;
  const sc = Math.min(1, 640 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
  if (!WT_SCAN.cv) WT_SCAN.cv = document.createElement('canvas');
  const cv = WT_SCAN.cv;
  if (cv.width !== cw) cv.width = cw;
  if (cv.height !== ch) cv.height = ch;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(v, 0, 0, cw, ch);
  let img = null;
  try { img = g.getImageData(0, 0, cw, ch); } catch (e) { return; }
  // 解码器还没装好（或者装失败）就先不认这一帧 —— 相机照常显示，
  // 用户看得见自己在拍什么，不会以为是死界面。
  if (!window.jsQR) return;
  let r = null;
  try {
    r = window.jsQR(img.data, cw, ch, { inversionAttempts: 'dontInvert' });
  } catch (e) { return; }
  if (r && r.data) wtScanTaken(r.data);
}

/** 解出一条码。认不出是设备就**留在相机里**继续扫，只改提示那句。 */
function wtScanTaken(raw) {
  const text = String(raw || '').trim();
  if (!text || text === WT_SCAN.last) return;   // 同一帧会连着解出好几次
  WT_SCAN.last = text;
  // 🔴 2026-11-24 U73：扫码器现在有两个用户 —— 加饮水机，和「记录住理生活的
  //    热水表二维码」。带 onText 的调用方要的是**原文**，不该被下面的
  //    「这不是饮水机的码」拦下来。用完就清，免得下一次加饮水机又被它接管。
  if (typeof WT_SCAN.onText === 'function') {
    const cb = WT_SCAN.onText;
    WT_SCAN.onText = null;
    wtScanStop();
    cb(text);
    return;
  }
  const id = wtNormDevice(text);
  if (!wtDevIdOk(id)) { wtScanSay('这不是饮水机的码'); return; }
  wtScanStop();
  wtSaveLocalDev(id);
  wtPaintDevs();
  toast('已添加');
}

/** 移到后台（切 App、锁屏）就关相机：前台服务都没开，凭什么开着摄像头。 */
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !$('wtScan').hidden) wtScanStop();
});

/* ---- 设备行的「⋯」（0.37.0）----------------------------------------
 * 以前：手动加的那几台有一颗 ✕，服务端绑的那几台**什么都没有** ——
 * 同一行左边一个样右边一个样，看着像「这几台不是我的」。
 * 现在每台都有同一个「⋯」，点开三件事：重命名 / 复制编号 / 移除。
 *
 * 🔴 三件事都**只动本机**，一件都不往服务端发：
 *      · 改名 —— 没有改名接口，发了也没用；
 *      · 复制 —— 只是把编号放进剪贴板，方便发给同学；
 *      · 移除 —— 手动加的删记录，服务端绑的记「本机隐藏」。
 *    服务端那几台真删不掉（下次刷新会回来），所以文案必须说「隐藏」，
 *    说「删除」就是在骗人。
 */

/** 复制到剪贴板。返回是否成功。
 *
 *  🔴 用 `execCommand` 而不是 `navigator.clipboard`：后者要求**安全上下文**，
 *     而 APK 里的页面源是 `https://app.local` —— 不是每个 ROM 都认它是安全的。
 *     认不出时 clipboard 直接 undefined，调用就抛，而且**没有任何提示**。
 */
function wtCopy(text) {
  const s = String(text || '');
  if (!s) return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;'
      + 'opacity:0;pointer-events:none;';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, s.length);
    const ok = document.execCommand ? document.execCommand('copy') : false;
    document.body.removeChild(ta);
    if (ok) return true;
  } catch (e) { /* 落到下面 */ }
  return false;
}

/** 改名。清空再保存 = 恢复原名（服务端给的那个 / 「手动添加的饮水机」）。 */
async function wtRenameDev(row) {
  const v = await openInput('重命名',
    '仅改本机名称',
    '给这台起个名字', '保存', row.name || '');
  if (v == null) return;
  const name = String(v).trim().slice(0, 20);
  wtSetName(row.id, name);
  wtPaintDevs();
  toast(name ? '已重命名' : '已恢复原名');
}

/** 复制编号。复制不了就把编号摊开让用户自己长按 —— 不能只说一句「失败」。 */
async function wtCopyDev(row) {
  if (wtCopy(row.id)) { toast('已复制编号'); return; }
  await openInput('复制编号', '长按选中后复制', '', '好', row.id);
}

/** 移除。手动加的删记录，服务端绑的只在本机隐藏。
 *
 *  0.44.0：确认从「底部弹层」改成**气泡**（popconfirm），就地长在「⋯」旁边。
 *  两句话还是原来那两句 —— 服务端那几台真删不掉（下次刷新会回来），
 *  所以文案必须说「隐藏」，说「删除」就是骗人。
 */
function wtRemoveDev(row, anchor) {
  const local = !!row.local;
  const title = local ? '移除这台设备？' : '在这台手机上隐藏？';
  const sub = local
    ? '移除后要接水得重新贴一次二维码'
    : '它仍在慧生活798 名下，随时可恢复。';
  const yes = local ? '移除' : '隐藏';
  wtPopShow(anchor,
    '<div class="wtpop-t">' + esc(title) + '</div>' +
    '<div class="wtpop-s">' + esc(sub) + '</div>' +
    '<div class="wtpop-btns">' +
      '<button class="wtpop-btn" data-no>取消</button>' +
      '<button class="wtpop-btn danger" data-yes>' + esc(yes) + '</button>' +
    '</div>',
    (el, close) => {
      el.querySelector('[data-no]').addEventListener('click', close);
      el.querySelector('[data-yes]').addEventListener('click', () => {
        close();
        if (local) wtDropLocalDev(row.id);
        else wtHideDev(row.id);
        wtPaintDevs();
      });
    });
}

/* ---------------- 气泡菜单 / 气泡确认（0.44.0） ----------------
 *
 * 用户 2026-11-03：「饮水机右侧那三个点，点击后不要在底部出现弹窗，
 * 改成 popconfirm 这种气泡确认框」。
 *
 * 🔴 为什么底部弹层在这里是错的：点的是列表第三行的「⋯」，弹层却从**屏幕
 *    另一头**升起来，还盖住整页 ——「我在这一行点的东西，怎么跑到下面去了」
 *    是人的第一反应。气泡贴在按钮旁边，源头和结果在同一个地方。
 *
 * 🔴 只做「就地变成问句」，不做整页确认：点「在本机隐藏」时，菜单原地换成
 *    一行问句 + 取消/隐藏。**不换一屏、不改变位置** —— 换屏的话，用户刚要
 *    点的位置变成了别的东西，误触就是一次不可撤销的操作。
 */
// ⚠️ 用 `var` 而不是 `let`：switchTab 在文件更靠前的位置就要能安全地调
//    wtPopClose（换页时关气泡）。`let` 在那一行执行之前是 TDZ，调用即抛。
var wtPop = null;      // { el, down, key, scroll }

/** 关掉当前气泡。重复调用是空操作。 */
function wtPopClose() {
  if (!wtPop) return;
  const p = wtPop;
  wtPop = null;
  document.removeEventListener('pointerdown', p.down, true);
  document.removeEventListener('keydown', p.key, true);
  window.removeEventListener('scroll', p.scroll, true);
  window.removeEventListener('resize', p.scroll);
  if (p.el && p.el.parentNode) p.el.parentNode.removeChild(p.el);
}

/** 在 anchor 旁边开一个气泡。html 是内容，bind(el) 负责绑事件。
 *
 *  ⚠️ 位置一律**夹在屏幕内**：贴着右边缘那一颗「⋯」如果右对齐再往外长，
 *     在窄屏上会有一半跑到屏幕外 —— 而它是 fixed 定位，跑出去就点不到了。
 */
function wtPopShow(anchor, html, bind) {
  wtPopClose();
  if (!anchor || !anchor.getBoundingClientRect) return;
  const el = document.createElement('div');
  el.className = 'wtpop';
  el.innerHTML = html;
  document.body.appendChild(el);

  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  // 右边缘对齐按钮，再夹进屏幕
  let left = r.right - w;
  if (left < 8) left = 8;
  if (left + w > window.innerWidth - 8) left = window.innerWidth - w - 8;
  // 优先朝下；下面放不下就翻到上面去
  let top = r.bottom + 6, up = false;
  if (top + h > window.innerHeight - 8) {
    const above = r.top - h - 6;
    if (above >= 8) { top = above; up = true; }
    else { top = Math.max(8, window.innerHeight - h - 8); }
  }
  el.style.left = Math.round(left) + 'px';
  el.style.top = Math.round(top) + 'px';
  el.classList.toggle('up', up);

  // 点外面 / 按 Esc / 滚动 —— 三条路都能关。滚动必须关：
  // 气泡是 fixed 的，页面一滚它就悬在别的行上面，指着一台不相干的设备。
  //
  // 🔴 点「开它的那颗按钮」**不在这里关**（2026-11-13）。以前这里无条件关：
  //    pointerdown 先把气泡关了，紧接着那颗按钮的 click 又把它打开 ——
  //    用户看到的是「再点一次三个点，菜单闪一下又出来」，永远关不掉。
  //    现在这一下留给按钮自己判断（见 wtPaintDevs 里 data-more 的 click）。
  const down = (e) => {
    if (el.contains(e.target)) return;
    if (anchor.contains && anchor.contains(e.target)) return;
    wtPopClose();
  };
  const key = (e) => { if (e.key === 'Escape') wtPopClose(); };
  const scroll = () => { wtPopClose(); };
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('keydown', key, true);
  window.addEventListener('scroll', scroll, true);
  window.addEventListener('resize', scroll);

  // anchor 一起记下来：按钮要靠它认出「这个气泡是我开的」。
  wtPop = { el, down, key, scroll, anchor };
  if (typeof bind === 'function') bind(el, wtPopClose);
  return el;
}

/** 点「⋯」弹出的气泡菜单。
 *
 *  三件事都**只动本机**，一件都不往服务端发（见上面那段老注释）。
 *  选「在本机隐藏 / 移除」时，气泡**就地**变成确认问句（popconfirm）。
 */
function wtDevMenu(row, anchor) {
  const pick = (id) => {
    wtPopClose();
    if (id === 'rename') wtRenameDev(row);
    else if (id === 'copy') wtCopyDev(row);
    else if (id === 'write') wtNfcWrite(row);
    else if (id === 'remove') wtRemoveDev(row, anchor);
  };
  const items = [
    { id: 'rename', name: '重命名' },
    { id: 'copy', name: '复制编号' },
    // 碰一碰（0.52.0 v7）：把贴纸写成这台机器。只在 APK 里有 —
    // 网页版没有 NFC，摆一颗点了只会说「用不了」的菜单项是骗人。
    // 位置在「移除」**上面**：下面那颗是不可撤销的那类操作。
  ].concat(nfcApi() ? [{ id: 'write', name: '写一张卡' }] : []).concat([
    { id: 'remove', name: row.local ? '移除' : '在本机隐藏', danger: true },
  ]);
  wtPopShow(anchor,
    items.map((it) =>
      '<button class="wtpop-i' + (it.danger ? ' danger' : '') +
      '" data-act="' + escAttr(it.id) + '">' + esc(it.name) + '</button>').join(''),
    (el) => {
      el.querySelectorAll('[data-act]').forEach((b) => {
        b.addEventListener('click', () => pick(b.dataset.act));
      });
    });
}

function wtPaintDevs() {
  const box = $('wtDevs'), tip = $('wtDevTip'), n = $('wtDevN');
  const devs = wtDevRows();
  const hid = wtHiddenCount();
  // 卡头的台数。**读到 0 台时不写「0 台」** —— 那种情况下面的提示文字
  // 已经在说「还没绑」，卡头再喊一句 0 台是同一个坏消息说两遍。
  if (n) n.textContent = devs.length > 1 ? (devs.length + ' 台') : '';
  if (typeof renderLifeWidgets === 'function' && CUR_PAGE === 'campus') renderLifeWidgets();
  if (devs.length) {
    // 正在接水的那一台：按钮原地变成「停止」（红色），名字下面多一行小字。
    // 2026-11-10 之前这条是页面顶部单独一条 `#wtLive`（用户：「不要在顶部
    // 单独显示退出，直接把接水按钮换成退出就行了」）。
    const liveDid = (WT.live && WT.live.did) || '';
    box.innerHTML = devs.map((d) => {
      const on = !!liveDid && liveDid === d.id;
      return '<div class="wtdev">' +
        // 0.49.0：设备编号不再显示。用户 2026-11-07：「我的饮水机在饮水机名字
        // 底下的编号不要显示出来，看着很乱」。
        // 🔴 只是不画出来，`data-did` 照样带着真正的编号 —— 接水和菜单都靠它。
        '<span class="wtdev-main' + (on ? ' has-sub' : '') + '">' +
          '<span class="wtdev-name">' + esc(d.name || '手动添加的饮水机') + '</span>' +
          (on ? '<span class="wtdev-sub">' + esc(wtLiveText()) + '</span>' : '') +
        '</span>' +
        '<button class="wtdev-go' + (on ? ' stop' : '') + '" data-did="' + escAttr(d.id) + '"' +
        ' data-name="' + escAttr(d.name || '') + '"' +
        (on ? ' aria-label="停止接水"' : '') + '>' +
        (on ? (wtStopping ? '正在停…' : '停止') : '接水') + '</button>' +
        // 「⋯」放在**最右**：菜单本来就在行尾，而「接水」要是被挤到边上，
        // 主操作就只剩 2px 的余量贴着卡片边缘。
        '<button class="wtdev-more" data-more="' + escAttr(d.id) + '"' +
        ' aria-label="更多操作">' +
          '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.7"/>' +
          '<circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>' +
        '</button>' +
      '</div>';
    }).join('');
    // innerHTML 会把旧节点连同监听一起扔掉 ⇒ 每次重画都重新绑一遍。
    // 不重绑的话第二次进来点了没反应，而且**不报错**。
    // 同一颗按钮两种身份：`.stop` 的是「停这次水」，其余是「接水」。
    box.querySelectorAll('button[data-did]').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.classList.contains('stop')) wtStop();
        else wtStart(b.dataset.did, b.dataset.name);
      });
    });
    box.querySelectorAll('button[data-more]').forEach((b) => {
      b.addEventListener('click', () => {
        // 这颗按钮开着的那个气泡还在 ⇒ 这一下就是「收起来」。
        // 一颗按钮管一件事的两头：点开、再点关。别在这里做成「关掉再开」——
        // 那和「点了没反应」在屏幕上长得一模一样（用户 2026-11-13 报的就是这个）。
        if (wtPop && wtPop.anchor === b) { wtPopClose(); return; }
        const row = wtDevRows().filter((x) => x.id === b.dataset.more)[0];
        // 0.44.0：把**这颗按钮**传下去当锚点 —— 气泡要长在它旁边。
        if (row) wtDevMenu(row, b);
      });
    });
  } else {
    box.innerHTML = '';
  }

  // 「已隐藏 N 台」那一行：**只在本机真藏了东西时出现**。
  const showRow = $('wtDevShow'), showN = $('wtDevHideN');
  if (showRow) {
    showRow.hidden = !hid;
    if (hid && showN) showN.textContent = hid + ' 台 · 恢复';
  }

  if (WT.devErr && !WT.expired) {
    tip.hidden = false;
    tip.classList.add('bad');
    tip.textContent = '设备列表没读到：' + WT.devErr;
  } else if (!devs.length && !WT.expired && !hid) {
    // ⚠️ 全部被隐藏时**不说「还没有绑定」** —— 那是「没有」和「被我藏了」
    //    两件不同的事，说错了用户会去慧生活798 重新绑一台。
    tip.hidden = false;
    tip.classList.remove('bad');
    // 一句话说完。原来那句「要在慧生活798 里先绑一台，绑完这里就能看到」
    // 换行成两行，多占 20px —— 而「去哪儿绑」下面那颗「添加设备」已经说了。
    tip.textContent = '这个账号名下还没有绑定饮水机，去慧生活798 绑一台。';
  } else {
    tip.hidden = true;
    tip.classList.remove('bad');
    tip.textContent = '';
  }

  // 🔴 0.40.0：一台设备都没有的时候，「接水会真的出水扣钱；充值、绑一卡通
  //    去慧生活798 里做。」这句没有对象 —— 没有设备就接不了水，而上面那行
  //    提示已经在说「还没有绑定，去慧生活798 绑一台」。这 22px 换成一句
  //    读不通的话，正是这一页在「刚装好、什么都还没登」时多出来的高度。
  //    有设备时它永远在（风险告知不能省）。
  const risk = $('wtRisk');
  if (risk) risk.hidden = !devs.length;
}

/** 「积分 / 任务 / 钱包 / 账单」上一次读的时刻，以及新鲜期。
 *
 *  为什么要有：这一页有四块要联网，而用户会在 tab 之间来回切。
 *  每次切回来都重读，一天能打出几十次什么都不会变的请求 ——
 *  更要命的是会把「跑任务中途」的半截数读回来（见 wtPaintScore 那段）。
 *  30 秒是量着定的：切去看一眼公告再回来，还在期内；真的想刷新就点右上角。 */
const WT_FRESH_MS = 30000;
let wtExtrasAt = 0;
let wtExtrasBusy = false;

/** 拉一次余额 + 设备。
 *  🔴 这两件事**分开报错**：一个挂了不该把另一个也变成「读不到」，
 *    也不许安静吞掉（「没读到」和「没有」是两件事）。后端已经是这个形状，
 *    这里只负责照着画。 */
async function wtLoad() {
  // 2026-11-24：右上角刷新键随标题栏删了（用户要求），这里不再有忙态可挂。
  try {
    const r = await api('/api/water/home');
    if (!r || !r.ok) {
      // auth 是唯一需要换页面状态的：其余错误就地把话说清楚
      if (r && r.kind === 'auth') { wtExpire('device'); }
      WT.bal = null;
      WT.balErr = (r && r.error) || '读不到';
      WT.devErr = (r && r.error) || '读不到';
      wtPaintBal();
      wtPaintDevs();
      return;
    }
    WT.expired = false;      // 读到了 ⇒ 票是好的，把过期标记清掉
    WT.bal = (typeof r.balance === 'number' && isFinite(r.balance)) ? r.balance : null;
    WT.balErr = r.balanceError || '';
    WT.devs = Array.isArray(r.devices) ? r.devices : [];
    WT.devErr = r.devicesError || '';
    WT.loadedAt = Date.now();
    wtPaintBal();
    wtPaintDevs();
  } catch (e) {
    WT.bal = null;
    WT.balErr = e.message;
    WT.devErr = e.message;
    wtPaintBal();
    wtPaintDevs();
  }
}

/* ---- 0.24.0：积分 / 积分任务 / 消费记录 ----------------------------
   三块各自独立拉、各自独立报错。合成一次请求的话，任务接口挂了余额也会
   跟着变「没读到」，用户会以为账号出问题 —— 而该做的事完全不同。

   🔴 全部守同一条：`null` ≠ `0`。
      积分没读到写「没读到」，金额没读到写「金额没读到」，
      绝不写 0 分 / ¥0.00 —— 前者像「今天没挣到」，后者像「这单免费」。 */

/** 画积分。两个数各自判断：一个读到、一个没读到，也要分开说。 */
function wtPaintScore() {
  const paint = (id, n) => {
    const el = $(id);
    if (typeof n === 'number' && isFinite(n)) {
      el.className = 'wtpair-v';
      el.textContent = String(n);
    } else {
      el.className = 'wtpair-v unknown';
      // 同 wtPaintBal：「积分账号没登」和「读失败」是两件事。
      // 积分归 score 那个账号管，所以看的是 accounts.score，不是 offNote。
      el.textContent = WT.accounts.score ? '没读到' : '登录后显示';
    }
  };
  const sc = WT.score;
  const vEl = $('wtScoreValid');

  // 跑任务的时候把「可用」写成 `35+25`：35 是开跑前读到的，+25 是这一轮
  // 已经挣到的（2026-11-08 用户要求）。用主色（和进度条同一个颜色），
  // 一眼能看出后半截是**这次新挣的**，不是余额里本来就有的。
  //
  // 🔴 2026-11-12：前半截必须用**冻结的** `WT.runBase`，不能再用 `sc.valid`。
  //    原因：`sc.valid` 会被任何一次重读换掉，而重读拿到的是平台结算到一半
  //    的数。5 分起步、这一轮挣了 25 ⇒ 中间重读回 30 ⇒ 屏幕上是 `30+25`，
  //    用户读成 55 分。基准和增量必须**同一时刻、同一来源**。
  //    代价：跑的过程中「可用」不再跟着服务端跳 —— 这正是我们要的，
  //    真数以跑完那一刻重读回来的为准。
  // 🔴 只在有基准、且这一轮真的挣到了分时才加 —— 基准都没读到时
  //    写「没读到+25」是胡说。
  const gain = Number(WT.runGain) || 0;
  const base = (typeof WT.runBase === 'number' && isFinite(WT.runBase))
    ? WT.runBase : null;
  const layered = gain > 0 && base !== null;
  paint('wtScoreValid', layered ? base : (sc ? sc.valid : null));
  paint('wtScoreTotal', sc ? sc.total : null);
  if (vEl && layered) {
    const g = document.createElement('span');
    g.className = 'wtgain';
    g.textContent = '+' + gain;
    vEl.appendChild(g);
  }

  const tip = $('wtScoreTip');
  if (WT.scoreErr && !WT.expired && !WT.offNote) {
    tip.hidden = false;
    tip.classList.add('bad');
    tip.textContent = '积分没读到：' + WT.scoreErr;
  } else {
    tip.hidden = true;
    tip.classList.remove('bad');
    tip.textContent = '';
  }
  wtExPaint();
}

/* ---------------------------------------------------- 积分兑换余额（0.27.1）
 * 照出水小部件的 WalletActivity 做的同一件事：
 *   1000 积分 = ¥1，档位只有 100 / 1000，份数从 1 起，**一次提交**。
 *
 * 🔴 请求体只传**总积分**、不传份数（原版 `ScoreExchangeParserTest` 明确断言
 *    body 里没有 `count`）。份数是界面自己乘出来的。
 * 🔴 拿到账单号 ≠ 兑换完成：要再查一次 `bill.status === 3` 才算。
 * 🔴 任何一步失败都**不自动重试** —— 重试等于再扣一次积分。网络类失败连
 *    「到底扣没扣」都不知道，所以文案是「先别重复兑换」，不是「再试一次」。
 */
const WT_EX_UNITS = [100, 1000];

/** 档位 × 份数 = 这次要花的积分；不合法返回 null（**不兜底成 0**）。
 *
 *  和原版 `ScoreExchangeParser.totalScore` 逐条对应：档位只能是 100/1000，
 *  份数 ≥1，且不能超过「可用积分买得起的份数」。
 *  ⚠️ 这条规则**只写这一份** —— 网页版和 APK 跑的是同一份 app.js，
 *     没有第二份需要对齐（再写一份就是「各自合规、其实早已分叉」）。
 */
function wtExTotalOf(unit, qty, avail) {
  const u = Number(unit), q = Number(qty), a = Number(avail);
  if (avail == null || !isFinite(u) || !isFinite(q) || !isFinite(a)) return null;
  if (WT_EX_UNITS.indexOf(u) < 0) return null;
  if (q < 1 || a < 0) return null;
  if (q > Math.floor(a / u)) return null;
  return u * q;
}

/** 「全部兑换」能换几份：可用积分 ÷ 档位，向下取整。
 *  ⚠️ 读不到可用积分时返回 0（= 现在没得换），**不猜一个数** —— 猜大了
 *     提交上去只会被服务端拒，用户以为是按钮坏了。 */
function wtExMaxQty(unit, avail) {
  const u = Number(unit), a = Number(avail);
  if (!isFinite(u) || u <= 0 || !isFinite(a) || a < 0) return 0;
  return Math.floor(a / u);
}

/** 现在选中的钱包。没选过就用第一个（只有一个钱包时这是唯一的那个）。 */
function wtExCurWallet() {
  const ws = Array.isArray(WT.ex.wallets) ? WT.ex.wallets : [];
  if (!ws.length) return null;
  const hit = ws.filter((w) => w.endpointId === WT.ex.eid)[0];
  return hit || ws[0];
}

/** 画兑换那块。入口的显示条件由它自己成不成立决定（红线 50）：
 *  有可用积分、读到了钱包、没在读钱包的错误 —— 三条都满足才给入口。
 *  否则点进去只能说「没有钱包」，那是挖坑。 */
function wtExPaint() {
  const open = $('wtExOpen'), box = $('wtExBox');
  if (!open || !box) return;
  const ws = Array.isArray(WT.ex.wallets) ? WT.ex.wallets : [];
  const avail = (WT.score && typeof WT.score.valid === 'number') ? WT.score.valid : null;
  const can = ws.length > 0 && !WT.ex.err && avail != null && !WT.expired;
  open.hidden = !can;
  if (!can) { box.hidden = true; WT.ex.open = false; return; }
  box.hidden = !WT.ex.open;
  if (!WT.ex.open) return;

  const w = wtExCurWallet();
  // 多个钱包时这一行能点开选择器；只有一个时它就是标签 —— 箭头藏掉、按钮
  // 禁用。**不能**留一颗点了没反应的按钮（那比没有按钮更让人恼火）。
  const more = ws.length > 1;
  $('wtExWallet').textContent = (w && w.name) || '—';
  $('wtExChev').hidden = !more;
  $('wtExTo').disabled = !more;

  $('wtExUnits').querySelectorAll('.wtchip').forEach((b) => {
    b.classList.toggle('on', Number(b.dataset.unit) === WT.ex.unit);
  });
  $('wtExQty').textContent = String(WT.ex.qty);

  const total = wtExTotalOf(WT.ex.unit, WT.ex.qty, avail);
  const sum = $('wtExSum');
  if (total == null) {
    sum.textContent = '积分不够换这么多份。';
    sum.classList.add('bad');
  } else {
    sum.classList.remove('bad');
    // 1000 分 = ¥1，所以元 = 分 / 1000。留两位小数，别写成 ¥0.2000000001
    sum.textContent = '消耗 ' + total + ' 积分，兑 ¥' + (total / 1000).toFixed(2);
  }
  const go = $('wtExGo');
  go.disabled = total == null || WT.ex.busy;
  go.textContent = WT.ex.busy ? '兑换中…' : '兑换';
  // 「全部兑换」（0.44.0）。份数已经顶到上限时就没有意义了 —— 置灰，
  // 而不是让它点下去什么都不发生。
  const mx = $('wtExMax');
  if (mx) {
    const max = wtExMaxQty(WT.ex.unit, avail);
    mx.disabled = max < 1 || WT.ex.busy || max === WT.ex.qty;
  }
}

/** 「做完自动换成余额」开关的样子。默认开（老配置里没有这个键）。
 *  单独一个函数：任务卡每次重画都要调它，开关状态必须和 CFG 一致 ——
 *  两处各写一遍的话，会出现「关了但它还亮着」。 */
function wtPaintAutoEx() {
  const b = $('wtAutoEx');
  if (b) {
    const on = (CFG.wtAutoEx !== false);
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  // 0.50.0 v5：任务列表上面那一行「每天自己跑一遍」的右边要跟着开关变。
  // 和上面那颗开关同一处画：少画一次就会出现「开关开着、行里写着关着」。
  wtPaintAutoRow();
}

/** 「每天自己跑一遍」那一行右边的开关（2026-11-24 由文字改成开关）。 */
function wtPaintAutoRow() {
  const b = $('wtAuto');
  if (!b) return;
  const on = !!autoCfg().wtOn;
  b.classList.toggle('on', on);
  b.setAttribute('aria-checked', on ? 'true' : 'false');
}

/** 读钱包列表。读失败要说出来，不能安静当成「没有钱包」。 */
async function wtLoadWallets() {
  try {
    const r = await api('/api/water/wallets');
    if (!r || !r.ok) {
      WT.ex.wallets = null;
      WT.ex.err = (r && r.error) || '读不到';
    } else {
      WT.ex.wallets = Array.isArray(r.wallets) ? r.wallets : [];
      WT.ex.err = '';
      const cur = wtExCurWallet();
      WT.ex.eid = cur ? cur.endpointId : '';
    }
  } catch (e) {
    WT.ex.wallets = null;
    WT.ex.err = e.message;
  }
  wtExPaint();
}

/** 真正发那一次兑换请求。**只提交一次**，失败不重试。
 *
 *  抽出来是为了「全部兑换」和「做完自动换」共用同一段 —— 这段里有三条
 *  踩过坑的规矩（只提交一次 / 网络类失败说「结果未知，别重复兑换」/
 *  拿到账单号还要核 status === 3），抄第二份就一定会漏一条。
 *
 *  say(text) 是个可选的「进度播报」函数：手动兑换时写进面板，自动兑换时
 *  写进任务卡下面那行提示。
 *  返回 { done, text }。
 */
async function wtExSend(total, w, say) {
  const note = (typeof say === 'function') ? say : function () {};
  WT.ex.busy = true;
  wtExPaint();
  note('正在兑换…');

  let sn = '';
  try {
    const r = await api('/api/water/exchange', { eid: w.endpointId, score: total });
    if (!r || !r.ok) {
      // 🔴 网络类失败时**我们不知道扣没扣**。这时候让用户「再试一次」是最坏的
      //    建议（等于再扣一次），所以文案分开写。
      const netish = !r || !r.kind || r.kind === 'net' || r.kind === 'limit';
      WT.ex.busy = false;
      wtExPaint();
      return {
        done: false,
        text: netish
          ? '兑换结果未知：' + ((r && r.error) || '没连上') + '。请先到官方 App 核对记录，不要重复兑换。'
          : wtErrText(r && r.kind, r && r.error),
      };
    }
    sn = r.sn;
  } catch (e) {
    WT.ex.busy = false;
    wtExPaint();
    return { done: false,
             text: '兑换结果未知：' + e.message + '。请先到官方 App 核对记录，不要重复兑换。' };
  }

  // 拿到账单号只是「提交成功」。再查一次账单，status === 3 才算真的到账。
  note('已提交，正在核对…');
  let done = false, why = '';
  try {
    const b = await api('/api/water/exchange-bill?id=' + encodeURIComponent(sn));
    if (b && b.ok) {
      done = !!b.done;
      if (!done) why = '（账单状态 ' + b.status + '，还没完成）';
    } else {
      why = '（' + ((b && b.error) || '账单查不到') + '）';
    }
  } catch (e) {
    why = '（' + e.message + '）';
  }

  WT.ex.busy = false;
  wtExPaint();
  if (done) {
    // 余额和积分都变了 —— 两样都重读，别让界面停在旧数上
    if (WT.accounts.device) { wtLoad().catch(() => {}); }
    wtLoadScore().catch(() => {});
    return { done: true,
             text: '兑换完成：¥' + (total / 1000).toFixed(2) + ' 已到「' + w.name + '」。' };
  }
  return { done: false,
           text: '兑换结果待确认' + why + '。请先到官方 App 核对记录，不要重复兑换。' };
}

/** 手动兑换：算总数 → 确认 → 发出去 → 把结果写在面板里。 */
async function wtExGo() {
  if (WT.ex.busy) return;
  const w = wtExCurWallet();
  if (!w) return;
  const avail = (WT.score && typeof WT.score.valid === 'number') ? WT.score.valid : null;
  const total = wtExTotalOf(WT.ex.unit, WT.ex.qty, avail);
  if (total == null) return;

  // 这是账号行为、会扣积分，还要真金白银地变成余额 —— 必须二次确认。
  const ok = await askConfirm('兑换积分',
    '用 ' + total + ' 积分兑换 ¥' + (total / 1000).toFixed(2)
      + ' 到「' + w.name + '」。',
    '兑换');
  if (!ok) return;

  const msg = $('wtExMsg');
  msg.hidden = false;
  msg.classList.remove('bad');
  const r = await wtExSend(total, w, (t) => { msg.textContent = t; });
  msg.classList.toggle('bad', !r.done);
  msg.textContent = r.text;
}

/** 任务跑完之后把积分换成余额（0.44.0，默认开）。
 *
 *  🔴 三条不做的事：
 *    1. **不问**。这是用户自己开的开关，每次都弹一个框等于把开关废掉；
 *       而且这时候他正等着看「今天挣了多少」。
 *    2. **不猜金额**。可用积分读不到、钱包读不到、上一次兑换结果未知 ——
 *       一律不动手，只在下面那行提示里说清楚为什么没换。
 *    3. **不重试**。兑换失败就是失败，重试等于再扣一次（见 wtExSend）。
 *
 *  返回一句要接在任务结果后面的话；没换就是空串。
 */
async function wtAutoExchange(doneCount) {
  if (CFG.wtAutoEx === false) return '';
  if (doneCount <= 0) return '';              // 这一轮一次都没成功，没什么可换
  if (WT.ex.busy) return '';                  // 用户正手动兑换着
  if (!WT.ex.wallets || WT.ex.err) {          // 钱包还没读到就现读一次
    await wtLoadWallets();
    if (WT.ex.err || !Array.isArray(WT.ex.wallets) || !WT.ex.wallets.length) return '';
  }
  const w = wtExCurWallet();
  if (!w) return '';
  const avail = (WT.score && typeof WT.score.valid === 'number') ? WT.score.valid : null;
  if (avail == null) return '';
  // 用大档位换：1000 分 = ¥1，和 100 分那档同价，但少一次记账。
  // 不够 1000 才退回 100 那档（比如只剩 350 分）。
  const unit = avail >= 1000 ? 1000 : 100;
  const qty = wtExMaxQty(unit, avail);
  if (qty < 1) return '';
  const total = unit * qty;

  const r = await wtExSend(total, w, null);
  return r.done ? ('，并把 ' + total + ' 积分换成了 ¥' + (total / 1000).toFixed(2))
                : ('。自动兑换没成功：' + r.text);
}

async function wtLoadScore() {
  // 🔴 2026-11-12：**跑任务的过程中不重读**。
  //    用户点「一键完成」之后会切页去看别的，切回「功能」页时
  //    `renderWater()` 会把积分再读一遍 —— 读回来的是平台结算到一半的数，
  //    和屏幕上那个「5+25」叠在一起就成了 `30+25`（读成 55 分）。
  //    这一轮的分以**跑完之后**那一次重读为准（见 wtRunAll 末尾），
  //    中间谁来要都不给。切页只重画，不联网。
  if (WT.running) { wtPaintScore(); return; }
  try {
    const r = await api('/api/water/score');
    if (!r || !r.ok) {
      if (r && r.kind === 'auth') { wtExpire('score'); }
      reportProblem('water_score', r && r.kind, r && r.error, 'campus');
      WT.score = null;
      WT.scoreErr = (r && r.error) || '读不到';
    } else {
      WT.score = {
        valid: (typeof r.valid === 'number' && isFinite(r.valid)) ? r.valid : null,
        total: (typeof r.total === 'number' && isFinite(r.total)) ? r.total : null,
      };
      WT.scoreErr = '';
    }
  } catch (e) {
    WT.score = null;
    WT.scoreErr = e.message;
  }
  wtPaintScore();
}

/** 画任务列表。
 *
 *  🔴 「还剩几次」是**自己算的** `limit - used`，响应里没有现成的剩余
 *     （`missions[i].limit` 是总次数，`accScoreRsp.limits[j].limit` 是已做次数，
 *      同名反义 —— 见 water.py 那一大段）。
 *
 *  🔴 按钮的显示条件是 `canRun`（有任务、没读失败）。0.26.0/0.26.1 那两版
 *     写的是「永远不显示，因为盐值没公开」—— 那个前提是错的（盐在官方 APK
 *     里，2026-10-30 取到）。现在签名自己算，不看响应里有没有 `sign`。
 */
/** 「这一页要跑的东西」= 签到（如果有）+ 全部积分任务。
 *
 *  🔴 只写**一处**。列表、计数、确认框、执行循环全部从这里拿 —— 0.26.2 就是
 *     列表和执行各写一遍，结果卡片写「共 3 个」、确认框写「2 个」（红线 59）。
 *  🔴 签到排第一行，因为它是每天必做的那一件；`kind` 决定用哪个请求体：
 *     签到 `{weekday, adId}` / 任务 `{adId, type:101}`。**不能混**（见 wtRunAll）。
 *  ⚠️ 服务端的任务列表里有时也会带一条「每日签到」（refId == daily.adId），
 *     先按 id 剔掉再补我们自己的那一行，否则会重复。
 */
/* ---------------- 今天做完的任务，记在本机（0.49.0） ----------------
 *
 * 用户 2026-11-07：「接水界面的今日任务，每天无论做了多少任务，再次打开都是
 * 待做 8 个」。
 *
 * 🔴 病根是状态只活在内存里：`WT.run` 是这一轮跑出来的，关掉 App 就清零；
 *    而服务端返回的「已做次数」并不总是跟着变（有缓存，也有平台自己没刷的时候）。
 *    两边都不记得 ⇒ 每次打开都是全新的一天，用户看着像白做。
 *
 * 所以按**日期**记一份在本机：今天是哪天、哪几条做完了、一共几条。
 * 换天整体作废 —— 昨天的「已完成」不能拿来标今天。
 * 它只影响界面上的「已完成」标记和「待做 N 个」的计数，**不影响真的会跑哪些**：
 * 真跑什么仍然由服务端给的剩余次数决定（见 wtRunnableRows）。
 */

/** 本机今天。用本地时区，不用 UTC —— `toISOString()` 会把 00:00-08:00 算成前一天。 */
function wtToday() {
  const d = new Date();
  const p = (n) => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/** 读今天那份记录。日期对不上（换天了）就返回一个空的，不写盘。 */
function wtDoneLoad() {
  const empty = { d: wtToday(), done: {}, total: 0 };
  try {
    const raw = localStorage.getItem(KEY.wtDone);
    if (!raw) return empty;
    const o = JSON.parse(raw);
    if (!o || o.d !== empty.d) return empty;
    return {
      d: o.d,
      done: (o.done && typeof o.done === 'object') ? o.done : {},
      total: Number(o.total) || 0,
    };
  } catch (e) {
    return empty;
  }
}

function wtDoneSave(o) {
  try {
    localStorage.setItem(KEY.wtDone, JSON.stringify(o));
  } catch (e) {
    // 存不下不影响这一次的使用，只是下次打开又不记得了。
  }
}

/** 这一条今天是不是已经做完了（本机记的）。 */
function wtDoneHas(refId) {
  if (!refId) return false;
  return !!wtDoneLoad().done[refId];
}

/** 记一条「今天做完了」。跑任务成功后立刻调，**不要等整轮跑完** ——
 *  中途停下 / 断网时，已经成功的那些也算数。 */
function wtDoneMark(refId, total) {
  if (!refId) return;
  const o = wtDoneLoad();
  o.done[refId] = 1;
  if (typeof total === 'number' && total > 0) o.total = total;
  wtDoneSave(o);
}

/** 记下「今天一共有几条任务」—— 桌面小组件要靠它算进度。
 *  只在读列表成功时调；读失败时**不动**旧值（旧的至少是个参考，
 *  清零的话小组件会突然显示 0/0）。 */
function wtDoneTotal(n) {
  if (!(n > 0)) return;
  const o = wtDoneLoad();
  if (o.total === n) return;
  o.total = n;
  wtDoneSave(o);
}

/** 今天做完了几条（用于小组件和「今天的都做完了」那句结论）。 */
function wtDoneCount() {
  const o = wtDoneLoad();
  let n = 0;
  Object.keys(o.done).forEach((k) => { if (o.done[k]) n += 1; });
  return n;
}

function wtTaskRows() {
  const all = Array.isArray(WT.missions) ? WT.missions : [];
  const d = WT.daily;
  const dailyId = (d && d.adId) || '';
  const rest = dailyId ? all.filter((x) => x.refId !== dailyId) : all;
  if (!dailyId) return rest;
  const base = (typeof d.score === 'number' && isFinite(d.score)) ? d.score : null;
  return [{
    kind: 'signin',
    refId: dailyId,
    name: '每日签到',
    score: base,
    left: d.signed ? 0 : 1,
    used: d.signed ? 1 : 0,
    signed: !!d.signed,
  }].concat(rest);
}

/** 真正**还能跑**的那些（签过的签到不算）。
 *  计数、确认文案、按钮的可用性都按它算 —— 和 `wtTaskRows()` 是同一次计算
 *  的两个视角，不是两份数据。 */
function wtRunnableRows() {
  return wtTaskRows().filter((x) => {
    // 签到：平台说今天签过了，就不算这一轮待做
    if (x.kind === 'signin' && x.signed) return false;
    // 🔴 0.35.0：剩余次数被平台算成 0，就是「今天做完了」。
    //    以前只认签到那一行，于是八个任务全跑完、每一行都写着「已完成」，
    //    上面的计数还写着「待做 8 个」—— 同一张卡里两句话互相打架，
    //    用户会以为「一键完成」没生效。
    //    left 是后端用 limit - used 算出来的；None 表示「不限次」或「读不到」，
    //    那种**不能**当成做完了。
    if (typeof x.left === 'number' && x.left <= 0) return false;
    // 🔴 0.49.0：本机记着今天做完了的也不再算待做。
    //    服务端的「已做次数」并不总是立刻跟着变，只信它的话，用户关掉 App
    //    再打开就会看到一个「待做 8 个」的全新页面（他刚才明明做完了）。
    //    这条和上一条不重复：上一条是**平台说**做完了，这条是**我们眼看着**
    //    做完了 —— 两种来源都要认。
    if (wtDoneHas(x.refId)) return false;
    return true;
  });
}

/** 单个任务封顶几次、整轮封顶几次。
 *  30 秒一次 ⇒ 60 次是半小时。上限不是「省事」，是防止平台给一个离谱的
 *  剩余次数（比如 999）把我们变成一台刷分机器。 */
const WT_MAX_PER_TASK = 10;
const WT_MAX_TOTAL = 60;

/** 这个任务这一轮要提交几次。
 *
 *  🔴 0.40.3 修的就是这里。以前**每个任务只提交一次** —— 而平台的任务是
 *     「一天能做 N 次、每做一次给一份分」。于是「看视频 30 分 × 5 次」我们
 *     只拿到 30 分，官方那边拿 150。用户 2026-11-02：「出水小部件每天能搞
 *     二三百积分，你这个却只有不到 100」—— 差的正是没做的那些次。
 *
 *  `left` = 平台算出的剩余次数（limit - used）。null 有两种情况：
 *    · 已做次数是 -1（平台说「不限次」）
 *    · 已做次数压根没读到（limits 里没有这条）
 *  两者都**不是**「做完了」，退回按任务自己的总次数 `limit` 算，
 *  再不行才做一次 —— 不能因为读不到就只做一次，那正是这次的 bug。
 */
function wtTimesOf(x) {
  const cap = (v) => Math.max(1, Math.min(WT_MAX_PER_TASK, Math.floor(v)));
  if (x && x.kind === 'signin') return 1;      // 签到一天就一次
  if (x && typeof x.left === 'number' && isFinite(x.left) && x.left > 0) return cap(x.left);
  if (x && typeof x.limit === 'number' && isFinite(x.limit) && x.limit > 0) return cap(x.limit);
  return 1;
}

/** 跑任务时那一块「正在进行 + 进度条」（0.49.0）。
 *
 *  用户 2026-11-07：「点一键完成的时候别显示全部任务了，点一下直接显示
 *  正在进行任务，可以加个进度条」。
 *
 *  🔴 数字和标题行右边那个「3/8 次」是**同一份**（WT.runDone / WT.runTotal），
 *     不是各算一遍 —— 各算一遍就会出现「进度条走到头、数字还停在 2/8」。
 *  🔴 只做显隐，不重画列表：列表那一棵树跑完要原样露出来，重画会把
 *     刚标上的「已完成」搞丢。
 */
function wtPaintRunNow(items) {
  const box = $('wtRunNow'), list = $('wtMissions');
  if (!box || !list) return;
  box.hidden = !WT.running;
  list.hidden = !!WT.running;
  if (!WT.running) return;

  const total = Number(WT.runTotal) || 0;
  const doneN = Math.min(Number(WT.runDone) || 0, total);
  const row = (items || []).filter((x) => x.refId === WT.cur)[0];

  const nm = $('wtRunNowName');
  // 没有正在跑的那一条（两轮之间那一瞬）别留空标题 —— 空白看起来像卡住了。
  if (nm) nm.textContent = row ? (row.name || '这一条') : '正在做';
  const ct = $('wtRunNowCnt');
  if (ct) ct.textContent = doneN + '/' + total;
  const fill = $('wtRunNowFill');
  // total 为 0 时宽度写 0，不要写 NaN% —— 那会让整条进度条消失。
  if (fill) fill.style.width = (total > 0 ? Math.round(doneN * 100 / total) : 0) + '%';

  const sub = $('wtRunNowSub');
  if (sub) {
    // 两次提交之间要等 30 秒，这段时间最容易让人以为卡住了。
    // 这句话说清「已经做完的不会白做」—— 正好是这次修的那件事。
    sub.hidden = doneN === 0;
    sub.textContent = doneN > 0 ? '已完成的部分已记录，关闭本页不会丢失' : '';
  }
}

function wtPaintMissions() {
  const box = $('wtMissions'), tip = $('wtMissionTip'), btn = $('wtRunAll');
  const items = wtTaskRows();
  const todo = wtRunnableRows();
  // 开关的样子跟着 CFG 走（关掉之后还亮着 = 骗人）
  wtPaintAutoEx();

  box.innerHTML = items.map((it) => {
    const st = WT.run[it.refId] || '';
    // 签到已经签过：直接标「已签」，不参与这一轮，也不显示「剩 0 次」那种怪话
    const signed = it.kind === 'signin' && it.signed && !st;
    // 0.35.0：平台算出的剩余次数为 0 —— 今天这个任务到次数了。
    // 和签到同一个待遇：标一句「今天做完了」，不给「剩 0 次」（读起来像还能做零次）。
    const doneToday = !st && typeof it.left === 'number' && it.left <= 0;
    // 🔴 0.49.0：本机记着今天做完了（这次打开是关掉再开的，`WT.run` 已经清零）。
    //    没有这一条，重开 App 后八行又全是空白、卡头又写「待做 8 个」。
    const recorded = !st && !signed && !doneToday && wtDoneHas(it.refId);
    const cls = st === 'ok' ? 'ok' : st === 'bad' ? 'bad' : st ? 'wait'
              : (signed || doneToday || recorded ? 'ok' : '');
    const txt = st === 'ok' ? '已完成' : st === 'bad' ? '失败'
              : st ? '执行中'
              : (signed ? '今天已签'
                        : ((doneToday || recorded) ? '已完成' : ''));
    const money = (typeof it.score === 'number' && isFinite(it.score))
      ? '<span class="wtmission-s">+' + it.score + '</span>'
      : '<span class="wtmission-s unknown">分值没读到</span>';
    // 剩余次数：null = 不限次（或读不到），不显示 —— 别编一个数字出来
    // 签到那条固定「剩 1 次」/已签时不显示，它的次数没有意义
    const doneNow = doneToday || recorded || st === 'ok';
    const left = it.kind === 'signin' ? ''
      : doneNow ? ''
      : (typeof it.left === 'number' && isFinite(it.left))
        ? '<span class="wtmission-l">剩 ' + it.left + ' 次</span>'
        : (it.used === -1 ? '<span class="wtmission-l">不限次</span>' : '');
    return '<div class="wtmission' + (WT.cur === it.refId ? ' on' : '')
             + (signed || doneNow ? ' done' : '') + '">' +
             '<span class="wtmission-t">' + esc(it.name || it.refId) + '</span>' +
             left + money +
             (txt ? '<span class="wtmission-st ' + cls + '">' + txt + '</span>' : '') +
           '</div>';
  }).join('');

  // 🔴 0.26.2 起签名能算了（盐从官方 APK 里取到），所以按钮该出现就出现。
  //    仍然要求「至少有一条可跑的」—— 一条都没有时按钮没意义。
  //    计数用 `todo`（签过的签到不算），和确认文案是**同一个数**。
  const canRun = todo.length > 0 && !WT.missionErr;
  btn.hidden = !canRun || WT.running;
  // 🔴 0.35.0：这一轮已经跑成功的不再算「待做」。
  //    WT.run 记着本轮每一条的结果；不扣的话跑完八个，列表每行都写着
  //    「已完成」，卡头还是「待做 8 个」—— 同一张卡里两句话对着干。
  const pending = todo.filter((x) => WT.run[x.refId] !== 'ok');
  const allDone = todo.length > 0 && pending.length === 0;
  btn.disabled = WT.running || allDone;
  // 0.33.0：按钮从卡片底部的通栏按钮挪到标题行，文案跟着变短 ——
  // 「一键完成全部任务」八个字在标题行里会把它挤到下一行。
  btn.textContent = allDone ? '都做完了' : '一键完成';
  // 自动展开：正在跑的时候必须看得见每一行的状态和「停下」，
  // 否则收起状态跑起来就成了「按了没反应」。
  if (WT.running) {
    $('wtTaskBox').hidden = false;
    $('wtTaskOpen').setAttribute('aria-expanded', 'true');
  }
  // 0.49.0：跑的时候把八行列表换成一块「正在进行 + 进度条」。
  // 🔴 只改显隐，不动 innerHTML —— 列表那一棵还在，跑完原样露出来
  //    （重画反而会把刚标上的「已完成」搞丢）。
  wtPaintRunNow(items);
  const stop = $('wtRunStop');
  if (stop) stop.hidden = !WT.running;

  // 哪个平台没读到/没登，要在这儿说出来 —— 不说的话「任务只有这几条」
  // 看起来就是全部，用户不会想到「另一半在另一个账号里」。
  const laneMsg = (() => {
    const L = WT.lanes || {};
    const out = [];
    if (L.score === 'missing') out.push('积分账号没登，另一个平台的任务看不到');
    if (L.device === 'missing') out.push('设备账号没登，另一个平台的任务看不到');
    if (L.score === 'error') out.push('积分平台任务读失败：' + (WT.laneErr.score || ''));
    if (L.device === 'error') out.push('设备平台任务读失败：' + (WT.laneErr.device || ''));
    return out.join('；');
  })();

  const cnt = $('wtTaskCount');
  if (WT.running) {
    // 0.40.3：跑的时候按**次**报进度。按任务报的话，一个任务做 5 次
    // 界面上从头到尾都是「0/8」，看着像卡住了。
    cnt.textContent = WT.runDone + '/' + (WT.runTotal || 0) + ' 次';
  } else if (todo.length) {
    // 全做完了就说「做完了」。写「待做 0 个」是把一句结论说成一次统计。
    cnt.textContent = pending.length ? '待做 ' + pending.length + ' 个' : '今天的都做完了';
  } else {
    // 🔴 0.40.0：一条可做的都没有时，**结论写在标题行右边**，不再另起一行。
    //    原来这里下面是 `#wtMissionTip` 单独一行「现在没有可做的任务。」，
    //    33px 只说一句「没事可做」—— 这一页最紧的 25 像素就差在这。
    //    签过到、又没有别的任务 ⇒ 不是「没有任务」，是「今天的做完了」；
    //    这两句话对用户是两件事，所以照旧分开说，只是搬到标题行上。
    //    有 laneMsg 时不写，让下面那行提示独占（它才是用户不知道的事）。
    cnt.textContent = laneMsg ? ''
      : (items.length ? '今天的都做完了' : '没有可做的');
  }

  if (WT.missionErr && !WT.expired && !WT.offNote) {
    tip.hidden = false;
    tip.classList.add('bad');
    tip.textContent = '任务列表没读到：' + WT.missionErr;
  } else if (laneMsg) {
    // 哪个平台没读到 / 没登 —— 这句话用户自己看不出来，必须占一整行说
    tip.hidden = false;
    tip.classList.remove('bad');
    tip.textContent = laneMsg;
  } else if (WT.missionSkipped > 0) {
    tip.hidden = false;
    tip.classList.remove('bad');
    tip.textContent = '有 ' + WT.missionSkipped + ' 条跳过（无 ID 或属于不支持的类别）。';
  } else {
    tip.hidden = true;
    tip.classList.remove('bad');
    tip.textContent = '';
  }

  // 🔴 0.47.2：一条任务都没有、也没有话要说时，整个「今日任务」块**不画**。
  //    原来这时留着一条标题行，右边写「没有可做的」，点开是一个空列表 ——
  //    52px（上下留白 16 + 标题 32 + 间距 4）只说一句「没事可做」，
  //    而这 52px 正好是把这一页顶出一屏的那 21px（真机 360×712，
  //    内容 615 / 可用 594）。
  //    ⚠️ 不能连着「今天的都做完了」一起藏：那是**结论**（items 里有做完的
  //       条目），不是空状态；也不能在 laneMsg / 读失败 / 有跳过条目时藏，
  //       那些话是用户自己看不出来的事。只在真的什么都没有时藏。
  const nothing = !items.length && !WT.running && !tip.textContent;
  $('wtTaskCard').hidden = nothing;
}

/** 读任务列表（两个平台合并的那种）。
 *
 *  `keepRun` = true 时**保留** `WT.run`（本轮每行跑出来的状态）。
 *  跑完一轮要重新读一次「剩余次数」，但那时如果把状态清了，八行会一起变回
 *  空白 —— 看着像什么都没做。只有列表真的换了（重新登录 / 换账号）才清。
 */
async function wtLoadMissions(keepRun) {
  // 🔴 2026-11-12：跑的过程中切页回来，不许重读任务列表。
  //    重读会做两件坏事：① 剩余次数变成跑到一半的数（名单跳来跳去）；
  //    ② 调用点没传 keepRun 时把 `WT.run` 清空 —— 八行的「已完成」
  //    一起消失，用户以为白跑了。跑完那一次重读带 keepRun=true。
  if (WT.running && !keepRun) { wtPaintMissions(); return; }
  try {
    const r = await api('/api/water/missions');
    if (!r || !r.ok) {
      if (r && r.kind === 'auth') { wtExpire('score'); }
      // 「积分任务一直失败」是 2026-11-06 那轮的主要问题。报上去才知道
      // 是所有人都失败（平台改版），还是只有某类账号失败。
      reportProblem('water_task', r && r.kind, r && r.error, 'campus');
      WT.missions = [];
      WT.missionErr = (r && r.error) || '读不到';
      WT.missionSkipped = 0;
      WT.daily = null;
      WT.lanes = null;
      WT.laneErr = {};
    } else {
      WT.missions = Array.isArray(r.items) ? r.items : [];
      WT.missionErr = '';
      WT.missionSkipped = Number(r.skipped) || 0;
      // 签到状态和任务列表是同一个响应里的两块（dailyRSP / accScoreRsp.daily）
      WT.daily = r.daily || null;
      // 哪个平台读了、哪个没登/读失败 —— 界面要靠它说「少的那半在另一个账号里」
      WT.lanes = r.lanes || null;
      WT.laneErr = r.errors || {};
      // 任务列表换了（比如重新登录），上一轮的状态就没意义了
      if (!keepRun) WT.run = {};
      // 0.49.0：记下「今天一共几条」—— 桌面小组件按它算进度条。
      // 放在 wtPaintMissions 之前，因为那里面会重算「待做 N 个」。
      wtDoneTotal(wtTaskRows().length);
      // 读到了新列表 ⇒ 小组件上那个分母变了。推一次（不推的话，
      // 用户加了平台、任务从 5 条变成 8 条，桌面上还写着 3/5）。
      widgetPush();
    }
  } catch (e) {
    WT.missions = [];
    WT.missionErr = e.message;
    WT.daily = null;
    WT.lanes = null;
    WT.laneErr = {};
  }
  wtPaintMissions();
}

const wtSleep = (ms) => new Promise((res) => { setTimeout(res, ms); });

/** 两次提交之间等一会儿。**默认 30 秒**，和原版 TokenTaskRateLimiter 一致。
 *
 *  为什么必须等：原版每次提交之间自己压 30 秒，说明打快了会被平台限流
 *  （服务端回 202），更糟的是可能触发风控 —— 而风控的后果是账号被限制、
 *  积分被冻结，不是「重试一下就好」。所以宁可慢。
 *
 *  等待期间每秒更新一次倒计时，并且**随时可以停** —— 让用户干等 30 秒
 *  看着屏幕不动，他会以为卡死了。
 *  返回 false = 用户点了「停」，调用方应该收工。 */
async function wtPace(ms) {
  // 🔴 后台那一路**必须一次睡完**，不能像前台那样「每 250ms 醒一次看时间」。
  //
  //    原因是 WebView 不在窗口上时，Chromium 把它当隐藏页面，`setTimeout`
  //    会被拉到至少 1 秒一次。前台那圈 `while` 循环跑 120 次 = 120 秒，
  //    30 秒的等待变成两分钟；十几次提交叠起来就是二十多分钟 ——
  //    而系统给单个后台任务的上限是 9 分钟，所以**永远跑不完**。
  //    这正是用户说的「积分任务仍然无法后台进行」。
  //
  //    一次 `setTimeout(30000)` 只被拉长一次（而且长定时器基本不受节流影响，
  //    被节流的主要是 1 秒以内的短定时器），误差是几秒不是几倍。
  if (BG_MODE) {
    if (ms > 0) await wtSleep(ms);
    return !WT.runStop;
  }
  const box = $('wtRunPace');
  const endAt = Date.now() + ms;
  while (Date.now() < endAt) {
    if (WT.runStop) {
      if (box) { box.hidden = true; box.textContent = ''; }
      return false;
    }
    const left = Math.ceil((endAt - Date.now()) / 1000);
    if (box) {
      box.hidden = false;
      // 光写「等 3 秒再提交下一个」像是在拖时间 —— 得说清是平台在限流，
      // 不是我们慢。这句话只在倒计时那几秒里出现，过了就消失。
      box.textContent = '等 ' + left + ' 秒（连着提交平台会冻结）';
    }
    await wtSleep(250);
  }
  if (box) { box.hidden = true; box.textContent = ''; }
  return !WT.runStop;
}

/** 提交**一次**（签到一次 / 任务一次）。前台循环和后台那一路共用这一个。
 *
 *  🔴 2026-11-12 抽出来的。原来这段写在 `wtRunAll` 的循环里，后台要复用
 *     就得抄一份 —— 而「签到走 signin、任务走 mission」这条分派错一次，
 *     服务端不会报错，只会把签到记成一次普通任务。只能有一处。
 *
 *  返回 `{ok:true}` 或 `{ok:false, kind, error}`；**不抛**（网络错了也是这条）。
 */
async function wtSubmitOne(it) {
  // 签到 `{weekday, adId}` / 任务 `{adId, type:101}`：两个 body 不能混。
  const d = WT.daily || {};
  try {
    const r = (it.kind === 'signin')
      ? await api('/api/water/signin', {
          adId: it.refId,
          weekday: (d.weekday >= 1 && d.weekday <= 7) ? d.weekday : 0,
          score: (typeof it.score === 'number' && isFinite(it.score)) ? it.score : 0,
        })
      : await api('/api/water/mission', {
          adId: it.refId, score: it.score, platform: it.platform || '',
        });
    if (r && r.ok) return { ok: true };
    const kind = (r && r.kind) || '';
    return { ok: false, kind: kind, error: wtErrText(kind, r && r.error) };
  } catch (e) {
    return { ok: false, kind: '', error: (e && e.message) || String(e) };
  }
}

/** 一键完成全部任务。
 *
 *  🔴 这是**第三个有副作用**的批量操作，而且一次动 N 次账号。三条自我约束：
 *     1. 二次确认，文案要说清「会真的动你的账号、可能被风控」
 *     2. **失败不重试**；连续两个失败就停下 —— 原项目 README 自己写着
 *        「出现异常时请停止任务，勿反复运行期待自动恢复」
 *     3. 跑完**重新读一次积分**来核验。服务端回「成功」不等于到账，
 *        原 README 也写着「请求成功不等于奖励到账」。不信提示，信数字。
 *
 *  🔴 0.40.3：**按次数跑，不是按任务跑**。平台的任务是「一天能做 N 次、
 *     每做一次给一份分」；以前每个任务只提交一次，等于把 N 分之 N-1 丢掉。
 */
async function wtRunAll() {
  if (WT.busy || WT.running) return;
  // 第一次点它：先把风险说清楚。点完「知道了」自动接着走（见 wtNeedTerms）
  if (!wtNeedTerms(() => { wtRunAll(); })) return;
  // 🔴 签到和任务**请求体不一样**，所以在下面的循环里按 `kind` 分派：
  //    签到 `{weekday, adId}` / 任务 `{adId, type:101}`。用错 body 服务端可能
  //    当成一次普通任务，甚至把「签到」记成「做任务」—— 而且**不报错**。
  //    原版也是两条独立的路（DailySignInPlanner / TaskMissionPlanner），
  //    只是被同一个按钮串起来跑。
  //    ⚠️ 用 `wtRunnableRows()` 而**不是**自己再过滤一遍：0.26.2 就是列表和
  //    执行各写一遍，结果列表没剔、执行剔了 ⇒ 卡片一个数、确认框另一个数。
  const items = wtRunnableRows();
  if (!items.length) return;

  // 每个任务做几次 + 这一轮一共几次。两个数都**算一次**，确认框、进度、
  // 循环全用它们 —— 三个地方各算一遍就会出现「说 8 次结果跑 5 次」。
  const plan = items.map((it) => ({ it: it, n: wtTimesOf(it) }));
  let total = plan.reduce((a, p) => a + p.n, 0);
  if (total > WT_MAX_TOTAL) {
    // 砍到上限为止：宁可少做几个，也不要一次把半小时以上排进去
    total = 0;
    for (const p of plan) {
      if (total + p.n > WT_MAX_TOTAL) { p.n = Math.max(0, WT_MAX_TOTAL - total); }
      total += p.n;
    }
  }

  /* 🔴 后台那一轮**必须再砍一刀**（2026-11-11）。
   *
   *     每次提交之间法定要等 30 秒（平台限流）。系统给单个后台任务的
   *     上限是 9 分钟，按 30 秒一次算，**最多也就十几下**。可是任务表
   *     摊开来常常二十几下 —— 一轮从来跑不完，每轮都被判超时，
   *     超时又被记成「失败」，三次之后当天彻底不动。
   *
   *     所以后台一次只做一小批（默认 5 下），剩下的留给下一个小时。
   *     这不是妥协：每小时 5 下，一天醒 8 轮就是 40 下，正常账号一天
   *     的任务量根本到不了这个数，而且每轮都在时限内稳稳跑完。
   *     ⚠️ 前台不受影响：用户点了「一键完成」，就该当场做完。 */
  if (BG_MODE && total > 0) {
    const cap = Math.max(1, Math.floor(Number(WT.bgCap) || 5));
    if (total > cap) {
      total = 0;
      for (const p of plan) {
        if (total + p.n > cap) p.n = Math.max(0, cap - total);
        total += p.n;
      }
    }
  }
  const multi = plan.some((p) => p.n > 1);

  // 🔴 0.44.0：**不再弹确认框**。用户 2026-11-03：「积分任务点击一键完成时
  //    不要再显示弹窗」。那颗按钮的名字就是「一键完成」—— 点完再问一次
  //    「要开始吗」，等于把它变成两颗按钮。
  //    风险告知没有消失：第一次点的时候那张说明（wtNeedTerms）还在，
  //    而且只出现一次；之后的每一次点击都直接开始。
  void multi;

  WT.running = true;
  WT.runStop = false;
  WT.run = {};
  WT.cur = '';
  WT.missionErr = '';
  WT.runDone = 0;
  WT.runTotal = total;
  WT.runGain = 0;      // 新一轮从 0 开始算「这次挣了多少」
  // 「+N」前面那个基准，**开跑这一刻冻住**（见 wtPaintScore 里那条说明）。
  // 中途任何重读都不许动它 —— 它是这一轮的起跑线，不是实时余额。
  WT.runBase = (WT.score && typeof WT.score.valid === 'number' &&
    isFinite(WT.score.valid)) ? WT.score.valid : null;
  const before = WT.runBase;
  wtPaintMissions();

  let done = 0, fails = 0, stopped = false, firstErr = '', authOut = false;
  let quotaOut = 0;      // 有几个任务是「第二次就被平台拒了」= 剩余次数已经到底
  let needPace = false;  // 两次提交之间至少 30 秒，第一次之前不用等
  let stopAll = false;

  // 🔴 0.40.3：外层是任务，内层是「这个任务做第几次」。
  for (let i = 0; i < plan.length && !stopAll; i += 1) {
    const it = plan[i].it, n = plan[i].n;
    let okCount = 0;      // 这个任务成功提交了几次
    for (let k = 0; k < n; k += 1) {
      // 等 30 秒放在**每次提交之前**（第一次除外）：这样无论上一条是成功、
      // 失败还是跳出，两次真实提交之间都隔着够长的时间。停下指令也在里面看。
      if (needPace && !(await wtPace(WT.runGap || 30000))) {
        stopped = true; stopAll = true; break;
      }
      needPace = true;
      if (k === 0) {
        WT.run[it.refId] = 'wait';
        WT.cur = it.refId;
        wtPaintMissions();
      }

      let bad = '', kind = '';
      {
        // 请求体、签名、错误分档全在 wtSubmitOne 里（后台也调它）。
        const r0 = await wtSubmitOne(it);
        if (r0.ok) {
          done += 1;
          okCount += 1;
          fails = 0;                 // 成功一次就重置，判的是「连续」失败
          // 🔴 0.49.0：成功一次就落盘记一笔，**不等整轮跑完**。
          //    中途点「停」/ 断网 / 被平台拦下时，已经成功的那些也算数 ——
          //    不记的话用户重开 App 会看到它们又变回「待做」。
          wtDoneMark(it.refId);
          // 0.50.0：把这一次挣到的分记进「本次新增」，界面上的「可用」
          // 就是 `35+25` 那个样子。分值按**任务列表里写的**算 —— 平台最后
          // 给多少，跑完重读积分才知道（所以它不是账，是进度）。
          if (typeof it.score === 'number' && isFinite(it.score) && it.score > 0) {
            WT.runGain += it.score;
            wtPaintScore();
          }
        } else {
          kind = r0.kind;
          bad = r0.error;
        }
      }
      WT.runDone += 1;

      if (bad) {
        if (!firstErr) firstErr = bad;
        if (kind === 'auth') authOut = true;
        if (k > 0) {
          // 第二次以后被拒 = 这个任务的次数比列表里显示的少（平台当天只剩这么多次）。
          // 这是**可预期**的，不是账号坏了：不计入「连续失败」，也不再重试这个任务。
          quotaOut += 1;
        } else {
          fails += 1;
          WT.run[it.refId] = 'bad';
        }
        break;
      }
      wtPaintMissions();
    }
    // 一个任务全部做完才标「已完成」：做 5 次的那个在第 1 次成功后
    // 就标上的话，后面 4 次还在跑，界面却已经说做完了。
    if (okCount > 0) WT.run[it.refId] = 'ok';
    WT.cur = '';
    wtPaintMissions();
    if (authOut) { wtExpire(); stopped = true; break; }
    if (fails >= 2) { stopped = true; break; }
  }

  WT.running = false;
  WT.runStop = false;
  WT.cur = '';
  const pace = $('wtRunPace');
  if (pace) { pace.hidden = true; pace.textContent = ''; }
  wtPaintMissions();

  // ---- 核验：重新读一次任务（剩余次数要跟着变）和积分，用数字说话 ----
  //     任务列表这一读**保留**本轮每行的「已完成」标记（keepRun），
  //     否则跑完八行全变回空白，看着像没跑。
  await wtLoadMissions(true);
  // 重读之前先把「+N」和它的基准一起清掉：屏幕上的可用分马上就要变成
  // 服务端那个真数，还留着基准的话，真数会被 `runBase+gain` 盖住 ——
  // 用户看到的是「开跑前那个数」，会以为这轮白跑了。
  // 🔴 两样必须**同时**清：只清 gain 不清 base，画出来的是开跑前的旧数；
  //    只清 base 不清 gain，画的又是服务端真数 + 一个孤零零的「+25」。
  WT.runGain = 0;
  WT.runBase = null;
  await wtLoadScore();       // 它自己会重画积分
  // 0.49.0：跑完把新的进度推给桌面小组件。
  // 不推的话，用户跑完八个任务回到桌面，那张卡片还写着「0/8」——
  // 而它下一次刷新是系统那半小时一跳（还不保证）。
  widgetPush();
  const after = (WT.score && typeof WT.score.valid === 'number') ? WT.score.valid : null;

  // 🔴 0.49.0 v10：一个都没成的时候，别写「提交了 0 次（5 个任务），中途停下了」——
  //    用户要的是「为什么没成、我该干嘛」，不是一份执行报告。2026-11-08 那张
  //    截图里，这段报告后面还跟着同一句解释，一共三段，谁都不想读。
  let msg = '';
  const why = firstErr || '';
  if (done === 0 && why) {
    msg = '这次一个都没提交上：' + why;
  } else if (done === 0) {
    msg = '这次一个都没提交上';
  } else {
    msg = '提交了 ' + done + ' 次（' + items.length + ' 个任务）';
    if (stopped) msg += '，中途停下了';
  }
  if (quotaOut > 0) {
    msg += '。有 ' + quotaOut + ' 个任务做到一半平台就不收了（当天的次数已经用完）';
  }
  if (before != null && after != null) {
    const diff = after - before;
    msg += '，可用积分 ' + before + ' → ' + after;
    if (diff > 0) {
      msg += '（+' + diff + '）';
    } else if (diff < 0) {
      // 🔴 变少必须明说。只写「没变」等于把「积分被扣了」说成「什么都没发生」——
      //    用户看到这句就不会去查，而分数确实少了（红线 66g：变多自动接受、
      //    变少必须明说）。
      msg += '（少了 ' + (-diff) + ' 分 —— 积分已扣除，请注意）';
    } else if (done > 0) {
      msg += '（没变，可能还没到账）';
    }
  } else {
    msg += '，但积分没读到，到账情况核不了';
  }

  // ---- 做完就换（0.44.0，默认开）----
  // 🔴 放在「积分 before → after」之后：先让人看见今天挣了多少，
  //    再说「这些已经换成余额了」。反过来读起来像「白干了」。
  const exNote = await wtAutoExchange(done);
  if (exNote) msg += exNote;

  // 已经在上面的「一个都没提交上」里说过了，别重复第二遍
  if (firstErr && done > 0) msg += '。第一个错误：' + firstErr;

  const tip = $('wtMissionTip');
  tip.hidden = false;
  tip.classList.toggle('bad', done === 0 && !!firstErr);
  tip.textContent = msg;
}



/* 🔴 0.40.0：0.39.3 删「今日/本月/本年用水量」那一块时，剪切点选在了
   `function wtPaintBills() {` 这一行**下面** —— 函数头被删掉，52 行函数体
   留在了 `wtRunAll` 后面游离着（顶层执行，还顺手声明了几个同名 const）。
   结果是：三个调用点全报 `wtPaintBills is not defined`，消费记录列表
   整个空着，而且**不报错**的地方看起来一切正常。
   现在把函数原样补回来，只去掉结尾那句 `wtPaintStats()`（用水量三格，
   已随功能一起撤掉）。 */
function wtPaintBills() {
  const box = $('wtBills'), tip = $('wtBillTip'), more = $('wtBillMore');
  const items = Array.isArray(WT.bills) ? WT.bills : [];

  box.innerHTML = items.map((b) => {
    const money = (typeof b.money === 'number' && isFinite(b.money))
      ? '<span class="wtbill-money">¥' + b.money.toFixed(2) + '</span>'
      : '<span class="wtbill-money unknown">金额没读到</span>';
    const when = b.at ? ntStamp(b.at / 1000) : '';
    const sub = [when, b.did ? '设备 ' + b.did : ''].filter(Boolean).join(' · ');
    return '<div class="wtbill">' +
             '<span class="wtbill-main">' +
               '<span class="wtbill-t1">' + esc(b.msg || '消费') + '</span>' +
               (sub ? '<span class="wtbill-t2">' + esc(sub) + '</span>' : '') +
             '</span>' + money +
           '</div>';
  }).join('');

  // 加载更多：只在「确实还有下一页」时出现。靠「这页是不是满的」猜的话，
  // 最后一页正好装满时会多给一个点了是空的按钮。
  more.hidden = !WT.billsMore;

  if (WT.billErr && !WT.expired && !WT.offNote) {
    tip.hidden = false;
    tip.classList.add('bad');
    tip.textContent = '消费记录没读到：' + WT.billErr;
  } else if (!items.length && WT.billsLoaded && !WT.expired) {
    tip.hidden = false;
    tip.classList.remove('bad');
    tip.textContent = '还没有消费记录。';
  } else {
    tip.hidden = true;
    tip.classList.remove('bad');
    tip.textContent = '';
  }

  // 收起时右边那行字：最近一条。不展开也知道刚被扣了多少。
  // 🔴 没读到就说「没读到」，不许写成 ¥0.00 或空着 —— 空着像是「今天没花钱」。
  const brief = $('wtBillBrief');
  if (WT.billErr && !WT.expired) {
    // 同余额：没登设备账号时这句话是「要用设备登录那个账号」，不是读失败。
    brief.textContent = WT.accounts.device ? '没读到' : '登录后显示';
  } else if (!WT.billsLoaded) {
    brief.textContent = '—';
  } else if (!items.length) {
    brief.textContent = '还没有记录';
  } else {
    const b = items[0];
    const money = (typeof b.money === 'number' && isFinite(b.money))
      ? '¥' + b.money.toFixed(2) : '金额没读到';
    brief.textContent = (b.at ? money + ' · ' + agoText(b.at / 1000) : money);
  }
}

/** 拉消费记录。`more` = true 表示翻下一页（往已有列表后面追加）。 */
async function wtLoadBills(more) {
  const btn = $('wtBillMore');
  if (more) btn.disabled = true;
  const page = more ? WT.billsPage + 1 : 0;
  try {
    const r = await api('/api/water/bills?page=' + page);
    if (!r || !r.ok) {
      if (r && r.kind === 'auth') { wtExpire('device'); }
      WT.billErr = (r && r.error) || '读不到';
      if (!more) { WT.bills = []; WT.billsPage = 0; WT.billsMore = false; }
    } else {
      const got = Array.isArray(r.items) ? r.items : [];
      WT.bills = more ? WT.bills.concat(got) : got;
      WT.billsPage = page;
      WT.billsMore = !!r.more;
      WT.billErr = '';
      WT.billsLoaded = true;
    }
  } catch (e) {
    WT.billErr = e.message;
  } finally {
    btn.disabled = false;
  }
  wtPaintBills();
}

/* ---- 接水进行中（本机记的会话，**不是**服务端状态）---------------
   /ui/app/master 只给设备列表，没有「这台正在出水」这个字段。所以这里
   记的是「你在本机点过 start」，不是「设备真的在出水」—— 文案不能装作
   知道设备真实状态。

   🔴 0.38.0：光记一笔**不够**，必须自己判断它什么时候结束。
      用户 2026-11-01：「在饮水机上结束后 APP 里还是显示正在接水」。
      旧写法只有两条路能把它清掉：本机点「停止」、或者等 2 小时过期。
      人在机器上按了结束，APP 就一路挂着「正在出水」两小时 —— 而且那两小时
      里它还会按「正在出水」的样子继续显示，用户以为在一直扣钱。
      照 WaterWidget（nocookies111/life-798，MIT）的做法补两件事：
        ① **查账单**：启动 8 秒后开始，每 10 秒读一次消费记录；
           出现「启动时刻之后」的账单 ⇒ 这次接水结束了，立刻收条子 + 结算。
        ② **超时兜底**：10 分钟（= WaterWidget 的 MAX_MONITOR_MILLIS）
           还没读到账单，就当它已经结束，把条子收掉。
      ⚠️ WaterWidget 的会话**只存内存**、重启就没了；我们存在 localStorage
         （网页版刷新一次不该把「正在出水」弄丢），所以**有效期是唯一的安全阀**
         —— 它必须短，短到「挂着一条假的」比「漏掉一次真的」更烦人。
      ⚠️ 判据只能是「账单里有没有新条目」：设备状态接口不存在，
         「过了 X 秒」只是兜底，不能拿它当结束信号。 */
const WT_LIVE_KEY = 'wt.live';
const WT_LIVE_TTL = 10 * 60 * 1000;   // 10 分钟，对齐 WaterWidget 的最长监测
const WT_POLL_FIRST = 8000;           // 启动后 8 秒先查一次（账单不会立刻出）
const WT_POLL_EVERY = 10000;          // 之后每 10 秒一次
let wtPollTimer = null;
/* 点了「停止」之后等账单等多久。**不是**「等这么久就当停了」——
   等不到就如实说「没确认到」，见 wtStop。8 秒：够账单出来的那种情况
   （真停了通常几秒内就记账），又不至于让人对着「正在停…」干等。 */
const WT_END_WAIT = 8000;
const WT_END_STEP = 2000;             // 等的时候每 2 秒查一次
let wtStopping = false;               // 停止请求在飞（只防连点，不占 WT.busy）
/* 停止请求发出去了、账单还没出来时，设备行下面那句要说什么。
   空串 = 还是「刚才启动 · 接完自动结算」。
   为什么要单独存：那句话要在 wtStop 里写一次、wtPaintLive 里读几次，
   写两处就会有一处忘了改（「正在发停止请求」和「请求已发出」是两件事）。 */
let wtLiveHint = '';

function wtLoadLive() {
  const v = store.get(WT_LIVE_KEY, null);
  if (!v || !v.did || !v.at) { WT.live = null; return; }
  if (Date.now() - v.at > WT_LIVE_TTL) {      // 过期就扔掉，别留着吓人
    store.del(WT_LIVE_KEY);
    WT.live = null;
    return;
  }
  WT.live = v;
}

/** 接水中那台设备下面那行小字。
 *  🔴 只能写**本机发生过的事**：设备真实有没有在流，没有接口能证明
 *     （/ui/app/master 只给设备列表）。所以是「刚才启动」，不是「正在出水」。
 *     这一句就是原来顶部那条 `#wtLive` 上的字，2026-11-10 搬到行里。 */
function wtLiveText() {
  if (!WT.live || !WT.live.did) return '';
  // 🔴 hint 要比 wtStopping 先看：请求已经发出去了、正在等账单的那几秒里，
  //    wtStopping 还是 true（要等 finally 才清），只按它写的话屏幕上会一直
  //    停在「正在发停止请求…」—— 用户以为卡住了，其实已经在等设备了。
  if (wtLiveHint) return wtLiveHint;
  if (wtStopping) return '正在发停止请求…';
  return '刚才启动 · 接完自动结算';
}

/** 把「这台在接水」画到**设备行**上。
 *
 *  2026-11-10 用户：「开启饮水机后不要在顶部单独显示退出，直接把接水按钮
 *  换成退出就行了」。所以现在没有顶部那条了 —— 状态和按钮都在那一行里。
 *
 *  🔴 **只改已有节点，不重画整个列表**：它在 renderWater 开头就会被调，
 *     那时候设备还没拉回来；`wtPaintDevs` 会把 `box.innerHTML` 清空，
 *     等于每进一次页面设备列表先闪空一下（而且不报错）。
 */
function wtPaintLive() {
  const box = $('wtDevs');
  if (!box) return;
  const did = (WT.live && WT.live.did) || '';
  box.querySelectorAll('.wtdev').forEach((row) => {
    const go = row.querySelector('.wtdev-go');
    if (!go) return;
    const main = row.querySelector('.wtdev-main');
    const on = !!did && go.dataset.did === did;
    go.classList.toggle('stop', on);
    go.textContent = on ? (wtStopping ? '正在停…' : '停止') : '接水';
    if (on) {
      // 无障碍：屏幕阅读器读到的是「停止接水」，不是一个没头没脑的「停止」
      go.setAttribute('aria-label', '停止接水');
      if (main) main.classList.add('has-sub');
      let sub = row.querySelector('.wtdev-sub');
      if (!sub) {
        sub = document.createElement('span');
        sub.className = 'wtdev-sub';
        if (main) main.appendChild(sub);
      }
      sub.textContent = wtLiveText();
    } else {
      go.removeAttribute('aria-label');
      if (main) main.classList.remove('has-sub');
      const sub = row.querySelector('.wtdev-sub');
      if (sub) sub.remove();
    }
  });
}

/** 停掉轮询。离开这一页 / 停水 / 过期都要调 —— 不调就是每 10 秒打一次服务器。 */
function wtLiveStopPoll() {
  if (wtPollTimer) { clearTimeout(wtPollTimer); wtPollTimer = null; }
}

/** 结算这次接水：刷余额 + 读账单 + 填「刚才那次」。
 *  🔴 账单可能还没出 ⇒ money 为 null，写「账单还没出」，绝不写 ¥0.00。
 *  wtStop（本机点的）和 wtLivePoll（机器上按的）共用这一份，别各写一遍。 */

/** 等「这次接水」的账单出来（最多等 ms 毫秒）。
 *  返回 true = 读到了启动之后的新账单（= 这次真的结束了）；
 *  false = 没等到 —— **不等于没停**：平台记账会晚，见 wtStop 的文案。
 *  🔴 只看账单，不改任何状态、不结算：收条子统一走 wtLiveEnd，
 *     两处各收一次会把同一次接水结算两遍（余额和「刚才那次」都会重复刷）。 */
async function wtWaitEnd(lv, ms) {
  const endAt = Date.now() + ms;
  while (Date.now() < endAt) {
    // 人换了账号 / 又启动了一台：这一趟作废
    if (!WT.live || WT.live.at !== lv.at) return false;
    try {
      const r = await api('/api/water/bills?page=0');
      if (r && r.ok) {
        const bills = Array.isArray(r.items) ? r.items : [];
        if (wtSumSince(bills, lv.at).money !== null) return true;
      }
    } catch (e) { /* 读不到就当还没出，接着等 */ }
    await wtSleep(WT_END_STEP);
  }
  return false;
}

async function wtSettle(lv) {
  await wtLoad();
  await wtLoadBills(false);
  const sm = wtSumSince(WT.bills, lv.at);
  WT.last = { did: lv.did, name: lv.name, at: lv.at,
              money: sm.money, partial: sm.partial };
  wtPaintLast();
}

/** 结束这次接水（不论是谁结束的）：收条子、清本机记录、结算。 */
async function wtLiveEnd(msg, lv) {
  wtLiveStopPoll();
  WT.live = null;
  wtLiveHint = '';
  store.del(WT_LIVE_KEY);
  wtPaintLive();
  if (msg) toast(msg, 3000);
  try { await wtSettle(lv); } catch (e) { /* 结算失败不影响「已经结束」这个事实 */ }
}

/** 查一次账单，看这次接水是不是已经结束了。
 *  🔴 查不到 ≠ 结束：网络错误、还没记账都当「继续等」，
 *     只有**真读到**启动时刻之后的账单才收条子。 */
function wtLivePoll() {
  wtLiveStopPoll();
  const lv = WT.live;
  if (!lv || !lv.did) return;
  // 超时兜底：等满 10 分钟还没账单，就当它早停了（WaterWidget 的 expireIfNeeded）
  if (Date.now() - lv.at > WT_LIVE_TTL) {
    wtLiveEnd('这次接水提醒已经结束，账单可以往下看消费记录', lv);
    return;
  }
  if (document.hidden) return;      // 页面看不见就不查，回到前台再起（见 visibilitychange）
  const at = lv.at;
  api('/api/water/bills?page=0').then((r) => {
    // 期间被停掉 / 换了另一台：这一趟作废，别拿旧数据去收新会话
    if (!WT.live || WT.live.at !== at) return;
    if (!r || !r.ok) { wtPollTimer = setTimeout(wtLivePoll, WT_POLL_EVERY); return; }
    const bills = Array.isArray(r.items) ? r.items : [];
    if (wtSumSince(bills, at).money !== null) {
      wtLiveEnd('这次接水结束了，已按账单结算', lv);
      return;
    }
    wtPollTimer = setTimeout(wtLivePoll, WT_POLL_EVERY);
  }).catch(() => {
    if (WT.live && WT.live.at === at) wtPollTimer = setTimeout(wtLivePoll, WT_POLL_EVERY);
  });
}

/** 起轮询。启动成功后调一次；回到「功能」页 / 回到前台也调（幂等，先清旧定时器）。 */
function wtLiveStartPoll() {
  wtLiveStopPoll();
  if (!WT.live || !WT.live.did) return;
  const left = WT_LIVE_TTL - (Date.now() - WT.live.at);
  if (left <= 0) { wtLiveEnd('这次接水提醒已经结束，账单可以往下看消费记录', WT.live); return; }
  wtPollTimer = setTimeout(wtLivePoll, Math.min(WT_POLL_FIRST, left));
}

/* ---- 「刚才那次」结算 ----------------------------------------------
   原版接水结束会通知「本次消费 + 估算水量」。水量要一个金额↔升数的兑换
   比例（原版可配置，我们不知道真值），**不编** —— 只报金额。

   🔴 账单不是立刻出的：停止后立刻读一次，读不到就写「账单还没出」，
      绝不当成 ¥0.00。这是「没读到 ≠ 0」在同一页的第三次应用。 */
function wtPaintLast() {
  const box = $('wtLast'), v = $('wtLastV'), tip = $('wtLastTip');
  if (!WT.last || !WT.last.at) { box.hidden = true; return; }
  box.hidden = false;
  $('wtLastWhen').textContent = ntStamp(WT.last.at / 1000) + ' 起';
  if (typeof WT.last.money === 'number' && isFinite(WT.last.money)) {
    v.textContent = (WT.last.partial ? '≥ ' : '') + '¥' + WT.last.money.toFixed(2);
    v.classList.remove('unknown');
    v.classList.toggle('lower', !!WT.last.partial);
    tip.hidden = !WT.last.partial;
    tip.textContent = WT.last.partial ? '有几笔的金额还没读到，所以这是下限。' : '';
  } else {
    v.textContent = '账单还没出';
    v.classList.add('unknown');
    tip.hidden = false;
    tip.textContent = '平台几分钟后才记账，请稍后刷新查看。';
  }
}

/** 从已读到的账单里，把「这次接水」那几笔挑出来加总。
 *  时间窗从启动前一分钟算起（服务端记账时间可能比我们点「开始」早几秒）。
 *  返回 {money, partial}：一条都找不到 ⇒ money = null（= 还没出账），**不是 0**；
 *  有几条金额没读到 ⇒ partial = true（那个数是下限）。 */
function wtSumSince(bills, since) {
  let sum = 0, hit = 0, partial = false;
  (Array.isArray(bills) ? bills : []).forEach((b) => {
    if (!b || !b.at || b.at < since - 60000) return;
    hit += 1;
    if (typeof b.money === 'number' && isFinite(b.money)) sum += b.money;
    else partial = true;
  });
  return { money: hit ? sum : null, partial: partial };
}

/** 停止接水。**第二个有副作用**的调用（结束计费）。
 *  🔴 不自动重试：同一台设备可能不止一个人在用，重试可能停掉别人的水。
 *  🔴 **不弹二次确认**（2026-10-31 用户拍板：「结束」按一颗就走）。
 *     停水是**往安全方向**的动作 —— 每多一次点击，水就多流一会儿；
 *     而误点「结束」最多是这次少接一点，再点一次「接水」就行。
 *     防误触靠的是按钮位置（在「正在出水」条里，红色）和它只在这一条里出现。 */
async function wtStop() {
  const lv = WT.live;
  // 🔴 三种「什么都不发生」都是 bug（2026-11-08 用户：「为什么我这没反应」）：
  //    ① 连点两下，第二下被 WT.busy 吞掉 —— 这里改成自己的 `wtStopping`，
  //       不再借 busy：接水时 busy 是共享的，别的请求挂着就点不动停止，
  //       而水多流一秒都是钱。
  //    ② 本机没记着这次接水（在机器上按的 / 清过数据）—— 不能静默返回，
  //       要说清「这台不是从这个 App 开的，去机器上停」。
  //    ③ 平台回了 code 0 —— 那只是「请求收到了」，不是「水停了」。
  //       以前立刻写「已停止」并把条子收掉，等于替设备保证了一件我们
  //       证明不了的事。现在去核账单：真出账单才算结束。
  if (!lv || !lv.did) {
    toast('非本 App 启动，请在饮水机上按停止', 4000);
    return;
  }
  if (wtStopping) return;

  wtStopping = true;
  wtLiveHint = '';
  // 按钮自己变成「正在停…」、下面那行小字变成「正在发停止请求…」——
  // 都在 wtPaintLive 里，别在这里再写一遍文案（写两处必然有一处忘改）。
  wtPaintLive();
  try {
    const r = await api('/api/water/end', { did: lv.did });
    if (!r || !r.ok) {
      if (r && r.kind === 'auth') { wtExpire('device'); return; }
      toast(wtErrText(r && r.kind, r && r.error), 4000);
      return;                        // 没停成，按钮留在「停止」—— 别让用户以为停了
    }
    // 平台收下了。等账单：它是「这次接水真的结束」唯一能从服务端读到的证据。
    wtLiveHint = '停止请求已发出，等设备结束';
    wtPaintLive();
    const ended = await wtWaitEnd(lv, WT_END_WAIT);
    if (WT.live && WT.live.at === lv.at) {
      if (ended) {
        await wtLiveEnd('这次接水结束了，已按账单结算', lv);
      } else {
        // 没等到账单 ≠ 没停（记账会晚）。但也不能装作停了 ——
        // 说清「请求发出去了」，把「水还在流」的退路指出来，并且**留着那颗按钮**：
        // 账单真出来那一刻它会自己变回「接水」、顺手结算（见 wtLivePoll）。
        toast('停止请求已发出；仍在出水就在饮水机上按', 6000);
        wtLiveStartPoll();
      }
    }
  } catch (e) {
    toast('停止失败：' + e.message, 4000);
  } finally {
    wtStopping = false;
    wtPaintLive();
  }
}

/* ---- 免责声明：**积分任务**那一条路弹一次 ----------------------------
   文案在 index.html 里（照 WaterWidget 的 README / TaskRiskDialog 抄的）。
   🔴 每次进都弹等于逼人盲点「我知道了」，那这个提示就白写了 ⇒ 记一笔。
   🔴 也**不能**一进「功能」页就弹：那一页还有一卡通和办事入口，多数人不是
      为积分来的；而这一层是 `position:fixed; inset:0` 的全屏遮罩，会把底部
      导航一起盖住 —— 用户看到的是「点了没反应」，以为 App 卡死了。
      ⇒ 只挂在「一键完成」这个**真会动账号**的动作前面。
   🔴 0.38.0：**接水那条路已经不弹它了**（用户 2026-11-01：「点接水不要出
      弹窗提示了，太麻烦了」）。接水的风险改成卡里常驻一行 `#wtRisk`。
      这里保留是因为积分任务会被平台风控（扣分/冻结/限流），
      那是用户明确要求过的一次性告知，跟「接水会出水」不是一回事。 */
const WT_TERMS_KEY = 'wt.terms.ok';
/* 点了「知道了」要接着做的那件事（只在首次弹层时存在） */
let wtPending = null;

/** true = 已经读过，可以继续；false = 刚弹出来，等用户点「知道了」。 */
function wtNeedTerms(next) {
  if (store.get(WT_TERMS_KEY, false)) return true;
  wtPending = (typeof next === 'function') ? next : null;
  $('wtTerms').hidden = false;
  return false;
}

function wtTermsOk() {
  $('wtTerms').hidden = true;
  store.set(WT_TERMS_KEY, true);
  const f = wtPending;
  wtPending = null;
  if (f) f();
}

/** 进这一页。**先画缓存再探网** —— 每次进来都从空白开始等，是白等。 */
/* 开机预热（2026-11-16）
 *
 * 用户原话：「打开功能界面时经常会出现打开时内容不完整，一两秒后展开变成
 * 全部界面的问题，你看看能不能做一个打开 APP 时预加载其他常用页面的功能」。
 *
 * 根因不是画得慢，是**整页的显隐在等一次本机请求**：
 *   · 功能页的主体（`#waterOn`）要等 `/api/water/state` 才知道该不该露；
 *   · 校园页要等 `CAMPUS.state`，没拿到就先画「连接智慧门户」那张空壳。
 * 这两次都是**本机 bridge 的接口**（不是学校服务器），几十毫秒到几百毫秒，
 * 手机上还要加上 WebView 唤醒的时间 —— 那就是「先半截、后展开」。
 *
 * ⇒ 开机先把这几份状态拿回来存着，进页面时**先用存着的这份画完整的**，
 *   再让真实请求回来纠正。数据是旧的（最多几十秒）就先说旧的，
 *   但页面不会从半截跳成长条。
 */
let wtSnap = null;          // 上一次读到的 /api/water/state

/** 按一份登录状态把整页画成该有的样子。返回「有没有登录」。
 *  quiet=true：只画界面，不去拉余额/账单 —— 给预热那份用，
 *  真正的网络请求由紧接着的那次非 quiet 调用发，避免开机打两遍。 */
function wtApplyState(st, quiet) {
  const acc = (st && st.accounts) || {};
  WT.accounts = { device: acc.device || null, score: acc.score || null };
  if (!st || st.state === 'none' || st.state === 'broken') {
    WT.loginKind = '';
    wtShowOff();
    // 「存着但解不开」（换过手机 / 清过数据 / Keystore 换密钥）和「从没登录」
    // 长得一样，但该说的话不一样：前者重登一次就好，后者是第一次用。
    if (st && st.state === 'broken') {
      wtTip('保存的登录已失效（换手机或清除数据），重新登录即可', true);
    }
    return false;
  }

  // partial = 只登了其中一个账号。**照常显示能看的部分**，缺的那半在账号卡上说。
  if (Array.isArray(st.devices)) WT.devs = st.devices;
  wtShowOn();
  wtPaintDevs();          // 本机缓存，不用等网络
  wtPaintBal();           // 余额没有缓存，先画「没读到」，等下面那次结果
  wtPaintScore();         // 同上：先画「没读到」，别让格子空着像坏了
  wtPaintMissions();
  wtPaintBills();
  if (!WT.accounts.device) {
    // 设备账号才有余额/设备/账单；只登了积分账号时别去请求（会白报一个 auth 错）
    WT.balErr = '要用「设备登录」那个账号才能查余额和接水';
    WT.devErr = '';
    wtPaintBal();
    wtPaintDevs();
  }
  return true;
}

async function renderWater() {
  wtLoadLive();           // 「刚才你启动了 X」是本机记的，不用等网络
  wtPaintLive();
  wtPaintLast();          // 「刚才那次」只在本进程里有，切回来还在就还显示
  // 饮水余额那张小卡：先用手里有的数画一次，再让余额查询补。
  // 不 await —— 卡是入口，不该为一次余额查询挡住「接水」那一屏。
  paintMiniWallets();
  // 🔴 校园卡那张挪去「我的 → 账号管理」了，这里**不许再调 wxCardLoad**：
  //    完美校园单会话，一进页面就去查余额 = 把用户手机上的官方 App 顶下去。
  //    2026-11-24：电费小卡也删了（不属于慧生活），所以也不再调 cwStateRefresh。
  // 有会话就接着盯账单（切走时 switchTab 会停掉，回来这里再起）
  if (WT.live) wtLiveStartPoll();

  // 先拿开机预热那份把整页画出来（有的话）。没有就是第一次进——
  // 首屏那一屏本来就空着，下面照样会等真实结果。
  if (wtSnap) wtApplyState(wtSnap, true);

  let st;
  try {
    st = await api('/api/water/state');
  } catch (e) {
    // 手里有预热那份就留着它，别把已经画好的页面退回去说「读不到」。
    if (!wtSnap) {
      wtShowOff('unknown');
      wtTip('读不到登录状态：' + e.message, true);
    }
    return;
  }
  wtSnap = st;
  const on = wtApplyState(st, false);
  if (!on) return;
  if (WT.accounts.device) await wtLoad();
  await wtLoadExtras();
}

/** 余额设备之外的三块（积分 / 任务 / 消费记录）并行拉。
 *  并行不是图快：串行的话任务接口慢一点，账单就跟着晚三秒才出来。
 *  每块自己 catch，一块挂了不影响另外两块 —— 用户至少要看到能看的那部分。 */
async function wtLoadExtras(force) {
  // 🔴 2026-11-12：**不是切一次页面就重读一次**。
  //    用户原话：「饮水功能的积分你改成完成所有任务后刷新，而不是切一次页面
  //    刷新一次」。以前每次点「功能」tab 都会把这四块各打一次服务器
  //    （积分 / 任务 / 钱包 / 账单），来回切两下就是八次请求，而其中九成
  //    什么都没变。现在 30 秒内回到这一页只重画、不联网；点右上角那颗刷新
  //    才强制重读（它本来就是「现在去看一眼」的意思）。
  //    ⚠️ 跑任务的过程中本来就不读（见 wtLoadScore / wtLoadMissions）。
  //    ⚠️ 时间戳记在**跑完**之后，不是进去的时候：中间失败了一次
  //       （比如刚好断网），下次进来要还能重试，不能被自己刚记的时间挡住。
  //       `wtExtrasBusy` 是防连点 —— 手指快点两下 tab 只该打一批。
  if (!force && (wtExtrasBusy || Date.now() - wtExtrasAt < WT_FRESH_MS)) return;
  wtExtrasBusy = true;
  const jobs = [
    wtLoadScore().catch(() => {}),
    wtLoadMissions().catch(() => {}),
    // 兑换要的钱包端点。和积分同一个账号，所以一起拉；失败不影响别的块。
    wtLoadWallets().catch(() => {}),
  ];
  // 🔴 消费记录只认**设备账号**（1,1）。只登了积分账号时别去请求：
  //    打过去会被路由的守卫挡回来，`kind` 是 auth，而 `wtLoadBills` 见到
  //    auth 就弹「登录状态过期」—— 明明没过期，只是没登另一个账号。
  //    「没登这个账号」和「票过期了」在界面上必须是两句话。
  if (WT.accounts.device) {
    jobs.push(wtLoadBills(false).catch(() => {}));
  } else {
    WT.billErr = '要用「设备登录」那个账号才能看消费记录';
    WT.bills = [];
    WT.billsLoaded = false;
    wtPaintBills();
  }
  try {
    await Promise.all(jobs);
  } finally {
    // 这一批跑完才记时间戳（失败也算「刚问过」—— 每块自己会在界面上说来没读到，
    // 而用户真想再问一次，点右上角那颗刷新就行）。
    wtExtrasAt = Date.now();
    wtExtrasBusy = false;
  }
}

/** 点右上角刷新：这一页所有东西都重读一遍。 */
async function wtRefreshAll() {
  // 同上：没有设备账号时 `/home` 会回 auth，被当成「登录过期」弹卡。
  if (WT.accounts.device) {
    await wtLoad();
  } else {
    WT.bal = null;
    WT.balErr = '要用「设备登录」那个账号才能查余额和接水';
    wtPaintBal();
    wtPaintDevs();
  }
  // 用户点了刷新 = 「现在就看最新的」，这一下必须真的联网，
  // 不能被 wtLoadExtras 那个 30 秒的新鲜期挡掉。
  await wtLoadExtras(true);
}

/** 发短信验证码。🔴 失败不自动重试，换一张图让用户重新读。 */
async function wtSendSms() {
  if (WT.busy) return;
  const phone = $('wtPhone').value.trim();
  const graph = $('wtGraph').value.trim();
  if (!/^1\d{10}$/.test(phone)) { wtTip('手机号要 11 位数字', true); return; }
  if (!graph) { wtTip('先把图上的字填进去', true); return; }
  if (!WT.key) { wtTip('图形验证码没加载出来，点「换一张」', true); return; }

  WT.busy = true;
  $('wtSend').disabled = true;
  wtTip('正在发短信…', false);
  try {
    const r = await api('/api/water/sms', { phone, key: WT.key, graph });
    if (!r || !r.ok) {
      // 发短信这一步失败（图形码不对 / 手机号被限 / 平台改版）。
      reportProblem('water_bind', 'sms_' + (r && r.kind || ''), r && r.error, 'accounts');
      wtTip(wtErrText(r && r.kind, r && r.error), true);
      wtNewCaptcha();               // 图形验证码一次性，失败必须换
      return;
    }
    wtTip('短信已发送，请查看手机', false);
    wtCountdown(60);
    $('wtSms').focus();
  } catch (e) {
    wtTip('发短信失败：' + e.message, true);
  } finally {
    WT.busy = false;
    if (!WT.timer) $('wtSend').disabled = false;
  }
}

/** 用短信验证码换 token。🔴 失败**绝不自动重试**（红线）：错一次就换图。 */
/** 点了某一行的按钮：已登录就退出，没登录就展开表单登这个。 */
async function wtAccTap(kind) {
  if (WT.busy) return;
  const a = WT.accounts[kind];
  if (a) { await wtLogout(kind); return; }
  wtOpenLogin(kind);
}

/** 把登录表展开在**当前这一页**（不跳去「我的」）。
 *  「过期了，重登一次」和「第一次用，去登录」要落在同一个动作上 ——
 *  两处各写一份的话，总有一处会忘了带手机号或忘了换图。 */
function wtOpenLogin(kind) {
  WT.loginKind = (kind === 'score') ? 'score' : 'device';
  WT.key = '';                 // 换账号就换一张图，别用上一张的 key
  // 过期卡收起来：表单已经出来了，再摆一张「过期了」只会挤占屏幕
  WT.expired = false;
  $('wtExpired').hidden = true;
  if (typeof wtPaintAccounts === 'function') wtPaintAccounts();
  // 🔴 表单在「账号管理」页上，人却在「功能」页（过期卡就在那儿）。
  //    不切过去的话，点了「重登设备账号」屏幕上什么都不变 —— 2026-11-08
  //    用户原话：「点击前往设备登录应该直接跳转过去」。记住从哪来，
  //    登完送回去（见 wtLogin），别让人自己再找一遍。
  if (CUR_PAGE !== 'accounts') {
    WT.loginBack = CUR_PAGE;
    switchTab('accounts');
  }
  const box = $('waterOff');
  box.hidden = false;
  // 号码带出来：退出登录之后它还在（见 KEY.wtPhone），别让人再背一遍
  const phEl = $('wtPhone');
  if (phEl && !phEl.value.trim()) {
    phEl.value = WT.phone || store.get(KEY.wtPhone, '') || '';
  }
  $('wtLoginTitle').textContent = WT.loginKind === 'device' ? '登录设备账号' : '登录积分账号';
  // 一行说清「这个账号是干什么的」。原来这里还解释了一遍「用短信验证码、
  // 密码不用填」—— 表单上就三行、没有密码框，看得见，不用再说。
  $('wtLoginWhy').textContent = WT.loginKind === 'device'
    ? '管接水、余额和设备。短信验证码登录。'
    : '积分是另一个账号，也得单独登一次。';
  // 表单在页面上方，滚上去让人看见它出来了
  if (box && box.scrollIntoView) box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  wtNewCaptcha();
}

function wtCancelLogin() {
  WT.loginKind = '';
  WT.key = '';
  WT.loginBack = '';       // 取消了就别再「登完送回去」
  $('waterOff').hidden = true;
  $('wtSms').value = '';
  $('wtGraph').value = '';
  wtTip('', false);
  wtPaintAccounts();
  // 一个账号都没有的话，账号卡本来就空着 —— 把它顶上来当「首次使用」的说明
  if (!WT.accounts.device && !WT.accounts.score) wtShowOff();
}

async function wtLogin() {
  if (WT.busy) return;
  const kind = WT.loginKind || 'device';
  const phone = $('wtPhone').value.trim();
  const sms = $('wtSms').value.trim();
  if (!/^1\d{10}$/.test(phone)) { wtTip('手机号要 11 位数字', true); return; }
  if (!/^\d{4,8}$/.test(sms)) { wtTip('短信验证码是手机收到的那串数字', true); return; }

  WT.busy = true;
  $('wtLogin').disabled = true;
  wtTip('正在登录…', false);
  try {
    const r = await api('/api/water/login', { phone, sms, kind });
    if (!r || !r.ok) {
      // 慧生活登录失败。它最近改得勤（2026-11-06 那次「请升级最新版」），
      // 有上报才能看出是「版本墙」还是「码不对」还是「校验变了」。
      // ⚠️ 手机号和验证码都不报 —— 只报分类和平台自己说的话。
      reportProblem('water_bind', r && r.kind, r && r.error, 'accounts');
      wtTip(wtErrText(r && r.kind, r && r.error), true);
      wtNewCaptcha();
      $('wtSms').value = '';
      return;
    }
    WT.phone = r.phone || phone;
    // 记住号码，下次（包括退出登录以后）直接带出来
    store.set(KEY.wtPhone, WT.phone);
    WT.key = '';                  // 这张图用完了，下次登录要新的
    WT.loginKind = '';            // 表单收起来
    $('wtSms').value = '';
    $('wtGraph').value = '';
    wtTip('', false);
    clearInterval(WT.timer);
    WT.timer = 0; WT.cd = 0;
    $('wtSend').disabled = false;
    $('wtSend').textContent = '发送';
    // 🔴 登完**整页重画**，不是只画账号卡：补登积分账号后，任务列表会多出
    //    另一个平台的那一半，签到卡也可能才第一次能显示。只画账号卡的话，
    //    用户看到「已登录」却还是那几条任务，会以为没生效。
    //
    // 🔴 2026-11-08：人是从「功能」页点「重登」进来的，登完**直接送回去**，
    //    并且回去时重读这一页 —— 用户原话：「登录完成后应该直接刷新状态，
    //    不然还需要退出APP清后台再进来才能刷新状态」。
    //    送回去用 switchTab（它自己会调 renderWater），不自己改 hidden：
    //    改 hidden 不同步 CUR_PAGE / 底部高亮，返回键就指错地方了。
    const back = WT.loginBack || '';
    WT.loginBack = '';
    if (back && back !== 'accounts') {
      switchTab(back);           // renderWater 在里面，数据跟着重读
    } else {
      await renderWater();
    }
  } catch (e) {
    wtTip('登录失败：' + e.message, true);
  } finally {
    WT.busy = false;
    $('wtLogin').disabled = false;
  }
}

/** 启动一台饮水机。
 *  🔴 **唯一有副作用**的调用：真的会出水、真的会按用量扣钱。
 *  🔴 **什么都不弹**（2026-10-31 拍板不弹二次确认；2026-11-01 又把免责弹层也撤了：
 *     「点接水不要出弹窗提示了，太麻烦了」）。
 *     走过的两版理由都记在这儿，免得以后有人又「出于安全」加回去：
 *       · 二次确认问的是「会出水、会扣钱」—— 这是接水这件事的定义，
 *         问第二遍只是挡路；真正防误触的是**位置**（按钮只长在某一台设备那一行）
 *         和**即时反馈**（点完这一行立刻变成「正在出水 + 停止」）。
 *       · 免责声明原来是一次性全屏遮罩，但它挡住的恰恰是「第一次用水」那一下，
 *         而且「知道了」点完还是要接水 —— 它的作用是**告知**，不是**关卡**。
 *         ⇒ 改成卡里常驻的一行小字（`#wtRisk`），风险照旧写在用户眼前，
 *           只是不再拦着他。
 *     ⚠️ 积分任务的免责弹层**没撤**（wtRunAll 那条路）：那是会动账号的风控动作，
 *        用户明确要求过那一次告知，两者不是一回事。
 *  ⚠️ 参数 `name` 只用于提示文案，不参与请求。 */
/** 返回有没有真的出水（true / false）。
 *  🔴 返回值只给「碰一碰」用：它会在开始之前先把编号记进本机列表，
 *     好让「停止」有地方长；接都没接上的话那条空壳得撤掉。 */
async function wtStart(did, name) {
  if (WT.busy) return false;
  if (!did) { toast('没读到本机设备编号，请刷新'); return false; }
  const label = name || ('设备 ' + did);

  WT.busy = true;
  try {
    const r = await api('/api/water/start', { did });
    if (!r || !r.ok) {
      if (r && r.kind === 'auth') {
        WT.lastErr = '饮水机登录过期了，去「我的 → 账号管理」重登一次。';
        wtExpire('device'); return false;
      }
      // 业务错误逐条说清楚（欠费 / 没签约 / 没绑卡 / 没权限…），
      // 这些**不是**重试能救的，所以要停 4 秒让人读完。
      const txt = wtErrText(r && r.kind, r && r.error);
      WT.lastErr = txt;          // U107：学习助手要拿它说人话，不能只说「失败了」
      toast(txt, 4000);
      return false;
    }
    WT.lastErr = '';
    toast(r.msg || '已经启动了，接完自动结算', 3000);
    // 记下「你在本机点了启动」，提醒条要用它。
    // 🔴 这只是**本机记录**，不是服务端状态 —— /ui/app/master 没有
    //    「这台正在出水」这个字段，别把猜的说成读到的。
    WT.live = { did: did, name: label, at: Date.now() };
    store.set(WT_LIVE_KEY, WT.live);
    wtLiveHint = '';      // 新一轮开始，上一轮的「等设备结束」不许跟过来
    // 新一轮开始，「刚才那次」就该让位 —— 留着会让人以为这次已经结算过了
    WT.last = null;
    wtPaintLive();
    wtPaintLast();
    // 开始盯账单：人可能在机器上按结束，APP 得自己发现（见 wtLivePoll）
    wtLiveStartPoll();
    return true;
  } catch (e) {
    WT.lastErr = '启动失败：' + e.message;
    toast('启动失败：' + e.message, 4000);
    return false;
  } finally {
    WT.busy = false;
  }
}

/* ---------------- 碰一碰（0.52.0 v7） ----------------
 *
 * 用户 2026-11-10：「慧生活能 NFC 碰一碰直接开饮水机，看看能不能兼容」。
 *
 * 做的是同一件事，但**不是同一张卡**：
 *   · 机器上那张蓝环贴纸是支付宝 / 慧生活的，里面写着它们的地址。
 *     注册同一个 scheme 只会变成每次碰都弹「用哪个应用打开」，两家都变难用
 *     ⇒ **不抢注册**；但用户在我们的「碰一碰」里读到它时（2026-11-11），
 *     里面那句 `nfc.html?q=<编号>` 的编号是能用的 —— 直接当设备号接水，
 *     于是「碰一下出水」在两张贴纸上都成立，也不会跳去慧生活再登一次。
 *   · 手机当校园卡刷（机器直接读手机芯片）要学校的卡片密钥，而且 Android
 *     模拟不了水机读的那类卡 ⇒ 做不到。
 *   · 我们自己写一张 jct://water/<编号> 的贴纸贴上去。碰一下由系统按
 *     Manifest 里那个过滤器直接拉起 App，编号从 URL 进来落到这里。
 *     这张贴纸是**通用的**：谁装了这个 App，碰一下都能用自己的账号出水。
 *
 * 🔴 三条别踩：
 *   1. 编号只有两种来源，都要**认得死**：我们自己的地址（MainActivity.didOf
 *      已经把字符集卡死）、慧生活贴纸的 `ilife798.com/nfc.html?q=`（wtVendorCode，
 *      host 精确匹配）。其它卡读出来认不出就说不认识，**不猜**。
 *   2. 这台正在出水时不重复启动 —— 再 start 一次就是第二笔账。
 *   3. 读不到就把读到的原文摊给用户看。那是他唯一能反馈、我们唯一能定位的线索。
 */
function nfcApi() {
  return (window.AndroidNfc && typeof window.AndroidNfc.state === 'function')
    ? window.AndroidNfc : null;
}

/** 深链入口：贴纸把 App 拉起来之后落到这里。返回有没有认出设备编号。 */
/**
 * 从 jct://water/<设备号> 进来（碰卡，或者别人递来的一条链接）。
 *
 * `byTag` = 这一趟是不是**真的碰了卡**。原生那边只有拿到 NFC 标签对象
 * （`EXTRA_TAG`，别的应用伪造不出来）才回 true。
 *
 * 🔴 不碰卡的一律先问一句（0.52.0 v10）。这个入口是 exported 的：
 *    任何应用、任何网页都能 `jct://water/12345678` 把 App 叫起来。不问就开阀，
 *    等于给所有人一个「用他的账号、他的钱接水」的按钮 —— 人可能根本不在机器边上。
 *    碰卡那趟不问，因为「把手机贴上去」本身就是那个确认动作。
 */
window.__hytWater = function (raw, byTag) {
  const did = String(raw == null ? '' : raw).trim().slice(0, 64);
  if (!wtDevIdOk(did)) return false;
  switchTab('campus');
  if (byTag === true) {
    // 等换页那一下落位再启动：现在就塞进列表，用户看到的是刚滑到一半的
    // 页面里某一行突然变成「停止」。
    setTimeout(() => { wtNfcStart(did); }, 360);
    return true;
  }
  const known = (Array.isArray(WT.devs) ? WT.devs : [])
    .filter((d) => String((d && d.id) || '') === did)[0];
  const nm = (known && known.name) ? known.name : did;
  setTimeout(() => { wtNfcAsk(did, nm); }, 360);
  return true;
};

/**
 * 「有人递了个接水链接过来」时的确认框。
 *
 * 🔴 主按钮（接水）和取消必须并排放在同一个 `.sheetbtns` 里 —— 不塞进设备行、
 *    也不和删除类操作挨着（设计规范第 29 条）。这里两件事都有，但一个是
 *    「同意」一个是「不」，语义对等，并排是对的。
 */
function wtNfcAsk(did, name) {
  wtNfcOpenFlag = false;
  $('sheetBody').innerHTML =
    '<div class="sh-title">在这儿接水？</div>' +
    '<div class="sh-sub">' + esc(name) + '</div>' +
    '<div class="sheetbtns">' +
      '<button class="btn" id="wtNfcNo">取消</button>' +
      '<button class="btn primary" id="wtNfcYes">接水</button>' +
    '</div>';
  $('sheetMask').hidden = false;
  $('wtNfcNo').addEventListener('click', () => { closeSheet(); });
  $('wtNfcYes').addEventListener('click', () => {
    closeSheet();
    wtNfcStart(did);
  });
}

/** 认出一台机器之后：记进本机列表 → 滚到它 → 开始接水。 */
async function wtNfcStart(did) {
  if (WT.live && WT.live.did === did) { toast('这台正在接水'); return; }
  // 必须记进本机列表：开始之后那颗「停止」就长在这一行上，
  // 列表里没有它，用户连停都停不了。
  // 服务端名单里已经有的就不用再记一份 —— 记了会在名单里留一条「手动添加」的
  // 影子，哪天在慧生活里解绑了它还在。
  const known = (Array.isArray(WT.devs) ? WT.devs : [])
    .some((d) => String((d && d.id) || '') === did) || wtLocalDevs().indexOf(did) >= 0;
  if (!known) wtSaveLocalDev(did);
  wtPaintDevs();
  const row = wtDevRows().filter((d) => d.id === did)[0];
  wtScrollDev(did);
  const ok = await wtStart(did, row ? row.name : '');
  // 🔴 服务端不认这个编号（碰到的贴纸里那串号不是这台机器的设备号）时，
  //    刚才为了「停止」临时记下的那条要撤掉 —— 不然设备列表里会永远多一台
  //    「手动添加的饮水机」，点它还是同样的失败，用户只能自己猜着删。
  if (!ok && !known) { wtDropLocalDev(did); wtPaintDevs(); }
}

/** 把某一行滚到屏幕中间。找不到就算了 —— 设备列表可能还没读回来。 */
function wtScrollDev(did) {
  const box = $('wtDevs');
  if (!box) return;
  const b = Array.prototype.filter.call(
    box.querySelectorAll('[data-more]'), (x) => x.dataset.more === did)[0];
  if (b && b.scrollIntoView) b.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/** 读卡的弹层。开着的这一小段时间里，NFC 的标签都会先到我们这儿。
 *  🔴 用 `var` 不用 `let`：closeSheet 在文件更靠前的位置就要能安全地读它 ——
 *     `let` 在那行执行之前是 TDZ，一读就抛（和上面 wtPop 同一个理由）。 */
var wtNfcOpenFlag = false;

/** 「第一次用手机接水」要走的四步。只在**本机还没成功碰过**时摊开。
 *
 *  用户 2026-11-13：「点击碰一碰按钮后应该在上面显示出首次绑定云卡需要进行的
 *  操作，分步进行」。原话就是下面这四步，只是拆成了两句一行。
 *
 *  🔴 这四步里**只有第 2 步是我们做的**（读卡号），1/3/4 都要他离开这个页面去
 *     做别的事。所以第 2 步标成「现在这一步」—— 不标的话，用户看到四条并列的
 *     待办，会以为要一口气做完才能走。
 *  🔴 第 4 步不是「绑定完成」，是「以后怎么用」：绑完还得把手机贴到机器顶部
 *     （那一步机器要读到手机模拟的卡），拿开才停 —— 不写这句，他绑完回来
 *     贴上去以为坏了。
 */
var WT_NFC_DONE_KEY = 'hyt_wt_nfc_done';

function wtNfcSteps() {
  return [
    { t: '拿出学生卡，在饮水机上刷一次。' },
    { t: '学生卡贴到手机背面 NFC 区，读到卡号后复制', now: true },
    { t: '支付宝搜「慧生活798」→ 卡包 → 添加云卡，填姓名和卡号' },
    { t: '贴到饮水机顶部 IC 卡区接水，拿开即停' },
  ];
}

function wtNfcSheet(title, sub, steps) {
  wtNfcOpenFlag = true;
  const list = (steps && steps.length)
    ? '<ol class="sh-steps">' + steps.map((s) =>
        '<li' + (s.now ? ' class="now"' : '') + '>' + esc(s.t) + '</li>').join('') + '</ol>'
    : '';
  $('sheetBody').innerHTML =
    '<div class="sh-title">' + esc(title) + '</div>' +
    (sub ? '<div class="sh-sub">' + esc(sub) + '</div>' : '') +
    list +
    '<div class="wt-nfc-wait"><span class="wt-nfc-dot"></span>' +
      '<span>正在等卡…把手机背面贴紧机器上的读卡区</span></div>' +
    '<div class="sheetbtns"><button class="btn" id="wtNfcCancel">取消</button></div>';
  $('sheetMask').hidden = false;
  $('wtNfcCancel').addEventListener('click', () => {
    const api = nfcApi();
    if (api) api.stop('');
    wtNfcOpenFlag = false;
    closeSheet();
  });
}

/** 结果页。retry 给了就多一颗「再试一次」。 */
function wtNfcSay(head, sub, retry) {
  wtNfcOpenFlag = true;
  $('sheetBody').innerHTML =
    '<div class="sh-title">' + esc(head) + '</div>' +
    '<div class="sh-sub">' + esc(sub) + '</div>' +
    '<div class="sheetbtns">' +
      (retry ? '<button class="btn" id="wtNfcAgain">再试一次</button>' : '') +
      '<button class="btn primary" id="wtNfcDone">好</button>' +
    '</div>';
  $('sheetMask').hidden = false;
  if (retry) $('wtNfcAgain').addEventListener('click', retry);
  $('wtNfcDone').addEventListener('click', () => {
    wtNfcOpenFlag = false;
    closeSheet();
  });
}

/** 十六进制卡号 → 十进制字符串。
 *
 *  🔴 不用 `BigInt`：七个字节最大是 72057594037927935，早就出了 Number 的
 *     安全整数范围，而老 WebView 上 `BigInt` 不一定有。这里按位算：
 *     一次乘 16 加进位，卡号最多二十个十六进制位，跑不满一毫秒。
 */
function wtHexToDec(h) {
  const s = String(h == null ? '' : h).replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  if (!s) return '';
  const d = [0];                    // 十进制各位，低位在前
  for (let i = 0; i < s.length; i += 1) {
    let carry = parseInt(s[i], 16);
    for (let j = 0; j < d.length; j += 1) {
      const v = d[j] * 16 + carry;
      d[j] = v % 10;
      carry = Math.floor(v / 10);
    }
    while (carry > 0) { d.push(carry % 10); carry = Math.floor(carry / 10); }
  }
  while (d.length > 1 && d[d.length - 1] === 0) d.pop();
  return d.reverse().join('');
}

/** 芯片号（十六进制）→ 水机屏幕上显示的那串十进制。
 *
 *  🔴 是**字节倒序**，不是直接十六进制转十进制。2026-11-11 23:18 实机对拍：
 *     同一张一卡通，App 读到 `97 69 3B BA`（十六进制 `97693BBA`），
 *     水机屏幕上印的是 `3124455831` —— 正好是 `BA3B6997` 的值。
 *     机器把 UID 的最后一个字节当最高位（小端）。
 *     直接用直转那个数（2540256186）到机器上对不上，绑云卡也会失败。
 */
function wtCardNo(hex) {
  const up = String(hex == null ? '' : hex).replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  if (!up) return '';
  const b = [];
  for (let i = 0; i + 2 <= up.length; i += 2) b.push(up.slice(i, i + 2));
  if (up.length % 2) b.push('0' + up.slice(-1));   // 奇数位（不该出现）：凑成整字节，别把最后一位丢了
  return wtHexToDec(b.reverse().join(''));
}

/** 读到的是一张卡（一卡通 / 门禁卡 / 别的 M1 卡），不是饮水机贴纸。
 *
 *  屏幕那串号 = UID 字节倒序的十进制（见 wtCardNo 的实机对拍记录）。
 *  上面那行大字就是**机器上会显示的号**；下面那行是卡里原样的芯片号，
 *  留着好核对 —— 两个摆出来，用户一眼能看出对不对得上。
 *
 *  🔴 2026-11-13 用户实测：**把号填进支付宝小程序不算绑完**，
 *     小程序最后还要把卡贴到饮水机上刷一次，机器读到卡才认。
 *     那一步替不了：机器要亲眼看见这张卡的芯片，我们不在那条链路上。
 *     所以这里的文案必须把「哪一步能省、哪一步不能」说明白 ——
 *     光写「复制走去添加云卡」，用户照着做完还是接不了水，
 *     会以为是号读错了，然后一遍遍重新读卡。
 *
 *  🔴 卡号是**身份**，不是密码：谁拿到它，谁就能在支付宝里把这张卡绑成
 *     自己的云卡（绑完刷的是**他自己**的钱，不损卡主）。所以这里只显示、
 *     只在用户点了「复制」时才进剪贴板 —— **不进日志、不进上报、不落存储**。
 */
function wtNfcCard(hex) {
  wtNfcOpenFlag = true;
  const up = String(hex == null ? '' : hex).toUpperCase();
  const dec = wtCardNo(up);
  $('sheetBody').innerHTML =
    '<div class="sh-title">读到一张卡</div>' +
    '<div class="sh-sub">在支付宝「慧生活798」添加云卡时填入此号，' +
      '<b>最后把卡贴到设备上刷一次</b>即可。</div>' +
    '<div class="wt-cardno">' +
      '<div class="wt-cardno-k">机器上显示的号</div>' +
      '<div class="wt-cardno-v" id="wtCardDec">' + esc(dec) + '</div>' +
      '<div class="wt-cardno-k">芯片号（卡里读出来的）</div>' +
      '<div class="wt-cardno-v wt-cardno-dim">' + esc(up) + '</div>' +
    '</div>' +
    '<div class="sheetbtns">' +
      '<button class="btn" id="wtCardCopy">复制卡号</button>' +
      '<button class="btn primary" id="wtNfcDone">好</button>' +
    '</div>';
  $('sheetMask').hidden = false;
  // 这两颗都判一下空：模板里少一颗按钮不该让整段读卡流程抛异常 ——
  // 用户看到的现象会是「贴了卡没反应」，而我们连日志都拿不到。
  const doneBtn = $('wtNfcDone');
  if (doneBtn) doneBtn.addEventListener('click', () => {
    wtNfcOpenFlag = false;
    closeSheet();
  });
  const copyBtn = $('wtCardCopy');
  if (copyBtn) copyBtn.addEventListener('click', async () => {
    if (wtCopy(dec)) { toast('卡号已复制'); return; }
    // 复制不了就把号摊进输入框里长按选中 —— 跟「复制编号」同一个退路。
    await openInput('卡号', '长按选中后复制', '', '好', dec);
  });
}

/** 点「碰一碰」：读一张卡，认得出编号就接着接水。 */
function wtNfcOpen() {
  const api = nfcApi();
  if (!api) { toast('碰一碰要装 App 才能用'); return; }
  const st = api.state();
  if (st === 'nofc') { toast('这台手机没有 NFC'); return; }
  if (st === 'off') { toast('先在系统设置里把 NFC 打开'); return; }
  // 第一次用（这台手机还没成功碰过饮水机）才摊那四步。
  // 已经碰成功过的人每点一次都看一遍四步，是噪音 —— 他就想开个水。
  const first = !store.get(WT_NFC_DONE_KEY, false);
  wtNfcSheet('碰一碰饮水机',
    first
      ? '第一次接水，四步完成。'
      : '贴机器上的贴纸；学生卡贴上来也能读卡号。',
    first ? wtNfcSteps() : null);
  api.listen(30);
}

/** 碰到的是慧生活贴纸：认得出是哪台就直接接水，认不出就问一次再记住。
 *
 *  `code` = 贴纸里那串芯片序列号（wtVendorCode 取出来的 q）。
 */
async function wtNfcTag(code) {
  wtNfcOpenFlag = false;
  const bound = String(wtTagMap()[code] || '');
  if (wtDevIdOk(bound)) { window.__hytWater(bound, true); return; }
  const devs = wtDevRows();
  if (!devs.length) {
    // 设备列表还没读回来（或者一台都没绑）：这时没法问「是哪台」。
    wtNfcSay('这是饮水机的贴纸', '设备列表未读到，等它出来再碰一次', null);
    return;
  }
  // 🔴 第一次见这张贴纸，必须问。**不按「只有一台就当成那台」猜** ——
  //    猜错就是在他不在的那台机器上开阀，水白流、钱照扣。
  const pick = await openPick('这是饮水机的贴纸',
    '这台是列表中的哪一台？选定后碰一碰即可出水。',
    [{ items: devs.map((d) => ({ id: d.id, name: d.name || '手动添加的饮水机' })) }]);
  if (pick == null) return;          // 点了取消：当没发生过，不猜
  wtTagBind(code, pick);
  window.__hytWater(pick, true);
}

/** 点设备菜单里的「写一张卡」：把这张贴纸写成这台机器。 */
function wtNfcWrite(row) {
  const api = nfcApi();
  if (!api) { toast('写卡要装 App 才能用'); return; }
  const st = api.state();
  if (st === 'nofc') { toast('这台手机没有 NFC'); return; }
  if (st === 'off') { toast('先在系统设置里把 NFC 打开'); return; }
  wtNfcSheet('写一张贴纸', '空白 NFC 贴纸（NTAG213）贴手机背面');
  const r = api.write('jct://water/' + row.id);
  if (r !== 'ok') {
    wtNfcSay('写不了', r === 'deny'
      ? '这台设备的编号里有不能写进地址的字符。'
      : 'NFC 当前不可用，请到系统设置查看。', null);
  }
}

/** 原生读到一张卡。text 是卡上的原文（读不出内容时是 id: 开头的卡号）。 */
window.__hytNfc = function (raw) {
  const text = String(raw == null ? '' : raw).trim();
  wtNfcOpenFlag = false;
  // 🔴 先认「这是一张卡」，**在 wtNormDevice 之前**。
  //    原生读不出 NDEF 内容时兜底给的是 `id:<UID>`，而 wtNormDevice 会把
  //    `id:` 当键名剥掉、剩下纯字母数字，wtDevIdOk 一看「没斜杠」就放行 ——
  //    于是一卡通会被当成设备号去请求出水，必然报错（0.52.1 v3 之前都这样）。
  //    `id:` 是原生读卡时自己加的标记，没有任何设备号长这样 ⇒ 只要见到它，
  //    不管后面是什么，都**绝不**拿去开阀。
  const card = /^id:(.*)$/i.exec(text);
  if (card) {
    const hex = card[1].replace(/[^0-9A-Fa-f]/g, '');
    if (hex.length >= 6 && hex.length <= 20) { wtNfcCard(hex); return; }
    wtNfcSay('这个卡号读不懂',
      text ? ('读到的是：' + text.slice(0, 80)) : '卡上什么都没读到。',
      () => { wtNfcOpen(); });
    return;
  }
  const id = wtNormDevice(text);
  if (wtDevIdOk(id)) {
    // 碰成功过一次 ⇒ 以后点「碰一碰」不再摊那四步（见 wtNfcOpen）。
    store.set(WT_NFC_DONE_KEY, true);
    closeSheet();
    // 用户自己点的「碰一碰」、自己贴的卡 —— 这一趟不用再问。
    window.__hytWater(id, true);
    return;
  }
  // 机器上原来那张蓝环贴纸（2026-11-11）。它不是「别人的卡」，它**就是**
  // 这台饮水机：里面写着慧生活的地址，`q` 是那张贴纸芯片的序列号。
  // 这个号换算不出设备号（只有慧生活的服务器认这个对应关系），所以第一次
  // 碰见时问一句「是哪台」，记住之后一碰就出水。
  const vq = wtVendorCode(text);
  if (vq) {
    store.set(WT_NFC_DONE_KEY, true);
    closeSheet();
    wtNfcTag(vq);
    return;
  }
  // 认不出：把原文摊出来。裁到 80 字 —— 再长就不是能贴在机器上的东西了。
  wtNfcSay('这不是饮水机的卡',
    text ? ('读到的是：' + text.slice(0, 80)) : '卡上什么都没读到。',
    () => { wtNfcOpen(); });
};

/** 原生那边等超时了 / 开不起来。只有弹层还开着才说话（关掉之后就别再弹回来）。 */
window.__hytNfcEnd = function (why) {
  if (!wtNfcOpenFlag || $('sheetMask').hidden) return;
  // 开不起来（原生 enableReaderMode 抛了）也**必须说话**：
  // 不说的话这一屏就永远停在「正在等卡…」，用户会一直贴在机器上等。
  if (why === 'fail') {
    wtNfcSay('读卡没打开', '退出后重新进入；仍不行说明 NFC 被其他应用占用',
      () => { wtNfcOpen(); });
    return;
  }
  if (why !== 'timeout') return;
  wtNfcSay('没读到卡',
    '贴紧一点，停一秒；机器上没贴纸就写一张',
    () => { wtNfcOpen(); });
};

/** 写卡结果。几种失败分得清清楚楚 —— 用户下一步要做的事完全不同。 */
window.__hytNfcWrite = function (res) {
  wtNfcOpenFlag = false;
  const m = {
    ok: ['写好了', '贴到饮水机上，以后手机一碰就能接水。'],
    readonly: ['这张卡锁死了', '它是出厂写死的那种，换一张空白贴纸。'],
    small: ['这张卡装不下', '容量不够，换 NTAG213 或更大的。'],
    unsupported: ['这不是能写的贴纸', '可能是校园卡或门禁卡，不要写入。'],
    fail: ['没写进去', '把手机再贴紧一点重试；还不行就换一张。'],
  }[String(res || 'fail')] || ['没写进去', '请重新粘贴。'];
  wtNfcSay(m[0], m[1], null);
};

/** 退出登录。只清本机的 token，**不动**慧生活798 那边的登录态 ——
 *  我们没资格替用户在别人的平台上登出。 */
async function wtLogout(kind) {
  const one = (kind === 'device' || kind === 'score') ? kind : '';
  const name = one === 'device' ? '设备账号' : (one === 'score' ? '积分账号' : '登录');
  const ok = await askConfirm('退出' + name,
    one
      ? '仅退出当前账号。'
      : '仅退出本机当前账号。',
    '退出');
  if (!ok) return;
  try {
    await api('/api/water/logout', one ? { kind: one } : {});
  } catch (e) { /* 清不掉也要把界面切回去，别卡在「已登录」 */ }
  WT.key = '';
  WT.loginKind = '';
  if (one) {
    // 🔴 只退一格：另一个账号的数据原样留着。整套清掉的话，退积分账号会
    //    把余额和设备也变成「没读到」，而用户只是不想跑任务了。
    WT.accounts[one] = null;
    if (one === 'score') {
      WT.score = null; WT.scoreErr = '';
      WT.missions = []; WT.missionErr = ''; WT.missionSkipped = 0;
      WT.daily = null; WT.lanes = null; WT.laneErr = {};
      WT.run = {}; WT.running = false; WT.cur = '';
    } else {
      WT.bal = null; WT.balErr = ''; WT.devs = []; WT.devErr = '';
      WT.loadedAt = 0;
      WT.live = null; store.del(WT_LIVE_KEY);
      WT.last = null;
      wtPaintLive(); wtPaintLast();
    }
    clearInterval(WT.timer);
    WT.timer = 0; WT.cd = 0;
    $('wtSend').disabled = false;
    $('wtSend').textContent = '发送';
    // 号码留着（退出登录不清），下次点「登录」直接带出来
    $('wtPhone').value = WT.phone || store.get(KEY.wtPhone, '') || '';
    $('wtSms').value = '';
    $('wtGraph').value = '';
    await renderWater();
    return;
  }
  WT.bal = null; WT.balErr = ''; WT.devs = []; WT.devErr = '';
  WT.loadedAt = 0; WT.expired = false;
  // 0.24.0 的三块也要清：不清的话换个人登录，屏幕上还挂着上一个人的积分和账单
  WT.score = null; WT.scoreErr = '';
  WT.missions = []; WT.missionErr = ''; WT.missionSkipped = 0;
  WT.daily = null; WT.lanes = null; WT.laneErr = {};
  WT.run = {}; WT.running = false; WT.cur = '';
  WT.bills = []; WT.billErr = ''; WT.billsPage = 0; WT.billsMore = false;
  WT.billsLoaded = false;
  WT.accounts = { device: null, score: null };
  WT.live = null; store.del(WT_LIVE_KEY);      // 换账号了，上一个人接的水不关我事
  wtLiveStopPoll();                            // 轮询也得停，否则拿新账号去查旧会话
  WT.last = null;                              // 「刚才那次」也是上一个人的
  wtPaintLive();
  wtPaintLast();
  clearInterval(WT.timer);
  WT.timer = 0; WT.cd = 0;
  $('wtSend').disabled = false;
  $('wtSend').textContent = '发送';
  $('wtPhone').value = WT.phone || store.get(KEY.wtPhone, '') || '';
  $('wtSms').value = '';
  $('wtGraph').value = '';
  wtShowOff();
}

/* ---- 江财校园百科：2026-11-23 整栏删除 ----------------------------------
   用户原话：「校园百科那一栏直接删掉」。
   原来这里是一个底部 tab + 一张文档入口卡：正文维护在腾讯文档
   《江财校园百科》里（docs.qq.com/aio/DUHpVTFZDaGZrTkVt），App 只做成入口。
   现在连入口也不要了 —— 底部只剩 课表 / 学习 / 功能 / 我的。
   删掉的东西：WIKI_URL / WIKI_GROUPS / renderWikiPage / openWiki、
   index.html 里的 #page-wiki 和 data-tab="wiki"、TABS 里的 'wiki'。
   ⚠️ 文档链接本身没作废：要在浏览器里看，直接开
      https://docs.qq.com/aio/DUHpVTFZDaGZrTkVt
   ⚠️ CSS 里的 .wikihero / .wh-* / .wikigroup / .wcard / .wikilink
      暂时留着（没有使用者，不影响任何页面），下次清理死样式时一并删。
*/

/** 后台自动（0.50.0 v5）。
 *
 *  用户 2026-11-09：「让软件能够后台运行，每隔一段时间扫一次学习通」
 *  「每天自动做积分任务，不用一直待在这个页面」。
 *
 *  🔴 一句话说清它怎么工作：**到点才醒，跑完就睡**。
 *     不是常驻后台挂着（那样费电、占内存），而是设一个「几点该看一眼」，
 *     到点起来跑一两分钟，跑完就关。所以手机上不会一直挂着一条通知。
 *  🔴 两个开关**默认都是关的**。后台联网、替用户动账号，得他自己点。
 *  🔴 跑积分任务是真会动账号的（包括签到），中途不会弹确认 ——
 *     这一点必须在开关下面写出来，不能只藏在第一次的风险说明里。
 */
function autoCfg() {
  if (!CFG.auto || typeof CFG.auto !== 'object') CFG.auto = {};
  const a = CFG.auto;
  if (typeof a.cxOn !== 'boolean') a.cxOn = false;
  if ([60, 120, 240].indexOf(a.cxMin) < 0) a.cxMin = 120;
  if (typeof a.wtOn !== 'boolean') a.wtOn = false;
  return a;
}

const AUTO_CX_CN = { 60: '每小时', 120: '每 2 小时', 240: '每 4 小时' };

/** 未来某个时刻点，说成「15:40」/「明天 09:10」。取不到就给空串。
 *
 *  🔴 只说「大约」：JobScheduler 会把任务攒到它自己方便的维护窗口，
 *     实际可能晚几十分钟。写死一个精确时刻，用户会对表 —— 然后说它不准。 */
function autoClock(sec) {
  const t = Number(sec);
  if (!t) return '';
  const d = new Date(t * 1000);
  if (isNaN(d.getTime())) return '';
  // 已经过去的时刻不叫「下次」—— 那多半是任务被系统清掉了（链条断了）。
  // 这时给一句「还没排上」比给一个过去的钟点诚实。
  if (d.getTime() < Date.now() - 60_000) return '';
  const p = (n) => (n < 10 ? '0' : '') + n;
  const hm = p(d.getHours()) + ':' + p(d.getMinutes());
  const a = new Date();
  const same = a.getFullYear() === d.getFullYear() && a.getMonth() === d.getMonth()
            && a.getDate() === d.getDate();
  return same ? hm : ('明天 ' + hm);
}

/** 后台跑过的轮次（2026-11-14）。
 *
 *  用户：「点开有个按钮，再点开可以看历史的学习通和积分任务的后台进行记录，
 *  包括时间与完成度」。
 *
 *  🔴 默认**收起**：一夜能跑十几轮，全摊开会把「允许后台运行」那颗主按钮
 *     顶到屏幕外 —— 而那颗才是这一页唯一的动作。
 *
 *  🔴 百分比的分母是「开跑那一刻今天还能拿的分」（`c`），不是平台给的上限
 *     —— 平台根本没有这个字段。所以文案写「%」，不写「占上限」。见 bgWtInit。
 */
function autoHistHtml(list) {
  const rows = Array.isArray(list) ? list : [];
  if (!rows.length) {
    return '<div class="setlabel">运行记录</div>' +
      '<p class="tip note">暂无记录</p>';
  }
  const body = rows.slice(0, 40).map((it) => {
    const cx = it && it.k === 'cx';
    const d = Number(it && it.d) || 0;
    const b = Number(it && it.b);
    const a = Number(it && it.a);
    const diff = (isFinite(b) && isFinite(a)) ? (a - b) : null;
    const cap = Number(it && it.c) || 0;
    let val = String((it && it.w) || '');
    if (!cx && it && it.ok) {
      const pct = (diff !== null && cap > 0)
        ? Math.round(diff / cap * 100) : null;
      val = d + ' 项' +
        (diff !== null ? ' · ' + (diff >= 0 ? '+' : '') + diff + ' 分' : '') +
        (pct === null ? '' : ' · ' + pct + '%');
    }
    return '<div class="hs-row' + (it && it.ok ? '' : ' bad') + '">' +
      '<span class="hs-t">' + esc(cxMailWhen(it && it.t)) + '</span>' +
      '<b class="hs-k">' + (cx ? '学习通' : '积分') + '</b>' +
      '<span class="hs-v">' + esc(val) + '</span></div>';
  }).join('');
  return '<button class="hs-toggle" id="acHist" type="button" ' +
    'aria-expanded="false">运行记录 · ' + rows.length + ' 条' +
    '<i class="hs-caret"></i></button>' +
    '<div class="hs-list" id="acHistList" hidden>' + body + '</div>';
}

function openAutoSheet() {
  const a = autoCfg();
  const api0 = autoApi();
  let st = {};
  try { st = JSON.parse((api0 && api0.state()) || '{}'); } catch (e) { st = {}; }
  const canRun = !!(api0 && st.avail !== false);
  const word = [];
  // 每个开关**一行**：什么时候跑过、结果、下次大约几点。
  // 🔴 2026-11-13 用户：「底部一堆啰嗦的文字和重复的按钮」。
  //    以前是「学习通上次查是 3 分钟前，」「下次大约 23:27」分成两条 push，
  //    两行说的其实是同一件事，中间还夹着别的行 —— 读起来像流水账。
  if (a.cxOn) {
    let s = '学习通 · ';
    // 🔴 用「最近一次尝试」而不是「最近一次成功」（2026-11-16）。
    //    失败过一次之后面板原来写「未跑过 · 未连上」，而下面运行记录里明明白白
    //    躺着两条 18:08 / 18:23 —— 同一个弹层里两句话互相打脸。
    const when = st.cxLast || st.cxTry;
    s += when ? autoAgo(when) : '没跑过';
    if (st.cxWord) s += ' · ' + st.cxWord;
    word.push(s);
  }
  if (a.wtOn) {
    // 状态句里写「积分」不写「积分任务」：上面那颗开关已经叫全名了，
    // 这一行只回答「上次什么时候、结果怎么样」。多两个字就把这行推过 24 字。
    let s = '积分 · ';
    // 🔴 2026-11-16 用同一句话回答「今天做完没」（原来这块下面另起一行
    //    「今天未完成」，下面状态句又写「积分 · 未跑过」—— 三行都在说积分，
    //    用户原话「我让你把文案全面精简，精简在哪了」）。
    if (st.wtDoneToday) s += '今天已完成';
    else if (st.wtLast) s += autoAgo(st.wtLast);
    else s += '今天还没跑';
    if (st.wtWord) s += ' · ' + st.wtWord;
    word.push(s);
  }

  $('sheetBody').innerHTML =
    '<div class="sh-title">后台运行</div>' +
    (canRun ? '' : '<p class="tip note bad">仅手机版可用</p>') +
    '<div class="setrows">' +
      '<div class="setrow">' +
        '<span class="sk">学习通</span>' +
        '<button class="switch' + (a.cxOn ? ' on' : '') + '" id="acCx" role="switch" ' +
        'aria-checked="' + (a.cxOn ? 'true' : 'false') + '" aria-label="学习通"></button>' +
      '</div>' +
    '</div>' +
    '<div id="acCxBox"' + (a.cxOn ? '' : ' hidden') + '>' +
      // 「下次几点」放在这一行右边，而不是塞进下面的状态句 —— 状态句一长，
      // 用户读到的就是「这段字真多」，反而漏掉「今天做完没」。
      '<div class="setlabel">多久查一次' +
        (autoClock(st.cxNext)
          ? '<span class="sl-side">下次 ' + esc(autoClock(st.cxNext)) + '</span>'
          : '') +
      '</div>' +
      '<div class="seg flat" id="acCxSeg">' +
        [60, 120, 240].map((k) =>
          '<button class="seg-btn' + (k === a.cxMin ? ' on' : '') +
          '" data-min="' + k + '">' + AUTO_CX_CN[k] + '</button>').join('') +
      '</div>' +
    '</div>' +
    '<div class="setrows">' +
      '<div class="setrow">' +
        '<span class="sk">积分任务</span>' +
        '<button class="switch' + (a.wtOn ? ' on' : '') + '" id="acWt" role="switch" ' +
        'aria-checked="' + (a.wtOn ? 'true' : 'false') + '" aria-label="积分任务"></button>' +
      '</div>' +
    '</div>' +
    // 用户 2026-11-09：不要「每天几点」了 ——
    //   「会记忆当天的完成情况，没完成的话后台随时都能做，做完后当天就记为完成」。
    // 所以这里没有可选的钟点。「今天做完没」并进上面那行状态句（2026-11-16），
    // 这块不再单独占一行两行。
    (word.length ? '<p class="tip note acstate">' + word.map(esc).join('<br>') + '</p>' : '') +
    // 「开关开着」和「系统里真排上了」是两件事（2026-11-13）。
    // 被强行停止过、被系统清过、或者 ROM 自己的省电策略把任务扔掉，
    // 表现都是「开关亮着、后台从不动」。这一行把它说出来，并给一个
    // 立刻能自证的办法 —— 不然用户只能干等，等不到就以为功能是假的。
    (function () {
      if (typeof st.jobs !== 'string') return '';   // 旧版原生没有这个字段：别瞎判
      if (!a.wtOn && !a.cxOn) return '';
      const hasWt = /(^|,)(7102|7104)(,|$)/.test(st.jobs);
      const hasCx = /(^|,)(7101|7103)(,|$)/.test(st.jobs);
      const miss = (a.wtOn && !hasWt) || (a.cxOn && !hasCx);
      return miss
        ? '<p class="tip note bad">点「现在试一次」</p>'
        : '';
    })() +
    (canRun && st.notify === false
      ? '<p class="tip note bad">通知未开启，' +
        '<button class="linkbtn" id="acNotify">去开启</button></p>'
      : '') +
    // 「现在试一次」是**次要动作**，做成一行小字链接（2026-11-13）。
    // 用户原话：「底部一堆啰嗦的文字和重复的按钮，把按钮变成一个」——
    // 两颗一样大的按钮并排，看起来像「两个都要点」。这里只留一颗，
    // 试跑退成链接：它本来就是「现在就想看」的人才会点的东西。
    (canRun && a.wtOn
      ? '<p class="tip note acrun"><button class="linkbtn" id="acRunNow">' +
        '现在试一次</button></p>'
      : '') +
    autoHistHtml(st.hist) +
    '<div class="sheetbtns">' +
      '<button class="btn" id="acBat">允许后台运行</button>' +
    '</div>';

  $('sheetMask').hidden = false;

  const sw = (id, key) => {
    const b = $(id);
    if (!b) return;
    b.addEventListener('click', () => {
      // 🔴 打开「每天自己做积分任务」的这一下，就是用户在说「可以动我的账号」。
      //    风险说明必须**在这一下**摊开。2026-11-13 用户报「从来没自动跑过」，
      //    根因之一就是这里：那道门原来只有前台点「一键完成」才会弹，
      //    而后台那条路（bgWtInit）遇到没同意过只是静默 `skip:'terms'` ——
      //    它不弹层、不报错、不通知，只在面板底部写一行小字。
      //    用户开完开关就去等，等到的是「每小时醒一次、每次跳过、永远不动」。
      if (key === 'wtOn' && !a[key] && !store.get(WT_TERMS_KEY, false)) {
        const ok = wtNeedTerms(() => {
          a[key] = true;
          const w = autoPush();
          if (w) toast(w);
          autoRepaint();
          openAutoSheet();
        });
        if (!ok) return;       // 说明已经摊开；点了「知道了」才真的打开开关
      }
      a[key] = !a[key];
      // 打开任何一个后台开关时顺手要一次通知权限：不给的话，跑完一条都看不到，
      // 而用户会以为「它没跑」。这里要权限是用户点开关带出来的，不算打扰。
      const r0 = remindApi();
      if (a[key] && r0) {
        try { r0.ask(); } catch (e) { /* 老系统没有这个权限 */ }
      }
      const why = autoPush();
      if (why) toast(why);
      autoRepaint();
      openAutoSheet();
    });
  };
  sw('acCx', 'cxOn');
  sw('acWt', 'wtOn');

  if ($('acCxSeg')) {
    $('acCxSeg').querySelectorAll('.seg-btn').forEach((b) => {
      b.addEventListener('click', () => {
        a.cxMin = Number(b.dataset.min) || 120;
        const why = autoPush();
        if (why) toast(why);
        autoRepaint();
        openAutoSheet();
      });
    });
  }
  if ($('acNotify')) {
    $('acNotify').addEventListener('click', () => {
      const r1 = remindApi();
      if (r1) r1.ask();
      toast('开启通知后才收得到结果');
    });
  }
  if ($('acRunNow')) {
    $('acRunNow').addEventListener('click', () => {
      if (!api0) { toast('仅手机版可用'); return; }
      let why = '';
      try { why = String(api0.runNow('wt') || ''); }
      catch (e) { why = String((e && e.message) || e); }
      if (why) { toast(why); return; }
      toast('已排上，约半分钟开始', 3000);
      // 90 秒后自己重画一次：面板还开着的话，用户不用关掉再打开才看得到结果。
      // （这不是「定时刷新」，只在这一下之后触发一次。）
      setTimeout(() => {
        const m = $('sheetMask');
        if (m && !m.hidden) { try { openAutoSheet(); } catch (e) { /* 面板已经换了 */ } }
      }, 90000);
    });
  }
  if ($('acHist')) {
    $('acHist').addEventListener('click', () => {
      const box = $('acHistList');
      if (!box) return;
      box.hidden = !box.hidden;
      $('acHist').classList.toggle('open', !box.hidden);
      $('acHist').setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
    });
  }
  if ($('acBat')) {
    $('acBat').addEventListener('click', () => {
      if (!api0) { toast('仅手机版可用'); return; }
      // Java 那边会跳它认得的那个厂商页面，并回一句「到了那儿该点什么」。
      // 🔴 这句提示不能省：跳过去之后用户面对的是一个陌生页面，
      //    没有这句话他多半会退回来，然后以为「点了没用」。
      let tip = '';
      try { tip = String(api0.openBattery() || ''); } catch (e) { tip = ''; }
      if (tip) toast(tip, 4000);
    });
  }
}

// ------------------------------------------------------------------ 校历
/* 数据来源：学校发布的《2026–2027 学年校历》（学校官网转载的公开页面），关键日期逐条人工核对过。

   🔴 为什么写死在代码里，而不是每次去抓：
      ① 校历一个学年只变一次，天天去抓 364 天是白抓；
      ② 它是一张 3504×5096 的图片，没有结构化接口，抓回来也解析不出日期；
      ③ 抓不到的时候只能显示「没有校历」—— 把「没抓到」说成「没有」，
         正是红线 40 那种错。
      代价是每学年要改一次，所以只留 CAL_TERMS 一个入口。

   每周的起止是**算出来的**，不是抄的：第 1 周一定是周一
   （2026-09-07、2027-02-22 都核对过是星期一），第 n 周 = 开学 + (n-1)×7 天。
   拿它跟校历图上印的日期对过，19 周末正好是放假前一天。 */
const CAL_YEAR = '2026–2027';
const CAL_TERMS = [
  {
    name: '第一学期',
    start: '2026-09-07',        // 第 1 周的周一
    weeks: 19,
    holiday: { d: '2027-01-18', label: '寒假' },
    marks: [
      { d: '2026-09-05', e: '2026-09-06', t: '在校生、第二学士学位新生报到注册' },
      { d: '2026-09-07', t: '在校生开始上课' },
      { d: '2026-09-07', e: '2026-09-08', t: '新生（研究生、本科、专升本）报到注册' },
      { d: '2026-09-09', t: '专升本新生开始上课' },
      { d: '2026-09-14', t: '研究生新生开始上课' },
      { d: '2026-10-08', t: '本科新生开始上课' },
      // 这两条跨整学期，日期列改成「第几周」，比印两个日期好读
      { d: '2026-09-07', e: '2027-01-10', w: '1–18 周', t: '理论教学' },
      { d: '2027-01-11', e: '2027-01-17', w: '19 周', t: '考试周' },
      { d: '2027-01-18', t: '放寒假' },
    ],
  },
  {
    name: '第二学期',
    start: '2027-02-22',
    weeks: 19,
    holiday: { d: '2027-07-05', label: '暑假' },
    marks: [
      { d: '2027-02-22', e: '2027-02-23', t: '在校生报到注册' },
      { d: '2027-02-24', t: '开始上课' },
      { d: '2027-02-22', e: '2027-06-27', w: '1–18 周', t: '理论教学' },
      { d: '2027-06-28', e: '2027-07-04', w: '19 周', t: '考试周' },
      { d: '2027-07-05', t: '放暑假' },
    ],
  },
];

const calYmd = (d) => d.getFullYear() + '-' +
  String(d.getMonth() + 1).padStart(2, '0') + '-' +
  String(d.getDate()).padStart(2, '0');

/** 校历里哪个学期的日期条目是**收起**的（0.33.0）。
 *
 *  默认：当前学期展开、另一学期收起 —— 两学期全摊开是 14 条 = 721px，
 *  这一页可用只有 726（还要放头卡和脚注），必须滑。
 *
 *  `fold[i]` 存的是**用户手点之后的状态**（true=展开）。没点过就是
 *  `undefined`，回落到默认：当前学期展开、另一学期收起。
 *  存在内存里就够，这是「这一眼想不想看」，不是设置，没必要落盘。
 */
const CAL = { fold: {}, past: {} };

// 校历「开学前那几条」默认收起：现在是第 8 周，9.5 报到注册、9.7 开始上课
// 这些早过去了，却是列表最上面四条、占 150 多 px —— 真机 360×712 上
// 校历页正好差这 127px。收起不是删：点一下全回来。
const CAL_PAST_KEEP = 1;   // 第一个「今天及以后」的条目往上，再留一条做上下文
const calMd = (d) => (d.getMonth() + 1) + '.' + d.getDate();

/** 某个学期在今天处于什么阶段。三种：没开学 / 学期中 / 已放假。 */
function calState(term, today) {
  const s = parseYmd(term.start);
  const last = addDays(s, term.weeks * 7 - 1);
  const diff = Math.round((today - s) / 86400000);
  if (diff < 0) return { phase: 'before', toStart: -diff, s: s, last: last };
  const week = Math.floor(diff / 7) + 1;
  if (week > term.weeks) return { phase: 'after', over: diff - (term.weeks * 7 - 1), s: s, last: last };
  return {
    phase: 'in', week: week, s: s, last: last,
    wStart: addDays(s, (week - 1) * 7),
    wEnd: addDays(s, (week - 1) * 7 + 6),
  };
}

/** 今天「最该看」的那个学期：学期中优先，其次下一个要开的，最后是刚结束的。 */
function calCurrent(today) {
  let before = null;
  for (let i = 0; i < CAL_TERMS.length; i++) {
    const st = calState(CAL_TERMS[i], today);
    if (st.phase === 'in') return { term: CAL_TERMS[i], st: st };
    if (st.phase === 'before' && !before) before = { term: CAL_TERMS[i], st: st };
  }
  if (before) return before;
  const lastTerm = CAL_TERMS[CAL_TERMS.length - 1];
  return { term: lastTerm, st: calState(lastTerm, today) };
}

function renderCalendar() {
  const today = today0();
  const cur = calCurrent(today);
  const term = cur.term;
  const st = cur.st;
  const curIdx = CAL_TERMS.indexOf(term);

  $('calLab').textContent = CAL_YEAR + ' 学年 · ' + term.name;

  const wk = $('calWeek');
  const rng = $('calRange');
  const fill = $('calFill');
  const find = $('calFind');

  if (st.phase === 'in') {
    wk.textContent = '第 ' + st.week + ' 周';
    rng.textContent = calMd(st.wStart) + ' – ' + calMd(st.wEnd);
    fill.style.width = Math.round((st.week / term.weeks) * 100) + '%';
    const left = term.weeks - st.week;
    const days = Math.round((parseYmd(term.holiday.d) - today) / 86400000);
    const parts = [];
    if (left <= 0) parts.push('本周就是考试周');
    else if (left === 1) parts.push('下周就是考试周');
    else parts.push('距考试周还有 ' + left + ' 周');
    if (days > 0) parts.push(term.holiday.label + '还有 ' + days + ' 天');
    find.textContent = parts.join(' · ');
  } else if (st.phase === 'before') {
    // 别把「还没开学」显示成「第 1 周」—— 那是拿一个假数字冒充事实
    wk.textContent = '还没开学';
    rng.textContent = calMd(st.s) + ' 开始';
    fill.style.width = '0%';
    find.textContent = '还有 ' + st.toStart + ' 天开学 · ' +
      term.name + '共 ' + term.weeks + ' 周';
  } else {
    wk.textContent = '已放假';
    rng.textContent = calMd(st.last) + ' 结束';
    fill.style.width = '100%';
    find.textContent = term.name + '已结束 ' + st.over + ' 天 · 下一学期见下方';
  }

  // 两个学期都列出来：在读的那个在前，另一个在后 —— 顺序跟着时间走，
  // 不因为「哪个是当前学期」而调换，否则用户每次都要重新找。
  //
  // 0.33.0：**非当前学期默认收起**（点标题展开）。
  // 两个学期全摊开是 14 条 = 721px，一页 933、可用只有 726 —— 必须滑。
  // 收起以后当前学期 9 条 + 两个学期头 = 约 490，一屏装得下。
  // 🔴 收起的那个学期只显示「几号到几号」，不显示任何日期条目 ——
  //    要看得点一下，这是用户自己的选择。
  let html = '';
  for (let i = 0; i < CAL_TERMS.length; i++) {
    const t = CAL_TERMS[i];
    const ts = calState(t, today);
    // 当前学期默认展开（除非用户点过收起），另一个默认收起。
    // 🔴 `CAL.fold[i]` 存的是「用户手点之后的状态」：一旦点过就以它为准，
    //    没点过才回落到默认。别拿「和默认反着来」当语义 —— 那样第一次点
    //    收起会变成「再点还是收起」（实测：第二个学期永远展不开）。
    const open = (CAL.fold[i] === undefined) ? (i === curIdx) : CAL.fold[i];
    html += '<button class="calsec tap" data-cali="' + i + '" aria-expanded="' +
      (open ? 'true' : 'false') + '">' +
      '<h2>' + esc(t.name) + '</h2>' +
      '<span>' + calMd(ts.s) + ' – ' + calMd(ts.last) + '</span>' +
      '<svg class="rowico calchev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>' +
      '</button>';
    if (!open) continue;
    // 先数一数「今天之前」有几条 —— 收起来的是它们，不是删。
    let firstUp = t.marks.length;
    for (let j = 0; j < t.marks.length; j++) {
      const m = t.marks[j];
      const md = parseYmd(m.d);
      const me = m.e ? parseYmd(m.e) : md;
      if (me >= today) { firstUp = j; break; }
    }
    const hide = Math.max(0, firstUp - CAL_PAST_KEEP);
    const showPast = !!CAL.past[i];
    html += '<ul class="caltl">';
    if (hide > 0) {
      html += '<li class="calpast"><button class="calpast-btn" data-calpast="' + i +
        '" aria-expanded="' + (showPast ? 'true' : 'false') + '">' +
        (showPast ? '收起开学前那几条' : '前面还有 ' + hide + ' 条（开学前）') +
        '<svg class="rowico calchev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>' +
        '</button></li>';
    }
    // 「下一件事」只认**开始日期在今天或以后**的第一条。
    // 不能拿「结束日期」判 —— 理论教学那条跨整学期，用它判会一直霸占高亮。
    let marked = false;
    for (let j = 0; j < t.marks.length; j++) {
      const m = t.marks[j];
      if (j < hide && !showPast) continue;
      const md = parseYmd(m.d);
      const me = m.e ? parseYmd(m.e) : md;
      let cls = '';
      if (me < today) cls = ' past';
      else if (!marked && md >= today) { cls = ' next'; marked = true; }
      const lab = m.w || (m.e && m.e !== m.d ? calMd(md) + '–' + calMd(me) : calMd(md));
      html += '<li class="' + cls.trim() + '"><span class="d">' + esc(lab) +
        '</span><span class="t">' + esc(m.t) + '</span></li>';
    }
    html += '</ul>';
  }
  $('calBody').innerHTML = html;
}

// ------------------------------------------------------------------ 校园（智慧门户）
/*
 * 这一页装的是**智慧门户**（上游学校门户站）的东西，跟教务系统是两套账号：
 *   · 密码不一样（实测自助服务 9 位、门户 10 位）
 *   · 登录要算一道**算术验证码**，而且**错 5 次锁号**
 *
 * 三条硬规矩：
 *   1. **绝不自动登录、绝不 OCR 验证码** —— 锁号是用户自己的损失，省那 5 秒不值。
 *   2. 连一次由用户自己输；之后靠 CASTGC（CAS 的「身份证」）静默换票，
 *      门票（customsid）过期也不用重输密码。实测 CASTGC 撑不过 7.2 小时，
 *      但只要在失效前用一次就会续期 —— 「偶尔打开一次」的人基本不会掉线。
 *   3. 过期就老实说「要重新登录」。🔴 **不许**把「没读到」显示成「没有数据」：
 *      余额读不到时显示「—」而不是「0.00 元」—— 后者会让人以为钱没了。
 */

/** 学习通的课程页。
 *
 *  为什么是「送过去」而不是「读回来」：它的作业/考试没有一次性拿全的接口，
 *  藏在每门课的 iframe 里，爬一轮 20 多次请求、15 秒起步；超星一改版就
 *  静默返回 0 条。一个「可能读不到」的提醒比没有提醒更危险。
 *  用系统浏览器打开，登录一次之后 cookie 长期有效，不用每次输密码。
 */
const CX_HOME = 'https://mooc2-ans.chaoxing.com/mooc2-ans/visit/interaction';

const CAMPUS = {
  state: null,     // null=还没问过 / 'none' 没连 / 'ok' 已连 / 'expired' 过期了
  user: '',
  saved: false,    // 本机存着门户密码 ⇒ 过期重登只需算一道验证码
  savedUser: '',   // 存的是哪个学号的密码（只回学号，密码永远不出后端）
  bal: null,       // null = 没读到（**不是 0 元**）
  rows: [],
  total: 0,
  apps: [],
  open: false,     // 明细展开着没有
  busy: false,
  at: 0,           // 这批数据是什么时候拿到的（unix 秒）。0 = 不知道
  fromCache: false,// 是不是从本机读出来的
  // 刚清过缓存：在用户**自己**点进校园页之前，不许自动去取（见 clearLocalCaches）
  noAuto: false,
};

/* ---------------- 校园页的本地缓存 ----------------
 *
 * 用户的原话：
 *   「一些不需要太强即时性的信息（比如消费记录）也存到本地，
 *     只有在看校园卡余额之类的需要即时更新的东西的时候才需要访问门户」
 *
 * 所以分两类：
 *   · **消费记录 / 办事入口** —— 几小时前的和现在的没有区别，存本机，
 *     进页面**一个门户请求都不打**。
 *   · **余额** —— 随时会变，必须联网。但「必须联网」不等于「进页面就联网」：
 *     进来先显示上次那个数并写明「更新于 X」，用户点刷新才真去问。
 *
 * 这样还有一个副作用，是更重要的：**门户过期不再是灾难**。
 * CASTGC 撑不过 7.2 小时（学校那边的硬限制，改不了），
 * 以前一过期整块内容就消失；现在过期只是「余额可能不准」，
 * 消费记录和 19 个办事入口照常能用。
 */
/* 缓存「第几代」。清一次缓存就 +1，正在飞的请求回来看见代数变了就不许写回。
 *
 * 🔴 2026-11-12 踩到的：开机时那一批取数还没回来，用户点「清除本机缓存」，
 *    数据随后到达又把 zt.card / zt.apps / zt.notice 写了回去 ——
 *    按钮看着点了，实际等于没清（判据 check_cache [10] 偶发红，就是这么来的：
 *    单独跑 3 次，2 次红 1 次绿，取决于那次请求有没有在 1200ms 内回来）。
 *    cancelPrefetch() 只停「预取」，停不了已经在路上的那一个。 */
let CACHE_GEN = 0;

function cpCacheSave() {
  const at = CAMPUS.at || Math.floor(Date.now() / 1000);
  try {
    store.set(KEY.card, {
      user: CAMPUS.user, at: at, bal: CAMPUS.bal,
      rows: CAMPUS.rows, total: CAMPUS.total,
    });
    store.set(KEY.apps, { user: CAMPUS.user, at: at, apps: CAMPUS.apps });
  } catch (e) { /* 存不下不影响使用 */ }
}

/** 从本机读回来。**同一个学号才算数** —— 换人登录时必须重拿，
 *  否则会把上一个账号的消费记录摆给下一个人看。 */
function cpCacheLoad() {
  const c = store.get(KEY.card, null);
  const a = store.get(KEY.apps, null);
  let got = false;
  if (c && Array.isArray(c.rows) && (!c.user || !CAMPUS.user || c.user === CAMPUS.user)) {
    CAMPUS.bal = typeof c.bal === 'number' ? c.bal : null;
    CAMPUS.rows = c.rows;
    CAMPUS.total = c.total || 0;
    CAMPUS.at = c.at || 0;
    got = true;
  }
  if (a && Array.isArray(a.apps) && a.apps.length &&
      (!a.user || !CAMPUS.user || a.user === CAMPUS.user)) {
    CAMPUS.apps = a.apps;
    if (!CAMPUS.at) CAMPUS.at = a.at || 0;
    got = true;
  }
  CAMPUS.fromCache = got;
  return got;
}

/** 本机有没有能显示的东西（决定「过期」是整块藏起来、还是只加一条提示）。 */
function cpHasData() {
  return CAMPUS.rows.length > 0 || CAMPUS.apps.length > 0 || CAMPUS.bal != null;
}

/* ---------------- 消费小结（0.9.0）----------------
 *
 * 🔴 这个函数最难的地方不是算数，是**说清楚这份数据覆盖到哪儿**。
 *    门户那个接口一页 12 条、最多翻 3 页 ⇒ 手里只有最近 33 笔。
 *    这个月要是刷了 50 次，我们只看到 33 条；把「33 条里的合计」说成
 *    「本月一共」就是编数字。
 *
 *    判断办法：数据里**最早那一笔**早于本月 1 日 ⇒ 本月的记录从月初就有，
 *    统计是完整的；否则只能说「从 X 月 X 日算起」。
 *
 * 🔴 日均只在完整时给。被截断的时候连「这几天花了多少」都不知道，
 *    除出来的数只会误导人 —— 宁可不给。
 */
function yktYM(t) {
  const m = /^(\d{4})-(\d{2})/.exec(String(t || ''));
  return m ? m[1] + '-' + m[2] : '';
}

function yktStats() {
  // 只算支出。充值/补助是正数，混进「花了多少」里就全错了。
  const all = (Array.isArray(CAMPUS.rows) ? CAMPUS.rows : [])
    .filter((r) => r && r.time && Number(r.amount) < 0);
  if (!all.length) return { empty: true };

  const now = new Date();
  const ym = now.getFullYear() + '-' + pad2(now.getMonth() + 1);
  const month = all.filter((r) => yktYM(r.time) === ym);
  if (!month.length) return { empty: true };

  let total = 0;
  let maxRow = month[0];
  const byPlace = {};
  month.forEach((r) => {
    const a = Number(r.amount);
    total += -a;
    if (a < Number(maxRow.amount)) maxRow = r;
    const p = String(r.place || '').trim();
    if (p) byPlace[p] = (byPlace[p] || 0) + 1;
  });

  const earliest = all.reduce((a, b) => (String(b.time) < String(a.time) ? b : a), all[0]);
  const full = String(earliest.time).slice(0, 7) < ym;
  const day = now.getDate();

  let topPlace = '';
  let topN = 0;
  Object.keys(byPlace).forEach((p) => {
    if (byPlace[p] > topN) { topN = byPlace[p]; topPlace = p; }
  });

  return {
    empty: false,
    full: full,
    count: month.length,
    total: total,
    avg: full && day > 0 ? total / day : 0,
    // 只去过一次不算「常去」，说了等于没说
    topPlace: topN >= 2 ? topPlace : '',
    topN: topN,
    maxAmt: -Number(maxRow.amount),
    maxPlace: String(maxRow.place || ''),
    since: String(earliest.time).slice(5, 10),
  };
}

/** 校园服务（二级页）。**只做一件事**：把原先折在功能页里的那一块露出来，
 *  然后照旧画门户那一半。
 *  🔴 `#cpMoreBox` 自己的 `hidden` 是**进页面才去掉**的 —— 它不是折叠开关了，
 *     而是「这一页有没有准备好」的记号；留在 HTML 里是为了让初始状态
 *     （页面还没进过）不闪一下半屏内容。 */
function renderServices() {
  const box = $('cpMoreBox');
  if (box) box.hidden = false;
  renderCampus();
  // 缴费那一格的小字是「欠 800.00」，得知道本机有没有登录态。
  // 60 秒节流在 cwStateRefresh 里 —— 切进切出这一页很频繁，不必每次都读。
  if (typeof cwStateRefresh === 'function') cwStateRefresh(false);
}

/* ==================================================================
   生活页（2026-11-24 U67 起）
   ------------------------------------------------------------------
   「功能」改名「生活」，整页是一张张小组件卡：慧生活798 / 住理生活。
   每张卡在 LIFE_WIDGETS 里登记一项，卡片、显隐、+组件 面板自动跟上。
   ================================================================== */
/* ============== 住理生活（洗澡热水）小组件（2026-11-24 U73）==============
 *
 * 记设备二维码、开关热水、记花费，都收在这一张卡里。
 * 开关水走蓝牙直连水表：连表 → 握手 → 服务端下单 → 写指令 → 回帧确认。
 * 🔴 每一步之间的签名指令由服务端生成，手机只负责把 hex 写进表、把回帧交回去。
 * 🔴 存的是二维码**原文**，不编自己的编号：用户随时能看见、复制；住理哪天换了
 *    编号规则，我们存的东西也不会变成无法解释的废数据。
 */

/** 记下来的设备（只用本机，不上传）。 */
function zlDevs() {
  const v = CFG.zlDevs;
  if (!Array.isArray(v)) return [];
  return v.filter((d) => d && typeof d === 'object' && String(d.raw || '').trim());
}

function zlSaveDevs(arr) {
  CFG.zlDevs = arr.slice(0, 6);
  try { store.set(KEY.settings, CFG); } catch (e) { /* 存不了不影响显示 */ }
}

/** 二维码里是链接吗。是就直接开，不是就只能复制。 */
function zlIsUrl(raw) {
  return /^https?:\/\//i.test(String(raw || '').trim());
}

/** 自动起个名字：链接取最后一段路径，纯文本取前 12 个字。 */
function zlAutoName(raw) {
  const s = String(raw || '').trim();
  if (zlIsUrl(s)) {
    try {
      const u = new URL(s);
      const bits = String(u.pathname || '').split('/').filter(Boolean);
      const tail = bits.length ? bits[bits.length - 1] : u.hostname;
      return String(tail || u.hostname).slice(0, 12) || '洗澡设备';
    } catch (e) { /* 落到下面 */ }
  }
  return s.replace(/\s+/g, '').slice(0, 12) || '洗澡设备';
}

function zlDevName(d) {
  return String((d && d.name) || '').trim() || zlAutoName(d && d.raw);
}

/** 账本。金额只保留两位，坏数据直接滤掉 —— 一处 NaN 会让合计变成 NaN。 */
function zlSpend() {
  let v = [];
  try { v = store.get(KEY.zlSpend, []) || []; } catch (e) { v = []; }
  if (!Array.isArray(v)) return [];
  return v.filter((x) => x && isFinite(Number(x.amt)) && Number(x.amt) > 0);
}

function zlSpendPush(amt, dev) {
  const arr = zlSpend();
  arr.unshift({
    at: Math.floor(Date.now() / 1000),
    amt: Math.round(Number(amt) * 100) / 100,
    dev: String(dev || '').slice(0, 20),
  });
  try { store.set(KEY.zlSpend, arr.slice(0, 200)); } catch (e) { /* 存不了不影响显示 */ }
}

/* ---- 正在供水的那一次（1.3.15）----------------------------------------
 *  🔴 这一组函数存在的理由只有一个：**能复原**。
 *     住理只允许关「本 App 本次开的」那一单，唯一凭据是 isn。
 *     isn 一丢，那笔水就关不掉，只能等它自己结束 —— 钱还在走。
 *     所以规矩是：isn 一下来就落盘，关水确认成功才删。
 */
function zlLive() {
  const v = store.get(KEY.zlLive, null);
  if (!v || !v.deviceId || !v.isn) return null;
  return v;
}

function zlLiveSet(v) {
  if (v) store.set(KEY.zlLive, v);
  else store.del(KEY.zlLive);
}

/** 码里的设备号：`https://uc-zhuli.whxinna.com/?d=2164` → `2164`。
 *  认不出来返回空串 —— 那种码走老的「打开这一页」，不硬猜。 */
function zlDevId(d) {
  const raw = String((d && d.raw) || '').trim();
  const m = raw.match(/[?&]d=(\d+)/i);
  if (m) return m[1];
  if (/^\d{3,12}$/.test(raw)) return raw;
  return '';
}

/** 流程里那一句进度话。存在 ZL 上：弹层被重画时还能接上。 */
function zlProg(text, bad) {
  ZL.prog = String(text || '');
  ZL.progBad = !!bad;
  // 🔴 2026-11-28：记下时间，结论性的进度提示只显示一小会儿，
  //    免得下次打开弹层还挂着上一次开水的「没出水」红字。
  ZL.progAt = ZL.prog ? Date.now() : 0;
  const el = $('zlProg');
  if (!el) return;
  if (!ZL.prog) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'zl-prog';
    return;
  }
  el.hidden = false;
  el.textContent = ZL.prog;
  el.className = 'zl-prog' + (ZL.progBad ? ' bad' : '');
}

/** 发一条住理接口，失败就抛 —— 这条链上不允许任何一步「安静地继续」。
 *
 *  U79：住理的 session 会过期（真机报 `login_timeout`）。过期时先用本机加密
 *  存着的账号密码**静默续一次**再重试；续不上才把错误抛给调用方。
 *  🔴 只重试一次（`__rt`），避免服务端一直拒时打成死循环。
 */
async function zlNeed(path, body) {
  let r = null;
  try {
    r = await api(path, body);
  } catch (e) {
    throw new Error((e && e.message) || '网络不通');
  }
  if (!r || !r.ok) {
    const msg = (r && r.error) || '住理没回话';
    if (/login_timeout|登录(已)?(过期|超时)/i.test(msg) && !(body && body.__rt)) {
      if (await zlRelogin()) {
        const b2 = Object.assign({}, body || {});
        b2.__rt = 1;
        return zlNeed(path, b2);
      }
    }
    throw new Error(msg);
  }
  return r;
}

/** 会话过期时静默续一次。返回 true = 续上了，可以重试原请求。 */
async function zlRelogin() {
  const now = Date.now();
  if (ZL.reloginAt && now - ZL.reloginAt < 20000) return false;  // 防连点
  ZL.reloginAt = now;
  let r = null;
  try { r = await api('/api/zl/relogin', {}); } catch (e) { return false; }
  if (r && r.ok && r.session) {
    zlSetSess(r.session);
    ZL.needLogin = false;
    zlProg('住理登录过期，已经自动续上');
    return true;
  }
  if (r && r.needLogin) {
    zlSetSess(null);
    ZL.needLogin = true;
  }
  // 住理要图形验证码（U86）：**不许再自动重试** —— 每一次都是「需要进行验证」，
  // 重试只会把风控拖得更紧。把冷却拉长到 5 分钟，交给用户手动登一次。
  if (r && (r.needCaptcha || r.kind === 'captcha')) {
    ZL.needLogin = true;
    ZL.reloginAt = Date.now() + 5 * 60000;
  }
  return false;
}

/** 退出住理：本机会话、账单缓存、加密存的密码一起清（换人用这台手机不残留）。 */
function zlLogout() {
  zlSetSess(null);
  try { store.del(KEY.zlBills); } catch (e) { /* 清不掉也不挡退出 */ }
  try { api('/api/zl/logout', {}); } catch (e) { /* 清密码失败也只能这样 */ }
  ZL.needLogin = false;
}

/** 点设备上的那颗按钮：开 / 关，二选一。 */
function zlGoDev(d) {
  const devId = zlDevId(d);
  // 码里没有设备号（不是住理的表）→ 老规矩：能开就开那一页，不能开就复制。
  if (!devId) { zlOpenDev(d); return; }
  const live = zlLive();
  if (live && live.deviceId === devId) { zlWaterStop({}); return; }
  zlWaterStart(d);
}

/**
 * 下单。`net_type` 是住理的「支付渠道」，各校项目配的不一样：
 * FlandreSY（MIT）用 4，我们这台表上 4 被服务端回
 * 「蓝牙消费不支持该支付渠道」（2026-11-24 真机两次）。
 * ⇒ 按候选顺序试，成功一次就把渠道记下来，下次直接用，不再从头试。
 *
 * 🔴 被服务端拒的尝试**不会建单**，所以不会重复扣费；
 *    一旦拿到 app_bytes 立刻停 —— 后面写表失败由上层关水收尾。
 * 🔴 4 永远排第一：它是开源实现验证过的顺序，别一上来就试偏门值。
 */
async function zlOrderTry(sess, devId, isn) {
  let first = 4;
  try {
    const v = Number(store.get(KEY.zlNetType, 4));
    if (v > 0) first = v;
  } catch (e) { first = 4; }
  const all = [4, 3, 1, 2, 5];
  const list = [first].concat(all.filter((n) => n !== first));

  let last = null;
  let channelErr = null;
  for (let i = 0; i < list.length; i++) {
    if (i > 0) zlProg('⑤ 正在换第 ' + (i + 1) + ' 种支付渠道…');
    try {
      const od = await zlNeed('/api/zl/order',
        { session: sess, isn: isn, deviceId: devId, netType: list[i] });
      if (od && od.appBytes && od.orderId) {
        try { store.set(KEY.zlNetType, list[i]); } catch (e) { /* 存不了下次再试 */ }
        return od;
      }
      last = new Error('下单后没拿到启动指令');
    } catch (e) {
      last = e;
      const msg = String((e && e.message) || '');
      if (!channelErr && /支付渠道/.test(msg)) channelErr = e;
      // 只有「渠道不对」才值得换个值再试；网络错、登录过期、参数错换渠道也没用。
      if (!/支付渠道/.test(msg)) break;
    }
  }
  // 全是渠道问题就抛第一条 —— 文案统一，用户看到的还是那句「只认它自己 App」。
  throw channelErr || last || new Error('下单没成功');
}

/**
 * 开水。顺序严格照 FlandreSY（MIT）的 real_zhuli_adapter：
 *   查设备 → 连 BLE → 握手换 isn → (费率/旧单) → 下单 → 写启动指令 → 确认。
 *
 * 🔴 每一步之间都要发一条**签名 HTTP**，指令本体由服务端生成；
 *    手机这边只负责把 hex 写进水表、把回帧交回去。
 * 🔴 失败处理的选择：只要 isn 已经拿到，就**一定要尝试关一次** ——
 *    因为下单之后设备随时可能出水，宁可关一个没开的，也不能留一个开着的。
 */
async function zlWaterStart(d) {
  const apiObj = window.NativeApi;
  const sess = zlSess();
  // U107：给调用方（学习助手）一个明确结果；页面上的 toast / 进度条照旧。
  if (!sess) { zlLoginFlow(); return { ok: false, msg: '住理还没登录，去「生活 → 住理生活」登一次。' }; }
  if (zlLive()) { toast('上次的热水还没关 —— 先把它关掉'); openZlSheet(); return { ok: false, msg: '上次的热水还没关，先把它关掉。' }; }
  if (!apiObj || !apiObj.zlBle) { toast('这个版本没有蓝牙能力，装最新的 APK'); return { ok: false, msg: '这个版本开不了热水，装最新的安装包。' }; }

  const perm = apiObj.zlBle.perm();
  if (perm === 'none') { toast('这台手机没有蓝牙，开不了热水'); return { ok: false, msg: '这台手机没有蓝牙，开不了热水。' }; }
  if (perm === '0') {
    apiObj.zlBle.ask();
    toast('给一次蓝牙权限，再点「开始」');
    return { ok: false, msg: '先给一次蓝牙权限，再说一次。' };
  }

  const devId = zlDevId(d);
  if (!devId) { toast('这个码里没有设备号'); return { ok: false, msg: '还没加过热水表，去「生活 → 住理生活」扫一次表上的码。' }; }

  const req = 'z' + Date.now().toString(36);
  const name = zlDevName(d);
  let isn = '';

  try {
    zlProg('① 正在认这台水表…');
    const info = await zlNeed('/api/zl/device', { session: sess, id: devId });
    const dev = info.device || {};
    if (!dev.mac && !dev.name) {
      throw new Error('服务端没给这台表的蓝牙地址（可能不是热水表）');
    }

    zlProg('② 正在连蓝牙，站到表旁边…');
    await apiObj.zlBle.open(req, dev.name, dev.mac);

    zlProg('③ 正在和表握手…');
    const hc = await zlNeed('/api/zl/ble/hscmd', { session: sess, deviceId: devId });
    const f1 = await apiObj.zlBle.write(req, hc.hex, '1');
    const hs = await zlNeed('/api/zl/ble/hsresp',
      { session: sess, deviceId: devId, hex: f1.hex });
    isn = String(hs.isn || '');
    if (!isn) throw new Error('握手过了却没拿到 isn —— 这台表可能不认');

    // 🔴 复原点：isn 一到手先落盘。从这里开始，任何一步崩了都能关水。
    zlLiveSet({
      deviceId: devId, isn: isn, orderId: '', phase: 'opening',
      at: Math.floor(Date.now() / 1000), devName: name,
    });

    // 设备类型 3 / 5 跳过「费率 / 旧单同步」两步（对齐 legacy）。
    const skip = dev.type === '3' || dev.type === '5';
    if (!skip && hs.ratecmd) {
      zlProg('④ 正在写费率…');
      await apiObj.zlBle.write(req, hs.ratecmd, '16');
    }
    if (!skip && String(hs.result) !== '3') {
      zlProg('④ 正在同步上一笔没结算的…');
      const hcm = await zlNeed('/api/zl/ble/histcmd',
        { session: sess, deviceId: devId, isn: isn });
      const f2 = await apiObj.zlBle.write(req, hcm.hex, '2,67');
      await zlNeed('/api/zl/ble/histresp',
        { session: sess, deviceId: devId, hex: f2.hex });
    }

    zlProg('⑤ 正在下单…');
    const od = await zlOrderTry(sess, devId, isn);
    // zlOrderTry 只在拿到 appBytes+orderId 时才返回（否则内部已抛错）——
    // 这里原来又验一次，是走不到的死分支，删掉免得误导。
    const orderId = String(od.orderId || '');
    zlLiveSet({
      deviceId: devId, isn: isn, orderId: orderId, phase: 'opening',
      at: Math.floor(Date.now() / 1000), devName: name,
    });

    zlProg('⑥ 正在开水…');
    const f3 = await apiObj.zlBle.write(req, od.appBytes, '3,64');
    zlProg('⑦ 正在确认…');
    await zlNeed('/api/zl/ble/startresp',
      { session: sess, deviceId: devId, orderId: orderId, hex: f3.hex });

    // U95②：服务端确认了回帧 ≠ 水表真的出了水。真机上出现过「提示开水成功、
    // 但没热水」——不过那是水表端/服务端的状态，代码这边只能核对到设备状态。
    // 查一次 device.running：认得到就按真实状态说话，认不出就保守提示看一眼。
    let reallyRunning = null;
    try {
      const chk = await zlNeed('/api/zl/device', { session: sess, id: devId });
      if (chk && chk.device && typeof chk.device.running === 'boolean') {
        reallyRunning = chk.device.running;
      }
    } catch (e) { /* 查不到不挡流程，下面按「看一眼」措辞 */ }

    zlLiveSet({
      deviceId: devId, isn: isn, orderId: orderId, phase: 'running',
      at: Math.floor(Date.now() / 1000), devName: name,
    });
    if (reallyRunning === false) {
      // 🔴 U110（2026-11-28 真机）：「水表那边没确认到出水」被用户当成失败 ——
      //    实际上水已经出来了。查 `device.running` 是下单后立刻查的，
      //    水表回报有延迟，这时候读到 false 很正常。
      //    所以：**下单成功就算开成功**，只是措辞留一句「要是没出再看一眼」。
      zlProg('开水指令已送出 · 水应该出来了；洗完点同一颗按钮关掉');
      toast('开水指令已送出');
    } else {
      zlProg('开水指令已送出 · 请确认水已流出，洗完点同一颗按钮关掉');
      toast('开水指令已送出');
    }
    ZL.billsTry = 0;
    zlLoadBills(true);
    return { ok: true, unsure: reallyRunning === false,
      msg: reallyRunning === false
        ? '热水开了（水表还没回报，水应该已经出来了）。洗完记得关。'
        : '热水开了，洗完记得点一下关掉。' };
  } catch (e) {
    const msg = (e && e.message) || '不知道哪一步出的错';
    // 🔴 2026-11-24 真机实测回来的那句话：服务端在 create_order 这一步回
    //    「蓝牙消费不支持该支付渠道」。参数和 FlandreSY（MIT）逐字一致，
    //    所以不是我们传错 —— 是住理不给这个账号/这个项目走蓝牙下单。
    //    这种时候别甩技术原文：人能做的只有「先在住理 App 里正常用一次」。
    const channel = /支付渠道/.test(msg);
    // 住理会话过期（真机 2026-11-24 第二次实测：`login_timeout`）。账单一栏
    // 看着还有数是因为那是缓存，业务接口其实已经全拒了。
    const expired = /login_timeout|登录(已)?(过期|超时)/i.test(msg);
    // 住理要图形验证码（U86）：不是密码错，也不是网络 —— 只能人去填一张。
    const needCap = /验证码|CAPTCHA|需要进行验证/i.test(msg);
    if (zlLive()) {
      // 已经建单/可能出水 → 必须收尾。
      zlProg('出错了（' + msg + '），正在尝试关掉…', true);
      const ok = await zlWaterStop({ silent: true, retry: 2 });
      if (ok) {
        zlProg(needCap
          ? '没开成：住理要一次图形验证码（连着登录失败会触发）—— 去「我的 → 账号管理」' +
            '点住理重登，填图里那 4 位；没留账'
          : expired
            ? '没开成：住理登录过期了（账单那是缓存）—— 点「重新登录」再来，没留账'
            : channel
              ? '没开成：住理不让第三方替它下单（只认它自己 App 的支付渠道）。' +
                '先去住理 App 扫这台表的码用一次，再回来点「开始」'
              : '没开成：' + msg + '（已经关掉了，没留账）', true);
      } else {
        zlProg('没开成，也没能确认关掉 —— 点「立即关闭」再试，或进住理 App 关', true);
      }
    } else {
      zlProg(needCap
        ? '没开水：住理要一次图形验证码 —— 去「我的 → 账号管理」点住理重登，填图里那 4 位'
        : expired
          ? '没开水：住理登录过期了 —— 点「退出」重新登录一次，再点开始'
          : channel
            ? '没开成：住理只认它自己 App 的支付渠道。先去住理 App 扫这台表的码用一次，再回来试'
            : '没开水：' + msg, true);
    }
    // 给学习助手的短句：面板上的长文案不动，这里只说人能马上做的一件事。
    return {
      ok: false,
      msg: needCap
        ? '住理要一次图形验证码，去「我的 → 账号管理」重登住理。'
        : expired
          ? '住理登录过期了，去「我的 → 账号管理」重登一次。'
          : channel
            ? '住理不让第三方下单，先在住理 App 里用一次再回来。'
            : ('没开成：' + msg)
    };
  } finally {
    apiObj.zlBle.close(req);
    renderLifeWidgets();
    if (ZL.sheet) zlPaintSheet();
  }
}

/**
 * 关水。**这是「能复原」的落点**：只要 isn 还在，随时能再来一次。
 *
 * @param {{silent?:boolean,retry?:number}} opt
 * @returns {Promise<boolean>} true = 已确认关掉（本地状态也清了）
 */
async function zlWaterStop(opt) {
  const o = opt || {};
  const live = zlLive();
  if (!live) return true;
  const sess = zlSess();
  if (!sess) { toast('先登录住理才能关水'); return false; }
  const apiObj = window.NativeApi;
  if (!apiObj || !apiObj.zlBle) { toast('这个版本没有蓝牙能力'); return false; }

  const perm = apiObj.zlBle.perm();
  if (perm === 'none') { toast('这台手机没有蓝牙，关不了'); return false; }
  if (perm === '0') { apiObj.zlBle.ask(); toast('给一次蓝牙权限再点关闭'); return false; }

  const times = Math.max(1, Number(o.retry == null ? 2 : o.retry));
  for (let i = 0; i < times; i++) {
    const req = 'c' + Date.now().toString(36) + i;
    try {
      zlProg(i ? '再试一次关水…' : '正在关水…');
      const info = await zlNeed('/api/zl/device', { session: sess, id: live.deviceId });
      const dev = info.device || {};
      await apiObj.zlBle.open(req, dev.name, dev.mac);
      const ec = await zlNeed('/api/zl/ble/endcmd',
        { session: sess, deviceId: live.deviceId, isn: live.isn });
      const f = await apiObj.zlBle.write(req, ec.hex, '4,5,65');
      await zlNeed('/api/zl/ble/endresp',
        { session: sess, deviceId: live.deviceId, hex: f.hex });

      zlLiveSet(null);
      ZL.billsTry = 0;
      zlProg('热水已关');
      toast('热水已关');
      zlLoadBills(true);   // 立刻刷一次账单，确认这一单已经结算
      return true;
    } catch (e) {
      if (i + 1 >= times) {
        zlProg('关水没成功：' + ((e && e.message) || '蓝牙出错') +
               ' —— 再点一次，或到住理 App 里关', true);
        if (!o.silent) toast('关水失败');
        return false;
      }
      await new Promise((r) => setTimeout(r, 1500));
    } finally {
      apiObj.zlBle.close(req);
    }
  }
  return false;
}

/* ---- 住理账单（服务端流水，2026-11-24 U73）--------------------------------
 *
 * 用户：「账单识别很好，记得加进去」。这一块只读账单，不做开关水
 * （住理的出水必须它自己的 App 走蓝牙，实测「蓝牙消费不支持该支付渠道」）。
 *
 * 会话存本机、密码不存；账单缓存在本机，卡片上的「本月花费」因此能离线显示。
 */

function zlSess() {
  const s = store.get(KEY.zlSess, null);
  if (!s || !s.secret || !s.userId) return null;
  return s;
}

function zlSetSess(s) {
  if (s) store.set(KEY.zlSess, s);
  else store.del(KEY.zlSess);
}

function zlBillsCache() {
  const c = store.get(KEY.zlBills, null);
  if (!c || !Array.isArray(c.items)) return null;
  return c;
}

function zlBillsSave(items) {
  store.set(KEY.zlBills, { at: Math.floor(Date.now() / 1000),
                           items: Array.isArray(items) ? items.slice(0, 120) : [] });
}

/** 账单里的时间是 `2026-11-20 21:03:00`（也可能带 T / 毫秒）。 */
function zlParseTime(s) {
  const t = String(s || '').trim();
  if (!t) return null;
  let d = new Date(t.replace(' ', 'T'));
  if (!isNaN(d.getTime())) return d;
  d = new Date(Number(t) * 1000);
  if (!isNaN(d.getTime()) && Number(t) > 1e9) return d;
  return null;
}

/** 三个数：本月 / 累计 / 次数。全从账单缓存算，没有账单就用本机手记。
 *  🔴 只留这一个口径：1.3.11 里还有 zlMonthTotal / zlBillsMonth 两份，
 *     谁改了其中一份都会和卡片上那个数对不上 —— 已经删掉，别再分叉。 */
function zlTotals() {
  const c = zlBillsCache();
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  let mon = 0, monN = 0, all = 0, allN = 0;
  if (c) {
    // 🔴 U82：同一个订单号只算一次。服务端翻页/重推时会把同一单返回两遍，
    //    照着加会让「本月支出」虚高（用户会以为 App 乱记账）。
    const seen = {};
    c.items.forEach((x) => {
      const a = Number(x.amount);
      if (!isFinite(a) || a <= 0) return;
      const k = String(x.orderId || (x.time + '|' + a));
      if (seen[k]) return;
      seen[k] = 1;
      all += a; allN += 1;
      const d = zlParseTime(x.time);
      if (d && d.getFullYear() === y && d.getMonth() === m) { mon += a; monN += 1; }
    });
    return { mon: Math.round(mon * 100) / 100, monN: monN,
             all: Math.round(all * 100) / 100, allN: allN, from: 'bill' };
  }
  zlSpend().forEach((x) => {
    const a = Number(x.amt);
    if (!isFinite(a) || a <= 0) return;
    all += a; allN += 1;
    const d = new Date(Number(x.at) * 1000);
    if (d.getFullYear() === y && d.getMonth() === m) { mon += a; monN += 1; }
  });
  return { mon: Math.round(mon * 100) / 100, monN: monN,
           all: Math.round(all * 100) / 100, allN: allN, from: 'local' };
}

/** 从住理拉一次账单（30 天）。成功后重画卡片和弹层。 */
async function zlLoadBills(quiet) {
  const s = zlSess();
  if (!s) return false;
  let r = null;
  try { r = await api('/api/zl/bills', { session: s, days: 30 }); }
  catch (e) { r = { ok: false, error: (e && e.message) || '网络不通', kind: 'net' }; }
  if (!r || !r.ok) {
    // 会话被服务端拒了（改密码 / 过期）就把本机那份清掉，下次让用户重登。
    if (r && r.kind === 'auth') zlSetSess(null);
    if (!quiet) {
      // 住理要图形验证码（U86）：这句别原样甩「本次登录需要进行验证」——
      // 用户不知道要做什么。直接说清动作。
      const err = (r && r.error) || '网络不通';
      toast(/验证码|CAPTCHA|需要进行验证/i.test(err)
        ? '账单没读到：住理要一次图形验证码 —— 去「我的 → 账号管理」点住理重登'
        : '账单没读到：' + err);
    }
    renderLifeWidgets();
    if (ZL.sheet) zlPaintSheet();
    return false;
  }
  zlBillsSave(r.items || []);
  // U87：诊断里留一条「哪次真读到了」—— 和失败记录对照，才分得清是
  // 「一直读不到」还是「刚才那一下抖了」。
  diagSet('zl', true, '账单已更新 · ' + ((r.items || []).length) + ' 条');
  renderLifeWidgets();
  if (ZL.sheet) zlPaintSheet();
  return true;
}

/* ---------------- 住理的图形验证码（U86） ----------------
 *
 * 用户 2026-11-24 截图：「登录没成功：本次登录需要进行验证」。
 * 那句话不是密码错，也**不是短信**：住理在「短时间内多次登录失败」之后会加一道
 * **图形验证码**，官方流程是
 *   ① GET /webapi/users/get_login_code?phone=… → data.codeImg 是一段 SVG
 *   ② 人看图填 4 位，带着 code 再登一次（消息里会出现 CAPTCHA_REQUIRED /
 *      「验证码输入错误」）
 * 这里就照这个流程补上：图摆出来、点一下能换、填完自动重登。
 */
let zlCapResolve = null;

function zlCapDone(v) {
  if (!zlCapResolve) return false;
  const r = zlCapResolve;
  zlCapResolve = null;
  $('sheetMask').hidden = true;
  r(v);
  return true;
}

/** 只从住理回来的字符串里取 `<svg …</svg>` 那一段。
 *  🔴 不能整段 innerHTML 塞进来：这是外来的 HTML。脚本和 on* 事件一律剪掉，
 *     只留一张图 —— 万一服务端哪天回了别的东西，也不会在我们的页面里跑起来。 */
function zlCapSvg(raw) {
  const s = String(raw || '');
  const a = s.indexOf('<svg');
  const b = s.lastIndexOf('</svg>');
  if (a < 0 || b <= a) return '';
  return s.slice(a, b + 6)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

/** 让用户填一次验证码。resolve(码) / resolve(null)=放弃。 */
function zlCaptchaSheet(svg, phone, note) {
  return new Promise((resolve) => {
    if (zlCapResolve) { const old = zlCapResolve; zlCapResolve = null; old(null); }
    zlCapResolve = resolve;
    $('sheetBody').innerHTML =
      '<div class="sh-title">住理要一次验证码</div>' +
      '<div class="sh-sub">' +
        esc(note || '填入图中的 4 位验证码，大小写均可。') +
      '</div>' +
      '<div class="zl-cap" id="zlCapBox">' + zlCapSvg(svg) + '</div>' +
      '<div class="zl-caprow">' +
        '<input class="sheetinput" id="zlCapIn" type="text" autocomplete="off"' +
        ' autocapitalize="off" autocorrect="off" spellcheck="false"' +
        ' placeholder="图里那 4 位">' +
        '<button class="btn" id="zlCapNew">换一张</button>' +
      '</div>' +
      '<div class="sheetbtns">' +
        '<button class="btn" id="zlCapNo">取消</button>' +
        '<button class="btn primary" id="zlCapOk">登录</button>' +
      '</div>';
    $('sheetMask').hidden = false;
    const box = $('zlCapBox');
    const inp = $('zlCapIn');
    setTimeout(() => { try { inp.focus(); } catch (e) { /* 没有键盘的设备 */ } }, 60);
    $('zlCapNo').addEventListener('click', () => zlCapDone(null));
    $('zlCapOk').addEventListener('click', () => {
      const v = String(inp.value || '').trim();
      if (!v) { try { inp.focus(); } catch (e) { /* 同上 */ } return; }
      zlCapDone(v);
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const ok = $('zlCapOk'); if (ok) ok.click(); }
    });
    $('zlCapNew').addEventListener('click', async () => {
      const btn = $('zlCapNew');
      if (btn) { btn.disabled = true; btn.textContent = '取图…'; }
      let s2 = '';
      try {
        const r = await api('/api/zl/logincode', { phone: phone });
        s2 = (r && r.ok && r.svg) || '';
      } catch (e) { s2 = ''; }
      if (btn) { btn.disabled = false; btn.textContent = '换一张'; }
      if (!s2) { toast('新图没取到，再点一次'); return; }
      if (box) box.innerHTML = zlCapSvg(s2);
      if (inp) { inp.value = ''; try { inp.focus(); } catch (e) { /* 同上 */ } }
    });
  });
}

/** 登录住理生活：手机号 + 密码；住理要验证码时把图摆出来让人填。
 *  🔴 密码只在这一次用；要续期用的是 CredStore 里加密存的那一份（native.js）。 */
async function zlLoginFlow() {
  const phone = await openInput('登录住理生活',
    '使用住理生活账号登录，密码不保存。',
    '手机号', '下一步');
  if (phone == null) return;
  const ph = String(phone).replace(/[^\d]/g, '');
  if (ph.length < 6) { toast('手机号不对'); return; }
  const pwd = await openInput('住理密码',
    '仅用于本次登录。',
    '密码', '登录');
  if (pwd == null) return;
  if (!String(pwd)) { toast('密码不能空'); return; }
  let code = '';
  // 一次登录最多走 4 轮：正常 1 轮；要验证码时 2 轮起（填错会换一张再来）。
  for (let i = 0; i < 4; i++) {
    let r = null;
    try { r = await api('/api/zl/login', { phone: ph, pwd: String(pwd), code: code }); }
    catch (e) { r = { ok: false, error: (e && e.message) || '网络不通' }; }
    if (r && r.ok) {
      zlSetSess(r.session);
      ZL.needLogin = false;
      toast('已登录，正在读账单…');
      await zlLoadBills(true);
      return;
    }
    const msg = (r && r.error) || '网络不通';
    const needCap = !!(r && (r.kind === 'captcha' ||
      /验证码|CAPTCHA|需要进行验证/i.test(msg)));
    if (!needCap) { toast('登录没成功：' + msg); return; }
    // 要验证码：先取一张图，再让人填。
    let svg = '';
    try {
      const c = await api('/api/zl/logincode', { phone: ph });
      svg = (c && c.ok && c.svg) || '';
    } catch (e) { svg = ''; }
    if (!svg) { toast('住理要图形验证码，但那张图没取到：' + msg); return; }
    const v = await zlCaptchaSheet(svg, ph,
      i > 0 ? '上次那串没过（' + msg + '），换一张再填。' : '');
    if (v == null) { toast('没登录：住理这次要图形验证码'); return; }
    code = String(v).trim();
  }
  toast('验证码连错几次了 —— 过几分钟再试，或先打开住理 App 登一次');
}

/** 这条码是不是住理自己的「进 App」入口页（不是设备页）。
 *
 *  2026-11-24 用户扫到的是 `https://uc-zhuli.whxinna.com/?d=2164…` ——
 *  打开是一片「校园支付更便捷 / iOS下载 / Android下载 / 若已经下载请使用
 *  住理app扫码」。那就是个下载页，在这个页面里**做不了任何事**。
 *  认出来只为说一句实话（见 zlOpenDev / zlPaintSheet），不是拦着他。
 */
function zlIsLanding(raw) {
  const u = String(raw || '').toLowerCase();
  return u.indexOf('whxinna.com') >= 0 && /[?&]d=/.test(u);
}

/** 打开一台记下来的设备（= 住理那一页的入口）。
 *
 *  🔴 这里**不是**「点一下就出水」。住理的出水必须由它自己的客户端用蓝牙直连
 *     水表（握手 → isn → 启动指令），网页端发不出那条指令；用户 2026-11-24
 *     实测的报错就是「蓝牙消费不支持该支付渠道」。所以「开始 / 结束」这一下
 *     落在它那一页里点，我们负责把入口放到手边、并在你回来后自动刷新账单。
 *
 *  🔴 2026-11-24 U75：**先交给系统**（ACTION_VIEW），不再一律塞进我们自己的
 *     WebView。原因就是用户说的「点开始跳转到下载链接去了」：那个码本来要
 *     递交给住理 App（它自己 的 app link / scheme 才认），塞进内嵌 WebView
 *     就只剩一个下载页。交给系统后：住理装了并且认这个域名 → 直接把住理拉起来；
 *     没认 → 落回浏览器，和原来一样，但至少有一半机会直接到 App。
 */
function zlOpenDev(d) {
  const raw = String((d && d.raw) || '').trim();
  if (!raw) return;
  if (!zlIsUrl(raw)) {
    // 不是链接：多半是住理自己的码（设备串 / 小程序码）。只能复制。
    if (wtCopy(raw)) toast('码已复制 —— 到住理生活里用');
    else toast('这段码没法直接打开');
    return;
  }
  // 记一下「刚才是从设备入口出去的」，回来时据此刷新账单。
  ZL.leftAt = Date.now();
  const landing = zlIsLanding(raw);
  const tail = landing
    ? '这个码是住理的入口页，水阀只能在住理 App 里开关'
    : '回来后会自动刷新账单';

  // ① 交给系统（能拉起住理 App 就拉起）
  if (NATIVE && window.NativeApi && typeof NativeApi.openUrl === 'function') {
    try { NativeApi.openUrl(raw); toast(tail); return; } catch (e) { /* 往下退 */ }
  }
  // ② 内嵌打开（网页版 / 老 APK）
  if (NATIVE && window.NativeApi && typeof NativeApi.openWeb === 'function') {
    let why = 'none';
    try { why = NativeApi.openWeb(raw, zlDevName(d)); } catch (e) { why = 'fail'; }
    if (why === '') { toast(tail); return; }
  }
  if (!openExternal(raw)) {
    if (wtCopy(raw)) toast('打不开，链接已复制');
    else toast('打不开这一页');
  } else {
    toast(tail);
  }
}

/** 记一笔。 */
async function zlAddSpend() {
  const v = await openInput('记一笔洗澡',
    '金额（元），仅保存在本机。',
    '例如 1.5', '记下');
  if (v == null) return;
  const amt = parseFloat(String(v).replace(/[^\d.]/g, ''));
  if (!isFinite(amt) || amt <= 0) { toast('金额不对，再填一次'); return; }
  const devs = zlDevs();
  zlSpendPush(amt, devs.length ? zlDevName(devs[0]) : '');
  toast('已记下 ¥' + amt.toFixed(2));
  renderLifeWidgets();
  // 同上：openInput 收尾会关掉遮罩，这里必须把弹层重画回来，合计才看得到新数。
  zlPaintSheet();
}

/** 存一台设备（同一串码只留一条 —— 再扫一次是「又加了一台」，那是 bug）。 */
function zlAddDev(raw, name) {
  const s = String(raw || '').trim();
  if (!s) { toast('没读到内容'); return; }
  const arr = zlDevs().filter((d) => String(d.raw || '').trim() !== s);
  arr.unshift({
    id: 'zl' + Date.now().toString(36),
    raw: s,
    name: String(name || '').trim().slice(0, 20) || zlAutoName(s),
    at: Math.floor(Date.now() / 1000),
  });
  zlSaveDevs(arr);
  renderLifeWidgets();
  toast('已记录');
  // 录完把弹层重画出来（列表里多一行）。
  // 🔴 不能只在「弹层开着」时才画：`openInput` 点确定会先 closeSheet，
  //    走到这里时遮罩已经藏了 —— 那样弹层会停在「起名字」那个输入框上，
  //    用户以为没存上（U73 的冒烟就是这么发现的）。
  zlPaintSheet();
}

/** 扫码录入。没相机就退化成粘贴（和「添加饮水机」同一条路）。 */
function zlStartScan() {
  if (!wtScanReady()) {
    // 别让用户对着一个没反应的黑屏等：直接说明白，然后给输入框。
    toast('这台设备打不开相机，改成输入二维码内容');
    zlManualAdd();
    return;
  }
  // 扫码器是共用的：这里挂一个「拿到原文」的回调，扫出来问一句名字就存。
  // 用完由 wtScanTaken / wtScanStop 清掉，不会影响「加饮水机」那条路。
  WT_SCAN.onText = async (text) => {
    const name = await openInput('给这台起个名字',
      '方便区分不同设备。',
      '例如 宿舍洗漱台', '保存', zlAutoName(text));
    if (name == null) return;
    zlAddDev(text, name);
  };
  wtScanOpen();
}

/** 手动粘贴。先问内容、再起名字。 */
async function zlManualAdd() {
  const raw = await openInput('记录热水码',
    '粘贴二维码内容。',
    '二维码内容 / 链接', '下一步');
  if (raw == null) return;
  const s = String(raw).trim();
  if (!s) { toast('没读到内容，再贴一次'); return; }
  const name = await openInput('给这台起个名字',
    '洗完澡站在机器前知道是哪一台就够了。',
    '例如 宿舍洗漱台', '保存', zlAutoName(s));
  if (name == null) return;
  zlAddDev(s, name);
}

/** 画住理生活的弹层（走全站共用的底部 sheet）。
 *
 *  🔴 2026-11-24 U74：这一版按用户给的样子重排，并且**刻意压矮**。
 *     1.3.11 那版把「设备 / 录入 / 账单 / 手记 / 两个按钮行」一路往下堆，
 *     内容高过 `.sheet` 的 76% —— 右上角那颗 ✕ 被滚出视野，用户说的
 *     「不退出账号就返回不了」就是这个；底部两排按钮也被截在同一屏里，
 *     看着像「整个 UI 都重合了」。
 *     现在的规矩：数字一行、设备一区、动作一行、账单四条、一个主按钮。
 *     超出 4 条的流水不再全铺（点「同步账单」会刷新，不靠翻）。
 */
function zlPaintSheet() {
  const devs = zlDevs();
  const sess = zlSess();
  const tot = zlTotals();
  const cache = zlBillsCache();
  const fmtBillsTime = (s) => {
    const d = zlParseTime(s);
    if (!d) return String(s || '时间未知');
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  };
  const fmtDay = (sec) => {
    const d = new Date(Number(sec) * 1000);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  };

  // —— 数字：只要「本月」两个数（U83）——
  // 用户：「本月支出和近 30 天怎么不一样，做不了累计就搞个一周，或者就只要
  // 一个月就行」。两个口径并排会让人以为账记错了（差的正是上月最后几天），
  // 只留一个口径最省事，也最不容易被误解。
  const nums =
    '<div class="zl-nums">' +
      '<span><i>本月支出</i><b>¥' + tot.mon.toFixed(2) + '</b></span>' +
      '<span><i>本月次数</i><b>' + tot.monN + '</b></span>' +
    '</div>';

  // —— 设备：一行一台，最多 3 台（再多这层就放不下了）——
  // 🔴 1.3.15：这一颗按钮现在是**真的开/关水**（蓝牙直连水表）。
  //    正在供水的那台显示「关闭」，其余显示「开始」；不是住理设备码的
  //    （没有 d= 的）仍旧是「打开 / 复制码」。
  const live = zlLive();
  const shown = devs.slice(0, 3);
  const devHtml = shown.length
    ? '<div class="zl-list">' + shown.map((d) => {
        const url = zlIsUrl(d.raw);
        const did = zlDevId(d);
        const mine = !!(live && did && live.deviceId === did);
        const label = mine ? '关闭' : (did ? '开始' : (url ? '打开' : '复制码'));
        return '<div class="zl-dev' + (mine ? ' on' : '') + '">' +
          '<div class="zl-dn"><b>' + esc(zlDevName(d)) + '</b>' +
            '<span>' + esc(String(d.raw).replace(/\s+/g, ' ').slice(0, 40)) + '</span></div>' +
          '<div class="zl-act">' +
            '<button type="button" class="zl-mini primary" data-zlopen="' + escAttr(d.id) + '">' +
              label + '</button>' +
            '<button type="button" class="zl-mini" data-zldel="' + escAttr(d.id) + '" ' +
              'aria-label="移除 ' + escAttr(zlDevName(d)) + '">移除</button>' +
          '</div></div>';
      }).join('') + '</div>' +
      (devs.length > shown.length
        ? '<p class="zl-more">还有 ' + (devs.length - shown.length) + ' 台没列出来（先移除上面的）</p>'
        : '')
    : '<div class="zl-empty">' +
        '<b>还没有设备</b>' +
        '<span>扫一次热水表上的二维码，以后一点「开始」就出水。</span>' +
      '</div>';

  // —— 复原条：只要 isn 还在，就一定给用户一个「关掉它」的按钮 ——
  // 🔴 这是整条链路的安全网：App 被杀 / 断电 / 关水失败之后，
  //    下次进来第一眼看到的就是它。没有这一条，那笔水只能等它自己停。
  // 🔴 U82：**刚开成功的不报警。** phase='running' 表示本次已确认出水，
  //    这时候再顶一条「上次的热水可能还在流」，用户只会以为出了问题
  //    （原话：「明明是我刚开的，这个就不必要弹了吧」）。
  //    只有 phase='opening'（下了单但没确认）或者放了很久（>3 小时，可能忘了关）
  //    才值得提醒。
  const liveAge = live ? Math.max(0, Date.now() / 1000 - (live.at || 0)) : 0;
  const warnLive = !!live && (live.phase !== 'running' || liveAge > 3 * 3600);
  const liveHtml = warnLive
    ? '<div class="zl-live">' +
        '<div class="zl-live-t">' +
          '<b>' + ((live.phase === 'running')
            ? '热水还开着，是不是忘了关？' : '上次的热水可能还在流') + '</b>' +
          '<span>' + esc(live.devName || '水表') + ' · ' +
            esc(cxAgo(liveAge) + (/^刚刚$/.test(cxAgo(liveAge)) ? '' : '前')) + '</span>' +
        '</div>' +
        '<div class="zl-live-b">' +
          '<button type="button" class="btn primary" id="zlLiveStop">立即关闭</button>' +
          '<button type="button" class="btn" id="zlLiveForget">我已手动关过</button>' +
        '</div>' +
      '</div>'
    : '';

  // 进度那句话：流程跑到一半被打断（重画）也还接得上。
  // 🔴 2026-11-28：只显示最近 5 分钟内的提示。上次开水的结论性红字
  //    过一阵就没必要再挂在这儿了（用户：「这个红字描述有点奇怪吧」）。
  const progFresh = ZL.prog && (Date.now() - (ZL.progAt || 0) < 5 * 60 * 1000);
  const progHtml = progFresh
    ? '<p class="zl-prog' + (ZL.progBad ? ' bad' : '') + '" id="zlProg">' +
      esc(ZL.prog) + '</p>'
    : '<p class="zl-prog" id="zlProg" hidden></p>';

  // —— 最近消费：默认只列**今天**的，展开才看全部 ——
  // 🔴 2026-11-24 U75：加展开 / 收起。
  // 🔴 2026-11-24 U76：用户「最近的消费记录只要弹出当天的就行」。
  //    以前固定 4 条（今天两条、上个月两条混在一起），一眼看不出今天洗了几次。
  //    现在收起态 = 今天；点「展开全部」= 30 天全列。
  const items = (cache && cache.items) || [];
  // U83：**0 元的空单不列**。用户：「0.00 的记录可以不计的」。
  // 这些是下单没出水留下的记录（开水失败/中途退出），留在列表里只会占地方，
  // 也让人以为「洗了一次花了 0 元」。
  const srcRows = (sess ? items : zlSpend()).filter((x) => {
    const a = Number(sess ? x.amount : x.amt);
    return isFinite(a) && a > 0;
  });
  const bOpen = !!ZL.billsOpen;
  const sameDay = (d, n) => d && n && d.getFullYear() === n.getFullYear() &&
    d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  const rowDay = (x) => sess ? zlParseTime(x.time) : new Date(Number(x.at) * 1000);
  const todayRows = srcRows.filter((x) => sameDay(rowDay(x), new Date()));
  const shownRows = bOpen ? srcRows : todayRows;
  const rowsHtml = sess
    ? shownRows.map((x) =>
        '<div class="zl-sp"><span>' + esc(fmtBillsTime(x.time)) + '</span>' +
        '<b>¥' + Number(x.amount || 0).toFixed(2) + '</b></div>').join('')
    : shownRows.map((x) =>
        '<div class="zl-sp"><span>' + esc(fmtDay(x.at)) +
          (x.dev ? ' · ' + esc(x.dev) : '') + '</span>' +
        '<b>¥' + Number(x.amt).toFixed(2) + '</b></div>').join('');
  // 🔴 U76：按钮挪到「粘贴二维码」下面（原来压在列表末尾，被「完成」盖住了一半）。
  const moreBtn = (srcRows.length > todayRows.length || bOpen)
    ? '<button type="button" class="zl-morebtn" id="zlBillsMore" aria-expanded="' +
      (bOpen ? 'true' : 'false') + '">' +
      (bOpen ? '收起' : '展开全部 ' + srcRows.length + ' 条') + '</button>'
    : '';
  const billHead = '<div class="zl-hd2">' +
    (sess ? (bOpen ? '最近消费' : '今天的消费') : '本机手记') +
    (cache && cache.at ? '<span>' + cxAgo(Math.max(0, Date.now() / 1000 - cache.at)) + '更新</span>' : '') +
    '</div>';
  const billBody = rowsHtml || (srcRows.length
    // 有流水但今天一分没花：说清是「今天没有」，不是「一条都没有」。
    ? '<p class="tip note">今天暂无记录。</p>'
    : (sess ? '<p class="tip note">近 30 天暂无记录。</p>'
            : '<p class="tip note">暂无记录，可点「记一笔」。</p>'));

  // —— 账号那一行（代替原来那颗占一整行的大按钮）——
  const acct = sess
    ? '<button type="button" class="zl-acct" id="zlLogout">已登录' +
        (sess.phone ? ' ' + esc(wtMaskPhone(sess.phone)) : '') + ' · 退出</button>'
    : '<button type="button" class="zl-acct on" id="zlLogin">还没连接住理账号 · 登录看账单</button>';

  $('sheetBody').innerHTML =
    '<div class="sh-title">住理生活</div>' +
    nums +
    liveHtml +
    devHtml +
    progHtml +
    '<div class="zl-acts">' +
      '<button type="button" class="btn primary" id="zlScan">扫码录入</button>' +
      '<button type="button" class="btn" id="zlBillReload">同步账单</button>' +
      '<button type="button" class="btn" id="zlSpend">记一笔</button>' +
    '</div>' +
    '<button type="button" class="zl-paste" id="zlPaste">相机用不了？手动粘贴二维码内容</button>' +
    // 🔴 U76：展开按钮就在这条粘贴下面（用户圈的箭头就是指向这里）。
    moreBtn +
    billHead + billBody +
    acct +
    '<div class="sheetbtns"><button class="btn primary" id="zlDone">完成</button></div>';

  $('sheetMask').hidden = false;
  ZL.sheet = true;

  const q = (id) => $('sheetBody').querySelector('#' + id);
  const on = (id, fn) => { const el = q(id); if (el) el.addEventListener('click', fn); };
  on('zlScan', () => zlStartScan());
  on('zlPaste', () => zlManualAdd());
  on('zlSpend', () => zlAddSpend());
  on('zlDone', () => closeSheet());
  on('zlLogin', () => zlLoginFlow());
  // 复原条那两颗（1.3.15）
  on('zlLiveStop', () => zlWaterStop({}));
  on('zlLiveForget', () => {
    zlLiveSet(null);
    zlProg('');
    renderLifeWidgets();
    zlPaintSheet();
    toast('已清掉这条记录');
  });
  // 展开 / 收起：状态存在 ZL 上，重画后仍然记得（DOM 会被整块换掉）。
  on('zlBillsMore', () => {
    ZL.billsOpen = !ZL.billsOpen;
    zlPaintSheet();
  });
  on('zlBillReload', () => {
    if (!zlSess()) { zlLoginFlow(); return; }
    toast('正在读账单…');
    zlLoadBills(false);
  });
  on('zlLogout', () => {
    zlLogout();
    renderLifeWidgets();
    zlPaintSheet();
    toast('已退出住理账号');
  });
  $('sheetBody').querySelectorAll('[data-zlopen]').forEach((b) => {
    b.addEventListener('click', () => {
      const d = zlDevs().find((x) => x.id === b.dataset.zlopen);
      // 1.3.15：这颗按钮现在是开/关水（有设备号）或打开那一页（没有设备号）。
      if (d) zlGoDev(d);
    });
  });
  $('sheetBody').querySelectorAll('[data-zldel]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.dataset.zldel;
      zlSaveDevs(zlDevs().filter((x) => x.id !== id));
      renderLifeWidgets();
      zlPaintSheet();
      toast('已移除');
    });
  });
}

function openZlSheet() { zlPaintSheet(); }

/* 从住理的设备页回来就自动刷一次账单（U74）：
 * 用户要的「点开设备 → 开始/结束 → 再自动读取账单」——最后这半截能做到，
 * 也正是账单这种纯 HTTP 的部分。8 秒内回来不算（多半只是切了个屏）。 */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (!ZL.leftAt) return;
  if (Date.now() - ZL.leftAt < 8000) return;
  ZL.leftAt = 0;
  if (!zlSess()) return;
  toast('已回来，正在刷新账单…');
  zlLoadBills(true);
});

/* ==================================================================
   快递取件 · 快捷跳转（2026-11-24 U75）
   ------------------------------------------------------------------
   用户给了 github.com/chuhe0719/QuickJump，让把「快捷跳转」做成一个组件。
   那个项目的做法很干净：不碰私有 API、不申请任何权限，只是把各 App
   **自己公开的 deeplink** 用 ACTION_VIEW + setPackage 发出去。

   这一块照搬它的七条入口，并且逐条保留「多级回退」：
     ① 先试 deeplink（能直达取件码页）
     ② 失败就打开对应 App 本身（让它自己翻）
     ③ 再失败开网页版
   这些链接属于第三方 App 的内部页面，App 一更新就可能失效 —— 所以**不能只有
   一条**，也不能「打不开就完事」，必须每一层都留退路。
   ================================================================== */
const JUMP_ENTRIES = [
  {
    key: 'cainiao', name: '菜鸟身份码', desc: '菜鸟裹裹',
    pkg: 'com.cainiao.wireless',
    uris: [
      'cainiao://desktop/station_code',
      'cainiao://client.main',
    ],
    web: 'https://market.m.taobao.com/app/cn-yz/multi-activity/authCode.html?bizEntry=ALIPAY_GUOGUO',
  },
  {
    key: 'taobao', name: '淘宝身份码', desc: '淘宝 · 取件身份码',
    pkg: 'com.taobao.taobao',
    uris: [
      'taobao://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1011717%2Flast-mile-fe%2Fend-collect-platform%2Fidentity-code%3Fx-ssr%3Dtrue',
      'tbopen://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1011717%2Flast-mile-fe%2Fend-collect-platform%2Fidentity-code%3Fx-ssr%3Dtrue',
    ],
    web: 'https://pages-fast.m.taobao.com/wow/z/uniapp/1011717/last-mile-fe/end-collect-platform/identity-code?x-ssr=true',
  },
  {
    key: 'express', name: '淘宝待取快递', desc: '淘宝 · 待取列表',
    pkg: 'com.taobao.taobao',
    uris: [
      'taobao://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1100333%2Flast-mile-fe%2Fm-end-school-tab%2Fhome',
      'tbopen://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1100333%2Flast-mile-fe%2Fm-end-school-tab%2Fhome',
    ],
    web: 'https://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home',
  },
  {
    key: 'pdd', name: '拼多多身份码', desc: '拼多多 · 取件码',
    pkg: 'com.xunmeng.pinduoduo',
    uris: [
      'pinduoduo://com.xunmeng.pinduoduo/mdkd/package?tab=ID_CODE&entry_source=11&refer_page_name=login&refer_page_sn=10169',
      'pinduoduo://com.xunmeng.pinduoduo/mdkd/package?tab=ID_CODE&entry_source=11',
      'pinduoduo://com.xunmeng.pinduoduo/mdkd/package',
    ],
    web: 'https://m.pinduoduo.net/mdkd/package?entry_source=18&extra_params=from_wx_jump%3D1&p_channel=0',
  },
  {
    key: 'pdd_pending', name: '拼多多待取快递', desc: '拼多多 · 待取列表',
    pkg: 'com.xunmeng.pinduoduo',
    uris: ['pinduoduo://com.xunmeng.pinduoduo/mdkd/package'],
    web: 'https://m.pinduoduo.net/mdkd/package?entry_source=18&extra_params=from_wx_jump%3D1&p_channel=0',
  },
  {
    // 抖音有两版：正式版 1128 / 极速版 2329。装了哪个就走哪个 ——
    // 只写一条的话，用极速版的人点了没反应（QuickJump 里也是两条链）。
    key: 'douyin', name: '抖音待取快递', desc: '抖音 · 订单列表',
    pkg: 'com.ss.android.ugc.aweme',
    uris: ['snssdk1128://ecom_order_list', 'snssdk1128://wallet'],
    alts: [{
      pkg: 'com.ss.android.ugc.aweme.lite',
      uris: ['snssdk2329://ecom_order_list', 'snssdk2329://wallet'],
    }],
  },
  {
    key: 'jd', name: '京东待取快递', desc: '京东 · 订单列表',
    pkg: 'com.jingdong.app.mall',
    uris: ['openjd://virtual?params=%7B%22category%22%3A%22jump%22%2C%22des%22%3A%22orderlist%22%7D'],
    web: 'https://order.jd.com/center/list.action',
  },
];

function jumpEntry(key) {
  for (let i = 0; i < JUMP_ENTRIES.length; i++) {
    if (JUMP_ENTRIES[i].key === key) return JUMP_ENTRIES[i];
  }
  return null;
}

/** 点一个入口：deeplink → 打开 App → 网页，逐级退。 */
function jumpGo(e) {
  if (!e) return;
  const api = window.NativeApi || null;
  const tries = [{ pkg: e.pkg, uris: e.uris }].concat(e.alts || []);

  if (api && typeof api.openJump === 'function') {
    for (let i = 0; i < tries.length; i++) {
      const t = tries[i];
      for (let j = 0; j < t.uris.length; j++) {
        if (api.openJump(t.pkg, t.uris[j]) === 'ok') return;
      }
    }
    // 链接全都打不开（App 更新后很常见）：退成「打开 App 自己翻」。
    for (let i = 0; i < tries.length; i++) {
      if (typeof api.hasApp === 'function' && api.hasApp(tries[i].pkg) === '1' &&
          typeof api.openApp === 'function' && api.openApp(tries[i].pkg) === 'ok') {
        toast('已打开 App —— 这个入口的直达链接失效了，请在 App 里点');
        return;
      }
    }
  }

  // 没装 App / 网页版：开网页版兜底（能看取件码的页面本来就是 H5）。
  if (e.web) {
    if (api && typeof api.openWeb === 'function') {
      let why = 'none';
      try { why = api.openWeb(e.web, e.name); } catch (er) { why = 'fail'; }
      if (why === '') return;
    }
    if (openExternal(e.web)) return;
  }
  toast('没打开「' + e.name + '」—— 手机上可能没装这个 App');
}

/** 卡片上的两行入口（2026-11-24 U76）。
 *
 *  用户：「分成两行，一行最前面写身份码，下面一行写代取快递；上面一行后面跟着
 *  拼多多、淘宝，下面一行后面跟着拼多多、淘宝、抖音、京东」。
 *  ⇒ 左边一列是「这是什么」，右边是那几个 App 的小胶囊。
 *  🔴 菜鸟没有出现在这两行里 —— 是用户点名的排法（见 openJumpSheet 也把它排除）。
 *     数据还留在 JUMP_ENTRIES 里，要加回来只是一行的事。
 */
const JUMP_CARD_ROWS = [
  { label: '身份码', keys: ['pdd', 'taobao'] },
  { label: '代取快递', keys: ['pdd_pending', 'express', 'douyin', 'jd'] },
];

/** 卡片上那两行小胶囊。一次性画好，之后不再重画。 */
function jumpPaintCard() {
  const grid = $('lifeJumpGrid');
  if (!grid || grid.dataset.done) return;
  grid.dataset.done = '1';
  grid.innerHTML = JUMP_CARD_ROWS.map((row) =>
    '<div class="jump-line">' +
      '<span class="jump-lb">' + esc(row.label) + '</span>' +
      '<span class="jump-chips">' + row.keys.map((k) => {
        const e = jumpEntry(k);
        if (!e) return '';
        return '<button type="button" class="jump-btn" data-jump="' + esc(k) + '">' +
          esc(e.desc.split(' · ')[0]) + '</button>';
      }).join('') + '</span>' +
    '</div>').join('');
  // 🔴 胶囊自己吞掉冒泡：卡片空白处是「弹出全部」，点在胶囊上不能又弹一次。
  grid.querySelectorAll('[data-jump]').forEach((b) => {
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      jumpGo(jumpEntry(b.dataset.jump));
    });
  });
}

/* 2026-11-28：快递「通知自动读取取件码」已整套移除（用户要求删干净）。
   快递取件 App 的快捷跳转入口保留，取件码请到各快递 App 里看。 */

/** 底部那行状态：这台机器上装了哪几个快递 App。60 秒才查一次。 */
function jumpPaintState(force) {
  const now = Date.now();
  if (!force && JUMP.stateAt && now - JUMP.stateAt < 60000) return;
  JUMP.stateAt = now;
  const api = window.NativeApi || null;
  if (!api || typeof api.hasApp !== 'function') {
    JUMP.text = '● 网页版：只开网页入口';
  } else {
    // 🔴 只数**界面上真有的**那几个 App（U76 起卡片和弹层都不列菜鸟了）。
    // 🔴 U81：改成按**品牌**数，不再按包名 —— 抖音正式版/极速版是两个包名，
    //    淘宝三个入口共用一个包，按包名去重会把「4 个 App」数成 5 个
    //    （用户当场发现「明明是四个，为什么是五个」）。
    const brands = [
      ['com.taobao.taobao'],
      ['com.xunmeng.pinduoduo'],
      ['com.ss.android.ugc.aweme', 'com.ss.android.ugc.aweme.lite'],
      ['com.jingdong.app.mall'],
    ];
    let n = 0;
    brands.forEach((bag) => {
      for (let i = 0; i < bag.length; i++) {
        if (api.hasApp(bag[i]) === '1') { n += 1; return; }
      }
    });
    JUMP.text = n ? '● 已装 ' + n + ' 个快递 App' : '● 没检测到快递 App，点开会走网页';
  }
  // U87：「有 App 但没通知」和「没装 App」在卡片上看着差不多，诊断里分开写。
  diagSet('jump', true, String(JUMP.text || '').replace(/^●\s*/, ''));
  const st = $('lifeJumpState');
  if (st) st.textContent = JUMP.text;
}

/** 弹层：卡片上摆不下的那几个。
 *
 *  🔴 2026-11-24 U76：用户「点空白位置，直接弹出除了菜鸟包裹后面的 6 个栏目，
 *     上面的文字删掉」。
 *     · 菜鸟不进这一层（它本来就排在第一位，用户点名排掉它）；
 *     · 顶上那句解释（sh-sub）整个删掉 —— 这一层现在只有标题 + 六行 + 完成。
 */
function openJumpSheet() {
  const list = JUMP_ENTRIES.filter((e) => e.key !== 'cainiao');

  $('sheetBody').innerHTML =
    '<div class="sh-title">快递取件</div>' +
    '<div class="jump-list">' + list.map((e) =>
      '<button type="button" class="jump-row" data-jkey="' + escAttr(e.key) + '">' +
        '<span class="j-tt"><b>' + esc(e.name) + '</b>' +
        '<i>' + esc(e.desc) + '</i></span>' +
        '<span class="j-go">打开 ›</span>' +
      '</button>'
    ).join('') + '</div>' +
    '<div class="sheetbtns"><button class="btn primary" id="jumpDone">完成</button></div>';
  $('sheetMask').hidden = false;
  $('sheetBody').querySelectorAll('[data-jkey]').forEach((b) => {
    b.addEventListener('click', () => jumpGo(jumpEntry(b.dataset.jkey)));
  });
  const done = $('sheetBody').querySelector('#jumpDone');
  if (done) done.addEventListener('click', closeSheet);
}

/* ===== 生活页组件：长按换位（2026-11-24 U75）==========================
 * 用户「长按之后可以随意和其他组件互换位置」。
 *
 * 做法：按住 420ms 进入拖动（卡片浮起来），手指滑到哪张卡身上，就把这两张的
 * **真实 DOM 位置**对调；松手把顺序写回 CFG.lifeWidgets，以后都照这个顺序排。
 *
 * 🔴 为什么还要单独拦 touchmove：这一页是内部滚动容器，只在 pointermove 里
 *    preventDefault 拦不住原生滚动 —— 手指一动页面跟着滑，卡片就「跑掉」了。
 *    必须用 passive:false 的 touchmove 真的把它拦下来。
 * 🔴 长按判定要求 10px 内没移动过：否则用户只想上下滑看页面，滑到一半突然
 *    有张卡立起来，很难受。
 * 🔴 松手后要吞掉紧接着的那次 click：否则「拖动结束」会当成「点了卡片」，
 *    直接把详情弹层打开。
 */
const JUMP = { stateAt: 0 };
const LIFE_SORT = { blockClickUntil: 0 };

/** 按 CFG.lifeWidgets 的顺序把卡片重排一遍（首页加载 / 换位后都走这里）。 */
function lifeApplyOrder() {
  const host = $('lifeWidgets');
  const anchor = $('lifeEmpty');
  if (!host || !anchor) return;
  lifeOn().forEach((id) => {
    const el = host.querySelector('.lifew[data-life="' + id + '"]');
    if (el) host.insertBefore(el, anchor);
  });
}

/** 把当前 DOM 顺序存回配置。 */
function lifeSaveOrder() {
  const host = $('lifeWidgets');
  if (!host) return;
  const cur = lifeOn();
  const order = Array.prototype.slice
    .call(host.querySelectorAll('.lifew[data-life]'))
    .map((c) => c.dataset.life)
    .filter((id) => cur.indexOf(id) >= 0);
  cur.forEach((id) => { if (order.indexOf(id) < 0) order.push(id); });
  CFG.lifeWidgets = order;
  // 都亲手排过顺序了，就别再自动把新组件塞回来（尊重他的选择）。
  CFG.zlAdded = true;
  CFG.jumpAdded = true;
  CFG.jfAdded = true;
  try { store.set(KEY.settings, CFG); } catch (e) { /* 存不了不影响这一次的显示 */ }
  toast('顺序已保存');
}

function lifeSortHint(on) {
  const old = $('lifeSortHint');
  if (!on) { if (old) old.parentNode.removeChild(old); return; }
  if (old) return;
  const h = document.createElement('div');
  h.id = 'lifeSortHint';
  h.className = 'life-sort-hint';
  h.textContent = '拖动换位置 · 松手保存';
  document.body.appendChild(h);
}

/** 手指（y）落在哪张卡上就和它对调。返回「被拖那张卡的布局位移」。
 *
 *  U80：用户「长按组件移动太生硬」。生硬来自 DOM 一挪、位置瞬间跳。
 *  现在换位时给其它卡做一次 FLIP（先反相、再动画归位），被拖的那张由
 *  调用方把基准 y0 补上这段位移 —— 视觉上它就停在手指下面不动。
 */
function lifeSwapAt(host, el, y) {
  const list = Array.prototype.slice
    .call(host.querySelectorAll('.lifew[data-life]'))
    .filter((c) => !c.hidden);
  const i = list.indexOf(el);
  if (i < 0) return 0;
  for (let k = 0; k < list.length; k++) {
    if (k === i) continue;
    const r = list[k].getBoundingClientRect();
    if (y > r.top + 6 && y < r.bottom - 6) {
      const before = new Map();
      list.forEach((c) => { if (c !== el) before.set(c, c.getBoundingClientRect().top); });
      const t0 = el.getBoundingClientRect().top;
      if (k < i) host.insertBefore(el, list[k]);
      else host.insertBefore(el, list[k].nextSibling);
      const t1 = el.getBoundingClientRect().top;
      lifeFlip(host, el, before);
      try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) { /* 没有振动就算了 */ }
      return t1 - t0;
    }
  }
  return 0;
}

/** 让「被别人顶下去」的卡片平滑滑到新位置：先瞬移到旧位置，再过渡回来。 */
function lifeFlip(host, el, before) {
  host.querySelectorAll('.lifew[data-life]').forEach((c) => {
    if (c === el || c.hidden) return;
    const old = before.get(c);
    if (old == null) return;
    const d = old - c.getBoundingClientRect().top;
    if (!d) return;
    c.classList.add('swapping');
    c.style.transform = 'translateY(' + d + 'px)';
    requestAnimationFrame(() => {
      c.style.transform = '';
      setTimeout(() => {
        c.classList.remove('swapping');
        c.style.transform = '';
      }, 220);
    });
  });
}

function lifeSortInit() {
  const host = $('lifeWidgets');
  if (!host || host.dataset.sortOn) return;
  host.dataset.sortOn = '1';

  let hold = 0, el = null, y0 = 0, x0 = 0, pid = null, dragging = false;

  const clearHold = () => { if (hold) { clearTimeout(hold); hold = 0; } };

  host.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const c = (e.target && e.target.closest) ? e.target.closest('.lifew[data-life]') : null;
    if (!c || c.hidden) return;
    el = c; y0 = e.clientY; x0 = e.clientX; pid = e.pointerId;
    clearHold();
    hold = setTimeout(() => {
      hold = 0;
      dragging = true;
      el.classList.add('dragging');
      // 先给一个「拿起来了」的即时反馈：卡片跟手从 0 位移开始。
      el.style.transition = '';
      el.style.transform = 'translateY(0px) scale(1.02)';
      document.body.classList.add('life-sorting');
      lifeSortHint(true);
      try { if (navigator.vibrate) navigator.vibrate(14); } catch (er) { /* 同上 */ }
    }, 420);
  });

  host.addEventListener('pointermove', (e) => {
    if (!el) return;
    if (!dragging) {
      if (Math.abs(e.clientY - y0) > 10 || Math.abs(e.clientX - x0) > 10) {
        clearHold();
        el = null;
      }
      return;
    }
    if (pid !== null && e.pointerId !== pid) return;
    // 换位后布局挪了多远，就把基准补多远 —— 卡片始终停在手指下面。
    const d = lifeSwapAt(host, el, e.clientY);
    if (d) y0 += d;
    el.style.transform = 'translateY(' + (e.clientY - y0) + 'px) scale(1.02)';
  }, { passive: true });

  // 真拦住滚动（见上面那条注释）。
  host.addEventListener('touchmove', (e) => {
    if (dragging) e.preventDefault();
  }, { passive: false });

  const finish = (save) => {
    clearHold();
    const wasDrag = dragging;
    const picked = el;
    if (wasDrag) {
      // 松手先滑回布局位置（不是「啪」地跳回去），动画走完再摘掉浮起样式。
      if (picked) {
        picked.style.transition = 'transform .2s cubic-bezier(.22,.61,.36,1)';
        picked.style.transform = '';
        setTimeout(() => {
          picked.style.transition = '';
          picked.style.transform = '';
          picked.classList.remove('dragging');
        }, 210);
      }
      document.body.classList.remove('life-sorting');
      lifeSortHint(false);
    }
    dragging = false; el = null; pid = null;
    if (wasDrag) {
      LIFE_SORT.blockClickUntil = Date.now() + 500;
      if (save) lifeSaveOrder();
    }
  };
  window.addEventListener('pointerup', () => finish(true));
  window.addEventListener('pointercancel', () => finish(false));

  // 长按时安卓会想弹「长按选字 / 上下文菜单」，那会把拖动打断。
  host.addEventListener('contextmenu', (e) => {
    if (dragging) e.preventDefault();
  });

  // 拖动结束后那一脚 click 不要放行。
  host.addEventListener('click', (e) => {
    if (Date.now() < LIFE_SORT.blockClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
}

/* ---------------- 智慧江财：电费 / 网费（生活页组件，2026-11-25 U92） ----------------
 *
 * U91 挖出接口后真机一跑，两处不对（U92 修）：
 *  ① 电费「未绑定该房间」：findUserBindedRoom 只吃小程序内部加密 userId，
 *     明文一律「解析用户失败」—— 绑定关系拿不到，只能让用户像官方页一样
 *     **自己选一次房间**（校区→楼栋→楼层→房间，四个列表全是公开接口；
 *     实测 05417 → 余额 92.90 kWh，跟官方页一分不差）。选完存本机。
 *  ② 网费「异常」：余额接口 /pay/account 同样只吃加密 userId，明文一律 E99。
 *     用户拍板：**网费余额不要了** —— 学校网费 12.5 元/月，从充值记录推
 *     「上次充值时间 + 到期时间」更实用（/pay/detail 明文一卡通号直接可用）。
 *  ③ 弹层删掉「在 App 内打开官方页」（用户：没有用）和底部「关闭」
 *     （用户：上面已经有叉了）。
 *
 * 边界（延续 U90，别改）：
 *  ① **只读、不碰钱**。用户明确「先不做付款」；弹层里没有任何充值按钮。
 *  ② **不编数据**。接口读不到就把接口原话摆出来，绝不自己造一个数；
 *     网费到期是**按 12.5 元/月推算的**，界面上写明「预计」。
 */

/** 查询用的账号：一卡通号。🔴 只说「一卡通号」—— 用户明确不要提学号。 */
function jfAcc() { return String(store.get(KEY.jfAcc, '') || '').trim(); }
/** 电费宿舍：用户在弹层里一层层选的（学校按宿舍记账，选错就查不出）。
 *  🔴 1.5.3：宿舍**必须和一卡通号绑定**。真机反馈：换了个别人的号查，
 *  电费那格还显示"我的宿舍"（麦庐…05417），接口回"这个宿舍没绑在你的一卡通号上"。
 *  根因是房间按本机全局存，换号后没跟着变。现在房间对象带 acc，读的时候校验：
 *  账号对不上就当没选过（提示重选宿舍），绝不拿别人的宿舍去查。
 *  🔴 1.5.4：自动识别绑定房间整套删除，宿舍只有「自己选」这一种来源。 */
function jfRoom() {
  const r = store.get(KEY.jfRoom, null);
  if (!r || !r.id) return null;
  const acc = jfAcc();
  // 旧数据没有 acc 字段：就地补上当前账号（老用户不丢房间，从此有了归属）；
  // 有 acc 字段但和当前账号不同 → 这是别的号的房间，不认。
  if (!r.acc && acc) {
    try { store.set(KEY.jfRoom, { id: Number(r.id), name: String(r.name || ''), acc: acc }); }
    catch (e) { /* 补写失败不影响本次 */ }
  } else if (r.acc && acc && String(r.acc) !== acc) {
    return null;
  }
  return { id: Number(r.id), name: String(r.name || ''), acc: acc };
}

/** 记住房间（带上当前一卡通号，换号后自动失效）。 */
function jfSaveRoom(id, name) {
  try { store.set(KEY.jfRoom, { id: Number(id), name: String(name || ''), acc: jfAcc() }); }
  catch (e) { /* 存不下也先查着 */ }
}

/** 最近一次查询结果：{at, elec:{room,roomId,bal,unit}, net:{last,months,expire},
 *  rows:[{time,amount,src}], errs}。net 由充值记录推算（见 jfNetExpire）。 */
function jfData() {
  const d = store.get(KEY.jfData, null);
  return (d && typeof d === 'object') ? d : null;
}
function jfSaveData(d) {
  try { store.set(KEY.jfData, d); } catch (e) { /* 存不下不影响本次显示 */ }
}

/** 查一遍电费余额（记录另拉，见 jfLoadRecords）。接口说什么就摆什么 ——
 *  是账号没填对、还是房间没绑，用户要能从原话里看出来。 */
async function jfQuery() {
  const acc = jfAcc();
  if (!acc) {
    toast('先填一卡通号，再查询');
    jfAskAcc();
    return;
  }
  toast('正在查电费网费…', 2400);
  diagSet('jf', true, '查询中');
  let r = null;
  try {
    r = await api('/api/jf/query', { acc: acc, roomId: (jfRoom() || {}).id || 0 });
  } catch (e) {
    diagSet('jf', false, (e && e.message) || '查询失败');
    toast('查询失败：' + ((e && e.message) || e), 3600);
    renderLifeWidgets();
    return;
  }
  if (!r || !r.ok) {
    diagSet('jf', false, (r && r.error) || '查询失败');
    toast((r && r.error) || '查询失败', 3600);
    renderLifeWidgets();
    return;
  }
  const d = jfData() || {};
  d.at = Math.floor(Date.now() / 1000);
  // 🔴 1.5.4：接口不再回传「自动识别的房间」。房间只可能来自用户自己选宿舍，
  //    这里只管把本次读数落到已选宿舍上，绝不凭空记一个房间。
  const room = jfRoom();
  d.elec = r.elec
    ? { room: room ? room.name : '', roomId: room ? room.id : 0,
        bal: r.elec.bal, unit: r.elec.unit, acc: acc }
    : null;
  d.errs = r.errs || [];
  jfSaveData(d);
  diagSet('jf', d.errs.length === 0, d.errs.length ? d.errs[0] : '电费网费已查询');
  renderLifeWidgets();
  openJfSheet();
  jfLoadRecords(d);
}

/** 历史充值记录（电费 + 网费合并，网费往前找一年）。失败不挡余额；
 *  拉回来顺手把网费的「上次充值 + 到期」推出来（12.5 元/月）。 */
async function jfLoadRecords(d) {
  try {
    const r = await api('/api/jf/records', {
      acc: jfAcc(), roomId: (jfRoom() || {}).id || 0 });
    if (r && r.ok) {
      d.rows = r.rows || [];
      d.rowErrs = r.errs || [];
      d.net = jfNetExpire(d.rows);
      jfSaveData(d);
      openJfSheet();
    }
  } catch (e) { /* 记录拉不到就算了，电费余额已经在卡上 */ }
}

/** 网费没有余额可查（接口只吃加密 userId），按用户给的规矩推：学校网费
 *  12.5 元/月，最近一笔充了多少钱 ÷ 12.5 = 几个月，从充值那天往后推就是
 *  到期日。推不出来（没记录 / 金额对不上）就只报上次充值，不硬编日期。 */
function jfNetExpire(rows) {
  let last = null;
  (rows || []).forEach((r) => {
    if (r.src === 'net' && r.time && r.amount != null &&
        (!last || String(r.time) > String(last.time))) last = r;
  });
  if (!last) return null;
  const months = Math.round(Number(last.amount) / 12.5);
  let expire = null;
  if (months > 0) {
    const t = new Date(String(last.time).replace(' ', 'T'));
    if (!isNaN(t.getTime())) {
      const end = new Date(t.getTime());
      end.setMonth(end.getMonth() + months);
      const p2 = (n) => (n < 10 ? '0' : '') + n;
      expire = end.getFullYear() + '-' + p2(end.getMonth() + 1) + '-' + p2(end.getDate());
    }
  }
  return { last: last, months: months, expire: expire };
}

/** 记录组的收起状态（U93）：弹层每次重绘都重建 DOM，状态放内存里才不丢。 */
const JF_REC = { open: { elec: true, net: true } };

/** 弹层：电费余额（选过房间）+ 网费到期（记录推算）+ 充值记录。
 *  🔴 U93 两条（用户明确说的）：
 *  ① 记录分「电费 / 网费」两组、各配各的色，组头可点收起 —— 混在一起
 *     糊成一团，分不清哪笔是哪边的。
 *  ② 文案要像正常软件：**不出现任何实现细节**（接口怎么实现、钱归谁管、
 *     推算规则怎么定都是说给开发者听的）—— 这个 App 还有别人在用。 */
function openJfSheet() {
  const d = jfData();
  const acc = jfAcc();
  const room = jfRoom();
  const fmtAmt = (v) => (v == null || v === '' ? '—' : String(v));
  const elecBal = d && d.elec ? fmtAmt(d.elec.bal) : null;
  // 房间名只认「当前账号的」：换号后 room 为 null，d.elec 若还是旧号的就忽略，
  // 绝不把上一个人的宿舍名挂在新号的电费格上（真机截图证实过这个串号）。
  const elecRoom = room ? room.name
    : ((d && d.elec && d.elec.room && d.elec.acc === acc) ? d.elec.room : '');
  const elecUnit = d && d.elec && d.elec.unit ? ' ' + d.elec.unit : '';
  const net = d && d.net ? d.net : null;
  const netExpire = net && net.expire ? net.expire : null;
  let netLine = '';
  if (net && net.last) {
    netLine = '<div class="sh-sub jf-note">上次充网费：' + esc(net.last.time) +
      '（¥' + net.last.amount + '）' +
      (netExpire ? ' · 预计用到 <b>' + esc(netExpire) + '</b>' : '') +
      '</div>';
  }
  // 记录分组：电费、网费各一块，组头右侧带笔数和小计，点击整组收起。
  const jfGroup = (k, title, rows) => {
    if (!rows.length) return '';
    const sum = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const open = JF_REC.open[k];
    return '<div class="jf-g" data-k="' + k + '">' +
      '<button type="button" class="jf-ghead" data-g="' + k + '">' +
        '<i class="jf-gdot"></i><span>' + esc(title) + '</span>' +
        '<span class="cnt">' + rows.length + ' 笔 · ¥' +
          (Math.round(sum * 100) / 100) + '</span>' +
        '<span class="jf-gtog">' + (open ? '收起' : '展开') + '</span>' +
      '</button>' +
      '<div class="jf-gbody"' + (open ? '' : ' hidden') + '>' +
        rows.slice(0, 12).map((r) =>
          '<div class="jf-rec"><span class="jf-rec-d">' + esc(String(r.time || '')) + '</span>' +
          '<b>' + (r.amount == null ? '—' : '¥' + r.amount) + '</b></div>').join('') +
      '</div></div>';
  };
  let recHtml = '';
  if (d && Array.isArray(d.rows) && d.rows.length) {
    recHtml = '<div class="jf-recs">' +
      jfGroup('elec', '电费充值', d.rows.filter((r) => r.src === 'elec')) +
      jfGroup('net', '网费充值', d.rows.filter((r) => r.src === 'net')) +
      '</div>';
  } else if (d && d.at) {
    recHtml = '<div class="sh-sub jf-note">最近一年没有充值记录' +
      ((d.rowErrs && d.rowErrs.length) ? '（' + esc(d.rowErrs[0]) + '）' : '') + '。</div>';
  }
  const errHtml = (d && Array.isArray(d.errs) && d.errs.length)
    ? '<div class="sh-sub jf-note">' + d.errs.map((x) => esc(x)).join('<br>') + '</div>' : '';
  $('sheetBody').innerHTML =
    '<div class="sh-title">智慧江财</div>' +
    '<div class="sh-sub">电费余额与网费到期时间，数据来自学校官方系统。</div>' +
    '<div class="jf-bal">' +
      '<span>电费余额' + (elecRoom ? '<i class="jf-room">' + esc(elecRoom) + '</i>' : '') +
      '<b>' + (elecBal == null ? '—' : esc(elecBal) + esc(elecUnit)) + '</b></span>' +
      '<span>网费到期<b>' + (netExpire == null ? '—' : esc(netExpire)) + '</b></span>' +
    '</div>' +
    netLine +
    errHtml +
    recHtml +
    '<div class="jf-acts">' +
      '<button type="button" class="btn primary block" id="jfQueryBtn">' +
        (d && d.at ? '重新查询' : '查询电费网费') + '</button>' +
      // 🔴 1.5.4：自动识别整套删掉，「选宿舍」常驻 —— 流程就是
      //    「填一卡通号 → 选宿舍」，随时能改宿舍，不再当失败后的隐藏退路。
      '<button type="button" class="btn block" id="jfRoomBtn">选宿舍</button>' +
      '<button type="button" class="btn block" id="jfEditAcc">' +
        (acc ? '改一卡通号（现在：' + esc(acc) + '）' : '输入一卡通号') + '</button>' +
    '</div>';
  $('sheetMask').hidden = false;
  const bind = (id, fn) => {
    const el = $('sheetBody').querySelector('#' + id);
    if (el) el.addEventListener('click', fn);
  };
  bind('jfQueryBtn', jfQuery);
  bind('jfRoomBtn', jfPickRoom);
  bind('jfEditAcc', jfAskAcc);
  // 组头点击：整组收起 / 展开。状态记在 JF_REC 里，重绘不丢。
  $('sheetBody').querySelectorAll('.jf-ghead').forEach((b) => {
    b.addEventListener('click', () => {
      const k = b.dataset.g;
      JF_REC.open[k] = !JF_REC.open[k];
      const body = $('sheetBody').querySelector('.jf-g[data-k="' + k + '"] .jf-gbody');
      const tog = b.querySelector('.jf-gtog');
      if (body) body.hidden = !JF_REC.open[k];
      if (tog) tog.textContent = JF_REC.open[k] ? '收起' : '展开';
    });
  });
}

/** 选宿舍：校区 → 楼栋 → 楼层 → 宿舍，四级全是公开接口（真机可用）。
 *  🔴 1.5.4：这是**唯一**的房间来源。原来的「按一卡通号自动识别绑定房间」
 *     走 /interface/ 网关，真机一律 401，已整套删除，不再有失败退路的说法。
 *  选完存本机并立刻查一遍 —— 用户不用再点一次「重新查询」。 */
async function jfPickRoom() {
  const steps = [['campus', '校区'], ['building', '楼栋'], ['floor', '楼层'], ['room', '宿舍']];
  let id = 0;
  const names = [];
  for (const st of steps) {
    let items = null;
    try {
      const r = await api('/api/jf/rooms', { step: st[0], id: id });
      if (r && r.ok) items = r.items;
    } catch (e) { /* 统一在下面提示 */ }
    if (!items || !items.length) {
      toast(st[1] + '列表暂时加载不出来，请稍后再试', 3200);
      return;
    }
    const pid = await openPick('选' + st[1],
      st[0] === 'campus' ? '电费按宿舍记账，选到你自己的宿舍' : '',
      [{ items: items }], '');
    if (pid == null) return;   // 取消就什么都不改
    const it = items.filter((x) => String(x.id) === String(pid))[0];
    names.push(it ? it.name : ('#' + pid));
    id = Number(pid) || 0;
    if (st[0] === 'room') {
      const room = { id: id, name: names.join('') };
      jfSaveRoom(id, room.name);
      toast('宿舍已记住：' + room.name);
      jfQuery();
      return;
    }
  }
}

/** 填 / 改查询账号。
 *  🔴 1.5.4：用户「只留输入一卡通号，然后选宿舍」——自动识别绑定房间整套删掉。
 *     输完号只保存，不再偷偷发一次查询（没宿舍时那次查询只会回一句"还没选
 *     宿舍"，白等）；换号时旧宿舍按 acc 自动作废，接着让用户自己选宿舍。
 *  🔴 只说「一卡通号」—— 用户明确不要提学号。 */
async function jfAskAcc() {
  const cur = jfAcc();
  const v = await openInput('一卡通号', '填好后点「选宿舍」选你住的宿舍',
    '例如 0123456789', '保存', cur);
  if (v == null) return;
  const acc = String(v).trim();
  if (!acc) { toast('还没填一卡通号'); return; }
  const changed = acc !== cur;               // 是不是换了个号
  try { store.set(KEY.jfAcc, acc); } catch (e) { /* 存不下也继续 */ }
  // 🔴 1.5.3 保留：换号清掉上一次的电费结果，否则卡上还挂着
  //    "旧号 + 旧宿舍"的余额；旧宿舍本身不删（jfRoom() 按 acc 自动不认），
  //    换回旧号还能用。
  if (changed) {
    const d = jfData() || {};
    d.elec = null; d.errs = [];
    jfSaveData(d);
  }
  openJfSheet();                             // 重绘：账号文字、按钮都跟上
  if (!jfRoom()) {
    toast('已保存，接着点「选宿舍」选你住的宿舍');
  } else {
    // 这个号之前选过宿舍：直接查一次，省得再点「重新查询」。
    toast('已保存，正在查询…', 2400);
    await jfQuery();
  }
}

/* ============ 生活页组件（2026-11-24 U67）============
 *
 * 每个组件 = 这里的一项 + index.html 里一张 `<section class="lifew" data-life="xx">`
 * 卡片（排版照现有那四张：标题 + 标签、中间两个真数、底部状态 + 一个入口）。
 * 加新组件只做这两件事，卡片和「+ 组件」面板会自动跟上。
 *
 * 🔴 2026-11-28：用户要「小组件能下载 / 删除，以后新做的默认不下载」，同时
 *    明确 **「+ 组件」面板不要改**（仍旧是勾选显示 / 隐藏）。所以这里先把以后
 *    做下载面板要用的元数据补上，界面行为一个字没动：
 *      · `pre`  —— 出厂是不是已经装上（现有四张 true；以后新组件写 false）
 *      · `desc` —— 一句话说明，将来放在下载面板的名字下面
 *    lifeOn() 的默认值改成按 `pre` 算（现在等价于「四张全装」）。
 */
const LIFE_WIDGETS = [
  {
    id: 'hui', name: '慧生活798', tag: '慧生活798', pre: true,
    desc: '饮水机、积分、每日任务，在酱菜通里直接开关',
    state: () => {
      const dev = (WT.accounts && WT.accounts.device) || null;
      const n = wtDevRows().length;
      if (!dev || !dev.phone) return '● 还没连接设备';
      return '● ' + wtMaskPhone(dev.phone) + (n ? ' · ' + n + ' 台' : '');
    },
    manage: () => switchTab('accounts'),
  },
  {
    // 🔴 2026-11-24 U73：用户「住理生活……直接在酱菜通上面记录二维码，随时开关
    //    热水，顺便记录花费」。数据全在本机（CFG.zlDevs / KEY.zlSpend），
    //    不需要登录、也不碰慧生活798 的任何账号（用户：「798 用现在的，不要动」）。
    id: 'zl', name: '住理生活', tag: '洗澡热水', pre: true,
    desc: '洗澡热水：记设备、开关水、记这个月花了多少',
    state: () => {
      // 🔴 1.3.15：正在供水时这句必须让位 —— 卡上写「还没记录设备」，
      //    可水正在流，人会以为自己没开。
      const live = zlLive();
      if (live) return '● 正在供水 · 点开关水';
      const n = zlDevs().length;
      const s = zlSess();
      if (!n) return s ? '● 还没记录设备 · 账单已连' : '● 还没记录二维码';
      return '● ' + n + ' 台设备' + (s ? ' · 账单已连' : '');
    },
    manage: () => openZlSheet(),
  },
  {
    // 🔴 2026-11-24 U75：用户给了 QuickJump，让把「快捷跳转」做成组件。
    //    卡片上只摆最常用的五个入口，七条全的在「全部」里（见 JUMP_ENTRIES）。
    id: 'jump', name: '快递取件', tag: '取件码', pre: true,
    desc: '菜鸟、淘宝、拼多多、抖音、京东的取件码，一点直达',
    state: () => JUMP.text || '● 一点直达取件码',
    manage: () => openJumpSheet(),
  },
  // 2026-11-24：原「学校的事」组件删掉 —— 用户「还没做好，去掉」。
  // 以后要加新组件，照上面那项补一条（记得写 pre: false + desc），卡片和组件库自动出现。
  {
    // U92：智慧江财。电费余额真读（选过房间），网费显示推算的到期日，
    // 点「查询」现场拉 —— 接口层在 native.js 的 JfApi。
    id: 'jf', name: '智慧江财', tag: '电费 · 网费', pre: true,
    desc: '宿舍还剩多少电、网费哪天到期',
    state: () => {
      const d = jfData();
      if (!jfAcc()) return '● 填一卡通号后选宿舍';
      if (!jfRoom()) return '● 点「选宿舍」选你住的宿舍';
      if (!d || !d.at) return '● 点查询读电费网费';
      const age = Math.floor(Date.now() / 1000) - Number(d.at || 0);
      const ago = age < 90 ? '刚刚' : (age < 3600 ? Math.floor(age / 60) + ' 分钟前' : Math.floor(age / 3600) + ' 小时前');
      return '● ' + ago + '查过 · 点开看记录';
    },
    manage: () => openJfSheet(),
  },
];

/** 出厂就装上的那几个（pre 不是 false）。 */
function lifeDefaults() {
  return LIFE_WIDGETS.filter((w) => w.pre !== false).map((w) => w.id);
}

/** 已经下载到生活页的组件 id 列表。
 *  🔴 U117：数组为空 = 一个都没下载（空状态卡出来）—— 和以前「全部勾掉」同义。
 *    老配置里存的是「勾选显示的那几个」，语义正好对得上，不用迁移。 */
function lifeOn() {
  let v = CFG.lifeWidgets;
  if (!Array.isArray(v)) {
    const d = lifeDefaults();
    CFG.lifeWidgets = d;
    try { store.set(KEY.settings, CFG); } catch (e) { /* 存不了不影响显示 */ }
    return d.slice();
  }
  // 🔴 2026-11-24 U73/U75/U90：住理生活、快递取件、智慧江财都是后来加的组件。
  //    老用户的 lifeWidgets 里没有它们 —— 不补的话他升级完在生活页什么都看不到
  //    （还以为是坏了）。只补**一次**：补完打上标记，之后他自己勾掉就不再管
  //    （尊重他的选择，不能每次启动都硬塞回来）。
  [['zl', 'zlAdded'], ['jump', 'jumpAdded'], ['jf', 'jfAdded']].forEach(([id, flag]) => {
    if (CFG[flag]) return;
    CFG[flag] = true;
    if (v.indexOf(id) < 0) v.push(id);
    CFG.lifeWidgets = v;
    try { store.set(KEY.settings, CFG); } catch (e) { /* 存不了不影响显示 */ }
  });
  // 🔴 2026-11-24：老配置里存着已删除组件的旧 id（如 school）。
  //    原样返回会让「所有卡片都隐藏」但「数组非空、空状态也不显示」⇒ 整页空白。
  //    滤掉不存在的 id 后：真一个都没下载 = 空数组，空状态卡才会出来。
  const ids = LIFE_WIDGETS.map((w) => w.id);
  const clean = v.filter((id) => ids.indexOf(id) >= 0);
  if (clean.length !== v.length) {
    CFG.lifeWidgets = clean;
    try { store.set(KEY.settings, CFG); } catch (e) { /* 存不了不影响显示 */ }
  }
  return clean;
}

/** 重画生活页：显隐 + 摘要数字 + 每张贴卡底部的状态字。 */
function renderLifeWidgets() {
  const host = $('lifeWidgets');
  if (!host) return;
  // 卡片上这两个数是**真读到的数据**，不是预算：饮水余额 / 可用积分。
  // U88：空数据不再一律写「—」——「—」分不出是没登录还是读不到。
  // 没登录写「未登录」，登录了但这次没读到才写「—」。
  const wtDevIn = !!(WT.accounts && WT.accounts.device);
  const wtScoreIn = !!(WT.accounts && WT.accounts.score);
  const bal = $('lifeHuiBal');
  if (bal) bal.textContent = (typeof WT.bal === 'number' && isFinite(WT.bal))
    ? '¥' + WT.bal.toFixed(2) : (wtDevIn ? '—' : '未登录');
  const score = $('lifeHuiScore');
  if (score) score.textContent = (WT.score && typeof WT.score.valid === 'number' &&
    isFinite(WT.score.valid)) ? String(WT.score.valid) : (wtScoreIn ? '—' : '未登录');
  // 住理生活：本月支出 / 本月次数。
  // 🔴 优先用**住理账单**（真数），没登录或没缓存才退回本机手记。
  //    两个来源不能相加：手记多半就是照账单抄的，一加就翻倍。
  // 🔴 都没记过：没登录写「未登录」，登录了但还没读到写「—」——
  //    0.00 会被读成「这个月一分没花」，「—」会被读成「坏了」。
  const zlTot = zlTotals();
  const zlM = $('lifeZlMonth');
  if (zlM) zlM.textContent = zlTot.monN ? '¥' + zlTot.mon.toFixed(2)
    : (zlSess() ? '—' : '未登录');
  const zlT = $('lifeZlTimes');
  if (zlT) zlT.textContent = zlTot.monN ? String(zlTot.monN)
    : (zlSess() ? '—' : '未登录');
  // 正在供水时卡片那颗按钮改叫「关水」—— 这一步点下去就是关，不是再开一次。
  const zlGo = $('lifeZlGo');
  if (zlGo) zlGo.textContent = zlLive() ? '关水 ›' : '去洗澡 ›';
  // 进生活页顺手拉一次账单（30 分钟节流）。失败不打扰：卡上是上次的缓存。
  // 🔴 另加一道 60 秒的「尝试节流」：拉失败会重画这一页，而重画又会走到这里 ——
  //    只按缓存时间判断的话，网络一断就是死循环。
  if (zlSess()) {
    const nowSec = Date.now() / 1000;
    const c = zlBillsCache();
    const stale = !c || nowSec - Number(c.at || 0) > 1800;
    if (stale && nowSec - (ZL.billsTry || 0) > 60) {
      ZL.billsTry = nowSec;
      zlLoadBills(true);
    }
  }
  const on = lifeOn();
  // U92：智慧江财 —— 电费余额是官方接口读回的；网费不查余额（接口只认
  // 加密登录串），显示按 12.5 元/月推算的到期日期，没推出来写「—」。
  const jd = jfData();
  const je = $('lifeJfElec');
  if (je) je.textContent = (jd && jd.elec && jd.elec.bal != null)
    ? (String(jd.elec.bal) + (jd.elec.unit ? ' ' + jd.elec.unit : '')) : '—';
  const jn2 = $('lifeJfNet');
  if (jn2) jn2.textContent = (jd && jd.net && jd.net.expire) ? String(jd.net.expire) : '—';
  // 快递取件：把「装了哪几个 App」查好（60 秒节流），下面统一写状态字。
  jumpPaintState();
  // 住理「供水中」的整卡高亮。
  const zw = $('lifeZlWidget');
  if (zw) zw.classList.toggle('live', !!zlLive());
  LIFE_WIDGETS.forEach((w) => {
    const el = host.querySelector('[data-life="' + w.id + '"]');
    if (!el) return;
    el.hidden = on.indexOf(w.id) < 0;
    const st = el.querySelector('.lifew-st');
    if (st) {
      let text = '';
      try { text = String(w.state() || ''); } catch (e) { text = ''; }
      st.textContent = text;
    }
  });
  // 🔴 2026-11-24 U68：全部组件都勾掉时 show 空状态卡，否则藏起来。
  const empty = $('lifeEmpty');
  // 插件卡上的「两个数」也会变（余额、第几周…），一起重画。
  pluginPaintStats();
  if (empty) empty.hidden = on.length > 0;
}

/** 慧生活详情：点浅色摘要卡打开。功能 DOM 全在里面，id 和事件都不动。 */
function openLifeDetail() {
  const m = $('lifeDetailMask');
  if (!m) return;
  m.hidden = false;
  // 内容高，每次打开都从头看，别接着上次滑到的位置。
  const s = m.querySelector('.sheet');
  if (s) s.scrollTop = 0;
  resetViewportShift();
}

function closeLifeDetail() {
  const m = $('lifeDetailMask');
  if (!m || m.hidden) return false;
  m.hidden = true;
  resetViewportShift();
  return true;
}

/* ===== 插件市场（2026-11-28 U118）=====
 * 用户原话：「加一个插件市场，插件只能在 GitHub 上下载，由你改编然后上传」
 *          「插件是不是也能更新」
 *          「能不能加一个别人也能提交插件的功能，就出现在插件市场里面，
 *            还有下载的插件也在插件市场里面管理」。
 *
 * 四处刻意的限制，都是有意的：
 *  ① 只有 GitHub 一个源（不写 Gitee 备援）。插件会被当代码执行 —— 多一个源，
 *     就多一个能改 App 行为的地方。Gitee 那份镜像照旧同步源码，但 App **不读它**；
 *     域名白名单另在 native.js 的 pluginFetch 里卡一道。
 *  ② 清单里带 size / sha256，装之前先核；核不上就不装。宁可装不上，也不能装一个
 *     「看着像、其实被动过」的文件。
 *  ③ 插件只能「登记一张卡」，不能往页面里塞 HTML：宿主给什么字段就画什么
 *     （名字 / 标签 / 两个数 / 一句状态 / 一个按钮），排版和现有四张卡一模一样。
 *     界面不会花，插件也点不坏别处。
 *  ④ 别人交上来的插件**经我审核后再上架**，App 不直接装用户发来的文件 ——
 *     不然「只能在 GitHub 下载」这条就白写了。
 *
 * 插件包就是一个 .js，长这样（排版不用它管）：
 *   plugin({
 *     name: '签到提醒', tag: '学习通',
 *     stats: () => [{ k: '待签', v: '2' }],
 *     state: () => '● 下一节 10:00 开始',
 *     action: { label: '去看看', run() { plugin.toast('……'); } }
 *   });
 */
/* 🔴 raw.githubusercontent.com **区分 owner 大小写**：仓库是 `Vesper-a11y`，
 *    写成小写 `vesper-a11y` 在真机上直接连不上（实测 000 / 404），
 *    而 github.com 那层是不区分的（会 302 到规范地址）。
 *    所以这里写死规范大小写，不要再化简成 UPDATE_OWNER。 */
const PLUGIN_RAW = 'https://raw.githubusercontent.com/Vesper-a11y/' + UPDATE_REPO + '/main/';
const PLUGIN_INDEX_URLS = [
  PLUGIN_RAW + 'plugins/index.json',
  'https://github.com/' + UPDATE_OWNER + '/' + UPDATE_REPO + '/releases/latest/download/plugins.json'
];
/* 2026-11-29：上限放开。插件早就不只管生活页了 —— 能注册整页、往底部导航
 * 加一格、改外观，纯外观插件一张卡都不占。原来那句「装太多生活页会滚不到底」
 * 因此不成立（用户 2026-11-28 指出：「这个插件不仅限于生活啊」）。
 * 这里仍留一个很大的安全阀：清单万一被塞进几万条，不能把手机拖死。
 * 真撞上会在市场顶部明说「还有 N 个没列出来」—— 不静默裁掉。 */
const PLUGIN_MAX_N = 500;
const PLG = { index: null, at: 0, err: '' };
/* 跑起来之后登记在那儿的卡片定义（key 是 `plg:<id>`）。 */
const PLG_W = {};

/** 已装插件 `{id:{ver,code,size,at}}`。 */
function pluginInstalled() {
  const v = store.get(KEY.plugins, {});
  return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
}

/** 插件代码单独存一份（`zt.plugin.<id>`），卸载时一起删。 */
function pluginCodeKey(id) { return 'zt.plugin.' + id; }

/** 清单里的这个是不是比装着的那个新。
 *  有数字 code 就比 code（1.0.10 和 1.0.9 才不会比反），没有才退回比版本字符串。 */
function pluginNewer(p, cur) {
  // 没装的不算「可更新」——更新是相对已装版本而言；否则市场里每条未装插件都会被数成一个可更新。
  if (!cur) return false;
  const a = Number(p.code) || 0;
  const b = Number(cur.code) || 0;
  if (a && b) return a > b;
  return String(cur.ver || '') !== String(p.ver || '');
}

/** 装着的里面有几个能升级。 */
function pluginUpdates() {
  const idx = PLG.index;
  if (!idx || !Array.isArray(idx.plugins)) return 0;
  const has = pluginInstalled();
  let n = 0;
  idx.plugins.forEach((p) => { if (pluginNewer(p, has[p.id])) n++; });
  return n;
}

/** 「我的」那行右边的字：可更新 > 已装 > 没装。 */
function pluginEntryText() {
  const up = pluginUpdates();
  if (up) return up + ' 个可更新';
  const n = Object.keys(pluginInstalled()).length;
  return n ? '已装 ' + n + ' 个' : '还没装插件';
}

function pluginPaintEntry() {
  const el = $('mePlugin');
  if (el) el.textContent = pluginEntryText();
}

/** 清单里的 `shots` → 可用的图片地址（最多 3 张）。
 *  2026-11-29：用户「可不可以在插件市场看到样例图片」。
 *  🔴 只收仓库内的相对路径，或 GitHub 自己的地址。外链图一律丢掉：
 *     每打开一次市场就打到作者服务器一次，等于把「谁在看」送出去，
 *     跟这个 App 「不外发数据」的口径冲突。 */
function pluginShots(v) {
  const a = Array.isArray(v) ? v : (typeof v === 'string' && v ? [v] : []);
  // 先剔掉外链，再截 3 张 —— 外链不该白占一个名额。
  return a.map((s) => String(s || '').trim()).filter(Boolean).map((s) => {
    if (/^https?:\/\//i.test(s)) {
      return /^https:\/\/(raw\.githubusercontent\.com|github\.com|objects\.githubusercontent\.com)\//i.test(s) ? s : '';
    }
    return PLUGIN_RAW + s.replace(/^\/+/, '');
  }).filter(Boolean).slice(0, 5);
}

/** 清单里的 `changes` → 「这次更新了什么」。
 *  2026-12-01 用户：「再加一个更新介绍功能，让更新插件的作者能写新增了什么东西」。
 *  作者在清单里写一条字符串（一行一条也行，用换行或数组都认），最多展示 4 条。
 *  🔴 只当文字展示，不解析、不执行 —— 清单是外部文件，不能让它带 HTML 进来。 */
function pluginChanges(v) {
  const a = Array.isArray(v) ? v : (typeof v === 'string' && v ? v.split(/\r?\n/) : []);
  return a.map((s) => String(s || '').replace(/^[\s\-*•·]+/, '').trim())
    .filter(Boolean).slice(0, 4).map((s) => s.slice(0, 80));
}

/** 清单里一条 → 规整成固定形状。字段不全的直接丢掉（宁可少一个，不装半个）。 */
function pluginNorm(raw) {
  const p = raw || {};
  const id = String(p.id || '').trim();
  if (!/^[a-z0-9][a-z0-9_-]{1,30}$/.test(id)) return null;
  const file = String(p.file || '').trim();
  const ver = String(p.ver || p.version || '').trim();
  if (!file || !ver) return null;
  return {
    id: id,
    name: String(p.name || id).slice(0, 20),
    tag: String(p.tag || '插件').slice(0, 10),
    desc: String(p.desc || '').slice(0, 90),
    // 2026-12-01：作者写的「这次更新了什么」，装的时候也存一份到本机。
    changes: pluginChanges(p.changes),
    ver: ver.slice(0, 20),
    code: parseInt(p.code, 10) || 0,
    file: file,
    size: parseInt(p.size, 10) || 0,
    sha256: String(p.sha256 || '').toLowerCase(),
    need: String(p.need || '').slice(0, 20),
    // U119：卡片上要写「谁提交的、什么时候」。这两个字段缺了也照装 ——
    // 早期清单没有它们，不能因此把插件当坏的。
    by: String(p.by || '').slice(0, 32),
    at: String(p.at || '').slice(0, 20),
    // 头衔：作者 / 维护者 / 贡献者。U120 用户要求自己的插件标「作者」。
    role: String(p.role || '').slice(0, 6),
    // 2026-11-29：样例截图。清单里写相对路径（plugins/<id>/shot-1.png），
    // 这里拼成 raw 绝对地址，<img src> 直接用（CSP 的 img-src 放了 https）。
    shots: pluginShots(p.shots)
  };
}

/** 拉清单。只用 GitHub；两个固定地址，第一个读不到才试第二个。
 *  🔴 地址里不能带版本号：带了就变成「每个包只读自己那一版」，永远看不到新版。 */
async function pluginLoadIndex(force) {
  if (PLG.index && !force) return PLG.index;
  PLG.err = '';
  if (!NATIVE) { PLG.err = '网页版装不了插件，装到手机上才能用'; return null; }
  for (let i = 0; i < PLUGIN_INDEX_URLS.length; i++) {
    let r = null;
    try { r = await api('/api/plugin/fetch', { url: PLUGIN_INDEX_URLS[i] }); } catch (e) { r = null; }
    if (!r || !r.ok) continue;
    let j = null;
    try { j = JSON.parse(String(r.body || '')); } catch (e) { continue; }
    const list = (j && Array.isArray(j.plugins)) ? j.plugins : [];
    /* 2026-11-29：先算「一共几条、被留下几条」，别像以前那样 slice 完就当没这回事。
     * 市场顶部会照着 over 说一句「还有 N 个没列出来」—— 少东西可以，但得说。 */
    const all = list.map(pluginNorm).filter(Boolean);
    const over = Math.max(0, all.length - PLUGIN_MAX_N);
    PLG.index = { plugins: all.slice(0, PLUGIN_MAX_N), over: over };
    PLG.at = Math.floor(Date.now() / 1000);
    return PLG.index;
  }
  PLG.err = '连不上 GitHub';
  return null;
}

/** 算 sha256。老内核没有 crypto.subtle 时返回 null —— 那就只靠大小核
 *  （所以清单里的 size 我一定写，它是最后一道）。 */
async function pluginSha(text) {
  try {
    const buf = new TextEncoder().encode(text);
    const d = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(d)).map((b) => ('0' + b.toString(16)).slice(-2)).join('');
  } catch (e) { return null; }
}

/** 下载插件代码并核对。清单里的 file 可以是相对路径，也可以是整条 https 地址。 */
async function pluginFetchCode(p) {
  const raw = String(p.file || '');
  const url = /^https?:\/\//i.test(raw) ? raw : PLUGIN_RAW + raw.replace(/^\/+/, '');
  let r = null;
  try { r = await api('/api/plugin/fetch', { url: url }); } catch (e) { r = null; }
  if (!r || !r.ok) return { ok: false, err: (r && r.error) || '没下下来' };
  const text = String(r.body || '');
  // 先核大小：清单写了就必须一个字节都不差（差一点就说明发的不是同一份）。
  if (p.size && text.length !== p.size) return { ok: false, err: '文件大小对不上' };
  if (p.sha256) {
    const got = await pluginSha(text);
    if (got && got !== p.sha256) return { ok: false, err: '文件校验没通过' };
  }
  return { ok: true, text: text };
}

/** 跑插件代码，拿它登记的那张卡。
 *  🔴 只交出几个函数（toast / data / week），不把 window 递进去 ——
 *     插件不该能改别处。 */
/* ===== 插件宿主与账本（2026-11-28 U132：完全放开）=====
 *
 * 用户原话：「JS 插件完全放开宿主权限，不做能力隔离。插件可以调用宿主里几乎所有
 * Kotlin、Compose 相关方法：注册/替换路由、修改任意页面 UI、改动底部导航、读写
 * 全部本地配置、调用原生工具类。不用做权限白名单拦截。
 * 但是保留两条底线：
 *   1. 插件不能删除、覆盖主 App 本体的源码/安装包文件；
 *   2. 销毁插件上下文、卸载插件时，插件带来的所有界面改动、状态修改全部清理复原。」
 *
 * 说明一句现实：这个 App 的界面是 WebView 里的 HTML/CSS/JS，不是 Compose。
 * 所以「Kotlin / Compose 方法」在这里对应的是「宿主全部 JS 函数 + 原生桥接
 * NativeApi / Android 上的全部方法」—— 下面 host 把这两层整块摊开。
 *
 * 三条落地方式（都不靠白名单）：
 *   ① 不再限制插件能碰什么：host 把路由、页面、底部导航、配置、存储、原生桥接
 *      全给出去；插件代码本身也跑在全局作用域，全局函数本来就能直接调。
 *   ② 底线 1：App 源码在 assets 里，WebView 对它只读；安装包在应用私有目录，
 *      JS 侧没有任何「写文件 / 删文件」的入口。原生那层再加一道 guardPath，
 *      带路径的调用先看是不是安装包或 assets，是就直接拒（见 NativeBridge.java）。
 *   ③ 底线 2：卸载时「还账 + 重载」。插件经 host 写过的每个存储键，都记下了
 *      安装前的原值，卸载时逐个还回去；界面、路由、底部导航这些内存里的改动，
 *      卸载后重载一次就全没了 —— 不管插件改得多乱，重载完就是原样。
 *      不做「猜插件改了什么」的反向分析：那玩意儿永远漏，重载才是确定的答案。
 */
const PLG_LEDGER = Object.create(null);   // pid -> { keys: Map<键, 安装前的原始字符串|null> }
const PLG_PAGES = [];                     // 插件注册的页面名，pgOnly 要认

function plgLedger(pid) {
  const k = String(pid || '');
  if (!PLG_LEDGER[k]) PLG_LEDGER[k] = { keys: new Map() };
  return PLG_LEDGER[k];
}

/** 记下某个存储键「插件动手之前」的样子。同一个键只记第一次。 */
function plgNoteKey(pid, key) {
  const L = plgLedger(pid);
  const k = String(key || '');
  if (!k || L.keys.has(k)) return;
  let raw = null;
  try { raw = localStorage.getItem(k); } catch (e) { raw = null; }
  L.keys.set(k, raw);
}

/** 卸载时还账：插件写过的键全部退回安装前（原来没有的就删掉）。 */
function plgUndoKeys(pid) {
  const L = PLG_LEDGER[String(pid || '')];
  if (!L) return 0;
  let n = 0;
  L.keys.forEach((raw, k) => {
    try {
      if (raw == null) localStorage.removeItem(k);
      else localStorage.setItem(k, raw);
      n++;
    } catch (e) { /* 存不下也无所谓：重载之后界面还是干净的 */ }
  });
  L.keys.clear();
  return n;
}

/** 交给插件的宿主面。不裁剪、不白名单 —— 想调什么直接调。 */
/* ================================================================
 * 插件整页接管（2026-11-29）
 * ================================================================
 *
 * 插件能把宿主**已有的某一页**整个换掉（不是再加一页）。
 * 现在只开了一格：`cx` —— 学习页里「学习通」那一块（#cxBody）。
 *
 * 🔴 装了就换、卸了就还：没装插件时这里一行都不跑，宿主那页一个字节不变。
 *    所以「默认界面保持原样」和「插件装上变样」是同一套代码的两个状态，
 *    不需要在宿主里做开关。
 * 🔴 样式一律加 `#cxBody` 前缀再注入：插件写 `.card{...}` 也只作用于这一页，
 *    不会把整个 App 的卡片改掉。
 * 🔴 卸载插件时 plgViewDropPid 会把 DOM、样式、定时器一起撤掉，
 *    然后按老路重画一次 —— 不留半张插件界面在屏幕上。
 */

/** name → { pid, def, timer } */
const PLG_VIEWS = {};

/** 现在开放的接管位：名字 → 宿主那一页的容器 id。 */
/* 插件能接管的整页。2026-11-30 起只剩「学习通」那一页：
 * 「签到」页的签到助手插件已废弃，改由宿主自己画（见 signPaint），
 * 少一个接管位 → 插件再怎么装也顶不掉新签到界面。 */
const PLG_VIEW_SLOT = { cx: 'cxBody' };

/** 这一页归谁管？返回插件 id（空串 = 宿主自己画）。
 *  🔴 插件被卸掉但 DOM 还挂着：视同没接管，顺手把那页还回去。 */
function plgViewOwner(name) {
  const v = PLG_VIEWS[String(name || '')];
  if (!v) return '';
  const inst = pluginInstalled();
  if (!inst[v.pid]) {
    plgViewRestore(name);
    return '';
  }
  return v.pid;
}

/** 注入 / 撤掉插件样式。 */
function plgViewStyle(pid, css, scopeSel) {
  const id = 'plgv-css-' + pid;
  let el = document.getElementById(id);
  if (!css) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = id;
    (document.head || document.documentElement).appendChild(el);
  }
  // 🔴 参数顺序是 (css, scope) —— 和卡片那套共用同一个函数。
  el.textContent = plgScopeCss(String(css || ''), String(scopeSel || ''));
}

/** 给这一页挂事件：`data-act` 交给插件的 on[名字]。
 *  只挂一次（容器不随重画换掉，只换内层 innerHTML）。 */
function plgViewWire(name, box, def) {
  if (box.dataset.plgvWired) return;
  box.dataset.plgvWired = '1';
  const fire = (ev) => {
    const t = ev.target;
    const hit = (t && t.closest) ? t.closest('[data-act]') : null;
    if (!hit || !box.contains(hit)) return;
    const act = hit.getAttribute('data-act');
    const fn = def.on && def.on[act];
    if (typeof fn !== 'function') return;
    try { fn(hit, ev); }
    catch (e) { toast('插件出了点问题：' + ((e && e.message) || e)); }
    // 点了按钮就重画一次（输入框的 input 事件不重画，否则光标会跳）
    if (ev.type === 'click') {
      const tag = (hit.tagName || '').toUpperCase();
      if (tag !== 'INPUT' && tag !== 'LABEL' && tag !== 'TEXTAREA') {
        try { plgViewPaint(name); } catch (e2) { /* 画坏了上面已经有 toast */ }
      }
    }
  };
  box.addEventListener('click', fire);
  box.addEventListener('change', fire);
}

/** 画。没接管就返回 false，交给宿主自己那套。 */
function plgViewPaint(name) {
  const v = PLG_VIEWS[String(name || '')];
  if (!v) return false;
  const slotId = PLG_VIEW_SLOT[name];
  const box = slotId ? $(slotId) : null;
  if (!box) return false;
  const def = v.def || {};

  let inner = box.querySelector('.plgv-in');
  if (!inner) {
    box.innerHTML = '';
    inner = document.createElement('div');
    inner.className = 'plgv-in';
    box.appendChild(inner);
    box.dataset.plgview = name;
    box.dataset.plg = v.pid;
    plgViewStyle(v.pid, def.css || '', slotId ? ('#' + slotId) : '');
    plgViewWire(name, box, def);
    if (typeof def.mount === 'function') {
      try { def.mount(box); } catch (e) { /* 挂不上就少个定时器 */ }
    }
  }

  let raw = '';
  try {
    raw = (typeof def.html === 'function') ? String(def.html() || '') : String(def.html || '');
  } catch (e) {
    raw = '<div class="plgv-err">这一页画不出来：' +
      esc(String((e && e.message) || e)) + '</div>';
  }
  if (inner.__sig !== raw) {
    inner.__sig = raw;
    inner.innerHTML = raw;
  }

  // 自动重画（倒计时之类）。refresh 单位毫秒，0 = 不自动。
  const ms = Number(def.refresh) || 0;
  if (v.timer) { clearInterval(v.timer); v.timer = 0; }
  if (ms > 0) v.timer = setInterval(() => { try { plgViewPaint(name); } catch (e) { /* 下次再画 */ } }, ms);
  return true;
}

/** 把这一页还给宿主：撤 DOM、撤样式、撤定时器，然后按老路重画一次。 */
function plgViewRestore(name) {
  const n = String(name || '');
  const v = PLG_VIEWS[n];
  if (v && v.timer) clearInterval(v.timer);
  delete PLG_VIEWS[n];
  const pid = v && v.pid;
  if (pid) plgViewStyle(pid, '');
  const slotId = PLG_VIEW_SLOT[n];
  const box = slotId ? $(slotId) : null;
  // 先让插件自己收拾（定时器、事件监听都在它那儿），再拆 DOM。
  if (box && v && v.def && typeof v.def.unmount === 'function') {
    try { v.def.unmount(box); } catch (e) { /* 收不干净也不拦着还页 */ }
  }
  if (box) {
    box.innerHTML = '';
    delete box.dataset.plgvWired;
    delete box.dataset.plgview;
    delete box.dataset.plg;
  }
  if (n === 'cx') { try { cxPaint(); } catch (e) { /* 画不出来下次再画 */ } }
  if (n === 'sign') { try { signPaint(); } catch (e) { /* 画不出来下次再画 */ } }
  return true;
}

/** 某个插件被卸掉了：它接管的页全部还回去。 */
function plgViewDropPid(pid) {
  Object.keys(PLG_VIEWS).forEach((n) => {
    if (n === '__last') return;
    if (PLG_VIEWS[n] && PLG_VIEWS[n].pid === pid) plgViewRestore(n);
  });
}

/* ---- 带登录态的请求（插件用） ----
 *
 * 1.0.5 的原生层没有专门的「插件请求」接口，但 `Android.req2` 一直都在，
 * cookie 也一直在 Java 那个罐子里 —— 所以这里包一层：**自己的 id 先认，
 * 其余原样交回给 native.js**，两边不抢号。
 */
const PLG_HTTP = { seq: 0, wait: {}, wrapped: false };

function plgHttp(method, url, body, referer, headers) {
  return new Promise((resolve, reject) => {
    const A = window.Android;
    if (!A || typeof A.req2 !== 'function') {
      reject(new Error('这个壳发不了请求'));
      return;
    }
    if (!PLG_HTTP.wrapped) {
      const prev = window.__nativeDone;
      window.__nativeDone = function (id, text) {
        const p = PLG_HTTP.wait[id];
        if (p) {
          delete PLG_HTTP.wait[id];
          try { p.resolve(JSON.parse(text)); } catch (e) { p.reject(e); }
          return;
        }
        if (typeof prev === 'function') return prev(id, text);
      };
      PLG_HTTP.wrapped = true;
    }
    const id = 'plg' + (++PLG_HTTP.seq);
    PLG_HTTP.wait[id] = { resolve: resolve, reject: reject };
    let hj = '';
    if (headers) { try { hj = JSON.stringify(headers); } catch (e0) { hj = ''; } }
    try {
      A.req2(id, method, url, body || '', referer || '', hj);
    } catch (e) {
      delete PLG_HTTP.wait[id];
      reject(new Error('请求没发出去：' + e));
    }
  });
}

function pluginHost(pid) {
  const note = (k) => plgNoteKey(pid, k);
  const doc = document;
  const qsa = (sel, root) => Array.prototype.slice.call((root || doc).querySelectorAll(sel));

  const cfg = {
    /* 直接给 CFG 本体：改了内存里的值立刻生效；要落盘再调 save()。 */
    all() { return CFG; },
    get(k, d) { return (k in CFG) ? CFG[k] : d; },
    set(k, v) { CFG[k] = v; return true; },
    save() { note(KEY.settings); return store.set(KEY.settings, CFG); },
  };

  const storeApi = {
    get(k, d) { return store.get(k, d); },
    set(k, v) { note(k); return store.set(k, v); },
    del(k) { note(k); return store.del(k); },
    raw(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    keys() { try { return Object.keys(localStorage); } catch (e) { return []; } },
  };

  const route = {
    go(name) { try { switchTab(String(name)); return true; } catch (e) { return false; } },
    back() { closePluginPage(); },
    cur() { return CUR_PAGE; },
    /** 注册一整页（左侧返回、标题、内容都归插件）。重名会被拒。 */
    add(o) {
      const d = o || {};
      const name = String(d.name || '').trim();
      if (!name || doc.getElementById('page-' + name)) return false;
      const scope = 'plg:' + pid + ':' + name;
      const sec = doc.createElement('section');
      sec.className = 'page';
      sec.id = 'page-' + name;
      sec.hidden = true;
      sec.setAttribute('data-plgpage', scope);
      sec.innerHTML =
        '<header class="pagehead">' +
          '<button class="ghost-btn back" type="button" aria-label="返回">' +
            '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>' +
          '<h1></h1></header>' +
        '<div class="scroll"><div class="plgpg-in"></div></div>';
      sec.querySelector('h1').textContent = String(d.title || name);
      const inner = sec.querySelector('.plgpg-in');
      const css = plgScopeCss(d.css || '', '[data-plgpage="' + scope + '"]');
      if (css) {
        const st = doc.createElement('style');
        st.setAttribute('data-plg', scope);
        st.textContent = css;
        sec.appendChild(st);
      }
      inner.innerHTML = plgCleanHtml(d.html || '');
      sec.querySelector('.back').addEventListener('click', () => {
        try { switchTab(String(d.back || 'campus')); } catch (e) { /* 回不去就待着 */ }
      });
      (doc.querySelector('main') || doc.body).appendChild(sec);
      PLG_PAGES.push(name);
      return true;
    },
    remove(name) {
      const n = String(name || '');
      const sec = doc.getElementById('page-' + n);
      if (!sec) return false;
      if (CUR_PAGE === n) { try { switchTab('campus'); } catch (e) { /* 已经在走 */ } }
      if (sec.parentNode) sec.parentNode.removeChild(sec);
      const i = PLG_PAGES.indexOf(n);
      if (i >= 0) PLG_PAGES.splice(i, 1);
      return true;
    },
    list() { return qsa('.page').map((el) => el.id.replace(/^page-/, '')); },
  };

  const nav = {
    list() {
      return qsa('.tab').map((b) => ({
        tab: b.dataset.tab || '',
        label: ((b.querySelector('span') || {}).textContent || '')
      }));
    },
    /** 底部加一格。before 写现有 tab 名就插在它前面，不写就排在最后。 */
    add(o) {
      const d = o || {};
      const tab = String(d.tab || '').trim();
      const bar = doc.querySelector('.tabbar');
      if (!tab || !bar || bar.querySelector('.tab[data-tab="' + tab + '"]')) return false;
      const b = doc.createElement('button');
      b.className = 'tab';
      b.dataset.tab = tab;
      b.innerHTML = String(d.icon || '') + '<span></span>';
      b.querySelector('span').textContent = String(d.label || tab);
      b.addEventListener('click', () => { try { switchTab(tab); } catch (e) { /* 忽略 */ } });
      const at = d.before ? bar.querySelector('.tab[data-tab="' + d.before + '"]') : null;
      if (at) bar.insertBefore(b, at); else bar.appendChild(b);
      return true;
    },
    remove(tab) {
      const t = String(tab || '');
      const b = doc.querySelector('.tabbar .tab[data-tab="' + t + '"]');
      if (!b) return false;
      if (b.parentNode) b.parentNode.removeChild(b);
      if (CUR_PAGE === t) { try { switchTab('schedule'); } catch (e) { /* 忽略 */ } }
      return true;
    },
    setLabel(tab, text) {
      const s = doc.querySelector('.tabbar .tab[data-tab="' + String(tab) + '"] span');
      if (!s) return false;
      s.textContent = String(text == null ? '' : text);
      return true;
    },
    setIcon(tab, svg) {
      const b = doc.querySelector('.tabbar .tab[data-tab="' + String(tab) + '"]');
      if (!b) return false;
      const old = b.querySelector('svg');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      const tmp = doc.createElement('span');
      tmp.innerHTML = String(svg || '');
      const fresh = tmp.querySelector('svg');
      if (fresh) b.insertBefore(fresh, b.firstChild);
      return true;
    },
  };

  return {
    id: pid,
    win: window,
    doc: doc,
    cfg: cfg,
    store: storeApi,
    route: route,
    nav: nav,
    native: (typeof NativeApi !== 'undefined') ? NativeApi : null,
    android: (typeof Android !== 'undefined') ? Android : (window.Android || null),
    version: APP_VERSION,
    /** 宿主接口版本。插件用 `if (host.api >= 2)` 判断新接口在不在，
     *  别靠 App 版本号猜 —— 版本号是给用户看的。
     *  1 = 1.0.5 那套（card / page / route / nav / cfg / http / cx 只读）
     *  2 = 1.0.6：多账号（cx.accounts / acctSave / acctSwitch / acctDel）+ view.replace */
    api: 2,
    /** 整页接管：现在只开 `cx`（学习页的「学习通」那一块）。 */
    view: {
      replace(name, def) {
        const n = String(name || '');
        if (!PLG_VIEW_SLOT[n]) return false;
        PLG_VIEWS[n] = { pid: pid, def: def || {}, timer: 0 };
        try { plgViewPaint(n); } catch (e) { /* 画不出来下次再画 */ }
        return true;
      },
      paint(name) { return plgViewPaint(String(name || '')); },
      restore(name) { return plgViewRestore(String(name || '')); },
      has(name) { return !!plgViewOwner(String(name || '')); },
      owner(name) { return plgViewOwner(String(name || '')); },
      slots() { return Object.keys(PLG_VIEW_SLOT); },
    },
    /** 宿主那份学习通数据（和签到卡、顶部提醒同一个源）。 */
    cx: {
      state() { return CX.state; },
      data() { return CX.data; },
      signs() { return (CX.data && Array.isArray(CX.data.signs)) ? CX.data.signs : []; },
      items() { return (CX.data && Array.isArray(CX.data.items)) ? CX.data.items : []; },
      done() { return (CX.data && Array.isArray(CX.data.doneItems)) ? CX.data.doneItems : []; },
      /** 认不出类别的活动（抢答 / 白板 / 教案这些都在这儿）。 */
      others() { return (CX.data && Array.isArray(CX.data.otherItems)) ? CX.data.otherItems : []; },
      scan() { return CX.scan; },
      user() { return CX.user; },
      home() { return CX_HOME; },
      open(it) { try { return !!cxSignOpen(it); } catch (e) { return false; } },
      rescan(force) {
        try { cxScanStart(true, !!force); return true; } catch (e) { return false; }
      },
      /* 多账号（2026-11-29）：账号 = 一份 cookie 快照 + 身份，快照只在原生层，
       * 宿主和插件都只拿得到「有哪些号、哪个在用」。
       * 🔴 同一时刻只有一个活动账号（罐子是进程级的）：切号会清掉上一号的
       *    缓存 / 收件箱 / 存的密码，调用方切完要重新 scan 一次。 */
      accounts() {
        try {
          if (typeof Android === 'undefined' || !Android.cxAcctList) return [];
          return JSON.parse(String(Android.cxAcctList() || '[]'));
        } catch (e) { return []; }
      },
      acctCurrent() {
        try {
          if (typeof Android === 'undefined' || !Android.cxAcctCurrent) return '';
          return String(Android.cxAcctCurrent() || '');
        } catch (e) { return ''; }
      },
      /** 把当前登录态存成一个号；id 传空 = 新建。 */
      acctSave(label, id) {
        return api('/api/cx/acct/save', { label: String(label || ''), id: String(id || '') });
      },
      acctSwitch(id) {
        return api('/api/cx/acct/switch', { id: String(id || '') });
      },
      acctDel(id) {
        return api('/api/cx/acct/del', { id: String(id || '') });
      },
      acctRename(id, label) {
        return api('/api/cx/acct/rename', { id: String(id || ''), label: String(label || '') });
      },
    },
    /** 借宿主的取景框扫码（相机和识别宿主已经做过了）。 */
    qr: {
      ready() {
        const w = window;
        if (typeof w.wtScanOpen !== 'function' || !w.WT_SCAN) return false;
        if (typeof w.wtScanReady === 'function') {
          try { return !!w.wtScanReady(); } catch (e) { return false; }
        }
        return true;
      },
      open(cb) {
        const w = window;
        if (typeof w.wtScanOpen !== 'function' || !w.WT_SCAN) return false;
        w.WT_SCAN.onText = cb;
        try { w.wtScanOpen(); return true; } catch (e) { return false; }
      },
    },
    /** 带登录态的请求（cookie 在原生层，JS 看不到也不需要看到）。 */
    http(method, url, body, referer, headers) {
      return plgHttp(method, url, body, referer, headers);
    },
    toast(msg, ms) { toast(String(msg || ''), ms || 2000); },
    $(sel, root) { return (root || doc).querySelector(sel); },
    $$(sel, root) { return qsa(sel, root); },
    esc: esc,
  };
}

function pluginParse(code, meta) {
  const id = meta.id;
  const out = { id: id, name: meta.name || id, tag: meta.tag || '插件', ver: String(meta.ver || '') };
  const api2 = {
    app: APP_VERSION,
    widget(def) {
      const d = def || {};
      out.name = String(d.name || out.name || id).slice(0, 20);
      out.tag = String(d.tag || out.tag || '插件').slice(0, 10);
      out.stats = (typeof d.stats === 'function') ? d.stats : null;
      out.state = (typeof d.state === 'function') ? d.state : null;
      out.action = (d.action && typeof d.action === 'object') ? d.action : null;
      /* 自己排版（U130）：给了 html 就不走宿主那套模板，整张卡由插件画。
         字符串 = 画一次就完了；函数 = 每次重画都重新求值（适合「余额变了要跟着变」）。 */
      out.custom = (d.html == null) ? null : {
        html: d.html,
        css: String(d.css || ''),
        on: (d.on && typeof d.on === 'object') ? d.on : null,
        refresh: Math.max(0, Number(d.refresh) || 0)
      };
      /* 自己的一整页（U130）：用户「不要限制插件，不是只能显示在生活组件里面」。
         给了 page.html，点生活页那张卡就进这一页，整页都由插件画。 */
      out.page = null;
      if (d.page && typeof d.page === 'object' && d.page.html != null) {
        const pg = d.page;
        out.page = {
          title: String(pg.title || d.name || out.name || id).slice(0, 20),
          html: pg.html,
          css: String(pg.css || ''),
          on: (pg.on && typeof pg.on === 'object') ? pg.on : null,
          refresh: Math.max(0, Number(pg.refresh) || 0)
        };
      }
      /* 外观（U130）：用户「也可以做外观什么的插件」「不要固定模板限制」。
         这一段 CSS 不走卡片作用域，直接作用在整页上 —— 换主题色、改圆角、
         改字体都靠它。装的时候写进 <style id="plgstyle-<id>">，卸的时候删掉。 */
      out.style = String(d.style || '');
    },
    toast(msg, ms) { toast(String(msg || ''), ms || 2000); },
    /* 插件自己那一页里想返回（用户点了插件自己画的「返回」）。 */
    back() { closePluginPage(); },
    data(k, v) {
      const key = 'zt.plg.' + id + '.' + String(k || '');
      if (arguments.length < 2) return store.get(key, null);
      return store.set(key, v);
    },
    week() { try { return currentWeek(); } catch (e) { return 0; } },
    total() { try { return totalWeeks(); } catch (e) { return 0; } },
    today() {
      const d = new Date();
      const m = d.getMonth() + 1;
      const dd = d.getDate();
      const wd = '日一二三四五六'.charAt(d.getDay());
      return { y: d.getFullYear(), m: m, d: dd, w: wd, text: m + '月' + dd + '日 周' + wd };
    }
  };
  // sourceURL 指到插件 id：万一它抛错，日志里能看出是谁。
  // U132：第二个参数 host = 整套宿主能力（路由/页面/导航/配置/存储/原生），不裁剪。
  const host = pluginHost(id);
  const fn = new Function('plugin', 'host',
    '"use strict";\n' + code + '\n//# sourceURL=jct-plugin-' + id + '.js');
  /* 🔴 插件里写 `plugin({...})` 的那个 plugin 是**函数**，而插件在 stats()/state()
   *    里还会写 `plugin.week()`。所以这些方法必须挂在同一个函数对象上 ——
   *    只把 def 转出去、方法留在 api2 上的话，插件里一句 plugin.week() 就是
   *    「is not a function」，整个 state() 抛掉，卡片底部就是空白。
   *    （U118 自己踩的：示例插件一上线，状态栏空着。） */
  const entry = function (def) { api2.widget(def); };
  Object.keys(api2).forEach((k) => { if (k !== 'widget') entry[k] = api2[k]; });
  // U132：`plugin.host` 是整套宿主，`plugin.win` 是 window 本身 —— 两个都摆上，
  // 插件想用哪种写法都行（`plugin.host.route.go('me')` 或直接 `switchTab('me')`）。
  entry.host = host;
  entry.win = host.win;
  entry.doc = host.doc;
  fn(entry, host);
  return out;
}

/* ===== 插件自己排版（2026-11-28 U130）=====
 *
 * 用户原话：「不要限制插件」。之前插件只能交「名字 / 标签 / 两个数 / 一句话 /
 * 一个按钮」这五样，长相由宿主定 —— 卡片长得像便利贴，插件写不进自己的排版。
 * 这里放开：插件交一段 HTML（可以带一段 CSS），整张卡自己画。
 * 老写法（stats/state/action）原样留着，已经装在手机上的插件不会被这次改动弄坏。
 *
 * 三道边界，都是为了让「放开」不等于「失控」：
 *   ① HTML 先过 plgCleanHtml：script / iframe / form 整块删，on* 属性删，
 *      javascript: 链接删。插件要在页面里跑 JS 有自己的入口（插件代码本身），
 *      不必借 HTML 再插一段 —— 那只会绕过宿主对卡片这块区域的掌控。
 *   ② CSS 先过 plgScopeCss：每条选择器前面挂这张卡的 data-life，插件写
 *      `body{display:none}` 也伤不到页面别处，写 `:root{--x:1}` 只改自己这张卡。
 *   ③ 外壳仍是宿主的 .lifew（白底、圆角、投影），插件只管壳里的内容 ——
 *      不然一张卡能画出跟页面完全无关的东西，看着像渲染坏了。
 */
function plgScopeSel(head, scope) {
  return String(head || '').split(',').map((one) => {
    const s = one.trim();
    if (!s) return '';
    if (s === ':root' || s === 'html' || s === ':host' || s === 'body') return scope;
    if (s.charAt(0) === '@') return s;
    return scope + ' ' + s;
  }).filter(Boolean).join(',');
}

/** 给插件 CSS 的每条规则挂上这张卡的作用域。@media/@supports 往里走一层，
 *  @keyframes/@font-face 原样放行（名字重了只影响它自己那张卡）。 */
function plgScopeCss(css, scope) {
  const src = String(css || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import[^;]*;?/gi, '');     // @import 能拉外部样式表，一律不要
  let out = '';
  let buf = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {        // 字符串整段抄走：里面的 { } 不参与配对
      let j = i + 1;
      while (j < src.length && src[j] !== ch) { if (src[j] === '\\') j++; j++; }
      buf += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch !== '{') { buf += ch; i++; continue; }
    const head = buf.trim();
    buf = '';
    let depth = 1;
    let j = i + 1;
    while (j < src.length && depth > 0) {
      const c = src[j];
      if (c === '"' || c === "'") {
        let k = j + 1;
        while (k < src.length && src[k] !== c) { if (src[k] === '\\') k++; k++; }
        j = k + 1;
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}') depth--;
      if (depth > 0) j++;
    }
    const body = src.slice(i + 1, j);
    if (/^@(media|supports|container|layer)\b/i.test(head)) {
      out += head + '{' + plgScopeCss(body, scope) + '}';
    } else if (head.charAt(0) === '@') {
      out += head + '{' + body + '}';
    } else if (head) {
      out += plgScopeSel(head, scope) + '{' + body + '}';
    }
    i = j + 1;
  }
  return out;
}

/** 插件交上来的 HTML 过一遍：能不执行的东西一个都别留。 */
function plgCleanHtml(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html == null ? '' : html);
  const root = tpl.content;
  const bad = root.querySelectorAll('script,iframe,frame,frameset,object,embed,link,meta,base,form');
  for (let i = 0; i < bad.length; i++) {
    if (bad[i].parentNode) bad[i].parentNode.removeChild(bad[i]);
  }
  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const attrs = Array.prototype.slice.call(el.attributes || []);
    for (let k = 0; k < attrs.length; k++) {
      const name = attrs[k].name;
      const low = name.toLowerCase();
      const val = String(attrs[k].value || '');
      if (low.indexOf('on') === 0) { el.removeAttribute(name); continue; }
      if ((low === 'href' || low === 'src' || low === 'xlink:href' ||
           low === 'formaction' || low === 'action') &&
          /^\s*(javascript|vbscript|data:text\/html)/i.test(val)) {
        el.removeAttribute(name);
      }
    }
  }
  return tpl.innerHTML;
}

/** 一张「插件自己画」的卡。
 *  点页面里带 data-act="名字" 的东西 → 交给插件的 on.名字(元素, 事件)。
 *  HTML 是函数时每次重画都会重新求值（余额变了、第几周变了都能跟着动），
 *  但结果跟上次一样就不动 DOM —— 否则重画会清掉输入框、把滚动位置弹回顶部。 */
function pluginCustomEl(wid, def) {
  const c = def.custom || {};
  const s = document.createElement('section');
  s.className = 'lifew lifew-custom';
  s.setAttribute('data-life', wid);
  const css = plgScopeCss(c.css, '[data-life="' + wid + '"]');
  if (css) {
    const st = document.createElement('style');
    st.setAttribute('data-plg', wid);
    st.textContent = css;
    s.appendChild(st);
  }
  const body = document.createElement('div');
  body.className = 'plgv';
  s.appendChild(body);
  const paint = () => {
    let raw = '';
    try {
      raw = (typeof c.html === 'function') ? c.html() : c.html;
    } catch (e) {
      raw = '<div class="plgv-err">这块内容画不出来，更新一下插件试试</div>';
    }
    let clean = '';
    try { clean = plgCleanHtml(raw || ''); } catch (e) { clean = ''; }
    if (body.__sig === clean) return;
    body.__sig = clean;
    const top = body.scrollTop;
    body.innerHTML = clean;
    body.scrollTop = top;
  };
  def.paint = paint;
  def.node = s;
  paint();
  const fire = (name, el, ev) => {
    const fn = c.on && c.on[name];
    if (typeof fn !== 'function') return;
    try { fn(el, ev); } catch (e) { toast('这个插件出了点问题，更新一下试试', 2400); }
  };
  const hitOf = (ev) => {
    const t = ev.target;
    const hit = (t && t.closest) ? t.closest('[data-act]') : null;
    return (hit && s.contains(hit)) ? hit : null;
  };
  s.addEventListener('click', (ev) => {
    const hit = hitOf(ev);
    if (!hit) {
      // 没点中插件自己的按钮 → 整张卡是入口，进它自己那一页（有 page 才进）。
      if (def.page) openPluginPage(wid);
      return;
    }
    fire(hit.getAttribute('data-act'), hit, ev);
    // 点完顺手重画一次：插件在 on 里改了自己的数据，界面立刻跟上，
    // 不用再教它「怎么刷新卡片」。（内容没变时 paint 自己不干活。）
    try { paint(); } catch (e) { /* 画坏了已经有 toast */ }
  });
  s.addEventListener('change', (ev) => {
    const hit = hitOf(ev);
    if (hit) fire(hit.getAttribute('data-act'), hit, ev);
  });
  if (Number(c.refresh) > 0) def.timer = setInterval(paint, Number(c.refresh));
  return s;
}

/* ===== 插件自己的一整页（2026-11-28 U130）=====
 *
 * 用户：「不要限制插件，不是只能显示在生活组件里面」。
 * 所以插件除了能画那张卡，还能交一整页：点卡片进来就是它自己的界面，
 * 标题、排版、按钮全归它，App 只给一块能滚的画布和左上角那颗返回。
 *
 * 🔴 所有插件共用 #page-plgpage 这一页，只有内容在换 —— 不按插件各建一页。
 *    动态插 <section> 的话，返回栈、底部高亮、换页动画都要各自知道「这是哪一页」，
 *    而它们全都认 SUBPAGES 这张固定表。
 */
const PLGP = { wid: '', def: null, timer: 0 };

/** 画一遍当前这一页（内容没变就不动 DOM：不抢焦点、不弹滚动位置）。 */
function pluginPagePaint() {
  const def = PLGP.def;
  const box = $('plgPageBody');
  const inner = box ? box.querySelector('.plgpg-in') : null;
  if (!def || !inner) return;
  const pg = def.page || {};
  let raw = '';
  try {
    raw = (typeof pg.html === 'function') ? pg.html() : pg.html;
  } catch (e) {
    raw = '<div class="plgpg-err">这一页画不出来，更新一下插件试试</div>';
  }
  let clean = '';
  try { clean = plgCleanHtml(raw || ''); } catch (e) { clean = ''; }
  if (inner.__sig === clean) return;
  inner.__sig = clean;
  const sc = $('plgPageScroll');
  const top = sc ? sc.scrollTop : 0;
  inner.innerHTML = clean;
  if (sc) sc.scrollTop = top;
}

function pluginPageStopTimer() {
  if (PLGP.timer) { clearInterval(PLGP.timer); PLGP.timer = 0; }
}

/** 进入某个插件自己的页面。 */
function openPluginPage(wid) {
  const def = PLG_W[wid];
  if (!def || !def.page) return false;
  const box = $('plgPageBody');
  if (!box) return false;
  PLGP.wid = wid;
  PLGP.def = def;
  box.setAttribute('data-plgpage', wid);
  const css = plgScopeCss(def.page.css, '[data-plgpage="' + wid + '"]');
  box.innerHTML = (css ? '<style data-plg="' + wid + '">' + css + '</style>' : '') +
    '<div class="plgpg-in"></div>';
  const ti = $('plgPageTitle');
  if (ti) ti.textContent = def.page.title || def.name || '插件';
  const sc = $('plgPageScroll');
  if (sc) sc.scrollTop = 0;
  pluginPagePaint();
  pluginPageStopTimer();
  if (Number(def.page.refresh) > 0) {
    // 只在看得见的时候刷：切走了还在后台重画，白烧电。
    PLGP.timer = setInterval(() => {
      if (CUR_PAGE === 'plgpage') { try { pluginPagePaint(); } catch (e) { /* 下次再说 */ } }
    }, Number(def.page.refresh));
  }
  switchTab('plgpage');
  return true;
}

/** 从插件页退回去（左上角返回、或插件自己调 plugin.back()）。 */
function closePluginPage() {
  pluginPageStopTimer();
  PLGP.wid = '';
  PLGP.def = null;
  switchTab(SUB_PARENT['plgpage'] || 'campus');
}

/** 插件页的事件只挂一次，按「当前是哪个插件」派发。 */
function pluginPageWire() {
  const box = $('plgPageBody');
  if (!box || box.__wired) return;
  box.__wired = true;
  const fire = (ev) => {
    if (CUR_PAGE !== 'plgpage') return;
    const t = ev.target;
    const hit = (t && t.closest) ? t.closest('[data-act]') : null;
    if (!hit || !box.contains(hit)) return;
    const def = PLGP.def;
    const fn = def && def.page && def.page.on && def.page.on[hit.getAttribute('data-act')];
    if (typeof fn !== 'function') return;
    try { fn(hit, ev); } catch (e) { toast('这个插件出了点问题，更新一下试试', 2400); }
    try { pluginPagePaint(); } catch (e) { /* 画坏了已经有 toast */ }
  };
  box.addEventListener('click', fire);
  box.addEventListener('change', fire);
  const back = $('plgPageBack');
  if (back) back.addEventListener('click', closePluginPage);
}

/* ===== 外观插件（U130）=====
 * 用户：「也可以做外观什么的插件」。插件交一段 style，直接作用在整页上 ——
 * 换主色、改圆角、换字体都靠它。
 * 🔴 这一段**故意不做作用域**：外观插件要的就是全局，圈进一张卡就不是换肤了。
 *    代价是它也能把界面写花 —— 用户卸载就恢复（样式表跟着一起删）。
 * 🔴 用 <style id="plgstyle-<id>"> 单独挂，装一次挂一个、卸一个删一个，
 *    不跟卡片渲染混在一起（卡片重画多少次都不会重复插入）。 */
function pluginStyleApply(wid, css) {
  const id = 'plgstyle-' + wid;
  let el = document.getElementById(id);
  const text = String(css || '');
  if (!text) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = id;
    (document.head || document.documentElement).appendChild(el);
  }
  if (el.textContent !== text) el.textContent = text;
}

/** 一张插件卡的 DOM —— 和四张内置卡同一套 .lifew 类，所以长得一样。 */
function pluginCardEl(wid, def) {
  const s = document.createElement('section');
  s.className = 'lifew';
  s.setAttribute('data-life', wid);
  const stats = (() => {
    try { return def.stats ? (def.stats() || []).slice(0, 2) : []; } catch (e) { return []; }
  })();
  const stateTxt = (() => {
    try { return def.state ? String(def.state() || '') : ''; } catch (e) { return ''; }
  })();
  let html = '<button type="button" class="lifew-open">' +
    '<span class="lifew-hd"><b>' + esc(def.name) + '</b>' +
    '<span class="lifew-tag">' + esc(def.tag || '插件') + '</span></span>';
  if (stats.length) {
    html += '<span class="lifew-stats">' + stats.map((x) =>
      '<span class="lifew-stat"><i>' + esc(String((x && x.k) || '')) + '</i>' +
      '<b>' + esc(String((x && x.v == null) ? '—' : x.v)) + '</b></span>').join('') + '</span>';
  }
  html += '</button><div class="lifew-ft"><span class="lifew-st">' + esc(stateTxt) + '</span>';
  // 有自己那一页的插件，按钮就写「打开」—— 点进去是它的整页，不是一句 toast。
  if (def.action || def.page) {
    const label = def.action ? String(def.action.label || '打开') : '打开';
    html += '<button type="button" class="lifew-go">' + esc(label) + ' ›</button>';
  }
  html += '</div>';
  s.innerHTML = html;
  const run = () => {
    try {
      if (def.page) { openPluginPage(wid); return; }
      if (def.action && typeof def.action.run === 'function') def.action.run();
    } catch (e) { toast('这个插件出了点问题，更新一下试试', 2400); }
  };
  const open = s.querySelector('.lifew-open');
  if (open) open.addEventListener('click', run);
  const go = s.querySelector('.lifew-go');
  if (go) go.addEventListener('click', run);
  return s;
}

/** 插件卡的「两个数」也会变，跟着生活页一起重画（renderLifeWidgets 会调它）。 */
function pluginPaintStats() {
  const host = $('lifeWidgets');
  if (!host) return;
  Object.keys(PLG_W).forEach((wid) => {
    const d0 = PLG_W[wid];
    // 自己排版的卡：让插件按自己的逻辑重画一遍（内容没变它自己会跳过）。
    if (d0 && d0.custom) {
      if (typeof d0.paint === 'function') {
        try { d0.paint(); } catch (e) { /* 画坏了不往上抛 */ }
      }
      return;
    }
    const el = host.querySelector('[data-life="' + wid + '"]');
    if (!el) return;
    let stats = [];
    try {
      const d = PLG_W[wid];
      stats = d.stats ? (d.stats() || []).slice(0, 2) : [];
    } catch (e) { stats = []; }
    const bs = el.querySelectorAll('.lifew-stat b');
    for (let i = 0; i < bs.length; i++) {
      const v = stats[i] ? String(stats[i].v == null ? '—' : stats[i].v) : '';
      if (bs[i].textContent !== v) bs[i].textContent = v;
    }
  });
}

/** 把「装着的插件」和「生活页上的卡」对齐：卸掉的撤卡，新装/重启的画回来。 */
function pluginMountCards() {
  const host = $('lifeWidgets');
  if (!host) return;
  const inst = pluginInstalled();
  // ① 卸掉的：卡、LIFE_WIDGETS 里那条、登记，一起撤。
  Object.keys(PLG_W).forEach((wid) => {
    const pid = wid.slice(4);
    if (inst[pid]) return;
    const gone = PLG_W[wid];
    if (gone && gone.timer) clearInterval(gone.timer);   // 自己排版的卡可能挂着定时重画
    delete PLG_W[wid];
    pluginStyleApply(wid, '');                            // 外观插件：卸了就把样式摘掉
    const el = host.querySelector('[data-life="' + wid + '"]');
    if (el && el.parentNode) el.parentNode.removeChild(el);
    const i = LIFE_WIDGETS.findIndex((w) => w.id === wid);
    if (i >= 0) LIFE_WIDGETS.splice(i, 1);
  });
  // ② 装着的：还没挂上的，跑一遍代码把卡挂出来。
  Object.keys(inst).forEach((pid) => {
    const wid = 'plg:' + pid;
    // 已经挂过：别重复挂卡，但样式还要保证在（换页、重启都可能把 <style> 弄丢）。
    if (PLG_W[wid]) { pluginStyleApply(wid, PLG_W[wid].style); return; }
    const code = store.get(pluginCodeKey(pid), '');
    if (!code) return;
    let def = null;
    try {
      def = pluginParse(code, { id: pid, name: pid, tag: '插件', ver: inst[pid].ver });
    } catch (e) {
      // 插件跑挂不该弄坏生活页：记一笔，跳过这一张。
      appLog('插件跑不起来：' + pid + ' ' + ((e && e.message) || e));
      return;
    }
    if (!def) return;
    PLG_W[wid] = def;
    pluginStyleApply(wid, def.style);
    // 纯外观插件（只交 style，没有卡片也没有自己的页面）不占生活页：
    // 它干的活是换一层样式，硬塞一张空卡进去只是占地方。卸载去插件市场。
    if (!def.custom && !def.page && !def.stats && !def.state && !def.action) return;
    LIFE_WIDGETS.push({
      id: wid,
      name: def.name,
      tag: def.tag || '插件',
      pre: false,
      desc: '插件 · ' + def.name,
      state: () => {
        try { return def.state ? String(def.state() || '') : ''; } catch (e) { return ''; }
      },
      manage: () => {
        try {
          if (def.action && typeof def.action.run === 'function') def.action.run();
        } catch (e) { /* 点坏了不往上抛 */ }
      }
    });
    host.appendChild(def.custom ? pluginCustomEl(wid, def) : pluginCardEl(wid, def));
  });
}

/** 装 / 更新（同一件事：装上新版本，覆盖旧的）。 */
async function pluginInstall(p) {
  if (!p) return false;
  const has = pluginInstalled();
  const old = has[p.id];
  // 2026-11-29：不再卡「最多装 8 个」。上限只剩清单展示那一道安全阀。
  const got = await pluginFetchCode(p);
  if (!got.ok) { toast('装不上：' + got.err, 2600); return false; }
  // 先试着跑一遍再落盘 —— 跑不起来的代码不留垃圾。
  let def = null;
  try { def = pluginParse(got.text, { id: p.id, name: p.name, tag: p.tag, ver: p.ver }); } catch (e) { def = null; }
  if (!def) { toast('这个插件打不开，先不装了', 2600); return false; }
  if (!store.set(pluginCodeKey(p.id), got.text)) {
    toast('本机存不下，先去「清除本机缓存」腾点地方', 2600);
    return false;
  }
  has[p.id] = { ver: p.ver, code: p.code, size: got.text.length,
    name: String(p.name || p.id), at: Math.floor(Date.now() / 1000),
    // 2026-12-01：把「谁写的、干什么用、这次更新了什么」一起存进本机 ——
    // 断网时「我的插件」照样能说清楚，不用连 GitHub。
    desc: String(p.desc || ''), by: String(p.by || ''),
    changes: (p.changes || []).slice(0, 4) };
  store.set(KEY.plugins, has);
  // 覆盖安装时卡片要重画：先把旧登记撤掉，再挂新的。
  const wid = 'plg:' + p.id;
  if (PLG_W[wid]) {
    delete PLG_W[wid];
    const host0 = $('lifeWidgets');
    const el = host0 && host0.querySelector('[data-life="' + wid + '"]');
    if (el && el.parentNode) el.parentNode.removeChild(el);
    const i = LIFE_WIDGETS.findIndex((w) => w.id === wid);
    if (i >= 0) LIFE_WIDGETS.splice(i, 1);
  }
  pluginMountCards();
  // 新装的默认就摆到生活页上（用户刚点了「下载」，不该再让他去组件库勾一次）。
  // 纯外观插件没有卡片，别往组件列表里塞一个空壳。
  const dNew = PLG_W[wid];
  const hasCard = !!(dNew && (dNew.custom || dNew.page || dNew.stats || dNew.state || dNew.action));
  const on = lifeOn();
  if (hasCard && on.indexOf(wid) < 0) {
    on.push(wid);
    CFG.lifeWidgets = on;
    store.set(KEY.settings, CFG);
  }
  renderLifeWidgets();
  pluginPaintEntry();
  return true;
}

/** 卸载：只从这台手机拿掉，插件作者那边什么都不会变。 */
function pluginRemove(id) {
  const has = pluginInstalled();
  if (!has[id]) return;
  delete has[id];
  store.set(KEY.plugins, has);
  store.del(pluginCodeKey(id));
  // 预装过的插件：卸了就记住「不要了」，开机别再装回来。
  store.set('zt.plg.off.' + id, true);
  const wid = 'plg:' + id;
  // 底线 ①：它接管的页先还给宿主（DOM、样式、定时器一起撤，
  // 撤完那一页会按老路重画一次 —— 不留半张插件界面在屏幕上）。
  try { plgViewDropPid(id); } catch (e) { /* 没接管就不用还 */ }
  // 底线 ②（U132）：外观样式先摘掉。
  try { pluginStyleApply(wid, ''); } catch (e) { /* 没样式就不用摘 */ }
  const on = lifeOn();
  const i = on.indexOf(wid);
  if (i >= 0) {
    on.splice(i, 1);
    CFG.lifeWidgets = on;
    store.set(KEY.settings, CFG);
  }
  pluginMountCards();
  renderLifeWidgets();
  pluginPaintEntry();
  /* 还账放在最后：上面那句 store.set(KEY.settings, CFG) 会把内存里的 CFG
   * 整个写回本机设置，早还账等于白还（第一版就栽在这儿，测试逮住了）。 */
  try { plgUndoKeys(id); } catch (e) { /* 还不了也有下面那次重载兜底 */ }
  /* 底线 ②：路由、页面、底部导航、插件塞进 DOM 的东西，全在内存里。
   * 重载一次就回到插件装上之前的样子 —— 这是唯一确定的做法：
   * 反过来去猜「它到底改过哪儿」，永远会漏一处。 */
  setTimeout(() => {
    try { location.reload(); } catch (e) { /* 重载不了就停在已经清干净的状态 */ }
  }, 120);
}

/** 卡片上「谁提交的、什么时候」那一行（U119，用户要求放在上面）。
 *  by 是 GitHub 帐号，at 是「2026-11-28」。缺了就说实话 —— 不编一个人出来。 */
function pluginByLine(p) {
  const by = String(p.by || '').replace(/^@+/, '').trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(p.at || ''));
  const when = m ? Number(m[2]) + '月' + Number(m[3]) + '日' : '';
  /* 2026-11-28 U120：用户看着「社区提交」问「不应该是标注我提交的吗，
   * 然后再给我加一个头衔（作者）」。
   *  ⇒ by 照旧是帐号；role 是头衔（作者 / 维护者 / 贡献者），清单里写。
   *    没写 role 但 by 就是仓库主的话，也当作者 —— 老清单没这个字段时不会突然
   *    把作者写成「贡献者」。 */
  let role = String(p.role || '').slice(0, 6);
  if (!role && by && by.toLowerCase() === String(UPDATE_OWNER).toLowerCase()) role = '作者';
  /* 2026-11-29：by 是化名时不要加 @。以前会渲染成「@王小明」，看起来像
   * GitHub 帐号，点又点不开，投稿人会以为是自己填错了。GitHub 帐号只可能是
   * ASCII 字母数字和连字符 —— 按这个判断比按 role 猜更靠谱（没写 role 也能对）。 */
  const ghLike = /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(by);
  const who = esc(by ? (ghLike ? '@' + by : by) : '社区提交');
  return who +
    (role ? '<span class="plg-role">' + esc(role) + '</span>' : '') +
    (when ? '<span class="plg-at"> · ' + esc(when) + '</span>' : '');
}

/** 一张插件卡（U119：用户要「一块一块的」）。
 *  🔴 按钮上的 data-plg / data-act 别改：列表的点击是委托在 #plgList 上按这两个
 *     属性找的，改了就点不动（测试也按它们找）。 */
function pluginCardHtml(p, cur, up) {
  const acts = [];
  if (cur && up) acts.push('<button type="button" class="wstore-btn" data-plg="' + esc(p.id) + '" data-act="up">更新</button>');
  if (!cur) acts.push('<button type="button" class="wstore-btn" data-plg="' + esc(p.id) + '" data-act="in">下载</button>');
  if (cur) acts.push('<button type="button" class="wstore-btn del" data-plg="' + esc(p.id) + '" data-act="rm">删除</button>');
  const kb = p.size ? ' · ' + Math.max(1, Math.round(p.size / 1024)) + ' KB' : '';
  return '<article class="plg-card" data-detail="' + esc(p.id) + '">' +
    '<div class="plg-hd"><b>' + esc(p.name) + '</b>' +
    '<span class="plg-tag">' + esc(p.tag || '插件') + '</span>' +
    (cur ? '<span class="plg-mark' + (up ? ' up' : '') + '">' + (up ? '可更新' : '已装') + '</span>' : '') +
    '</div>' +
    '<div class="plg-by">' + pluginByLine(p) + '</div>' +
    (p.desc ? '<p class="plg-desc">' + esc(p.desc) + '</p>' : '') +
    (p.changes && p.changes.length
      ? '<div class="plg-chg"><b>这次更新</b>' +
        p.changes.map((s) => '<i>' + esc(s) + '</i>').join('') + '</div>'
      : '') +
    (p.shots && p.shots.length
      ? '<div class="plg-shot"><img src="' + esc(p.shots[0]) + '" alt="' +
        esc(p.name) + ' 的截图" loading="lazy"></div>'
      : '') +
    '<div class="plg-btm"><span class="plg-ver">v' + esc(p.ver) + kb + '</span>' +
    '<span class="plg-acts">' + acts.join('') + '</span></div>' +
    '</article>';
}

/** 截图挂了就把那一块收起来（清单里写了图、文件却没传的情形）。 */
function pluginShotWire(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('.plg-shot img, .plg-shots img').forEach((im) => {
    im.addEventListener('error', () => {
      const wrap = im.closest ? im.closest('.plg-shot') : null;
      if (wrap) wrap.style.display = 'none';
      else im.style.display = 'none';
    });
  });
}

/** 插件详情（2026-11-29）：点卡片看完整信息，下载 / 更新 / 删除也收在这里。
 *  用户：「再加一个点击插件市场的插件能看详细介绍」。
 *  🔴 卡片上的按钮不能顺手把详情也弹出来 —— 委托里先认 [data-plg]（按钮），
 *     没有再认 [data-detail]（整张卡）。顺序反了就会「点下载先弹出详情」。 */
function openPluginDetail(id) {
  const list = (PLG.index && PLG.index.plugins) || [];
  const p = list.filter((x) => x.id === id)[0] || null;
  const has = pluginInstalled();
  const cur = has[id] || null;
  if (!p && !cur) return;

  const name = (p && p.name) || (cur && cur.name) || id;
  const ver = (p && p.ver) || (cur && cur.ver) || '?';
  const up = p ? pluginNewer(p, cur) : false;
  const size = Number((p && p.size) || (cur && cur.size) || 0);
  const kb = size ? Math.max(1, Math.round(size / 1024)) + ' KB' : '—';
  let when = '';
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String((p && p.at) || ''));
  if (m) when = m[1] + ' 年 ' + Number(m[2]) + ' 月 ' + Number(m[3]) + ' 日';
  const state = !p ? '已下架' : (cur ? (up ? '可更新' : '已装') : '未安装');

  $('sheetBody').innerHTML =
    '<div class="sh-title">' + esc(name) +
      (p && p.tag ? ' <span class="plg-tag">' + esc(p.tag) + '</span>' : '') +
    '</div>' +
    /* 2026-11-29：没写简介 ≠ 已下架。以前这两件事共用一句「市场里已经没有
     * 这个插件了」，作者没写 @desc 时就会吓人一跳。 */
    (p && p.desc
      ? '<p class="plg-det-desc">' + esc(p.desc) + '</p>'
      : (p
        ? '<p class="plg-det-desc">这个插件没写简介。</p>'
        : '<p class="plg-det-desc">市场里已经没有这个插件了，只能从本机删掉。</p>')) +
    (p && p.shots && p.shots.length
      ? '<div class="plg-shots">' + p.shots.map((u, i) =>
          '<img src="' + esc(u) + '" alt="' + esc(name) + ' 的截图 ' + (i + 1) +
          '" data-i="' + i + '" loading="lazy">').join('') + '</div>' +
        /* 2026-11-29：横滑时给个页码。第二张以前只在右边缘露 10px，
         * 用户根本看不出还能往右滑；只有 1 张时这行不出现。 */
        (p.shots.length > 1
          ? '<div class="plg-shots-idx" data-n="' + p.shots.length + '">1 / ' + p.shots.length + '</div>'
          : '')
      : '') +
    /* 2026-12-01：作者写的「这次更新了什么」。
       🔴 清单里没有就退回本机装的时候存的那份；都没有就明说没写，
          不要编一句「优化体验」。 */
    (function () {
      const ch = (p && p.changes && p.changes.length)
        ? p.changes : ((cur && cur.changes) || []);
      if (!ch.length) return '';
      return '<div class="plg-det-chg"><b>这次更新了什么</b><ul>' +
        ch.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul></div>';
    })() +
    '<div class="plg-det-kv">' +
      '<div><span>作者</span><b>' + (p ? pluginByLine(p) : '本机安装') + '</b></div>' +
      '<div><span>版本</span><b>v' + esc(ver) + '</b></div>' +
      '<div><span>大小</span><b>' + kb + '</b></div>' +
      '<div><span>更新</span><b>' + (when || '—') + '</b></div>' +
      '<div><span>状态</span><b>' + state + '</b></div>' +
      '<div><span>标识</span><b class="plg-det-id">' + esc(id) + '</b></div>' +
    '</div>' +
    /* 2026-11-29：关闭放左，下载 / 更新放右（用户「下载和关闭换个位置」）。
     * 主操作靠右是安卓的习惯，拇指也更容易够到。 */
    '<div class="sheetbtns">' +
      '<button class="btn" id="plgDetClose">关闭</button>' +
      (cur ? '<button class="btn" id="plgDetRm">删除</button>' : '') +
      (p && !cur ? '<button class="btn primary" id="plgDetAct" data-act="in">下载</button>' : '') +
      (p && cur && up ? '<button class="btn primary" id="plgDetAct" data-act="up">更新</button>' : '') +
    '</div>';
  $('sheetMask').hidden = false;
  pluginShotWire($('sheetBody'));

  /* 2026-11-29：详情里截图是横着滑的，滑到第几张要写出来。
   * 除数用「图宽 + gap」：.plg-shots 的 gap 是 10px，只除图宽的话滑到后面会提前跳号。 */
  const shotsBox = $('sheetBody').querySelector('.plg-shots');
  const shotsIdx = $('sheetBody').querySelector('.plg-shots-idx');
  if (shotsBox && shotsIdx) {
    const total = parseInt(shotsIdx.dataset.n, 10) || 0;
    shotsBox.addEventListener('scroll', () => {
      const im = shotsBox.querySelector('img');
      if (!im || !total) return;
      const step = im.getBoundingClientRect().width + 10;
      if (!step) return;
      const n = Math.max(1, Math.min(total, Math.round(shotsBox.scrollLeft / step) + 1));
      shotsIdx.textContent = n + ' / ' + total;
    }, { passive: true });
  }

  const act = $('plgDetAct');
  if (act) {
    act.addEventListener('click', async () => {
      if (!p) return;
      act.disabled = true;
      act.textContent = act.dataset.act === 'up' ? '更新中…' : '下载中…';
      const ok = await pluginInstall(p);
      if (ok) toast('「' + p.name + '」' + (act.dataset.act === 'up' ? '更新好了' : '装好了'), 2200);
      closeSheet();
      pluginPaintList(false);
    });
  }
  const rm = $('plgDetRm');
  if (rm) {
    rm.addEventListener('click', () => {
      pluginRemove(id);
      toast('已经删掉了', 2000);
      closeSheet();
      pluginPaintList(false);
    });
  }
  const x = $('plgDetClose');
  if (x) x.addEventListener('click', closeSheet);
}

/** 「我的插件」那一段（2026-12-01）。
 *  用户：「插件市场界面加一个我的插件，下载了就不需要连 GitHub 能直接删除」。
 *
 *  🔴 这一段**完全靠本机记录**画，不看清单 —— 断网、GitHub 上不去、
 *     插件下架了，装着的这些都还在，也都删得掉。删的是本机这一份
 *     （`pluginRemove` 不联网、也不通知作者）。
 *  🔴 更新说明优先用清单里的（作者可能改了），断了网就用装的时候存下的那份。 */
function pluginMineHtml(idx) {
  const has = pluginInstalled();
  const ids = Object.keys(has);
  if (!ids.length) {
    return '<div class="plg-mine"><div class="plg-mine-hd"><b>我的插件</b></div>' +
      '<p class="plg-wait">还没装插件。下面市场里点「下载」就装到这台手机上。</p></div>';
  }
  const market = (idx && idx.plugins) || [];
  const rows = ids.map((pid) => {
    const cur = has[pid] || {};
    const p = market.filter((x) => x.id === pid)[0] || null;
    const builtin = !!cur.builtin;
    const up = p ? pluginNewer(p, cur) : false;
    const ch = (p && p.changes && p.changes.length) ? p.changes : (cur.changes || []);
    const desc = (p && p.desc) || cur.desc || '';
    return '<article class="plg-card plg-mine-card" data-detail="' + esc(pid) + '">' +
      '<div class="plg-hd"><b>' + esc(cur.name || pid) + '</b>' +
      '<span class="plg-mark' + (up ? ' up' : '') + '">' +
        (up ? '可更新' : (builtin ? '内置' : '已装')) + '</span></div>' +
      (desc ? '<p class="plg-desc">' + esc(desc) + '</p>' : '') +
      (ch.length
        ? '<div class="plg-chg"><b>这次更新</b>' +
          ch.map((s) => '<i>' + esc(s) + '</i>').join('') + '</div>'
        : '') +
      '<div class="plg-btm"><span class="plg-ver">v' + esc(cur.ver || '?') +
        ' · 只在本机</span><span class="plg-acts">' +
        '<button type="button" class="wstore-btn del" data-plg="' + esc(pid) +
        '" data-act="rm">删除</button></span></div>' +
      '</article>';
  });
  return '<div class="plg-mine"><div class="plg-mine-hd"><b>我的插件</b>' +
    '<i>' + rows.length + ' 个 · 删除只从这台手机拿掉</i></div>' +
    rows.join('') + '</div>';
}

/** 插件市场的列表。装的、能升的、没装的、下架的都在这一处管理。 */
async function pluginPaintList(force) {
  const box = $('plgList');
  if (!box) return;
  pluginWireList();
  // 2026-12-01 用户：「我的插件我的意思是不用连 GitHub 也能看」——
  // 本机装着的这一段**先画出来**，不等网络。市场清单随后异步补上；
  // 连不上也只影响下面那一块，上面照样能看、能删。
  box.innerHTML = pluginMineHtml(PLG.index) +
    '<div class="plg-mine-hd plg-shop-hd"><b>插件市场</b><i>点卡片看详情</i></div>' +
    '<div class="plg-wait">正在连 GitHub…</div>';
  pluginShotWire(box);
  const idx = await pluginLoadIndex(force);
  if (!box || !$('plgList')) return;           // 等着的时候页面已经被切走
  pluginPaintEntry();
  if (!idx) {
    /* 2026-11-30：断网 / 没魔法时不能只剩一句「连不上 GitHub」——
       本机装着的插件（尤其随包内置的千恋万花）照样得看得见、进得去。
       否则用户翻遍市场找不到它，只能以为包里根本没带。 */
    const own = Object.keys(pluginInstalled());
    if (!own.length) {
      box.innerHTML = '<div class="plg-wait">' + esc(PLG.err || '连不上 GitHub') + '</div>';
      return;
    }
    /* 2026-12-01：断网也先把「我的插件」摆出来 —— 这一段是本机数据，
       删不删、留不留都不需要 GitHub。下面那句解释只说明市场这次没连上。 */
    box.innerHTML = pluginMineHtml(null) +
      '<div class="plg-more">' + esc(PLG.err || '连不上 GitHub') +
      '，市场先不显示</div>';
    pluginShotWire(box);
    return;
  }
  const has = pluginInstalled();
  const rows = idx.plugins.map((p) => pluginCardHtml(p, has[p.id], pluginNewer(p, has[p.id])));
  // 2026-11-29：清单超了就把话说在明面上，别再静默裁掉（用户被这个坑过一次）。
  if (idx.over) {
    rows.unshift('<div class="plg-more">清单里还有 ' + idx.over + ' 个没列出来（这一版最多显示 ' +
      PLUGIN_MAX_N + ' 个）。</div>');
  }
  // 2026-12-01：装的、下架的、随包内置的，全都在「我的插件」那一块里，
  // 不再往市场列表末尾追加一遍（同一张卡出现两次，用户会以为装重了）。
  if (!rows.length) {
    box.innerHTML = pluginMineHtml(idx) + '<div class="plg-wait">GitHub 上还没有上架的插件</div>';
    pluginShotWire(box);
    return;
  }
  box.innerHTML = pluginMineHtml(idx) +
    '<div class="plg-mine-hd plg-shop-hd"><b>插件市场</b><i>点卡片看详情</i></div>' +
    rows.join('');
  pluginShotWire(box);
}

/** 市场卡片的点击（下载 / 更新 / 删除）—— 委托在 #plgList 上。
 *  🔴 **只挂一次**：列表每次都是重画 innerHTML，委托挂在容器自己身上不会掉；
 *     反过来，如果每次进页面都挂一遍，一次点击会装两遍（第二次还在下载中）。
 *  🔴 删除先处理：下架的那些在清单里找不到，走不到下面那步。 */
let PLG_WIRED = false;
function pluginWireList() {
  if (PLG_WIRED) return;
  const box = $('plgList');
  if (!box) return;
  PLG_WIRED = true;
  box.addEventListener('click', async (ev) => {
    const b = ev.target && ev.target.closest ? ev.target.closest('[data-plg]') : null;
    if (!b) {
      // 没点到按钮 ⇒ 看是不是点了整张卡：弹详情（2026-11-29）。
      // 先按钮后卡片这个顺序不能反，反了「点下载」会先弹一次详情。
      const card = ev.target && ev.target.closest ? ev.target.closest('[data-detail]') : null;
      if (card) openPluginDetail(card.dataset.detail);
      return;
    }
    const id = b.dataset.plg;
    const act = b.dataset.act;
    if (act === 'rm') {
      pluginRemove(id);
      toast('已经从生活页删掉了', 2200);
      pluginPaintList(false);
      return;
    }
    const list = (PLG.index && PLG.index.plugins) || [];
    const p = list.filter((x) => x.id === id)[0];
    if (!p) return;
    b.disabled = true;
    b.textContent = act === 'up' ? '更新中' : '下载中';
    const doneOne = await pluginInstall(p);
    if (doneOne) {
      toast('「' + p.name + '」' + (act === 'up' ? '更新好了' : '装好了，已经加到生活页'), 2400);
    }
    pluginPaintList(false);
  });
}

/** 插件市场。「我的 → 插件市场」，2026-11-28 U119 起是单独一整页。
 *  🔴 每次点进来都重拉清单（见 switchTab 里的 plugins 分支）——
 *     不然看到的是上次那份，刚上架 / 刚更新的插件要进出两次才出现。 */
function openPluginMarket() {
  pluginWireList();
  switchTab('plugins');
}

/* 别人交上来的插件怎么进市场。
 * 🔴 App 里没有服务器，所以**只能经我手**：审核 → 我传到 GitHub → 清单加一行。
 *    这也是「只能在 GitHub 下载」这条能站得住的原因 —— 用户发来的文件不会被
 *    直接装进 App。 */
/** 「我也做一个」（U119）：直接去 GitHub 新建文件，提交时自动开 PR。
 *  2026-11-29：用户明确**不要自动带模板** —— 把整份模板塞进 ?value= 会让 URL
 *  超长，GitHub 直接回「Whoa there! Your request URL is too long」，反而打不开。
 *  所以只跳空白新建页；模板和截图放哪，写在按钮下面那行小字里。 */
const PLUGIN_NEW_URL = PROJECT_HOME_GITHUB + '/new/main/plugins';

function openPluginSubmit() {
  let ok = false;
  if (NATIVE && window.NativeApi && typeof window.NativeApi.openUrl === 'function') {
    try { ok = !!window.NativeApi.openUrl(PLUGIN_NEW_URL); } catch (e) { ok = false; }
  }
  if (ok) return;                       // 已经到 GitHub 新建文件页了
  if (wtCopy(PLUGIN_NEW_URL)) toast('打不开浏览器，地址已复制', 3200);
  else toast('打不开浏览器，过会儿再试', 2600);
}

/** 开机：把装着的插件挂回去（不联网），再悄悄看一眼有没有新版。
 *  🔴 不联网那一次一定要先做：网断着的时候插件也得照样能用。 */
/** 随包预装的插件（2026-11-29）。
 *
 * 为什么要它：插件市场是从远端清单装的，而「学习界面」这一版要的是
 * 「装上 App 就换界面」，不能等上架。预装 = 装完就有效果，
 * 用户在「我的 → 插件」里照样能看到、也能卸。
 *
 * 🔴 卸过一次就再也不装回来：卸载会写一个 off 标记，这里跳过。
 *    不写的话，用户卸了、重启又冒出来 —— 那是最招人烦的一种行为。
 */
function pluginBootBuiltin() {
  // 🔴 没有这份文件（老包 / 文件丢了）也要继续走：撤回那一半靠的是「包里没有它」，
  //    不是「有一份清单」。判成 `undefined` 直接 return 的话，装上就撤不掉了。
  const pack = (window.__BUILTIN_PLUGINS__ && typeof window.__BUILTIN_PLUGINS__ === 'object')
    ? window.__BUILTIN_PLUGINS__ : {};

  const inst = pluginInstalled();
  let added = 0;

  // 先撤掉「以前预装过、这个包里已经没有」的那些。
  //
  // 🔴 和「用户卸载」是两件事：这里撤掉**不写 off 标记**（下次再预装它还得能装），
  //    也不动用户自己从市场装的那些（它们没有 builtin 标记）。
  //    不写这一步的话，新包里明明没有这个插件，手机上却还挂着一个 ——
  //    那是最容易让人以为「改了没生效」的情况。
  let dropped = 0;
  Object.keys(inst).forEach((id) => {
    const rec = inst[id];
    if (!rec || !rec.builtin) return;
    if (pack[id]) return;
    // 🔴 先记账、再清 UI：清理那几句会碰到卡片系统 / 样式 / 整页接管，
    //    任何一处抛错都不该让「记录里还留着它」—— 记录留着就等于没撤。
    delete inst[id];
    try { store.del(pluginCodeKey(id)); } catch (e) { /* 代码删不掉不影响记录 */ }
    dropped++;
    try { plgViewDropPid(id); } catch (e) { /* 没接管就不用还 */ }
    try { pluginStyleApply('plg:' + id, ''); } catch (e) { /* 没样式就不用摘 */ }
    try {
      const wid = 'plg:' + id;
      delete PLG_W[wid];
      const host0 = $('lifeWidgets');
      const el = host0 && host0.querySelector('[data-life="' + wid + '"]');
      if (el && el.parentNode) el.parentNode.removeChild(el);
      const i = LIFE_WIDGETS.findIndex((w) => w.id === wid);
      if (i >= 0) LIFE_WIDGETS.splice(i, 1);
    } catch (e) { /* 卡片没挂上就不用摘 */ }
    appLog('撤回预装插件：' + (rec.name || id));
  });
  if (dropped) {
    store.set(KEY.plugins, inst);
    try { pluginMountCards(); } catch (e) { /* 卡片挂不上不影响整页 */ }
    try { renderLifeWidgets(); } catch (e) { /* 生活页没开也不影响 */ }
    try { pluginPaintEntry(); } catch (e) { /* 同上 */ }
    try { cxPaint(); } catch (e) { /* 学习页可能还没画 */ }
  }

  Object.keys(pack).forEach((id) => {
    const it = pack[id] || {};
    if (store.get('zt.plg.off.' + id, false)) return;        // 用户卸过
    const src = String(it.src || '');
    if (!src) return;
    const cur = inst[id];
    // 用户自己从市场装的：不动（升级归市场管，别被包里的旧版顶回去）
    if (cur && !cur.builtin) return;
    // 预装的：包里这份和装着的那份一样就跳过；不一样就覆盖。
    // 🔴 2026-11-29：以前这里只写 `if (inst[id]) return` —— 换包后旧代码
    //    永远留在本机，插件明明改了、手机还是老样子。预装插件必须能跟着包更新。
    const oldSrc = cur ? store.get(pluginCodeKey(id), '') : '';
    const same = !!cur && oldSrc === src &&
      String(cur.ver || '') === String(it.ver || '') &&
      Number(cur.code || 0) === (Number(it.code) || 0);
    if (same) return;
    try {
      // 🔴 先撤旧版接管位，再跑新代码：反过来的话 pluginParse 里刚登记的整页
      //    会被这一句立刻撤掉 —— 表现就是「插件装上了，但页面还是老样子」。
      try { plgViewDropPid(id); } catch (e) { /* 没接管就不用还 */ }
      const def = pluginParse(src, {
        id: id, name: it.name || id, tag: it.tag || '插件', ver: String(it.ver || '')
      });
      if (!def) return;
      if (!store.set(pluginCodeKey(id), src)) return;
      try {
        const wid = 'plg:' + id;
        if (PLG_W[wid]) {
          if (PLG_W[wid].timer) clearInterval(PLG_W[wid].timer);
          delete PLG_W[wid];
        }
      } catch (e) { /* 卡没挂上就不用撤 */ }
      inst[id] = {
        ver: String(it.ver || ''), code: Number(it.code) || 0, size: src.length,
        name: String(it.name || id), at: Math.floor(Date.now() / 1000),
        builtin: true          // 预装来的：包里没有它时自动撤掉
      };
      store.set(KEY.plugins, inst);
      /* 2026-11-30：预装的插件**第一次**也要摆上生活页。
       * 之前只有「从市场下载」那条路会把它写进 CFG.lifeWidgets（见
       * pluginInstall 末尾），预装那条没做 —— 结果是：装上带这个插件的包，
       * 生活页里什么都没有，用户得自己去「我的 → 插件」才找得到。
       * 🔴 只在首次（cur 为空）补一次：用户自己从「+ 组件」里勾掉的，
       *    下次启动、下个版本都不能再硬塞回来。 */
      if (!cur && (def.custom || def.page || def.stats || def.state || def.action)) {
        const wid = 'plg:' + id;
        const on = lifeOn();
        if (on.indexOf(wid) < 0) {
          on.push(wid);
          CFG.lifeWidgets = on;
          try { store.set(KEY.settings, CFG); } catch (e) { /* 存不了下次启动再说 */ }
        }
      }
      added++;
      appLog((cur ? '更新预装插件：' : '预装插件：') + (it.name || id));
    } catch (e) {
      appLog('预装插件失败：' + ((e && e.message) || e));
    }
  });
  if (added) {
    try { pluginMountCards(); } catch (e) { /* 卡片挂不上不影响整页接管 */ }
    try { renderLifeWidgets(); } catch (e) { /* 生活页没开也不影响 */ }
    try { pluginPaintEntry(); } catch (e) { /* 同上 */ }
  }
}

function pluginBoot() {
  try { pluginPageWire(); } catch (e) { appLog('插件页初始化失败：' + ((e && e.message) || e)); }
  // 预装的先装上，再挂卡片 —— 顺序反了的话第一帧卡片是空的。
  try { pluginBootBuiltin(); } catch (e) { appLog('预装插件初始化失败：' + ((e && e.message) || e)); }
  try { pluginMountCards(); } catch (e) { appLog('插件挂载失败：' + ((e && e.message) || e)); }
  pluginPaintEntry();
  // 悄悄查一次清单：只为了让「我的」那行能显示「N 个可更新」，失败不打扰。
  if (NATIVE) {
    setTimeout(() => {
      pluginLoadIndex(true).then(() => pluginPaintEntry()).catch(() => {});
    }, 1200);
  }
}

/** 「+ 组件」：勾选要显示哪几张卡（2026-11-29 还原）。
 *  🔴 用户 2026-11-28 U117 要过「下载 / 删除」，明天（11-29）又明确
 *     「下载删除改回原来打勾显示隐藏的」—— 所以面板回到 picklist + 勾。
 *     数据层 `CFG.lifeWidgets` 一直是「显示哪几张」，两种面板语义相同，
 *     老配置不用迁移（见 lifeOn() 上面的注释，20998 行）。
 *  🔴 插件（`plg:` 开头）仍不列在这儿：它们的下载 / 更新 / 删除全在「插件市场」，
 *     两处各有一个「删除」会让人分不清哪个是真卸载。
 *  🔴 入口按钮位置 / 样子不动（U117 也交代过）。 */
function openLifeWidgetsSheet() {
  const on = lifeOn();
  const list = LIFE_WIDGETS.filter((w) => String(w.id).indexOf('plg:') !== 0);
  $('sheetBody').innerHTML =
    '<div class="sh-title">组件</div>' +
    '<div class="sh-sub">勾掉不用的，生活页就只留下你需要的卡片。</div>' +
    '<div class="picklist">' + list.map((w) =>
      '<button type="button" class="pickopt' + (on.indexOf(w.id) >= 0 ? ' on' : '') +
      '" data-life="' + w.id + '"><span class="t">' + esc(w.name) + '</span>' +
      '<svg class="ck" viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg></button>'
    ).join('') + '</div>' +
    '<div class="sheetbtns"><button class="btn primary" id="lifeDone">完成</button></div>';
  $('sheetMask').hidden = false;
  $('sheetBody').querySelectorAll('[data-life]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.dataset.life;
      const cur = lifeOn();
      const i = cur.indexOf(id);
      if (i >= 0) cur.splice(i, 1); else cur.push(id);
      CFG.lifeWidgets = cur;
      store.set(KEY.settings, CFG);
      b.classList.toggle('on', i < 0);
      renderLifeWidgets();
    });
  });
  const done = $('lifeDone');
  if (done) done.addEventListener('click', closeSheet);
}

if ($('lifeAdd')) $('lifeAdd').addEventListener('click', openLifeWidgetsSheet);
if ($('lifeHuiOpen')) $('lifeHuiOpen').addEventListener('click', openLifeDetail);
if ($('lifeDetailX')) $('lifeDetailX').addEventListener('click', closeLifeDetail);
if ($('lifeDetailMask')) {
  $('lifeDetailMask').addEventListener('click', (e) => {
    if (e.target === $('lifeDetailMask')) closeLifeDetail();
  });
}
if ($('lifeHuiManage')) {
  $('lifeHuiManage').addEventListener('click', () => {
    closeLifeDetail();
    const w = LIFE_WIDGETS.find((x) => x.id === 'hui');
    if (w) w.manage();
  });
}
/* 住理生活（U73）：点卡片开弹层；「去洗澡」是最短的那条路 ——
   记过设备就直接打开最新那台，没记过就先扫码。 */
if ($('lifeZlOpen')) $('lifeZlOpen').addEventListener('click', openZlSheet);
if ($('lifeZlManage')) $('lifeZlManage').addEventListener('click', openZlSheet);
if ($('lifeZlGo')) {
  $('lifeZlGo').addEventListener('click', () => {
    // 正在供水：先把弹层打开（顶上是「立即关闭」那条），别直接又开一次。
    if (zlLive()) { openZlSheet(); return; }
    const d = zlDevs()[0];
    if (d) zlGoDev(d);
    else zlStartScan();
  });
}
/* 快递取件（U75）：卡片上的胶囊一次性画好；「全部」开六条的弹层。 */
jumpPaintCard();
if ($('lifeJumpAll')) {
  $('lifeJumpAll').addEventListener('click', (ev) => {
    ev.stopPropagation();
    openJumpSheet();
  });
}
/* 🔴 2026-11-24 U76：用户「点空白位置，直接弹出……」——整张卡空白处都能点。
   胶囊和「全部」各自 stopPropagation，所以点它们不会重复弹这一层。 */
if ($('lifeJumpWidget')) {
  $('lifeJumpWidget').addEventListener('click', () => openJumpSheet());
}
/* 智慧江财（U92）：点卡片开弹层；卡上按钮按「输号 → 选宿舍 → 查询」引导，
   不再跳官方页（用户：没有用，删了），也不再自动识别房间（1.5.4 删）。 */
if ($('lifeJfOpen')) $('lifeJfOpen').addEventListener('click', openJfSheet);
/** 卡片右下角那颗按钮：缺什么就带用户去补什么，别让他点一下只得到一句报错。 */
function jfStart() {
  if (!jfAcc()) { jfAskAcc(); return; }
  if (!jfRoom()) {
    openJfSheet();
    toast('先点「选宿舍」选你住的宿舍');
    return;
  }
  jfQuery();
}
if ($('lifeJfGo')) $('lifeJfGo').addEventListener('click', jfStart);
/* 生活页：先把卡片按保存的顺序排好，再挂上长按换位。
   🔴 顺序排完再挂手势 —— 手势里按 DOM 顺序算「和谁换」，顺序没排就先挂，
      第一次拖动会换到一张位置不对的卡。 */
lifeApplyOrder();
lifeSortInit();

function renderCampus() {
  // 🔴 关键：有没有数据，和「门户通不通」是两件事。
  //    以前只按 state 判断，于是门户一过期就把数据也藏了。
  const hasData = cpHasData();
  const on = CAMPUS.state === 'ok';
  const expired = CAMPUS.state === 'expired';
  // 🔴 `null` = **还没问过**（开机后头一两百毫秒 / 刚进这一页）。
  //    以前它和「没登录」走同一条路 ⇒ 整块先塌成「连接智慧门户」，
  //    等 state 回来再弹开。用户 2026-11-16：「打开时内容不完整，
  //    一两秒后展开变成全部界面」—— 一半是这里。
  //    现在：本机有数据就照数据画完整，同时去问一次真的；没数据才按没登录画。
  const unknown = CAMPUS.state === null;
  const show = on || (expired && hasData) || (unknown && hasData);
  if (unknown && hasData && !CAMPUS.busy) loadCampus(false, true);

  $('cpOff').hidden = show;
  $('cpOn').hidden = !show;
  $('cpExpired').hidden = !(expired && hasData);

  // 连上了、手里却一条数据都没有（典型情况：刚点过「清除本机缓存」）
  // ⇒ 进这一页时自己去取一次。否则会留一个「余额 —、没有明细」的空壳，
  //   而且因为 state 还是 'ok'，它再也不会自己取。
  // 🔴 只在页面可见时取：清缓存那一刻页面是藏着的（在「我的」里点），
  //    那时候取等于立刻把缓存写回去，「清除」就成了摆设。
  //    busy 判断是防重入 —— loadCampus 一进来就把它置 true，不会打两遍。
  if (CUR_PAGE === 'services' && on && !hasData && !CAMPUS.busy) loadCampus(false);

  if (!show) {
    $('cpOff').querySelector('h2').textContent = expired ? '门户登录过期了' : '连接智慧门户';
    $('cpConnect').textContent = expired ? '重新连接' : '连接门户';
    // 存着密码就把话说准：这一步到底要人做什么，别让人以为还得翻密码本
    $('cpNote').textContent = expired
      ? (CAMPUS.saved
        ? '门户会过期，重连一次只要算一道题，数据不会丢。'
        : '门户登录会过期，重输密码和验证码即可，数据不丢')
      : (CAMPUS.saved
        ? '数据取自学校门户，只看不改；密码存本机'
        : '数据取自学校门户，只看不改。');
    // 第一次进来才去问状态：每切一次 tab 就打一次服务器属于白打
    if (CAMPUS.state === null) loadCampus(false);
    return;
  }

  if (expired && hasData) {
    $('cpExpiredTxt').textContent = (CAMPUS.at
      ? '这份数据是' + agoText(CAMPUS.at) + '拿到的，余额可能已经不是这个数了。'
      : '下面是上次拿到的数据，余额可能已经不是这个数了。')
      + (CAMPUS.saved ? '重新连接只要算一道验证码。' : '');
  }

  $('yktBal').textContent = CAMPUS.bal == null ? '—' : CAMPUS.bal.toFixed(2);
  $('yktTime').textContent = CAMPUS.user || '';
  const st = yktStats();
  // 右侧那格原来是「共 33 笔」—— 那是「手里有几条」，不是「这个月花了多少」。
  // 换成本月小结（明细条数在展开后还在，不丢信息）。
  // ⚠️ 不完整时**不写「本月」**：只看到最近 33 笔，说「本月」就是编。
  $('yktCount').textContent = st.empty
    ? (CAMPUS.total ? '共 ' + CAMPUS.total + ' 笔' : '')
    : ((st.full ? '本月 ' : '') + '¥' + st.total.toFixed(2));
  // 余额提醒那一行的说明。关掉时说「已关闭」，别让人以为还是默认的 20 元。
  // 它和下面那条常驻提示是同一件事的两种形态：一个是开关，一个是结果。
  const alv = Number(CFG.alertLow) > 0 ? Number(CFG.alertLow) : 20;
  $('yktAlertV').textContent = CFG.alertOn
    ? '低于 ' + alv + ' 元时提醒'
    : '已关闭';
  // 余额低：常驻一条，不弹窗。没读到余额（null）时什么都不说 ——
  // 「没读到」不等于「没钱了」。
  const thr = Number(CFG.alertLow);
  const low = !!CFG.alertOn && CAMPUS.bal != null && thr > 0 && CAMPUS.bal < thr;
  $('yktLow').hidden = !low;
  if (low) {
    $('yktLow').innerHTML = '余额只剩 <b>' + CAMPUS.bal.toFixed(2) +
      '</b> 元，请及时充值。';
  }
  // 余额是会变的数字。没在这一次连网刷新过，就必须标明它是什么时候的。
  $('yktAt').hidden = !(CAMPUS.at && CAMPUS.fromCache);
  if (!$('yktAt').hidden) {
    $('yktAt').textContent = '余额更新于 ' + agoText(CAMPUS.at) + '，点右上角刷新';
  }

  $('yktList').hidden = !CAMPUS.open;
  if (CAMPUS.open) {
    if (!CAMPUS.rows.length) {
      $('yktList').innerHTML = '<p class="sub small">这次没读到消费记录。</p>';
    } else {
      let head = '';
      if (!st.empty) {
        head = '<div class="ykt-stat">' +
          '<div class="ykt-s1"><b>¥' + st.total.toFixed(2) + '</b><span>' +
          (st.full
            ? '本月 ' + st.count + ' 笔 · 日均 ¥' + st.avg.toFixed(2)
            : st.since + ' 起 ' + st.count + ' 笔') +
          '</span></div>';
        const bits = [];
        if (st.topPlace) {
          bits.push('常去 ' + esc(st.topPlace) + '（' + st.topN + ' 次）');
        }
        if (st.maxAmt > 0) {
          bits.push('最大一笔 <em>¥' + st.maxAmt.toFixed(2) + '</em>' +
            (st.maxPlace ? '（' + esc(st.maxPlace) + '）' : ''));
        }
        if (bits.length) head += '<div class="ykt-s2">' + bits.join(' · ') + '</div>';
        if (!st.full) {
          // 说的是「手里一共几条记录」，不是「几条支出」—— 别把两个数混了
          head += '<div class="ykt-note">门户只给最近 ' + CAMPUS.rows.length + ' 笔，' +
            st.since + ' 之前的没算进来。</div>';
        }
        head += '</div>';
      }
      $('yktList').innerHTML = head + CAMPUS.rows.map((r) => {
        const amt = Number(r.amount) || 0;
        return '<div class="ykt-row">' +
          '<div class="ykt-r1"><span class="ykt-place">' + esc(r.place || '—') + '</span>' +
          '<b class="ykt-amt ' + (amt < 0 ? 'out' : 'in') + '">' +
          (amt > 0 ? '+' : '') + amt.toFixed(2) + '</b></div>' +
          '<div class="ykt-r2">' + esc(r.time || '') +
          (r.kind ? ' · ' + esc(r.kind) : '') + '</div>' +
          '</div>';
      }).join('');
    }
  }

  if (!CAMPUS.apps.length) {
    $('cpApps').innerHTML = '<p class="sub small">这次没读到应用列表。</p>';
    // 「没读到」和「一个都没有」要分开说（红线 58），所以这里不写 0 个。
    $('cpAppsN').textContent = '没读到';
  } else {
    $('cpAppsN').textContent = CAMPUS.apps.length + ' 个';
    $('cpApps').innerHTML = CAMPUS.apps.map((a) =>
      '<button class="appitem" data-url="' + escAttr(a.url || '') +
      '" data-name="' + escAttr(a.name || '') + '">' +
      '<span class="appname">' + esc(a.name || '') + '</span>' +
      '<span class="appdept">' + esc(a.dept || '') + '</span>' +
      '</button>').join('');
    $('cpApps').querySelectorAll('.appitem').forEach((b) => {
      b.addEventListener('click', async () => {
        // 🔴 0.17.3：这里以前把 openApp 的返回值丢掉了 —— 于是两种失败都不出声：
        //    ① 退到系统浏览器（用户以为「又要重登」是设计如此）
        //    ② 两条路都不通（用户看到「点了没反应」）
        // 现在降级和失败都各说一句，而且带上原生给的原因。
        // 🔴 0.17.4：改成**先换票再开**（见 openService）。只搬 cookie 不够 ——
        //    APK 的登录根本不产生 CASTGC 那张 cookie，所以进门必然是 CAS 登录页。
        let ok = false;
        try {
          ok = await openService(b.dataset.url, b.dataset.name);
        } catch (e) {
          toast('打不开这个入口（' + ((e && e.message) || e) + '）');
          return;
        }
        if (!ok) {
          toast('打不开这个入口（' + OPEN_WHY + '），可以复制链接到浏览器里打开');
        } else if (OPEN_WHY !== 'app') {
          toast('这次没能在 App 内打开（' + OPEN_WHY + '），已交给浏览器');
        }
      });
    });
  }
}

/** 取校园页数据。
 *
 *  `force = false`（默认，进页面/开机走这条）：
 *      只问一次本地状态（不探网），本机有缓存就直接画，**一个门户请求都不打**。
 *  `force = true`（用户点右上角刷新 / 重新连接后走这条）：
 *      真去门户取一次，取到就更新缓存。
 *
 *  🔴 为什么默认不联网：门户的 CASTGC 撑不过 7.2 小时，用户一天要撞上好几次
 *     「门票过期」。如果每次进页面都硬取，那就是每次都要输密码+验证码 ——
 *     而消费记录和办事入口其实几小时前的完全够用。
 */
async function loadCampus(force, quiet) {
  if (CAMPUS.busy) return;
  // 刚清过缓存、用户还没点进校园页 ⇒ 一次请求都不发（force=用户点了刷新除外）。
  if (!force && CAMPUS.noAuto) { renderCampus(); return; }
  CAMPUS.busy = true;
  const gen = CACHE_GEN;          // 这一趟属于第几代（清缓存后作废，见 CACHE_GEN）
  try {
    const st = await api('/api/portal/status');
    CAMPUS.state = st.ok ? (st.state || 'ok') : 'none';
    CAMPUS.user = st.user || '';
    // 本机存着门户密码吗？（只回「存的是哪个学号」，密码永远不出后端）
    // 有了它，过期重登就只剩一道算术验证码要人算。
    CAMPUS.saved = !!st.saved;
    CAMPUS.savedUser = String(st.savedUser || '');
    // 'none' = 本机根本没存过门户会话（从没连过 / 断开了）。
    // 这时候**不许**拿缓存顶上 —— 缓存是「这个账号的数据」，
    // 而这时连「是不是同一个人」都无从判断。
    if (CAMPUS.state === 'none') { renderCampus(); return; }

    // 本机有缓存就先画出来，不管门户现在通不通。
    // 🔴 这一步必须在「state 判断」之后、联网之前：过期时也要能显示旧数据。
    const had = cpCacheLoad();

    // 缓存优先：不是「用户主动刷新」就到此为止，**一个门户请求都不打**。
    if (!force && had) { renderCampus(); return; }

    // 一卡通和应用列表并行拉。**任何一个失败都不许拖垮另一个** ——
    // 应用列表挂了也还能看余额，反过来也一样。
    const [card, apps] = await Promise.all([
      api('/api/portal/card').catch((e) => ({ ok: false, error: String((e && e.message) || e) })),
      api('/api/portal/apps').catch((e) => ({ ok: false, error: String((e && e.message) || e) })),
    ]);
    // 这期间用户点过「清除本机缓存」⇒ 这份数据属于上一代，整份作废。
    // 不加这一条的表现是：清完缓存，屏幕上又自己跳出余额和消费记录。
    if (gen !== CACHE_GEN) { renderCampus(); return; }
    let fresh = false;
    if (card && card.ok) {
      CAMPUS.bal = typeof card.balance === 'number' ? card.balance : null;
      CAMPUS.rows = card.rows || [];
      CAMPUS.total = card.total || 0;
      fresh = true;
    } else if (card && card.needLogin) {
      CAMPUS.state = 'expired';
    }
    if (apps && apps.ok) { CAMPUS.apps = apps.apps || []; fresh = true; }
    if (apps && apps.needLogin) CAMPUS.state = 'expired';

    if (fresh) {
      CAMPUS.at = Math.floor(Date.now() / 1000);
      CAMPUS.fromCache = false;
      cpCacheSave();
    } else if (!cpHasData()) {
      // 一样都没拿到、本机又是空的 ⇒ 让用户看到失败，而不是一片空白
      // ⚠️ `quiet` 只给开机预热用：那时候用户还没问任何事，
      //    更没点过「刷新」—— 弹一个「校园数据没读上来」是他没要的。
      const why = (card && card.error) || (apps && apps.error) || '没取到数据';
      if (!quiet) toast('校园数据没读上来：' + why, 3500);
    }
    renderCampus();
  } catch (e) {
    if (!quiet) toast('校园数据没读上来：' + ((e && e.message) || e), 3500);
    renderCampus();
  } finally {
    CAMPUS.busy = false;
  }
}

/* 连接门户的弹层。
 *
 * 🔴 0.8.0 起这里多了一种形态：**本机存着密码时，密码那一行变成一个按钮**
 *    （「已保存 · 点这里改成手动输入」），人只需要算一道验证码。
 *    为什么值得：门户那张身份证撑不过 7.2 小时，一天要撞好几次过期；
 *    每撞一次就要翻密码本的话，这个功能基本没法用。
 *
 * 🔴 密码**不回显**：/api/portal/status 只告诉我们「存的是哪个学号」，
 *    密码留在后端 / 原生层。所以这里只有「用」和「不用」两个状态，没有第三个。
 */
async function openPortalSheet() {
  // 进弹层前先问一次本机状态：存过密码吗？存的是哪个学号？
  // 问不到就按「没存」处理 —— 绝不假装有（那样用户会卡在一个填不了密码的框里）。
  let saved = CAMPUS.saved;
  let savedUser = CAMPUS.savedUser;
  let pwdState = '';          // none / ok / broken（空串 = 这个壳没这能力）
  try {
    const st = await api('/api/portal/status');
    if (st && st.ok) {
      saved = !!st.saved;
      savedUser = String(st.savedUser || '');
      pwdState = String(st.pwdState || '');
      CAMPUS.saved = saved;
      CAMPUS.savedUser = savedUser;
    }
  } catch (e) { /* 用已知的那份，别让弹层打不开 */ }

  let savedMode = saved;                 // 现在是不是「用存着的密码」
  const preUser = savedUser || CAMPUS.user || '';

  const passHtml = saved
    ? '<div class="field"><span>密码</span>' +
      '<button type="button" class="savedpw" id="pfPassBtn">' +
      '<b>已保存</b><i>点这里改成手动输入</i></button></div>'
    : '<label class="field"><span>密码</span><span class="pwdbox">' +
      '<input id="pfPass" type="password" autocomplete="current-password" ' +
      'placeholder="智慧门户密码">' + pwdEyeHtml('pfPass') + '</span></label>';

  // 「存着但解不开」必须单独说一句。
  // 不说的话，用户看到密码框只会得出一个结论：「它根本没记住密码」——
  // 而真相是存过、但系统把密钥重置了。两种情况该给的话不一样。
  const pwdWarn = (pwdState === 'broken')
    ? '<p class="tip warn">密码已失效（换手机或清数据），重输一次</p>'
    : '';

  $('sheetBody').innerHTML =
    '<div class="sh-title">连接智慧门户</div>' +
    '<div class="sh-sub">密码与教务处不同；验证码是算术题</div>' +
    '<label class="field"><span>学号</span>' +
    '<input id="pfUser" type="text" inputmode="numeric" autocomplete="username" ' +
    'placeholder="学号" value="' + escAttr(preUser) + '"></label>' +
    passHtml +
    pwdHelpHtml('portal') +
    pwdWarn +
    '<label class="field"><span>验证码</span>' +
    '<div class="caprow">' +
    '<input id="pfCode" type="text" inputmode="numeric" placeholder="算出结果">' +
    '<img id="pfCap" class="capimg" alt="验证码" title="点一下换一张">' +
    '</div></label>' +
    '<div class="sheetbtns"><button class="btn primary" id="pfGo">连接</button></div>' +
    '<p class="tip" id="pfTip"></p>';
  $('sheetMask').hidden = false;

  const tip = (s) => { $('pfTip').textContent = s || ''; };

  /** 从「已保存」切到手动输入。`why` 非空就同时提示一句原因。 */
  const toManual = (why) => {
    if (!savedMode) return;
    savedMode = false;
    const btn = $('pfPassBtn');
    if (btn) {
      const box = btn.parentNode;
      box.innerHTML = '<span>密码</span><span class="pwdbox">' +
        '<input id="pfPass" type="password" autocomplete="current-password" ' +
        'placeholder="智慧门户密码">' + pwdEyeHtml('pfPass') + '</span>';
      const el = $('pfPass');
      if (el) el.focus();
    }
    if (why) tip(why);
  };
  if ($('pfPassBtn')) $('pfPassBtn').addEventListener('click', () => toManual(''));

  const loadCap = async () => {
    $('pfCap').removeAttribute('src');
    try {
      const r = await api('/api/portal/captcha');
      if (r.ok && r.img) $('pfCap').src = r.img;
      else tip(r.error || '没取到验证码');
    } catch (e) { tip('没取到验证码：' + ((e && e.message) || e)); }
  };
  $('pfCap').addEventListener('click', loadCap);
  loadCap();

  $('pfGo').addEventListener('click', async () => {
    const user = $('pfUser').value.trim();
    // 空串 = 让后端用本机存着的那份（见 bridge.py / native.js 的 portal/login）
    const pass = $('pfPass') ? $('pfPass').value : '';
    const code = $('pfCode').value.trim();
    if (!user) { tip('学号要填'); return; }
    if (!pass && !savedMode) { tip('密码要填'); return; }
    if (!code) { tip('还没算验证码'); return; }
    $('pfGo').disabled = true;
    tip('正在登录…');
    try {
      const r = await api('/api/portal/login', { user: user, pass: pass, code: code });
      if (r.ok) {
        $('sheetMask').hidden = true;
        CAMPUS.state = 'ok';
        CAMPUS.user = r.user || '';
        // 登录成功后后端/原生会顺手把密码存下来，但**可能失败**。
        // 🔴 存不上就不许喊「已保存」—— 否则下次又白输一遍，
        //    用户还以为是自己记错了。这里如实说，并给出原因。
        const sv = String(r.pwdSave == null ? '' : r.pwdSave);
        const bad = sv.indexOf('fail') === 0;
        CAMPUS.saved = !bad;
        CAMPUS.savedUser = bad ? '' : user;
        if (bad) {
          toast('已连接门户，但密码没存住：' + sv.replace(/^fail:\s*/, ''));
        } else if (sv === 'soft') {
          toast('已连接门户（密码用的是备用加密方式存的）');
        } else {
          toast('已连接门户');
        }
        // 🔴 必须 force：刚登完就要看新的。走缓存优先的话，
        //    重新连接之后屏幕上还是上一次那个余额，等于白登。
        await loadCampus(true);
      } else {
        tip(r.error || '登录失败');
        // 后端说「存着的那份密码不对，已经删了」⇒ 立刻切成手输，
        // 否则用户再点一次还是用同一个错密码，撞满 5 次号就锁了。
        if (r.pwdStale) { CAMPUS.saved = false; CAMPUS.savedUser = ''; toManual(''); }
        // 🔴 验证码是一次性的，失败后一定换一张。不换的话用户再点一次
        //    必然还是错 —— 而门户错 5 次就锁号。
        loadCap();
        $('pfCode').value = '';
      }
    } catch (e) {
      tip('登录出错：' + ((e && e.message) || e));
    } finally {
      $('pfGo').disabled = false;
    }
  });
}

/* 在 App 内打开一个外链。办事入口、公告原文、百科、忘记密码全走这里。
 *
 * 三条路，差别只在「cookie 罐子」：
 *   - APK（0.6.0 起）：走 NativeApi.openWeb → App 内的 WebActivity。
 *     那边会把门户的 cookie（含 CASTGC 这张「身份证」）倒进 WebView 的罐子，
 *     所以 CAS 认得出你是谁，**点一下直接进，不用再登**。
 *   - APK 但窗口起不来（老版本没这能力 / 起 Activity 失败）：退回
 *     openExternal，也就是系统浏览器。那边是第三个 cookie 罐子，门户的登录态
 *     不在里面，第一次进去要再登一次 —— 但**点了必须有反应**，
 *     宁可多登一次也不能静默失败。
 *   - 网页版：openExternal 退成新标签页。
 *
 * 🔴 返回 true = 交出去了；false = 三条路都不通，**调用方负责说一句话**。
 *    （以前这里返回 undefined，而且兜底是裸 `window.open` —— 在 APK 里
 *      会被 MainActivity 拦掉，于是「点了没反应且不报错」。）
 *
 * 🔴 第三个参数 `warn`（默认 true）：这个地址「本来就要登录」吗。
 *    false 用于公开页（公告正文、江财百科）—— 那边没有 CASTGC 也照样能看，
 *    不该弹「门户登录已过期」。办事入口必须留默认值 true。
 *
 * 🔴 界面上那句说明是**两套文案**（index.html 的 data-app / 默认值）。
 *    网页版不许写「不用再登」—— 那是假的，用户一点就发现被骗了。
 */
/* 上一次 openApp 走了哪条路：'app' = App 内打开了；别的是降级/失败的原因。
 *
 * 🔴 为什么要记这个（0.17.3）：以前「App 内起不来 ⇒ 退回系统浏览器」是**静默**的。
 *    用户看到的是「跳浏览器 + 又要重新登录」，而 App 一声不响 —— 既像功能没做，
 *    又拿不到任何线索。有了这个字段，界面能把原因说出来，
 *    用户也能一眼告诉我们断在哪一步（'none' / 'fail: xxx' / '→ 浏览器'）。
 */
let OPEN_WHY = '';

function openApp(url, name, warn) {
  OPEN_WHY = '';
  if (!url) { OPEN_WHY = '没有地址'; return false; }
  if (NATIVE && window.NativeApi && typeof NativeApi.openWeb === 'function') {
    let why = 'none';
    try { why = NativeApi.openWeb(url, name || '', warn !== false); }
    catch (e) { why = 'fail: ' + ((e && e.message) || e); }
    if (why === '') { OPEN_WHY = 'app'; return true; }   // 窗口开出来了，收工
    // 'none' = 老 APK 没这能力；'fail: xxx' = 起不来。两种都往下退。
    OPEN_WHY = why;
  }
  if (openExternal(url)) { OPEN_WHY += ' → 浏览器'; return true; }
  return false;
}

/** 打开一个**办事系统**：先换票，再开。
 *
 * ================================================================
 * 为什么不能直接 openApp（2026-10-27 真机截图）
 * ================================================================
 * 用户点「学生信息管理」，App 内确实打开了 —— 但落在统一身份认证的登录页，
 * 底下还弹着「门户登录已过期」。真相不是过期：
 *
 *   APK 的登录走 CAS REST（POST /v1/tickets），服务端把 TGT 放在**响应体**里，
 *   **不会下发 CASTGC 这张 cookie**。而 WebActivity 判断「有没有登录态」
 *   看的偏偏就是 CASTGC ⇒ 永远判成过期 ⇒ 每次点都弹那句假话，
 *   而且「把 cookie 倒进 WebView」这条路在 APK 上根本不成立（罐子里没这张）。
 *
 * 正确做法：拿手上的 TGT 换一张**以这个系统地址为 service** 的票，
 * 拼在地址后面打开。办事系统自己拿票去 CAS 验，验过就是登录态 ——
 * 这条路不经过任何 cookie，所以不受「两个罐子」影响。
 *
 * ⚠️ 换不到票时**不能假装成功**：照旧打开原地址（用户至少能手动登），
 *    并且说清楚是哪一种失败。三种原因对用户是三种不同的动作：
 *      过期  → 去「账号管理」重新连一次
 *      没凭据 → 同上
 *      网络  → 换个网再试，别急着重登（重登要算验证码，还耗错误次数）
 */
async function openService(url, name) {
  if (!url) { OPEN_WHY = '没有地址'; return false; }
  let target = url;
  let ticketWhy = '';
  let haveTicket = false;
  // 🔴 票只能拼在 query 里，而且必须在 `#` 之前。
  //    拼到 `#` 后面会变成 fragment，**根本不会发给服务器**，票就等于丢了；
  //    而 CAS 校验的是「实际访问的 URL」，票丢了就退回登录页 ——
  //    表现和「没换票」一模一样，很难看出是拼串拼错了。
  //    service 也传去掉 fragment 的那一段：CAS 比对时不带 fragment。
  const hashAt = url.indexOf('#');
  const svc = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const frag = hashAt >= 0 ? url.slice(hashAt) : '';
  try {
    const r = await api('/api/portal/ticket?service=' + encodeURIComponent(svc));
    if (r && r.ok && r.ticket) {
      target = svc + (svc.indexOf('?') >= 0 ? '&' : '?') +
               'ticket=' + encodeURIComponent(r.ticket) + frag;
      haveTicket = true;
    } else {
      // 网页版走 bridge：那边失败时给的是 needLogin + error（没有 why）。
      ticketWhy = (r && r.needLogin) ? 'expired'
        : String((r && (r.why || r.error)) || 'unknown');
    }
  } catch (e) {
    ticketWhy = 'net';
  }
  // 有票 ⇒ 里面一定是登录态，别再让原生弹「登录已过期」（warn=false）。
  const ok = openApp(target, name, !haveTicket);
  if (!ok) return false;
  if (haveTicket) return true;
  // 没换到票：打开是打开了，但要如实说一句，否则用户以为是「设计如此」。
  // 🔴 三种原因对应**三种不同的动作**，不能合并成一句「登录过期了」：
  //      no-tgt  —— 本机一条门户凭据都没有（没连过 / 刚断开）⇒ 进去登一次就好
  //      expired —— 有凭据，服务端不认了（约 7 小时闲到过期）⇒ 同上，但要知道是时间到了
  //      net     —— 连不上门户 ⇒ 换个网再试，**别急着重登**（重登要算验证码，
  //                 还消耗错误次数）
  //    括号里那个英文码是给排查用的：用户截图一发，就知道断在哪一条分支。
  // 🔴 括号里的技术码（net / no-tgt / expired）只留给日志，不给人看
  //    （2026-11-01）：用户既分不清这几样，也不会因此做不同的事 —— 都要手动登一次。
  if (ticketWhy === 'net') {
    toast('这次没连上学校门户，进去可能要手动登一次', 5000);
  } else if (ticketWhy === 'no-tgt') {
    toast('需要手动登录一次门户', 6000);
  } else if (ticketWhy === 'expired') {
    toast('门户登录过期，重新登录', 6000);
  } else {
    console.warn('[portal] 自动登录失败：' + ticketWhy);
    toast('这次没能自动登录，进去可能要手动登一次', 6000);
  }
  return true;
}

$('cpConnect').addEventListener('click', openPortalSheet);
$('cpReconnect').addEventListener('click', openPortalSheet);
// 2026-11-24：右上角刷新键随标题栏一起删了（用户圈出来要去掉）。
// 数据照旧在进页时自己读，手动重读统一走「我的 → 同步教务处数据」。
$('yktMore').addEventListener('click', () => {
  CAMPUS.open = !CAMPUS.open;
  renderCampus();
});
/* 断开门户。同样抽成具名函数给「账号管理」页复用。 */
async function unbindPortal() {
  if (!(await askConfirm('断开门户？',
    '断开后一卡通与办事入口不可见，密码删除',
    '断开'))) return;
  try { await api('/api/portal/logout', {}); } catch (e) { /* 本地断开就够了 */ }
  CAMPUS.state = 'none'; CAMPUS.bal = null; CAMPUS.rows = []; CAMPUS.apps = [];
  CAMPUS.open = false; CAMPUS.at = 0; CAMPUS.fromCache = false;
  // 密码也跟着没了（后端 logout 会连密码一起删）—— 界面上的标记必须同步，
  // 否则下次进来还会说「只要算一道验证码」，点进去却要填密码。
  CAMPUS.saved = false; CAMPUS.savedUser = '';
  // 🔴 缓存必须一起清。不清的话下次连上别人的账号，
  //    会在「拿到新数据之前」先闪一下上一个人的消费记录。
  store.del(KEY.card);
  store.del(KEY.apps);
  renderCampus();
  renderAccounts();
}
// 0.39.1：`#cpUnbind`（校园页那张「断开门户」整行）已删，入口统一到
// 「我的 → 账号管理 → 智慧门户 → 断开」，调的还是这个 unbindPortal。

// --------------------------------------------------- 密码框：显示密码 / 找回密码
//
// 用户 2026-10-22：「很多时候用户可能忘记了密码，再去找官网改密码之类的很麻烦」
// +「在输入密码的密码框右侧加个显示密码的按键吧」。
//
// 🔴 三个找回地址都是**当天实测打开过的**，别凭印象改：
//      · 教务 `/eams/resetPassword.action` —— 正方 EAMS 的密码重置，
//        页面只有「账号所用邮箱」一个框。**没在教务里绑过邮箱就用不了**，
//        所以文案不能写成「一定能自助找回」。
//      · 学习通 `fid=1286` —— 江财的学校 id，跟抓作业用的是同一个。
//      · 门户 `/aqzx/#/password/passwordFound` —— 统一身份认证的安全中心，
//        要 学号 + 姓名 + 身份证号 + 验证码。它自己写着：不行就找辅导员，
//        或者带证件去信息管理中心（0371-61912710）。
//   写错的代价比不给还大：点开一个 404，用户会以为整个 App 坏了。

const PWD_HELP = {
  jw: { name: '教务系统',
        // 江财金智教务没有独立的「重置密码」页，入口就在登录页上。
        // 别指回上游学校教务的重置密码页（404）。
        url: 'https://jwxt.jxufe.edu.cn/cas/login.action' },
  cx: { name: '学习通',
        url: 'https://passport2.chaoxing.com/pwd/findpwd?version=1&fid=1286' },
  portal: { name: '智慧门户',
            // 江财没有那套「门户安全中心」的网页，找回密码就在统一身份认证
            // 登录页上（2026-11-23 起；原来指的是上游学校认证站）。
            // ⚠️ 门户这一路现在没有入口（见 ACC_SYS），留着只为不把死链写进包。
            url: 'https://ssl.jxufe.edu.cn/cas/login' },
};

/** 「显示密码」眼睛按钮。`id` 是要切换的那个输入框。
 *  图标走 index.html 顶部的 <symbol> 精灵表 —— 静态两处、动态两处共用一份。 */
function pwdEyeHtml(id) {
  return '<button type="button" class="pweye" data-for="' + escAttr(id) + '" ' +
    'aria-label="显示密码" aria-pressed="false">' +
    '<svg class="eye-on"><use href="#i-eye"/></svg>' +
    '<svg class="eye-off"><use href="#i-eye-off"/></svg></button>';
}

/** 密码框下面那行「忘记密码」。`sys` 是 PWD_HELP 的键。 */
function pwdHelpHtml(sys) {
  const h = PWD_HELP[sys];
  if (!h) return '';
  return '<button type="button" class="pwdlost" data-pwdhelp="' + escAttr(sys) +
    '">忘记密码？去' + escAttr(h.name) + '重置</button>';
}

/** 切换明文/密文。
 *
 *  ⚠️ 改 `type` 之后光标会跑到末尾，有的内核（老 Safari）还会直接丢焦点。
 *     两个都补一下 —— 用户正在打字时按到眼睛，回来必须还在原来位置附近。 */
function togglePwdEye(btn) {
  const input = document.getElementById(btn.getAttribute('data-for') || '');
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.setAttribute('aria-pressed', show ? 'true' : 'false');
  btn.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  try {
    input.focus();
    const n = input.value.length;
    input.setSelectionRange(n, n);
  } catch (e) { /* 不支持就算了，别为了光标位置报错 */ }
}

/** 委托到 document，不挂在按钮上。
 *
 *  🔴 学习通的密码框和学习页一起被 innerHTML 重画（切 tab、重新检查都会换掉），
 *     门户弹层里那个在「已保存 → 手动输入」时也会被换掉。
 *     挨个 addEventListener 的话，重画一次就少一个能用的按钮，而且不报错。 */
document.addEventListener('click', (e) => {
  const eye = e.target.closest ? e.target.closest('.pweye') : null;
  if (eye) {
    // 按钮在 <label class="field"> 里，不拦的话 label 会把点击转发给输入框
    e.preventDefault();
    e.stopPropagation();
    togglePwdEye(eye);
    return;
  }
  const lost = e.target.closest ? e.target.closest('.pwdlost') : null;
  if (lost) {
    e.preventDefault();
    e.stopPropagation();
    const h = PWD_HELP[lost.getAttribute('data-pwdhelp') || ''];
    if (!h) return;
    // 0.17.3 起在 App 内打开：jwglxt / sfrz 都在学校域名下，门户连着就直接进。
    // 以前交给系统浏览器 —— 那是第三个 cookie 罐子，找回密码页先让你登一次，
    // 而用户点「忘记密码」的原因恰恰是登不进去。
    // 兜底仍是系统浏览器（openApp 内部），网页版退成新标签页。
    if (!openApp(h.url, '找回密码')) {
      toast('打不开，可以复制这个地址手动打开：' + h.url, 6000);
    }
  }
});

// ------------------------------------------------------------------ 启动

/* 课表上「作业 / 考试」这两份数据是**晚到**的（2026-11-14）。
 *
 * 用户报：「新增作业或者考试，好像不会自动添加到课表」。
 *
 * 根因不是画错，是**没人去要**：
 *   · 学习通的作业只有扫过一次才有；后台扫完那条路以前压根不落截止缓存
 *     （见 bgStep 的 state==='done' 分支，已补）；
 *   · 教务的考试安排只在用户点进「考试」页时才取（loadExamTerm），
 *     不点就永远没有 —— 课表上当然一条带子都不长。
 *
 * 所以开机后补一次、从后台切回来再补一次（限流五分钟一次）。
 * 🔴 只读**已经扫过**的那份（/api/cx/todo），不在这里点扫描：
 *    扫描是几十个请求、几十秒的事，开机时干那个会把首屏拖垮，
 *    而且会被平台当成脚本。真扫描有后台任务那条路。
 */
let _schExtrasAt = 0;

function schExtrasRefresh() {
  const now = Date.now();
  if (now - _schExtrasAt < 5 * 60_000) return;
  _schExtrasAt = now;
  try {
    if (CX && CX.state === 'ok') cxRefresh(true);
  } catch (e) { /* 没连学习通就跳过 */ }
  try {
    const sid = (DATA && DATA.semester && DATA.semester.id) || '';
    if (!sid) return;
    const rec = examBucket(sid);
    const at = Number(rec && rec.at) || 0;
    // 六小时：考试安排一天变不了几次，而这是学校服务器上的一个重请求。
    const stale = !at || (Date.now() / 1000 - at) > 6 * 3600;
    if (stale && !EXAM_ERR[sid]) loadExamTerm(sid);
  } catch (e) { /* 取不到就等下一次 */ }
}

/** 开机预热常用页（2026-11-16）。
 *
 *  只碰**本机 bridge 的接口**（`/api/water/state`、`/api/portal/status`、
 *  `/api/cw/state`），不打学校服务器 —— 那些有节流、有验证码，开机就去问
 *  属于白打。所以这里不会让「打开 App 就多几张请求单」。
 *
 *  🔴 不 await、失败不管：预热是为了下一屏好看，不能拖慢首屏，也不能
 *     因为某一页没连账号就在启动时弹一句错误。
 */
function warmCommonPages() {
  // 功能页：饮水那屏的显隐全靠这一份。拿到了进页面就能直接画整页。
  if (!wtSnap) {
    api('/api/water/state').then((st) => {
      if (st) wtSnap = st;
      // 用户正好已经在这一页：让他立刻用上（renderWater 的那次请求随后会纠正）。
      if (CUR_PAGE === 'campus' && st) wtApplyState(st, true);
    }).catch(() => {});
  }
  // 校园页：门户状态没问过就先问一次（本地那份，不联网）。
  // 🔴 必须 quiet：开机那会儿用户还没问过任何事，读不到就弹一句
  //    「校园数据没读上来」是他没要的 —— 还会顶掉同一时刻该说的别的提示
  //    （2026-11-16 `check_bind_state` 就是这么红的）。
  if (CAMPUS.state === null && !CAMPUS.busy) loadCampus(false, true);
  // 财务处：本地存的那份，读一下就让电费那张卡有数。
  cwStateRefresh(true).then(() => {
    paintMiniWallets();
    if (CUR_PAGE === 'accounts') renderAccounts();
    // 「我的」那行的「已连 N 个」也要跟着补一个 —— 它可能在这份状态之前就画完了。
    else paintAccCount();
  }).catch(() => {});
}

async function boot() {
  // APK 内置了数据层，不需要电脑给的那个 ?k= 凭证
  if (!TOKEN && !NATIVE) {
    toast('没有访问凭证：请用电脑上启动窗口给的地址打开', 5000);
  }
  // 开机那一行：反馈时靠它认出「哪个版本、哪套系统」。只写在本机。
  appLog('启动 v' + APP_VERSION + ' code ' + APP_CODE + ' ' +
         (NATIVE ? 'android' : 'web') + ' ' + fbOsText());
  // 检查更新：每次进软件自动查一次（只读公开清单，静默，失败不打扰）。
  // 放在首帧之后再发，别让一次网络往返拖住「课表」这一屏。
  if (NATIVE) setTimeout(() => { checkUpdate(true); }, 300);
  // 插件（U118）：先把已装的挂回生活页（纯本地），再悄悄看有没有新版。
  setTimeout(() => { pluginBoot(); }, 40);
  // 打开次数（launchN）。只做本机统计，不上报。
  CFG.launchN = (CFG.launchN || 0) + 1;
  store.set(KEY.settings, CFG);
  // 老版本存的默认开学日期比真实开学早一周（见 migrateStartDate），先修再画
  if (DATA && migrateStartDate(DATA.semester)) store.set(KEY.settings, CFG);
  applyEnvTexts();
  renderExamView();
  // U88 启动瘦身：首屏只画当前那一页（默认课表），其余五页推到空闲时补。
  // 依据：switchTab 进每一页时都会重画（exams / me / campus / rooms /
  // calendar / notice 各有分支），所以这批 render 只是提前把 DOM 摆好，
  // 晚几百毫秒补不影响正确性 —— 原来首帧要等七个页面的 DOM 全落完才显示。
  // 🔴 calBody 的事件挂载仍在下面同步执行：那个元素是静态的，不依赖补画。
  const paintBootRest = () => {
    try {
      renderSchedule(); renderGrades(); renderExams(); renderRooms(); renderMe();
      renderCalendar();
    } catch (e) { appLog('启动补画失败：' + ((e && e.message) || e)); }
  };
  if (CUR_PAGE === 'schedule') renderSchedule();
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(paintBootRest, { timeout: 600 });
  } else {
    setTimeout(paintBootRest, 150);
  }
  // 校历的学期头可点（0.33.0）。#calBody 这个元素本身不随重画换掉
  // （换的只是 innerHTML），所以挂一次就够 —— 挂在里面会越积越多。
  $('calBody').addEventListener('click', (e) => {
    // 「前面还有 N 条（开学前）」
    const pb = e.target && e.target.closest ? e.target.closest('.calpast-btn') : null;
    if (pb) {
      const k = Number(pb.dataset.calpast);
      CAL.past[k] = !CAL.past[k];
      renderCalendar();
      return;
    }
    const b = e.target && e.target.closest ? e.target.closest('.calsec') : null;
    if (!b) return;
    const i = Number(b.dataset.cali);
    // 点一下就翻转。以**界面上现在是什么状态**为准，不猜默认值。
    CAL.fold[i] = b.getAttribute('aria-expanded') !== 'true';
    renderCalendar();
  });
  probeBound();                              // 不 await：别挡住首屏
  // 两份「后台自动」设置对齐一次（原生那份才是真在跑的那份）。
  // 只在这一刻做，点开关那条路照旧 —— 每开一次 App 都重推会重置计时器。
  autoBootSync();
  // 常用页预热：等首屏画完、也不跟查更新抢那点带宽（1.2 秒后）。
  setTimeout(() => { try { warmCommonPages(); } catch (e) { /* 预热失败不该影响启动 */ } }, 1200);

  // 通知 / 小组件点进来的落点（0.47.8）。`p` 由 MainActivity 拼在 URL 上，
  // 应用已经开着时走 onNewIntent，直接调 window.__hytPage，不经过这里。
  const qs = new URLSearchParams(location.search);
  const pgIn = qs.get('p');
  if (pgIn) setTimeout(() => { window.__hytPage(pgIn); }, 300);
  // 碰一碰（0.52.0 v7）：贴纸里的设备编号拼在 URL 上（见 MainActivity.onCreate）。
  // 比 p 晚 60ms：先切页、再启动，两个动作挤在同一帧里页面会闪一下。
  const didIn = qs.get('did');
  // `nfc=1` 只有原生那边确认「这一趟带着真实 NFC 标签」时才拼上（见
  // MainActivity.fromTag）。别的应用 / 网页递进来的链接没有这一位，页面会先问一句。
  if (didIn) {
    const byTag = qs.get('nfc') === '1';
    setTimeout(() => { window.__hytWater(didIn, byTag); }, 360);
  }

  // 提醒：本地算好推给系统闹钟，不联网、不等任何请求。
  // 放在 1.2 秒后 —— 首屏先画出来，排 60 个闹钟要 cancel/create 一百多次，
  // 挤在启动那一瞬间会让人感觉「打开有点卡」。
  setTimeout(() => { remindPush(true); widgetPush(); }, 1200);
  // 从后台切回来时重排一次：清单里最早那几条可能已经过去了，
  // 不重排的话，用户切出去一天再回来，后续提醒就断了。
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    remindPush();
    widgetPush();
    schExtrasRefresh();          // 作业 / 考试晚到的那两份（限流五分钟）
    // 回前台再快查一次随堂练习（0.52.3 v6）：练习只有几分钟，
    // 出去接个电话再回来，正是最需要知道「现在还有没有」的时候。
    // 一分钟节流在 cxLiveRun 里，切来切去不会变成连发请求。
    if (CUR_PAGE === 'exams') cxLiveRun();
  });
  // 公告：先把本机那份摆好（立刻有内容），需要新鲜就顺手刷一次 ——
  // 这就是「点打开软件自动更新公告」。同样不 await。
  enterNotice();
  // 0.44.0：标签栏红点撤了，这里不再画点。
  // 校园页也预热：这条只问一次本地状态（不探网），然后把本机缓存画出来。
  // 等用户点进「校园」时就是现成的，不用再等一次往返。
  loadCampus(false);
  // 学习通：只问本地状态（不联网、不扫描），让「我的」那一行显示得对。
  // 真正的扫描要 40 秒，必须用户点了才跑。
  cxRefresh(true);
  // 首屏画完之后再补作业和考试（两秒后，别和首屏抢带宽）。
  // 不这么补的话，用户不进「考试」页、不进「学习」页，课表上永远没有刻度和带子。
  setTimeout(schExtrasRefresh, 2000);


  if (DATA && DATA.syncedAt && (Date.now() / 1000 - DATA.syncedAt) > 12 * 3600) {
    try {
      const res = await api('/api/sync', {});
      if (res.ok) applyPayload(res);
    } catch (e) { /* 静默失败 */ }
  }
}


/* ==================================================================
   后台自动检查（0.50.0 v5）
   ==================================================================
   用户 2026-11-09：「让软件能够后台运行，每隔一段时间，比如一个小时或者
   两个小时扫一次学习通」「每天自动做积分任务，这样就不用一直待在这个页面」。

   做法：Android 那边到点起一个**看不见的网页**（`AutoJob`，系统的定时任务），
   它加载的就是这一页，只是带着 `?bg=1` —— 于是下面这段接管，跑完一件事
   就通过 `AndroidBg.done()` 回报，服务随即关掉自己。

   🔴 为什么让后台也走这一整份 app.js，而不是在 native.js 里另写一套：
      查学习通和跑任务里有大量「判据」（哪条算新、还能做几次、连续几次失败
      就停、积分变动怎么说）。抄一遍的后果不是崩，而是**两边结论不一样**，
      而且不报错 —— 这类问题在这个项目里吃过太多次亏了。
      代价只是后台那几分钟多占一份内存，跑完就还回去。

   🔴 后台这条路**什么都不许自己决定**：
      · 开关默认是关的，用户点了才排闹钟；
      · 风险说明没同意过（wtNeedTerms）就一次都不动账号；
      · 页面上正开着这个应用时，后台那一路直接跳过（见 MainActivity.alive）。
   ================================================================== */

const BG_MODE = /(?:^|[?&])bg=1(?:&|$)/.test(String(location.search || ''));

/** 后台这一轮的结果交回给 Android。桥不在（网页版）就当没这回事。 */
function bgReport(o) {
  try {
    if (window.AndroidBg) window.AndroidBg.done(JSON.stringify(o));
  } catch (e) { /* 交不回去也要让页面自己安静下来 */ }
}

/* ---------------------------------------------------------------- 后台的进度
 * 🔴 2026-11-09 重做：后台这一路**不许再靠 setTimeout 等**。
 *
 * 用户报「学习通在后台经常没法成功检查」。原因不是网络，是这个：
 * 后台那个 WebView 不挂在任何窗口上（见 AutoJob），Chromium 把它当
 * 「隐藏页面」，`setTimeout` 会被节流到 1 秒/次、隐藏久了变 1 分钟/次。
 * 原来 `bgCx` 是「睡 1.5 秒 → 查一次 → 再睡」，140 秒的窗口里只来得及
 * 查几次，扫描还没完就被判超时 —— 而界面上什么错都没有。
 *
 * 现在拆成「一步一个函数」：`bgStep()` 只做当前这一小步（发请求、看一眼），
 * 由 **Java 那边每 1.2 秒推一步**（Handler 的定时器不受网页节流影响），
 * JS 里一个 sleep 都没有。网页版/老 APK 没人来调，下面那个 setInterval
 * 兜着 —— 能跑就跑，跑不动也有 Java 那条路。
 🔴 2026-11-11：Java 那边原来只调 `bgState()`（纯查询），推进其实全靠
    下面这个 `setInterval` —— 而它正是被节流到 1 分钟一次的那个。
    一轮扫描几十步就是几十分钟，必然撞 5 分钟上限。现在 Java 会调
    `bgStep()` 了，这条路才真的成立。
 * ------------------------------------------------------------------ */
let BG_JOB = null;

/** 后台当前这一小步的结果。`ok === null` 表示还在跑，Java 那边继续等。 */
function bgState() {
  if (!BG_JOB) return '';
  if (BG_JOB.out) return JSON.stringify(BG_JOB.out);
  const s = { ok: null, job: BG_JOB.job, phase: BG_JOB.phase };
  // 扫到第几门也交回去（2026-11-16）：超时那条记录原来只有一句「没查完（等太久）」，
  // 谁都不知道是卡在第 3 门还是第 30 门 —— 用户报了十几遍，我们每次都只能猜。
  // 有了 i/n，超时就能写「没查完 12/37」，一眼看出是「压根没动」还是「差一点」。
  if (BG_JOB.prog) {
    s.i = BG_JOB.prog.i;
    s.n = BG_JOB.prog.n;
  }
  return JSON.stringify(s);
}

/** 推进一小步。**不循环、不 sleep**，做完一步就返回。 */
async function bgStep() {
  const J = BG_JOB;
  if (!J || J.out || J.busy) return;
  J.busy = true;
  try {
    if (J.job === 'wt') {
      // 一步只交一次：先排队，之后每推一步交一下（30 秒节奏在 JS 外面耗）。
      const r = BG_WT ? await bgWtNext() : await bgWtInit();
      if (r) J.out = r;
    } else if (J.phase === 'start') {
      let active = null, sem = '';
      try { active = cxActiveNames(); } catch (e) { active = null; }
      try { sem = (DATA && DATA.semester) || ''; } catch (e) { sem = ''; }
      const r0 = await api('/api/cx/scan', { force: false, activeNames: active, semester: sem,
                                             skip: cxSkipKeys(), allowOld: cxAllowOldKeys() });
      if (!r0 || !r0.ok) {
        J.out = { ok: false, job: 'cx',
                  error: String((r0 && r0.error) || '没连上'),
                  kind: String((r0 && r0.kind) || ''),
                  needLogin: !!(r0 && r0.needLogin) };
      } else {
        // started=false 不一定是错：上一次还在扫的时候也是 false（风控怕并发，
        // 不排队）。所以先记下「这一发到底启没启动」，下一步看状态再定性。
        J.started = !!r0.started;
        J.phase = 'poll';
      }
    } else {
      // 🔴 轮询阶段自己限速：原生现在每 1.2 秒就推一步（见 AutoJob.poll），
      //    但真正问服务端状态别超过两秒一次 —— 扫描本身要几分钟，
      //    问得再密也只是白打请求。跳过的这一步不算「在跑」，直接返回。
      if (J.lastAsk && Date.now() - J.lastAsk < 1800) { J.busy = false; return; }
      J.lastAsk = Date.now();
      const t = await api('/api/cx/todo', {});
      const st = (t && t.scan) || {};
      const state = String(st.state || '');
      // 进度也记一份（见 bgState 的说明）：超时那一刻要能说出「扫到第几门」。
      J.prog = { i: Number(st.i) || 0, n: Number(st.n) || 0 };
      if (state === 'done') {
        // 🔴 后台扫完也要落一份截止缓存（2026-11-14 用户报「新增的作业
        //    不会自动进课表」）。原来只有前台「学习」页那条路存，
        //    后台扫到的几十条新作业停在服务端，课表上一颗刻度都没有 ——
        //    用户看不出「扫到了」和「没扫到」的区别。
        //    存在同一个 localStorage 上，前台下次开机读到就是新的。
        try { if (t && t.data && t.data.items) dueCacheSave(t.data.items, 'cx'); } catch (e) {}
        J.out = bgCxSum((t && t.data) || {});
      }
      else if (state === 'error') {
        J.out = { ok: false, job: 'cx', error: String(st.err || '没查成'),
                  kind: String(st.kind || '') };
      } else if (state !== 'scanning') {
        // 状态既不是「扫着」也不是「完事」⇒ 这一发扫描根本没起来
        // （接口没接住 / 上一次刚结束还没写状态）。只有**这一次没启动**才算失败；
        // 「上一次还在扫」那种由上面的 scanning 分支继续等。
        if (!J.started) J.out = { ok: false, job: 'cx', error: '没能开始检查' };
      }
    }
  } catch (e) {
    J.out = { ok: false, job: J.job, error: String((e && e.message) || e) };
  }
  J.busy = false;
  if (J.out) bgReport(J.out);
}

/** 后台这一轮里有没有「正在签」的那一场。
 *  🔴 2026-12-01 用户：「通知和后台提醒功能也要做一下」。
 *     签到窗口通常只有十几分钟，作业那种「提前一天」的通知盖不住它 ——
 *     后台每轮（20 分钟）顺手看一眼，有新的正在签就单独弹一条。
 *  同一场只提醒一次（key 记在 localStorage），否则每 20 分钟响一次，
 *  用户第一件事就是把通知关掉。 */
function bgSignLive(d) {
  const arr = (d && Array.isArray(d.signs)) ? d.signs : [];
  const live = arr.filter(cxSignOpen);
  if (!live.length) return { sign: 0 };
  const one = live[0];
  const k = cxSignKey(one);
  let last = '';
  try { last = localStorage.getItem('hyt_auto_sign') || ''; } catch (e) { last = ''; }
  const signNew = (last !== k) ? 1 : 0;
  if (signNew) { try { localStorage.setItem('hyt_auto_sign', k); } catch (e) {} }
  const min = cxMinLeft(one);
  return {
    sign: live.length,
    signNew: signNew,
    signCourse: String(one.course || one.title || ''),
    signLeft: (min != null && min >= 0) ? ('还剩 ' + cxLeft(min)) : ''
  };
}

/** 把这一轮的结果压成一句话要用的几个数。
 *  「新」= 这一轮还在待办里、而**上一次没记过**的那几条。
 *  🔴 第一次跑（本机还没有记录）不算「新」：那会儿要是一口气报二十条，
 *     用户收到的是一条「有 20 项新的」，而他其实早就知道。 */
function bgCxSum(d) {
  const items = (Array.isArray(d.items) ? d.items : [])
    .filter((it) => it && it.state !== 'done');
  const keys = items.map((it) => [
    it.course || it.courseName || '', it.kind || '',
    it.title || '', it.left || '',
  ].join('|'));
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem('hyt_auto_cx') || '[]'); } catch (e) { seen = []; }
  const old = new Set(Array.isArray(seen) ? seen : []);
  const sg = bgSignLive(d);
  if (!old.size) {
    // 第一次：只记下来，不报新的
    // 🔴 但**签到不算「新的」**：它只有十几分钟窗口，第一次跑就更得报
    //    （2026-12-01 修：以前这一支只回 sign，signNew 丢了，首次永远不弹）。
    try { localStorage.setItem('hyt_auto_cx', JSON.stringify(keys.slice(0, 400))); } catch (e) {}
    return { ok: true, job: 'cx', total: items.length, fresh: 0, seeded: items.length,
             missed: Array.isArray(d.failed) ? d.failed.length : 0, sign: sg.sign,
             signNew: sg.signNew || 0, signCourse: sg.signCourse || '',
             signLeft: sg.signLeft || '' };
  }
  const fresh = items.filter((it, i) => !old.has(keys[i]));
  try { localStorage.setItem('hyt_auto_cx', JSON.stringify(keys.slice(0, 400))); } catch (e) {}
  const one = fresh[0] || null;
  return { ok: true, job: 'cx', total: items.length, fresh: fresh.length,
           first: one ? String(one.title || '') : '',
           course: one ? String(one.course || one.courseName || '') : '',
           missed: Array.isArray(d.failed) ? d.failed.length : 0,
           sign: sg.sign, signNew: sg.signNew || 0,
           signCourse: sg.signCourse || '', signLeft: sg.signLeft || '' };
}

/* ---------------- 后台跑积分任务：一步只交一次 ----------------
 *
 * 🔴 2026-11-12 重做。原来这一路是 `await wtRunAll()` 一口气跑完：
 *    里面每次提交之间要 sleep(30 秒)，而 WebView 不挂在窗口上时 Chromium
 *    会节流定时器（1 秒的拉到 1 分钟）—— 五下就是五倍时间，必然撞上系统给
 *    单个后台任务的 9 分钟上限。超时被记成失败，一天三次之后当天彻底不动。
 *    用户看到的就是「自动积分任务形同虚设，完全不会自动完成」。
 *
 * 现在后台这条路**一个定时器都不用**：每被推一步只交一次，两次之间那 30 秒
 * 由 native 的轮询在 JS 外面耗掉（AutoJob.poll，1.2 秒一次，不受页面节流影响）。
 * 五下 2 分半、八下 4 分钟，稳稳在时限里。
 */
const BG_WT_CAP = 8;          // 一轮最多交 8 下（30 秒一次 ≈ 4 分钟）
let BG_WT = null;

/** 第一小步：读状态、读任务、排这一轮的队。返回 null = 还在跑。 */
async function bgWtInit() {
  // 风险说明没同意过：一次都不许动账号，安安静静跳过。
  if (!store.get(WT_TERMS_KEY, false)) return { ok: false, job: 'wt', skip: 'terms' };

  const st = await api('/api/water/state', {});
  if (!st || !st.accounts || !st.accounts.score) {
    return { ok: false, job: 'wt', error: '还没连积分账号' };
  }
  await wtLoadMissions(false);
  // 🔴 列表读失败**不许**当成「今天没有要做的」（2026-11-12）：
  //    那样会落一个「今天做完了」的标记，当天再也不跑 ——
  //    而用户什么都没做错，只是一次请求没成。
  if (WT.missionErr) {
    return { ok: false, job: 'wt', error: '任务列表没读到：' + WT.missionErr };
  }
  const items = wtRunnableRows();
  if (!items.length) return { ok: true, job: 'wt', none: true, done: 0 };

  // 先读一次积分：跑完要拿「跑之前 / 跑之后」两个数说话（用户最关心的就是
  // 到底涨没涨）。读不到也不影响跑，只是那句话里少一段。
  if (!WT.score) { try { await wtLoadScore(); } catch (e) {} }

  const plan = [];
  let cap = BG_WT_CAP;
  for (let i = 0; i < items.length && cap > 0; i += 1) {
    const n = Math.min(wtTimesOf(items[i]), cap);
    for (let k = 0; k < n; k += 1) plan.push(items[i]);
    cap -= n;
  }
  // 「今天还能拿多少分」——所有待做任务「剩余次数 × 单次分值」之和。
  // 🔴 平台**没有**「当日可获积分上限」这个字段（water.py 里 daily 只有签到、
  //    missions 只有单任务 limit/score）。这是唯一有数据支撑的分母：
  //    开跑那一刻还没做的分。用户要的「占上限的百分比」就是拿它当分母，
  //    所以界面上要写清是「今日剩余」，不能写成平台给的「上限」。
  const capScore = items.reduce(
    (a, x) => a + wtTimesOf(x) * (Number(x.score) || 0), 0);
  BG_WT = {
    plan: plan, i: 0, done: 0, fails: 0, firstErr: '', kind: '',
    before: (WT.score && typeof WT.score.valid === 'number') ? WT.score.valid : -1,
    cap: capScore,
    lastAt: 0,
  };
  return null;
}

/** 下一小步：到点了就交一次；没到点、或者还在等平台那 30 秒，直接返回 null。 */
async function bgWtNext() {
  const S = BG_WT;
  const gap = Math.max(0, Number(WT.runGap) || 30000);
  const now = Date.now();
  if (S.lastAt && now - S.lastAt < gap) return null;
  if (S.i >= S.plan.length) return await bgWtDone();

  const it = S.plan[S.i];
  S.i += 1;
  S.lastAt = now;
  const r = await wtSubmitOne(it);
  if (r.ok) {
    S.done += 1;
    S.fails = 0;
    wtDoneMark(it.refId);
  } else {
    S.fails += 1;
    if (!S.firstErr) { S.firstErr = r.error; S.kind = r.kind; }
    // 🔴 和前台同一套：登录过期立刻停；连着两次失败也停 ——
    //    原项目 README 自己写着「出现异常时请停止任务，勿反复运行期待自动恢复」。
    if (r.kind === 'auth' || S.fails >= 2) S.i = S.plan.length;
  }
  return null;
}

/** 收尾：重读任务和积分，把结论交回原生。 */
async function bgWtDone() {
  const S = BG_WT || { done: 0, before: -1, firstErr: '', kind: '', cap: 0 };
  BG_WT = null;
  // 重读一遍：剩余次数和积分都要拿服务端那个真数说话（和前台一致）。
  await wtLoadMissions(true);
  await wtLoadScore();
  const after = (WT.score && typeof WT.score.valid === 'number') ? WT.score.valid : -1;
  let rest = 0, leftTotal = 0;
  try {
    const rows = wtRunnableRows();
    rest = rows.length;
    leftTotal = rows.reduce((a, x) => a + wtTimesOf(x), 0);
  } catch (e) { rest = 0; leftTotal = 0; }
  // 一次都没交上：这不是「做完了」，是失败。原生按 ok=false 记一次失败。
  if (S.done === 0) {
    return { ok: false, job: 'wt', error: S.firstErr || '这次一个都没提交上',
             kind: S.kind || '', before: S.before, after: after,
             rest: rest, left: leftTotal, cap: S.cap || 0 };
  }
  const out = { ok: true, job: 'wt', done: S.done, before: S.before, after: after,
                rest: rest, left: leftTotal, cap: S.cap || 0 };
  if (S.firstErr) out.error = S.firstErr;
  return out;
}

/** 后台这一轮的入口。**只点火，不等** —— 等的是 Java 那边的轮询。 */
function bgStart() {
  const m = String(location.search || '').match(/[?&]job=([a-z]+)/);
  const job = m ? m[1] : 'cx';
  BG_JOB = { job: job, phase: 'start', busy: false, out: null, t0: Date.now() };
  BG_WT = null;                  // 每一轮从空队列开始（别接上一轮剩下的）

  // 先把方法挂到 window 上：Java 那边 evaluateJavascript 调的就是这个名字。
  window.bgState = bgState;
  window.bgStep = bgStep;

  bgStep();                      // 立刻走第一步，别等第一次轮询

  // 兜底：老 APK 不轮询、或者网页版直接打开这个地址时，自己每 2.5 秒推一步。
  // （新 APK 里这条基本是空转 —— 有 Java 那条路，节流也轮不到它。）
  const keep = setInterval(() => {
    if (BG_JOB && BG_JOB.out) { clearInterval(keep); return; }
    bgStep();
  }, 2500);
}

/* ============ U95⑦ / U105 AI 助手：注册工具实现（2026-11-28）============
 * 只在这里把「模型要调的工具」接到已有数据链。ai.js 负责对话和白名单，
 * 这里负责真查、真改课表，两边不互相依赖。
 * 🔴 隐私：工具返回给模型的文本里**只有它要的最小字段** —— 课表只发课程名、
 *    节次、教室；电费只发金额数字。账号、一卡通号、登录凭据一律不发。
 * 🔴 U105：加课 / 改课 / 删课只写本机「自己加的课」（CFG.myCourses），
 *    跟手动那张表单走同一个 saveMyCourses，教务系统里的数据一律不动。
 */
if (window.AI && typeof AI.registerTools === 'function') {
  // 模型给的是中文口语，这里统一翻成课表用的 0 基数据。
  const aiDay = (s) => {
    const t = String(s || '').trim();
    const i = ['一', '二', '三', '四', '五', '六', '日', '天'].findIndex((x) => t.indexOf(x) >= 0);
    if (i >= 0) return i >= 7 ? 6 : i;            // 「周天」算周日
    const n = Number(t);
    return (n >= 1 && n <= 7) ? (n - 1) : -1;     // 也认「3」= 周三
  };
  const aiWeeks = (s) => {
    const all = allWeeks();
    const t = String(s || '').trim();
    // U106：用户说「只要今天这一周」时，模型不知道第几周，会反问。
    //      现在上下文里已经给了当前周，「这周 / 本周 / 今天」直接落到那一周。
    if (/这周|本周|当周|这一周|这星期|本星期|今天|今日/.test(t)) return [currentWeek()];
    if (!t || t.indexOf('全') >= 0 || t.indexOf('整') >= 0) return all.slice();
    if (t.indexOf('单') >= 0) return all.filter((w) => w % 2 === 1);
    if (t.indexOf('双') >= 0) return all.filter((w) => w % 2 === 0);
    const out = new Set();
    String(t).replace(/(\d+)\s*[-~到至]\s*(\d+)/g, (_, a, b) => {
      for (let w = Number(a); w <= Number(b); w++) out.add(w); return '';
    }).replace(/\d+/g, (d) => { out.add(Number(d)); return ''; });
    const arr = Array.from(out).filter((w) => w >= 1 && w <= all.length).sort((a, b) => a - b);
    return arr.length ? arr : all.slice();
  };
  const aiSlots = (day, p0, p1) => {
    const units = Math.max(2, (curTT().unitCount) || 10);
    const a = Math.max(1, Math.round(Number(p0) || 1));
    const b = Math.max(a, Math.round(Number(p1) || a));
    const out = [];
    for (let p = a - 1; p <= b - 1 && p < units; p++) out.push({ day: day, period: p });
    return out;
  };
  const aiFind = (name) => {
    const t = String(name || '').trim();
    if (!t) return null;
    const list = myCourses();
    return list.find((c) => c.name === t)
      || list.find((c) => c.name.indexOf(t) >= 0 || t.indexOf(c.name) >= 0) || null;
  };
  /** 课表里出现过的所有课程名（教务的 + 自己加的），去重、保持原顺序。
   *  U106：模型靠这份清单把「数学课」认成「线性代数(工)」。 */
  const aiCourseNames = () => {
    const seen = new Set(), out = [];
    allCourses().forEach((c) => {
      const n = String((c && c.name) || '').trim();
      if (n && !seen.has(n)) { seen.add(n); out.push(n); }
    });
    return out;
  };
  /** 把用户说的名字对到课表里已有的全名上；对不上就原样用。
   *  只处理「去掉括号 / 末尾的『课』后能对上」这种硬关系 —— 语义上的泛称
   *  （「数学课」→「线性代数」）交给模型判断，代码不猜。 */
  const aiCanon = (name) => {
    const t = String(name || '').trim();
    if (!t) return t;
    const names = aiCourseNames();
    if (names.indexOf(t) >= 0) return t;
    const bare = (s) => String(s || '').replace(/[（(][^)）]*[)）]/g, '').replace(/课$/, '').trim();
    const bt = bare(t);
    if (bt.length < 2) return t;
    const hit = names.find((n) => bare(n) === bt)
      || names.find((n) => bare(n).indexOf(bt) >= 0)
      || names.find((n) => bt.indexOf(bare(n)) >= 0 && bare(n).length >= 2);
    return hit || t;
  };
  /** 在学校给的课里找一门（不含自己加的）。 */
  const aiFindSchool = (name) => {
    const t = String(name || '').trim();
    if (!t) return null;
    const cn = aiCanon(t);
    const list = allCourses().filter((c) => c && c.name && !isMyCourse(c));
    return list.find((c) => c.name === cn)
      || list.find((c) => c.name.indexOf(cn) >= 0 || cn.indexOf(c.name) >= 0) || null;
  };
  const aiWeeksText = (arr) => {
    const a = (arr || []).slice().sort((x, y) => x - y);
    if (!a.length) return '这学期都不上';
    if (a.length === 1) return '第 ' + a[0] + ' 周';
    return (typeof compactWeeks === 'function' ? compactWeeks(a) : (a[0] + '–' + a[a.length - 1])) + ' 周';
  };
  /** 用户这句话里说的「原来那一周 / 原来那一天」。认不出返回 0 / -1。
   *
   *  🔴 U115：模型经常不填 from_week，而「界面停在第几周」也不等于「他说的是哪一周」——
   *     他可能已经翻到第 13 周，嘴里在说「12 周周五的改到 13 周周六」。上一版直接拿
   *     目标周当源周去跳过，结果动的是 13 周周五那节课（用户：「你改的是 13 周周五的呀」）。
   *     现在只认他自己那句话：改动词**前面**那半句里的「12 周」「明天」「这个星期」。 */
  const aiSaidHead = (said) => {
    const s = String(said || '');
    if (!s) return '';
    const cut = s.search(/改到|挪到|调到|放到|移到|换到|转到|调整到|改去|挪去/);
    return cut > 0 ? s.slice(0, cut) : s;
  };
  const aiSrcWeek = (said) => {
    const head = aiSaidHead(said);
    if (!head) return 0;
    const n0 = allWeeks().length;
    const m = /第?\s*(\d{1,2})\s*周/.exec(head);
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= n0) return n;
    }
    // 「明天 / 昨天 / 后天」：转发的通知里常这么写；按日期算比按界面周次准。
    const rel = /大后天/.test(head) ? 3 : /后天/.test(head) ? 2
      : /明天|明日/.test(head) ? 1 : /昨天|昨日/.test(head) ? -1 : /前天/.test(head) ? -2 : 0;
    if (rel) {
      try {
        const w = weekOf(addDays(new Date(), rel));
        if (w >= 1 && w <= n0) return w;
      } catch (e) {}
    }
    if (/这(个)?(星期|周)|本(星期|周)|当(个)?(星期|周)/.test(head)) return currentWeek();
    return 0;
  };
  const aiSrcDay = (said) => {
    const head = aiSaidHead(said);
    if (!head) return -1;
    const m = /(?:星期|周|礼拜)([一二三四五六日天])/.exec(head);
    if (!m) return -1;
    const c = m[1] === '天' ? '日' : m[1];
    return '一二三四五六日'.indexOf(c);
  };
  /** 用户这句话里「要改到哪一天」。认不出返回 -1。
   *
   *  🔴 U116：「13 周周六上午的 Linux 改回周五」——模型经常只传个课程名，
   *     星期不传。以前代码只能拿这门课原来的位置，于是「改回周五」跟「什么
   *     都不改」算出来一模一样，回一句「改好了」课表却没动。
   *     这里只看**改动词之后**那半句（「改回周五」），不会把前半句的「周六」当目标。 */
  const aiDstDay = (said) => {
    const s = String(said || '');
    if (!s) return -1;
    const cut = s.search(/改回|改到|改去|挪回|挪到|挪去|调回|调到|放到|移到|移到|换到|换回|转回|转到|调整到/);
    const tail = cut >= 0 ? s.slice(cut) : s;
    const ms = tail.match(/(?:星期|周|礼拜)[一二三四五六日天]/g) || [];
    if (!ms.length) return -1;
    const c = ms[ms.length - 1].slice(-1);
    return c === '天' ? 6 : '一二三四五六日'.indexOf(c);
  };
  /** 能直接打开的页面。长的放前面 —— 「校园服务」不能被「服务」抢走。 */
  const AI_PAGES = [
    { k: ['校园服务'], tab: 'services', name: '校园服务' },
    { k: ['账号管理', '账号', '绑定'], tab: 'accounts', name: '账号管理' },
    { k: ['空教室', '教室'], tab: 'rooms', name: '空教室' },
    { k: ['校历', '日历'], tab: 'calendar', name: '校历' },
    { k: ['考试', '作业', '学习通', '学习', '成绩'], tab: 'exams', name: '学习' },
    { k: ['课表', '课程'], tab: 'schedule', name: '课表' },
    { k: ['生活', '功能'], tab: 'campus', name: '生活' },
    { k: ['我的', '设置', '关于'], tab: 'me', name: '我的' }
  ];
  /** 用户点名的快递 App → 直接对应那条入口（U114）。
   *  「跳到淘宝身份码」是要**一步跳过去**，不是先弹个层再让他自己点一次。
   *  只认他明确说的 App；说不出哪个 App 返回 null，由调用方弹层让他选。 */
  const aiJumpApp = (s) => {
    const t = String(s || '');
    const got = (k) => JUMP_ENTRIES.find((e) => e.key === k) || null;
    const pendingList = /待取|快递列表|取件列表|我的快递/.test(t);
    if (/菜鸟|裹裹/.test(t)) return got('cainiao');
    if (/淘宝|天猫/.test(t)) return got(pendingList ? 'express' : 'taobao');
    if (/拼多多/.test(t)) return got(pendingList ? 'pdd_pending' : 'pdd');
    if (/抖音/.test(t)) return got('douyin');
    if (/京东/.test(t)) return got('jd');
    if (/身份码/.test(t)) return got('taobao');   // 没点名哪个 App，默认淘宝（用户最常用）
    return null;
  };
  const aiCourseText = (c) => {
    const where = slotsToRows(c.slots || []).map((r) =>
      '周' + DAY_CN[r.day] + '第' + (r.p0 + 1) + (r.p1 > r.p0 ? '-' + (r.p1 + 1) : '') + '节').join('、');
    return c.name + '（' + where + (c.room ? ' · ' + c.room : '') + '）';
  };

  /* ---------------- U116：撤销 ----------------
   * 用户「把你做的所有操作都撤销」—— 以前根本没有这一步。模型只能再去调一次
   * update_course，参数跟上一句一模一样，于是它回「改好了：Linux操作系统
   * （周六第1-2节）」，课表一个字没动，用户看到的就是「改不了」。
   * 撤销必须是真的退回去：每次改课表前，先把「本机调整 / 自己加的课 / 隐藏」
   * 三样东西整份存一份快照，撤销就是把快照放回去。
   * 🔴 只存本机这三样，教务数据一个字都不在里头，撤销不会碰到学校那边的课。 */
  /* 2026-11-29：快照栈**落盘**（`zt.aihist`）。以前是纯内存数组，后台 WebView
   * 被回收或 App 重启就整栈清空，用户说「撤销上一步」只得到一句「这次打开后
   * 我还没改过课表」—— 明明刚把三门课挪走。用户看到的就是「这个不能撤销」。
   * 现在最多留 12 份，跟设置一样活过重启。 */
  const AI_HIST_KEY = 'zt.aihist';
  const AI_HIST = (function () {
    try {
      const a = store.get(AI_HIST_KEY, []);
      return Array.isArray(a) ? a.slice(-12) : [];
    } catch (e) { return []; }
  })();
  function aiHistSave() {
    try { store.set(AI_HIST_KEY, AI_HIST); } catch (e) { /* 存不下就只活这一次 */ }
  }
  const aiClone = (v) => {
    try { return v == null ? v : JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  };
  function aiSnapPush(s, what) {
    if (!s) return;
    AI_HIST.push({ what: what || '改了课表',
      edits: s.edits || {}, my: s.my || [], hidden: s.hidden || [] });
    if (AI_HIST.length > 12) AI_HIST.shift();
    aiHistSave();
  }
  function aiSnapRestore(s) {
    CFG.courseEdits = aiClone(s.edits || {});
    CFG.myCourses = aiClone(s.my || []);
    CFG.hidden = aiClone(s.hidden || []);
    store.set(KEY.settings, CFG);
    try { renderSchedule(); renderMe(); } catch (e) {}
  }
  /** 这一周这一节上现在是不是这门课（撤销后复核用，别嘴上说退了）。 */
  const aiHasCell = (wk, day, p, key) =>
    !!((occupancy(wk)[day + ':' + p] || []).some((c) => courseKey(c) === key));

  /** 真撤销（U116 起）：退一步或全退，返回 `{ ok, text }`。
   *  2026-11-29：从 undo 工具里抽出来，对话页右上角那颗「撤销」按钮共用同一份，
   *  不用再靠用户打一句「撤销上一步」。 */
  function aiUndo(all) {
    if (!AI_HIST.length) {
      return { ok: false, text: '这台手机上还没有可撤的改动。' +
        '我改过课表之后，右上角「撤销」就能退回上一步；' +
        '要是你自己手动改乱了，直接说「把某门课改回周几」，我按那句改。' };
    }
    const n = all ? AI_HIST.length : 1;
    const snap = AI_HIST[AI_HIST.length - n];
    aiSnapRestore(snap);
    AI_HIST.length = AI_HIST.length - n;
    aiHistSave();
    // 退回去了得让他看见：跳到这一轮动过的那一周。
    try {
      const es = snap.edits || {};
      let wk = 0;
      Object.keys(es).forEach((k) => {
        const e = es[k] || {};
        [].concat(e.weeks || []).concat(e.skipWeeks || []).forEach((w) => {
          if (Number(w) > 0 && (!wk || Number(w) < wk)) wk = Number(w);
        });
        (e.skipCells || []).forEach((x) => {
          if (x && Number(x.w) > 0 && (!wk || Number(x.w) < wk)) wk = Number(x.w);
        });
      });
      if (wk) gotoWeek(wk);
    } catch (e1) {}
    return { ok: true, text: all ? '都撤了，课表回到我做这些之前的样子。'
      : '撤回一步，课表回到刚才没改之前的样子。' };
  }

  const AI_TOOLS = {
    get_schedule: (args) => {
      try {
        const week = currentWeek();
        const occ = occupancy(week);
        // 用户说「周三」就查周三，没说查今天；只按星期几，不按日期。
        const want = String((args && args.day) || '').trim();
        let di = (new Date().getDay() + 6) % 7;   // 今天，0=周一
        const mm = /^周([一二三四五六日天])/.exec(want);
        if (mm) di = '一二三四五六日'.indexOf(mm[1] === '天' ? '日' : mm[1]);
        if (di < 0 || di > 6) return { text: '星期没认出来，请说「周三」这样。' };
        // 节次 → 具体钟点（2026-11-30 用户要求：说课就要带上时间）。
        //    作息表本来就在本机（「我的 → 上课时间」，见 DEFAULT_TIMES），
        //    以前这里只回「第 N 节」，模型就只能答「课表里只有节次、查不到钟点」——
        //    明明查得到，等于把自家的数据说成没有。
        const tt = times();
        const spanOf = (p) => {
          const t = tt[p] || [];
          return (t[0] && t[1]) ? (t[0] + '-' + t[1]) : '';
        };
        const rows = [];
        // 连着几节同一门课并成一行：第 6-7 节 14:00-15:35 线性代数(工)（教室）。
        let run = null;
        const flush = () => {
          if (!run) return;
          const a = run.from, b = run.to;
          const t0 = spanOf(a), t1 = spanOf(b);
          const tm = (t0 && t1) ? (' ' + t0.split('-')[0] + '-' + t1.split('-')[1]) : '';
          rows.push('第' + (a + 1) + (b > a ? '-' + (b + 1) : '') + ' 节' + tm + ' ' + run.text);
          run = null;
        };
        for (let p = 0; p < (curTT().unitCount || 10); p++) {
          const here = occ[di + ':' + p];
          if (!here || !here.length) { flush(); continue; }
          const parts = here.map((c) => {
            const room = String(c.room || '').trim();
            return (c.name || '') + (room ? '（' + room + '）' : '');
          });
          const text = parts.join('、');
          if (run && run.text === text && run.to === p - 1) run.to = p;
          else { flush(); run = { from: p, to: p, text: text }; }
        }
        flush();
        const head = '第 ' + week + ' 周周' + DAY_CN[di] + '：';
        return { text: head + (rows.length ? rows.join('；') : '没有课。') };
      } catch (e) { return { text: '课表还没同步，先去同步教务处数据。' }; }
    },

    get_electricity: async () => {
      try {
        // 🔴 U106：先分清到底缺哪一样 —— 一卡通号、还是「选宿舍」。
        //    原来一律写成「还没填一卡通号」，用户明明填过号（只是没选宿舍），
        //    看到这句只会更糊涂，还以为软件把他填的东西弄丢了。
        const acc = jfAcc();
        const room = jfRoom();
        const cached = jfData() || {};
        const last = (cached.elec && cached.elec.bal != null) ? cached.elec : null;
        const lastTxt = last
          ? ('上次查到宿舍还剩 ' + last.bal + (last.unit ? ' ' + last.unit : '') + '。')
          : '';
        if (!acc) {
          return { text: lastTxt
            ? ('这个 App 里还没填一卡通号，刷不了最新余额。' + lastTxt)
            : '还没填一卡通号，去「生活 → 智慧江财」填一下，我就能查电费。' };
        }
        if (!room || !room.id) {
          return { text: lastTxt
            ? ('还没选宿舍，只能看上次的读数。' + lastTxt +
               '去「生活 → 智慧江财」点「选宿舍」选一次，就能查最新的。')
            : '还没选宿舍。去「生活 → 智慧江财」点「选宿舍」选一次你住的房间，我才能查到电费。' };
        }
        const r = await api('/api/jf/query', { acc: acc, roomId: room.id });
        if (!r) return { text: lastTxt || '电费暂时查不到，稍后再试。' };
        if (r.ok === false) return { text: r.error || '电费暂时查不到，稍后再试。' };
        // 🔴 U105：实际返回是 { ok, elec:{bal,unit}, errs:[] }，**没有 data 这层**。
        // 只发金额数字，不发账号 / 房间号。
        const elec = r.elec || null;
        const errs = (Array.isArray(r.errs) ? r.errs : []).filter(Boolean);
        const elecTxt = (elec && elec.bal != null)
          ? ('宿舍还剩 ' + elec.bal + ' ' + (elec.unit || '度') + '电')
          : (errs.length ? ('电费没查到：' + errs.join('；')) : '电费暂时查不到');
        // 🔴 U113：网费学校只给充值记录、没有余额接口，按 12.5 元/月推到期日。
        //    以前这里只查电费，用户一问网费就只能回「查不了」—— 功能本来就有。
        let netTxt = '';
        try {
          const rr = await api('/api/jf/records', { acc: acc, roomId: room.id });
          if (rr && rr.ok) {
            const net = jfNetExpire(rr.rows || []);
            const day = (t) => String(t || '').slice(0, 10);
            if (net && net.expire) {
              netTxt = '网费预计用到 ' + net.expire +
                (net.last ? ('（' + day(net.last.time) + ' 充了 ' + net.last.amount + ' 元）') : '');
            } else if (net && net.last) {
              netTxt = '网费上次是 ' + day(net.last.time) + ' 充了 ' + net.last.amount + ' 元';
            } else {
              netTxt = '网费还没有充值记录，推不出什么时候到期';
            }
          }
        } catch (e2) { /* 记录拉不到不影响电费余额 */ }
        return { text: elecTxt + '；' + (netTxt || '网费暂时查不到') + '。' };
      } catch (e) { return { text: '电费暂时查不到，稍后再试。' }; }
    },

    add_course: (args) => {
      try {
        args = args || {};
        const said = String(args.name || '').trim();
        if (!said) return { text: '课程名没说清楚，请告诉我加什么课。' };
        // U106：模型一般已把「数学课」翻成现有课程的全名；万一它照抄了泛称，
        //       这里再对一次已有课程名，别让课表上多出一门同课的怪名字。
        const name = aiCanon(said);
        const day = aiDay(args.day);
        if (day < 0) return { text: '星期没认出来，请说「周三」这样。' };
        const p0 = Number(args.start_period);
        if (!(p0 >= 1)) return { text: '第几节没说清楚，请说「第 3 节」。' };
        const slots = aiSlots(day, p0, args.end_period || p0);
        if (!slots.length) return { text: '节次超出课表范围了，请换个节次。' };
        const weeks = aiWeeks(args.weeks);
        const item = {
          code: 'my:' + Date.now().toString(36),
          name: name,
          room: String(args.room || '').trim(),
          teacher: String(args.teacher || '').trim(),
          weeks: weeks,
          slots: slots
        };
        const list = myCourses().slice();
        list.push(item);
        saveMyCourses(list);
        try { if (weeks.indexOf(shownWeek()) < 0) gotoWeek(weeks[0]); } catch (e2) {}
        remindPush(true);
        return { text: '已加到课表：' + aiCourseText(item) + '，第 ' + weeks[0] +
          (weeks.length > 1 ? '–' + weeks[weeks.length - 1] : '') + ' 周。' +
          (name !== said ? ('（课表里对应的课是「' + name + '」）') : '') };
      } catch (e) { return { text: '课表没能改，请再说得具体一点。' }; }
    },

    update_course: (args) => {
      try {
        args = args || {};
        const want = String(args.name || '').trim();
        if (!want) return { text: '要改哪门课？' };
        // 🔴 U116：「13 周周六上午的 Linux 改回周五」——模型常常只传课程名，星期不填。
        //    不填时就用他这句话里「改回 / 改到」后面那天，否则算出来的位置跟原来
        //    一模一样，就成了「什么都不改还回一句改好了」。
        if (!args.day && !args.reset) {
          const dd = aiDstDay(args.said);
          if (dd >= 0) args.day = DAY_CN[dd];
        }
        // 🔴 U116：只给了个课程名、什么新位置都没有 —— 改了也是原地写回同一条，
        //    界面却会说「改好了」。这种情况直接问清楚，别假装改过。
        if (!args.day && !args.start_period && !args.end_period && !args.weeks
          && !args.room && !args.teacher && !args.new_name && !args.reset && !args.apply_all) {
          return { text: '没改上：没说改成什么，是改到哪一天第几节，还是改教室？' };
        }
        const mine = aiFind(want) || aiFind(aiCanon(want));
        // 🔴 U116：aiFind 把「单次调课补的那一条」也算成自己加的课（名字一样）。
        //    「把周六那节改回周五」时先撞上那条补课记录，改来改去还是同一天同一节，
        //    界面回「改好了：周六第1-2节」，课表一动不动 —— 用户说的「改不了」。
        //    要挪时间 / 周次就不走这条路，交给下面学校课的「只改这一次」分支。
        const mineIsMv = !!(mine && /^my:mv:/.test(String(mine.code || '')));
        const asksMove = !!(args.day || args.start_period || args.end_period
          || args.weeks || args.from_week || args.apply_all);
        if (mine && !(mineIsMv && asksMove)) {
          const item = {
            code: mine.code, name: mine.name, room: mine.room || '', teacher: mine.teacher || '',
            weeks: (mine.weeks || []).slice(), slots: (mine.slots || []).slice()
          };
          if (args.new_name) item.name = String(args.new_name).trim() || item.name;
          if (args.room != null) item.room = String(args.room).trim();
          if (args.teacher != null) item.teacher = String(args.teacher).trim();
          if (args.weeks) item.weeks = aiWeeks(args.weeks);
          if (args.day || args.start_period || args.end_period) {
            const day = args.day ? aiDay(args.day) : null;
            if (args.day && day < 0) return { text: '星期没认出来，说「周三」这样。' };
            const base = slotsToRows(item.slots)[0] || { day: 0, p0: 0, p1: 0 };
            const d = (day != null && day >= 0) ? day : base.day;
            const a = Number(args.start_period) || (base.p0 + 1);
            const b = Number(args.end_period) || (base.p1 + 1);
            item.slots = aiSlots(d, a, b);
          }
          const list = myCourses().slice();
          const i = list.findIndex((c) => c.code === mine.code);
          if (i < 0) return { text: '没找到这门课。' };
          // 🔴 U116：一个字都没变就别回「改好了」。以前模型只传个课程名，
          //    这里照样写回同一条记录，界面说改好了，课表跟没动一样。
          const sig = (x) => JSON.stringify([x.name, x.room, x.teacher,
            (x.weeks || []).slice().sort((a, b) => a - b), x.slots || []]);
          if (sig(item) === sig(mine)) {
            return { text: '没改上：没听出要改成什么，说的是改到哪一天、第几节，还是改教室？' };
          }
          list[i] = item;
          saveMyCourses(list);
          // 改完直接跳到那一周，让用户一眼看见结果（以前停在原周，容易以为没改）。
          try {
            const w0 = (item.weeks || []).slice().sort((x, y) => x - y)[0];
            if (w0) gotoWeek(w0);
          } catch (e3) {}
          return { text: '改好了：' + aiCourseText(item) + '。' };
        }
        // 🔴 U107：学校给的课也能改 —— 只改这台手机上怎么显示，学校数据一个字不动。
        const sch = aiFindSchool(want);
        if (!sch) return { text: '课表里没有「' + want + '」这门课。' };
        // 🔴 U109：键一律走 courseKey（没有课程号时用「课名+老师」），
        //    否则个别行会写到空键上，静默失败却回「改好了」。
        const key = courseKey(sch);
        if (args.reset) {
          const wrote = saveCourseEdit(key, null);
          // 「撤销」要把单次调课补的那条一起撤掉，否则会留下一条孤儿课。
          const before = myCourses();
          const keep = before.filter((c) => String(c.code || '').indexOf('my:mv:' + key + ':') !== 0);
          if (keep.length !== before.length) saveMyCourses(keep);
          const hid0 = hiddenSet();
          if (hid0.has(key)) {
            hid0.delete(key);
            CFG.hidden = Array.from(hid0);
            store.set(KEY.settings, CFG);
            renderSchedule(); renderMe();
          }
          return { text: wrote ? (sch.name + ' 恢复成学校原本的样子了。')
            : '这门课本来就没在本机改过，现在就是学校的样子。' };
        }
        // 改这门课等于要看见它：以前被藏起来的，顺手放开。
        const hid1 = hiddenSet();
        if (hid1.has(key)) {
          hid1.delete(key);
          CFG.hidden = Array.from(hid1);
          store.set(KEY.settings, CFG);
        }
        const e0 = courseEdit(key) || {};
        const base = {
          slots: (Array.isArray(e0.slots) ? e0.slots : (sch.slots || [])).slice(),
          weeks: (Array.isArray(e0.weeks) ? e0.weeks : (sch.weeks || [])).slice(),
          room: (e0.room != null && e0.room !== '') ? e0.room : (sch.room || '')
        };
        if (args.weeks) base.weeks = aiWeeks(args.weeks);
        if (args.room != null) base.room = String(args.room).trim();
        if (args.day || args.start_period || args.end_period) {
          const day = args.day ? aiDay(args.day) : null;
          if (args.day && day < 0) return { text: '星期没认出来，说「周三」这样。' };
          const row = slotsToRows(base.slots)[0] || { day: 0, p0: 0, p1: 0 };
          const d = (day != null && day >= 0) ? day : row.day;
          const a = Number(args.start_period) || (row.p0 + 1);
          const b = Number(args.end_period) || (row.p1 + 1);
          base.slots = aiSlots(d, a, b);
        }
        // 🔴 U110：「这周五的课挪到周六」= 只调这一次，不是整门课搬家。
        //    以前直接改整门课的周次，结果这门课在别的周凭空消失了。
        //    现在：原课在这一周跳过（skipWeeks），再补一条只上这一周的同名课。
        const slotText = (sl) => slotsToRows(sl).map((r) =>
          '周' + DAY_CN[r.day] + '第' + (r.p0 + 1) + (r.p1 > r.p0 ? '-' + (r.p1 + 1) : '') + '节').join('、');
        // 🔴 U112：默认只调「这一次」。
        //    以前这里要求模型必须传 weeks 才算单次，可老师通知那种话它通常只传
        //    星期和节次、不传周次 —— 于是整门课被搬到新时间，每一周都变了样
        //    （用户：「每次都把每一周的课都删了」）。
        //    现在反过来：只有明确说「以后每周都改」才整门课换，其余一律只改这一周。
        const wantsAll = args.apply_all === true || String(args.apply_all) === 'true';
        const hasPos = !!(args.day || args.start_period || args.end_period);
        const moveWeeks = (args.weeks ? aiWeeks(args.weeks) : [shownWeek()])
          .filter((w) => w > 0 && allWeeks().indexOf(w) >= 0);
        const onlyOnce = hasPos && !wantsAll && moveWeeks.length > 0
          && moveWeeks.length < allWeeks().length;
        if (onlyOnce) {
          const cur = courseEdit(key) || {};
          // 🔴 U113：源周和目标周必须分开算。
          //    用户「把 12 周第 5 节调到 13 周星期六」= 12 周那节不上、13 周补一节。
          //    以前只拿目标周去跳过，结果 12 周那节还留着，倒是把 13 周原本的课
          //    挪到了周六 —— 就是他看到的「把 13 周星期五调到 13 周星期六」。
          // 🔴 U115：from_week 是模型的可选字段，它经常不填。没填时以前退回「目标周」，
          //    于是又变成动目标周那节（用户第二次：「你改的是 13 周周五的呀」）。
          //    现在改成从他的原话里认：认不出才用界面上正在看的这一周。
          const fromWeeks = args.from_week
            ? aiWeeks(String(args.from_week)).filter((w) => w > 0 && allWeeks().indexOf(w) >= 0)
            : [];
          const guessed = fromWeeks.length ? 0 : aiSrcWeek(args.said);
          const srcWeeks = fromWeeks.length ? fromWeeks
            : (guessed > 0 ? [guessed] : [shownWeek()]);
          const dstW0 = moveWeeks[0];
          // 🔴 U116：「13 周周六上午的 Linux 改回周五」—— 目标位置就是学校原本的
          //    那一天那几节，意思是**把这一周的单次调课撤掉**。
          //    以前这种话还会再补一条同名课，而原来那节的 skipCells 还挂着，
          //    结果要么两节叠在一起、要么一节都不显示，用户只能说「改不了」。
          //    这里直接清掉这一周的跳过和补课记录，让它照学校原本的排法出现。
          const rowT0 = slotsToRows(base.slots)[0];
          const homeRows = slotsToRows(sch.slots || []);
          const toHome = !!(rowT0 && args.day && homeRows.some((r) =>
            r.day === rowT0.day && r.p0 === rowT0.p0 && r.p1 === rowT0.p1));
          if (toHome) {
            const wks0 = srcWeeks.concat(moveWeeks).filter((w, i, a) => a.indexOf(w) === i);
            const cur0 = courseEdit(key) || {};
            const cells0 = (Array.isArray(cur0.skipCells) ? cur0.skipCells : [])
              .filter((x) => !(x && wks0.indexOf(x.w) >= 0));
            const skip0 = (Array.isArray(cur0.skipWeeks) ? cur0.skipWeeks : [])
              .filter((w) => wks0.indexOf(w) < 0);
            // 补课条目一起收掉，否则会留下一条停在周六的孤儿课。
            // 🔴 这门课最多只有一条补课（每次调课都会把旧的那条清掉重建），
            //    既然要回到原来的位置，那条就没有存在的意义。
            const before0 = myCourses();
            const keep0 = before0.filter((c) =>
              String(c.code || '').indexOf('my:mv:' + key + ':') !== 0);
            if (keep0.length !== before0.length) saveMyCourses(keep0);
            const rest0 = Object.keys(cur0).filter((k) => k !== 'skipWeeks' && k !== 'skipCells');
            if (!cells0.length && !skip0.length && !rest0.length) {
              saveCourseEdit(key, null);            // 本来就是学校原样，别留个空记录
            } else if (!saveCourseEdit(key, { skipWeeks: skip0, skipCells: cells0 })) {
              return { text: '这次没改上，先去「我的 → 账号」同步一次课表再试。' };
            }
            try { gotoWeek(wks0[0]); } catch (e3) {}
            if (!aiHasCell(wks0[0], rowT0.day, rowT0.p0, key)) {
              return { text: '没改上：课表还是原来的样子，再说一次试试。' };
            }
            return { text: '第 ' + wks0.join('、') + ' 周的' + sch.name + ' 回到' +
              slotText(base.slots) + '了，跟学校原本的一样。' };
          }
          // 目标周必须照常上课：以前误写在它上面的「整周跳过」要摘掉，否则 13 周
          // 周五那节课永远回不来。
          let skip = (Array.isArray(cur.skipWeeks) ? cur.skipWeeks : [])
            .filter((w) => srcWeeks.indexOf(w) < 0 && w !== dstW0);
          // 只跳「源周 + 他说的那一天」那几节（没说是哪一天就跳这门课在源周的所有节）。
          //   用 skipWeeks 会把这门课在源周别的天一起抹掉，所以这里精确到节。
          let srcDay = aiSrcDay(args.said);
          if (srcDay < 0) {
            // 他没说是哪天（「明天的课取消，调整到下周六」）：拿节次去对原课的段 ——
            // 目标 1-2 节，原课周五也是 1-2 节，那被挪的就是周五这段，不是周三那段。
            const rowT = slotsToRows(base.slots)[0];
            if (rowT) {
              const hitRow = slotsToRows(sch.slots || [])
                .find((r) => r.p0 === rowT.p0 && r.p1 === rowT.p1);
              if (hitRow) srcDay = hitRow.day;
            }
          }
          const cells = (Array.isArray(cur.skipCells) ? cur.skipCells : []).slice();
          const skipSlots = (sch.slots || []).filter((s) => srcDay < 0 || s.day === srcDay);
          srcWeeks.forEach((w) => {
            skipSlots.forEach((s) => {
              if (!cells.some((x) => x && x.w === w && x.d === s.day && x.p === s.period)) {
                cells.push({ w: w, d: s.day, p: s.period });
              }
            });
          });
          if (!saveCourseEdit(key, { skipWeeks: skip, skipCells: cells })) {
            return { text: '这次没改上，先去「我的 → 账号」同步一次课表再试。' };
          }
          // 这门课以前留下的补课条目全清掉再重建，免得同一门课在 12、13 周各挂一条。
          const mvCode = 'my:mv:' + key + ':' + moveWeeks.join(',');
          const list = myCourses().filter((c) =>
            String(c.code || '').indexOf('my:mv:' + key + ':') !== 0);
          list.push({
            code: mvCode, name: sch.name, room: base.room, teacher: sch.teacher || '',
            weeks: moveWeeks.slice(), slots: base.slots.slice()
          });
          saveMyCourses(list);
          const wk1 = Math.min.apply(null, moveWeeks);
          try { gotoWeek(wk1); } catch (e3) {}
          const row1 = slotsToRows(base.slots)[0];
          const ok1 = !!(row1 && (occupancy(wk1)[row1.day + ':' + row1.p0] || [])
            .some((c) => c.code === mvCode));
          // 源周那几节真没了，才算这一次真的挪过去了。
          const gone = srcWeeks.every((w) => {
            const occ = occupancy(w);
            return skipSlots.every((s) => !(occ[s.day + ':' + s.period] || [])
              .some((c) => courseKey(c) === key));
          });
          if (!ok1 || !gone) return { text: '没改上：课表还是原来的样子，再说一次试试。' };
          return { text: '第 ' + srcWeeks.join('、') + ' 周' +
            (srcDay >= 0 ? '周' + DAY_CN[srcDay] : '') + '那节不上了，补到第 ' +
            moveWeeks.join('、') + ' 周' + slotText(base.slots) +
            (srcWeeks.indexOf(dstW0) < 0 ? '；第 ' + dstW0 + ' 周原本的课没动' : '') + '。' };
        }
        if (!saveCourseEdit(key, base)) {
          return { text: '这次没改上，先去「我的 → 账号」同步一次课表再试。' };
        }
        // 改完把课表跳到受影响的那一周，并复核一遍 —— 说「改好了」必须有据。
        const wk = (base.weeks && base.weeks.length) ? Math.min.apply(null, base.weeks) : shownWeek();
        try { gotoWeek(wk); } catch (e3) {}
        const row0 = slotsToRows(base.slots)[0];
        const landed = !!(row0 && Array.isArray(base.weeks) && base.weeks.indexOf(wk) >= 0
          && (occupancy(wk)[row0.day + ':' + row0.p0] || []).some((c) => courseKey(c) === key));
        if (row0 && !landed) return { text: '没改上：课表还是原来的样子，再说一次试试。' };
        return { text: '改好了：' + aiCourseText({ name: sch.name, room: base.room, slots: base.slots }) +
          '，' + aiWeeksText(base.weeks) + '。只改了这台手机上的显示。' };
      } catch (e) { return { text: '课表没能改，说具体一点再试。' }; }
    },

    // 🔴 U114：「把这个星期的星期五调到下个星期六」—— 他说的是那一天**所有的课**。
    //    以前只能一门一门改，模型通常只挑一门（Linux 操作系统 1-2 节）挪走，
    //    用户回头看课表，周五另两门还好好在那儿，就觉得「根本没认周」。
    //    现在按天整体挪：源周那天的每门课、每一节，都在源周跳过，
    //    目标周同一节次补一条同名课。只跳那几节（skipCells），
    //    同一门课在这周别的天照样上。
    move_day: (args) => {
      try {
        args = args || {};
        // 看的是以前的学期：这张表是只读的（自己加的课也不在这一页显示），别改。
        if (TT) return { text: '现在看的是以前的学期，先切回本学期再挪课。' };
        const dFrom = aiDay(args.from_day != null && args.from_day !== '' ? args.from_day : args.day);
        if (dFrom < 0) return { text: '原来那天是星期几？说「周五」这样。' };
        const dTo = (args.to_day != null && args.to_day !== '') ? aiDay(args.to_day) : dFrom;
        if (dTo < 0) return { text: '要挪到星期几？说「周六」这样。' };
        const wks = allWeeks();
        const pick = (v, dft) => {
          const a = v ? aiWeeks(String(v)) : [];
          const w = a.length ? a[0] : 0;
          return (w > 0 && wks.indexOf(w) >= 0) ? w : dft;
        };
        /* 🔴 U115：模型经常不填 from_week，而「界面停在哪一周」也不等于他说的
         * 那一周（他翻到 13 周，嘴里说「12 周周五那节挪走」）。update_course
         * 早就改成先认原话了，move_day 漏了这一处 —— 12 周那节没被跳过，
         * 用户看到的就是「说改了其实没动」。 */
        const guessedSrc = String(args.from_week || '').trim() ? 0 : aiSrcWeek(args.said);
        const src = pick(args.from_week, guessedSrc || shownWeek());
        const dst = pick(args.weeks, src);
        if (src === dst && dTo === dFrom) return { text: '还是原来那一天，课表没动。' };
        // 这一周这一天都有哪些课（同一门课占好几节，只算一次）
        const occ = occupancy(src);
        const seen = {};
        const moving = [];
        for (let p = 0; p < (curTT().unitCount || 10); p++) {
          const here = occ[dFrom + ':' + p] || [];
          here.forEach((c) => {
            const k = courseKey(c);
            if (!k || seen[k]) return;
            seen[k] = 1;
            moving.push(c);
          });
        }
        if (!moving.length) {
          return { text: '第 ' + src + ' 周周' + DAY_CN[dFrom] + '本来就没课，不用挪。' };
        }
        // 目标那天本来就排了课：照挪，但要说一句 —— 两边的课会排在同一格里。
        const busyDst = Object.keys(occupancy(dst)).some((k) => k.indexOf(dTo + ':') === 0);
        let list = myCourses().slice();
        const parts = [];
        const made = [];
        moving.forEach((c) => {
          const key = courseKey(c);
          if (!key) return;
          const srcSlots = (c.slots || []).filter((s) => s.day === dFrom);
          if (!srcSlots.length) return;
          const here = srcSlots.map((s) => ({ day: dTo, period: s.period }));
          // ① 源周这几节跳过。用 skipCells 精确到节，同一门课在这周别的天不动。
          const cur = courseEdit(key) || {};
          const cells = (Array.isArray(cur.skipCells) ? cur.skipCells : []).slice();
          srcSlots.forEach((s) => {
            if (!cells.some((x) => x && x.w === src && x.d === s.day && x.p === s.period)) {
              cells.push({ w: src, d: s.day, p: s.period });
            }
          });
          saveCourseEdit(key, { skipCells: cells });
          // ② 目标周补一条同名课。自己加的课本身以 my: 开头，加 m: 前缀免得套娃。
          const mvKey = isMyCourse({ code: key }) ? ('m:' + key) : key;
          const mvCode = 'my:mv:' + mvKey + ':' + dst;
          list = list.filter((x) => x.code !== mvCode);
          list.push({
            code: mvCode, name: c.name, room: c.room || '', teacher: c.teacher || '',
            weeks: [dst], slots: here
          });
          made.push({ code: mvCode, slots: here });
          const row = slotsToRows(here)[0];
          parts.push(c.name + ' ' + (row
            ? ('第' + (row.p0 + 1) + (row.p1 > row.p0 ? '-' + (row.p1 + 1) : '') + ' 节') : ''));
        });
        saveMyCourses(list);
        try { gotoWeek(dst); } catch (e3) {}
        // 复核：目标周那几格上真的有补的这条，别嘴上说挪了。
        const occ2 = occupancy(dst);
        const landed = made.length > 0 && made.every((m) => m.slots.some((s) =>
          (occ2[s.day + ':' + s.period] || []).some((x) => x.code === m.code)));
        if (!landed) return { text: '没挪上：课表还是原来的样子，再说一次试试。' };
        return { text: '第 ' + src + ' 周周' + DAY_CN[dFrom] + '的 ' + moving.length + ' 门课都挪到第 ' +
          dst + ' 周周' + DAY_CN[dTo] + '了：' + parts.join('、') + '。' +
          (src === dst ? '' : ('第 ' + src + ' 周周' + DAY_CN[dFrom] + '就空了。')) +
          (busyDst ? '（那天本来有课，两边的课会排在一块）' : '') };
      } catch (e) { return { text: '课表没能改，说具体一点再试。' }; }
    },

    delete_course: (args) => {
      try {
        const want = String((args && args.name) || '').trim();
        if (!want) return { text: '要删哪门课？' };
        const mine = aiFind(want) || aiFind(aiCanon(want));
        if (mine) {
          saveMyCourses(myCourses().filter((c) => c.code !== mine.code));
          return { text: '从课表删掉了：' + mine.name + '。' };
        }
        const sch = aiFindSchool(want);
        if (!sch) return { text: '课表里没有「' + want + '」这门课。' };
        // 学校的课不能真删（下次同步又回来），只在这台手机上不显示。
        // U109：键走 courseKey，课程号为空的行也能记住。
        const key = courseKey(sch);
        const hid = hiddenSet();
        // 单次调课补的那条也跟着这条学校课走，别留下孤儿。
        const before = myCourses();
        const keep = before.filter((c) => String(c.code || '').indexOf('my:mv:' + key + ':') !== 0);
        if (keep.length !== before.length) saveMyCourses(keep);
        if (!hid.has(key)) {
          hid.add(key);
          CFG.hidden = Array.from(hid);
          store.set(KEY.settings, CFG);
          renderSchedule(); renderMe();
        }
        // 复核：这门课在它自己那一周的那一格是不是真的没了。
        const wk0 = (sch.weeks && sch.weeks.length) ? sch.weeks[0] : shownWeek();
        const row0 = slotsToRows(sch.slots || [])[0];
        const still = !!(row0 && (occupancy(wk0)[row0.day + ':' + row0.p0] || [])
          .some((x) => courseKey(x) === key));
        return { text: still ? '没删掉：课表里还看得见，再说一次试试。'
          : ('这台手机的课表上不再显示 ' + sch.name + '，学校那边还在。') };
      } catch (e) { return { text: '课表没能改，说具体一点再试。' }; }
    },

    // 🔴 U107：开热水 / 开饮水机改成**真的开**。用户 2026-11-28 明确授权：
    //    「给他开热水，还有开饮水机的权限，让他开的时候直接弹出一个是否确认，
    //      点了确认之后马上开」。
    //    安全边界照旧：这两个在白名单里是高危工具，AI 每次都得先弹确认，
    //    确认了才走到这儿；没确认根本不会执行。
    open_water: async () => {
      try {
        const devs = (typeof zlDevs === 'function') ? zlDevs() : [];
        if (!devs.length) {
          return { text: '还没加过热水表：去「生活 → 住理生活」扫一次表上的码，再让我开。' };
        }
        // U109：先在这里把前置条件挡掉，别让 zlWaterStart 顺手弹出登录页 / 面板 ——
        // 用户正在聊天，界面莫名跳走会以为卡了。
        if (typeof zlSess === 'function' && !zlSess()) {
          return { text: '住理还没登录：去「生活 → 住理生活」登一次，再让我开。' };
        }
        if (typeof zlLive === 'function' && zlLive()) {
          return { text: '上一次的热水还没关，先关掉再开。' };
        }
        const r = await zlWaterStart(devs[0]);
        if (r && r.ok) return { text: r.msg || '热水开了，洗完记得关。' };
        return { text: (r && r.msg) || '没开成，去住理生活页看看。' };
      } catch (e) { return { text: '没开成：' + ((e && e.message) || '稍后再试') + '。' }; }
    },
    open_dispenser: async (args) => {
      try {
        const rows = (typeof wtDevRows === 'function') ? wtDevRows() : [];
        if (!rows.length) return { text: '还没添加饮水机，去「生活」页扫一下机器上的码。' };
        const want = String((args && args.which) || '').trim();
        let pick = rows[0];
        if (want) {
          pick = rows.find((x) => x.name && x.name === want)
            || rows.find((x) => x.name && x.name.indexOf(want) >= 0)
            || rows[0];
        }
        const ok = await wtStart(pick.id, pick.name);
        if (ok) return { text: '开了' + (pick.name ? '（' + pick.name + '）' : '') + '，接完点停止。' };
        return { text: WT.lastErr || '没开成，去生活页看看。' };
      } catch (e) { return { text: '没开成：' + ((e && e.message) || '稍后再试') + '。' }; }
    },
    // ---- U108：能操控软件本身（用户 2026-11-28：「要让这个 ai 可以操控软件的一切」）
    open_page: (args) => {
      try {
        const want = String((args && args.name) || '').trim();
        if (!want) return { text: '要打开哪一页？' };
        // 🔴 U113：快递不是独立页面，是生活页里的「快递取件」弹层
        //    （菜鸟、淘宝、拼多多、抖音、京东，点了直接跳到对应 App）。
        //    以前 open_page 里没它，用户说「帮我跳淘宝身份码」只能回「跳不了」。
        // 🔴 U114：说了哪个 App 就直接跳过去，别再让他自己点一次 ——
        //    「跳到淘宝身份码」的下一步就是他手机上淘宝那个码的页面。
        if (/(快递|取件|驿站|身份码|待取|包裹)/.test(want)) {
          // 助手是全屏面板，不收起来的话跳过去也被它盖着。
          try { if (window.AI && typeof AI.close === 'function') AI.close(); } catch (e4) {}
          switchTab('campus');
          const app = aiJumpApp(want);
          if (app && typeof jumpGo === 'function') {
            // 等页面切过去再跳，不然跳转被页面切换吃掉。
            setTimeout(() => { try { jumpGo(app); } catch (e5) {} }, 150);
            return { text: '正在跳到「' + app.name + '」，这台手机上没装它就会打开网页版。' };
          }
          if (typeof openJumpSheet === 'function') {
            setTimeout(() => { try { openJumpSheet(); } catch (e5) {} }, 80);
            toast('快递取件在这儿，点对应 App 直接跳过去');
            return { text: '打开快递取件了，点你要用的那个 App 就能跳过去。' };
          }
          return { text: '这个版本里没有快递取件，更新一下再看看。' };
        }
        const hit = AI_PAGES.find((p) => p.k.some((x) => want.indexOf(x) >= 0));
        if (!hit) return { text: '没有「' + want + '」这一页。' };
        try { if (window.AI && typeof AI.close === 'function') AI.close(); } catch (e6) {}
        switchTab(hit.tab);
        toast('已打开「' + hit.name + '」');
        return { text: '打开了「' + hit.name + '」。' };
      } catch (e) { return { text: '页面没打开。' }; }
    },
    get_grades: (args) => {
      try {
        const g = DATA && DATA.grades;
        const all = (g && Array.isArray(g.courses)) ? g.courses : [];
        if (!all.length) {
          return { text: (g && g.error) ? ('成绩没读到：' + g.error) : '还没有成绩，等出分后同步。' };
        }
        const want = String((args && args.term) || '').trim();
        const hit = want ? all.filter((c) => String(c.term || '').indexOf(want) >= 0) : all;
        const list = hit.length ? hit : all;
        const lines = list.slice(0, 20).map((c) => {
          const sc = c.final || c.score || '';
          return String(c.name || '') + ' ' + sc + (c.credit ? '（' + c.credit + ' 学分）' : '');
        });
        return { text: '共 ' + list.length + ' 门：' + lines.join('；') };
      } catch (e) { return { text: '成绩没读到。' }; }
    },
    get_exams: () => {
      try {
        const ex = (DATA && DATA.exams) || null;
        const bucket = (typeof examBucket === 'function')
          ? examBucket((ex && ex.semesterId) || '') : null;
        const list = (bucket && bucket.exams) || [];
        if (!list.length) {
          return { text: (bucket && bucket.error) ? ('考试安排没读到：' + bucket.error)
            : '这个学期还没有考试安排。' };
        }
        const lines = list.slice(0, 20).map((e) =>
          [e.date, e.time, e.name, e.place].filter(Boolean).join(' '));
        return { text: '共 ' + list.length + ' 场：' + lines.join('；') };
      } catch (e) { return { text: '考试安排没读到。' }; }
    },
    /* 2026-11-30：作业待办接给 AI。数据就是学习页那份扫描缓存（CX.data），
     * 不额外打学习通接口 —— 用户问一句就全量扫一遍会撞 403。
     * 只报课程 / 标题 / 截止，不带任何账号信息。 */
    get_homework: async (args) => {
      try {
        if (CX.state === null) await cxRefresh(true);
        if (CX.state !== 'ok') {
          return { text: '学习通还没绑定，去「学习」页登录一次，我就能查作业。' };
        }
        const d = CX.data;
        if (!d || !Array.isArray(d.items)) {
          return { text: '还没扫过学习通，打开「学习」页让它查一遍，之后我就能直接报作业。' };
        }
        const kinds = { work: '作业', quiz: '练习', exam: '考试' };
        const want = String((args && args.course) || '').trim();
        const wantDone = !!(args && (args.include_done === true
          || String(args.include_done) === 'true'));
        let rows = d.items.filter((it) => it && kinds[cxKindOf(it)]);
        if (want) {
          rows = rows.filter((it) => {
            const c = String(it.course || '');
            return c && (c.indexOf(want) >= 0 || want.indexOf(c) >= 0);
          });
        }
        const todo = [], over = [], done = [];
        rows.forEach((it) => {
          const dn = cxDoneOf(it);
          if (dn === 'done') done.push(it);
          else if (dn === 'over') over.push(it);
          else todo.push(it);
        });
        const pick = (wantDone ? todo.concat(over, done) : todo.concat(over))
          .sort((a, b) => (Number(a.endAt) || 9e12) - (Number(b.endAt) || 9e12));
        if (!pick.length) {
          return { text: want ? ('「' + want + '」没有要交的作业。')
            : (wantDone ? '学习通里现在一条待办都没有。' : '现在没有要交的作业，都交完了。') };
        }
        const lines = pick.slice(0, 15).map((it) => {
          const dn = cxDoneOf(it);
          const due = cxDueAt(it.endAt);
          const left = cxMinLeft(it);
          const tail = dn === 'done' ? '已完成'
            : dn === 'over' ? '已截止还没交'
            : (left != null ? '还剩 ' + cxLeft(left) : '没写截止时间');
          return (it.course ? it.course + '·' : '') + (it.title || '') +
            '（' + kinds[cxKindOf(it)] + (due ? '，截止 ' + due : '') + '，' + tail + '）';
        });
        const age = d.at ? cxAgo(Math.round(Date.now() / 1000 - Number(d.at))) : '';
        return { text: '共 ' + pick.length + ' 条' +
          (age && age !== '刚刚' ? '（数据是' + age + '查的）' : '') + '：' + lines.join('；') };
      } catch (e) { return { text: '作业没读到，去「学习」页刷新一次再试。' }; }
    },
    stop_water: async () => {
      try {
        if (typeof zlWaterStop !== 'function') return { text: '这个版本关不了水。' };
        const ok = await zlWaterStop({ retry: 1 });
        return { text: ok ? '热水关了。' : '没能确认关掉，去住理生活页再点一次。' };
      } catch (e) { return { text: '关水没成功，去住理生活页点一下。' }; }
    },
    stop_dispenser: async () => {
      try {
        if (typeof wtStop !== 'function') return { text: '这个版本停不了饮水机。' };
        await wtStop();
        return { text: '让它停了，账单出来才算结束。' };
      } catch (e) { return { text: '没停下来，去生活页点一下停止。' }; }
    },
    sync_school: async () => {
      try {
        if (typeof doSync !== 'function') return { text: '这个版本不能同步，装最新的安装包。' };
        await doSync(false);
        return { text: '同步好了。' };
      } catch (e) { return { text: '同步没成功：' + ((e && e.message) || '稍后再试') + '。' }; }
    },
    submit_signin: () => ({
      text: '签到要在「学习」页点具体的那一门课的签到，我不能直接替你提交。'
    }),

    // 🔴 U116：真撤销。all=true 退回「他提这件事之前」，否则只退一步。
    // 2026-11-29：逻辑抽到 aiUndo()，对话页右上角「撤销」走同一条路。
    undo: (args) => {
      try {
        args = args || {};
        const said = String(args.said || '');
        const all = args.all === true || String(args.all) === 'true'
          || /(都|全部|所有|统统)/.test(said);
        return { text: aiUndo(all).text };
      } catch (e) { return { text: '没撤上，再说一次试试。' }; }
    }
  };

  /* 改课表这几个工具动手前先存快照 —— 撤销才有东西可还原。
   * 🔴 只有状态**真的变了**才留这份快照：模型经常调了工具却什么也没改，
   *    那种空操作留在栈里，用户说「撤销」只会原地退一格。 */
  ['add_course', 'update_course', 'delete_course', 'move_day'].forEach((n) => {
    const impl = AI_TOOLS[n];
    if (typeof impl !== 'function') return;
    AI_TOOLS[n] = (args) => {
      const before = aiClone({ edits: courseEdits(), my: myCourses(), hidden: CFG.hidden || [] });
      const r = impl(args);
      const after = JSON.stringify([courseEdits(), myCourses(), CFG.hidden || []]);
      if (JSON.stringify([before.edits, before.my, before.hidden]) !== after) {
        aiSnapPush(before, n === 'add_course' ? '加了课' : n === 'delete_course' ? '删了课'
          : n === 'move_day' ? '整天调了课' : '改了课');
      }
      return r;
    };
  });

  AI.registerTools(AI_TOOLS);
  // 对话页右上角「撤销」按的就是它（ai.js 里调 window.aiUndo）。
  window.aiUndo = aiUndo;

  // U106：把「今天是第几周、课表里有哪些课」交给对话层。
  // 只给课程名 / 老师 / 教室这三样；账号、一卡通号、登录凭据一律不给。
  if (typeof AI.setContext === 'function') AI.setContext(() => {
    const d = new Date();
    const di = (d.getDay() + 6) % 7;
    const seen = new Set();
    const courses = [];
    allCourses().forEach((c) => {
      const n = String((c && c.name) || '').trim();
      if (!n || seen.has(n)) return;
      seen.add(n);
      courses.push({
        name: n,
        teacher: String(c.teacher || '').trim(),
        room: String(c.room || '').trim()
      });
    });
    return {
      today: (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日',
      weekday: DAY_CN[di],
      week: currentWeek(),
      total: totalWeeks(),
      courses: courses
    };
  });
}

if (BG_MODE) bgStart();
else {
  boot();
  // 升级后第一次打开，弹一次「这次改了什么」。不跟 boot 串行：
  // boot 里有登录和网络等待，等它跑完再弹可能已经十几秒后了。
  setTimeout(whatsNewCheck, 300);
}
