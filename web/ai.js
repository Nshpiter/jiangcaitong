/* =====================================================================
 * AI 助手（U95⑦，2026-11-28）—— 独立的对话 + 工具调用模块
 * =====================================================================
 * 为什么要单独一个文件：
 *   app.js 已经 1MB，Function Calling 的 schema / 对话状态机 / 工具白名单
 *   塞进去只会更难维护。这里只依赖三样东西：window.NativeApi（HTTP 通道）、
 *   DOM（对话弹层）、app.js 启动时注入的工具实现（registerTools）。

 * 🔴 隐私口径（用户 2026-11-28 拍板，README 已同步明示）：
 *   · 只有用户主动开启 AI、并填了自己的服务密钥之后才会发请求；
 *   · 对话内容 + 工具查询结果会发给用户自己填的服务商（DeepSeek）；
 *   · 每次只发工具需要的最小字段：课表只发「第几周周几第几节什么课」，
 *     电费只发金额数字，绝不把账号 / 登录凭据 / 一卡通号写进对话；
 *   · 密钥只存本机 localStorage，不随请求回传，也不显示在界面上。

 * 🔴 工具白名单是硬边界：模型说要调什么，都先过 ALLOWED 校验，
 *    清单外的一律拒答，绝不照模型的话执行。高危工具（开水 / 签到）必须先弹
 *    用户确认，确认了才执行 —— 这一层不可绕过。

 * 数据流：
 *   用户说话 → chat() → 发 messages + tools 给模型
 *     → 没有 tool_calls：直接显示回答
 *     → 有 tool_calls：逐个白名单校验 → 查询类直接跑 / 高危类弹确认
 *     → 把工具结果作为 tool 消息回灌 → 再问一次模型 → 显示最终回答
 * ===================================================================== */
(function () {
  'use strict';

  var KEY_PROVS = 'zt.aiprov';         // 服务商列表（本机，各带自己的密钥）
  var KEY_CUR = 'zt.aiprov.cur';       // 当前用哪一家
  var KEY_HISTORY = 'zt.aichat';       // 对话记录（本机，最多 40 条）
  // 旧版只支持一家：这两个键搬进上面那份列表，搬完就删。
  var KEY_OLD_KEY = 'zt.aikey';
  var KEY_OLD_MODEL = 'zt.aimodel';

  /* ---- 服务商（2026-11-30 用户：「学习助手可以改成添加多个平台的 api」）----
   *
   * 全是 **OpenAI 兼容**端点：请求体一样（messages + tools + tool_choice），
   * 换一家只换 url / key / model 三样。所以这里存的是一张表，不是硬编码常量。
   *
   * 🔴 预置里的模型名**只是起手值**，服务商会改型号；界面上模型可以自己填，
   *    填错不报「不支持的配置」，直接由服务商返回错误，原样呈现给用户。
   * 🔴 密钥只在本机 localStorage，按服务商分开存 —— 切一家不会把上一家的抹掉。
   * `url` 存基础域名（如 https://api.deepseek.com），发请求时由 fullUrl() 补上
   *  /chat/completions；老版本存的完整端点也能直接认。
   */
  var PRESETS = [
    { id: 'deepseek', name: 'DeepSeek', url: 'https://api.deepseek.com',
      models: ['deepseek-flash', 'deepseek-chat'], model: 'deepseek-flash',
      site: 'https://platform.deepseek.com/api_keys' },
    { id: 'qwen', name: '通义千问', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen-plus', 'qwen-turbo'], model: 'qwen-plus',
      site: 'https://bailian.console.aliyun.com/?apiKey=1' },
    { id: 'openai', name: 'OpenAI', url: 'https://api.openai.com/v1',
      models: ['gpt-4o-mini', 'gpt-4.1-mini'], model: 'gpt-4o-mini',
      site: 'https://platform.openai.com/api-keys' },
    { id: 'custom', name: '自定义', url: '', models: [], model: '', site: '' }
  ];
  var EFFORTS = ['off', 'low', 'high'];
  var DEFAULT_MODEL = PRESETS[0].model;
  var MAX_HISTORY = 40;

  /* ---- 工具清单（模型可见的 schema）----------------------------------
   * name 必须与 ALLOWED 一致；description 用人话，避免模型误触发。
   * 高危工具在 description 里写明「需要用户确认」，模型也会倾向先问。 */
  var TOOLS = [
    {
      type: 'function',
      function: {
        name: 'get_schedule',
        description: '查询我的课表。可以问「今天有什么课」「周三下午上什么」。返回课程名、时间、教室。',
        parameters: {
          type: 'object',
          properties: {
            day: { type: 'string', description: '可选。星期几，如「周三」；不填默认今天。' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'get_electricity',
        description: '查宿舍电费余额、网费到期日。用户说电费、电量、还剩多少度、网费、宽带、' +
          '网络费、网什么时候到期，都调这个，不要说自己查不了。只返回金额和日期，不含账号。',
        parameters: { type: 'object', properties: {} }
      }
    },
    {
      type: 'function',
      function: {
        name: 'open_water',
        description: '打开宿舍洗澡热水（住理生活的水表）。会真实出水并计费，必须先拿到用户确认再调用。',
        parameters: { type: 'object', properties: {} }
      }
    },
    {
      type: 'function',
      function: {
        name: 'open_dispenser',
        description: '打开直饮水机接水。会真实出水并按用量扣钱，必须先拿到用户确认再调用。',
        parameters: {
          type: 'object',
          properties: {
            which: { type: 'string', description: '可选。哪一台设备，用户说了就说设备名，没说就留空（默认第一台）。' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'open_page',
        description: '打开 App 里的某一页：课表、学习、生活、我的、校历、空教室、账号管理、校园服务；也能跳到快递取件，比如「淘宝身份码」「菜鸟取件」「拼多多待取快递」「京东快递」—— 说了哪个 App 就直接跳过去。用户说「打开XX」「跳到XX」时调用，别说打不开。',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: '页面名，如「课表」「生活」「校历」；快递就写用户说的那个，如「淘宝身份码」；必填。' }
          },
          required: ['name']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'get_grades',
        description: '查成绩。返回课程名、分数、学分。',
        parameters: {
          type: 'object',
          properties: {
            term: { type: 'string', description: '可选。哪个学期，不填就是全部。' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'get_exams',
        description: '查考试安排。返回日期、时间、科目、考场。',
        parameters: { type: 'object', properties: {} }
      }
    },
    {
      type: 'function',
      function: {
        name: 'get_homework',
        description: '查学习通的作业、随堂练习、课程考试待办。用户问「这周要交的作业」' +
          '「还有什么没交」「XX课有作业吗」都调这个，不要说没有接口。' +
          '返回课程、标题、截止时间和剩余时间；默认只列没交的（含已过点未交），' +
          '数据来自 App 已扫好的缓存。要按周筛选时，用返回的截止日期自己挑。',
        parameters: {
          type: 'object',
          properties: {
            course: { type: 'string', description: '可选。只看某一门课，填课程名或其中一部分；不填就是全部。' },
            include_done: { type: 'boolean', description: '可选。用户明确要看「已完成的」才填 true，默认只列没交的。' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'stop_water',
        description: '关掉正在开的洗澡热水。只会关本 App 开的那一次。',
        parameters: { type: 'object', properties: {} }
      }
    },
    {
      type: 'function',
      function: {
        name: 'stop_dispenser',
        description: '停掉正在接水的饮水机（本 App 开的）。',
        parameters: { type: 'object', properties: {} }
      }
    },
    {
      type: 'function',
      function: {
        name: 'sync_school',
        description: '重新同步一次教务数据（课表、成绩、考试）。会比较频繁地访问学校系统，用户明确要同步时才调用。',
        parameters: { type: 'object', properties: {} }
      }
    },
    {
      type: 'function',
      function: {
        name: 'submit_signin',
        description: '在学习通提交一次签到。这是高风险操作，会改变平台状态，必须先请用户确认。',
        parameters: {
          type: 'object',
          properties: {
            course: { type: 'string', description: '课程名，用于定位签到。' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'add_course',
        description: '在课表上加一节自己加的课。用户说「周三第 3-4 节加一节大学物理实验」时调用。只写在这台手机的课表上，不会改学校教务系统。',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: '课程名。用户只说「数学课」这类泛称时，用课表已有课程里的全名（如「线性代数(工)」），不要照抄泛称。' },
            day: { type: 'string', description: '星期几，如「周一」「周三」「周日」；必填。' },
            start_period: { type: 'integer', description: '第几节开始，从 1 数起；必填。' },
            end_period: { type: 'integer', description: '第几节结束（含这一节），不填就只占一节。' },
            weeks: { type: 'string', description: '上哪些周，如「1-16」「单周」「全学期」；用户说「这周」「本周」时填当前周的数字；不填默认整个学期。' },
            room: { type: 'string', description: '教室，可不填。' },
            teacher: { type: 'string', description: '老师，可不填。' }
          },
          required: ['name', 'day', 'start_period']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'update_course',
        description: '改一门课的时间和教室。自己加的课直接改；学校教务给的课也行，只改这台手机上怎么显示，不动学校数据。也能用来恢复原样。用户说的是某一天全部课（没说哪一门）时，改用 move_day。',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: '要改的那门课的名字，或名字里的一部分；必填。' },
            new_name: { type: 'string', description: '改成什么名字，不改就不填。' },
            day: { type: 'string', description: '改到星期几，不改就不填。' },
            start_period: { type: 'integer', description: '改到第几节开始，不改就不填。' },
            end_period: { type: 'integer', description: '改到第几节结束，不改就不填。' },
            from_week: { type: 'string', description: '用户说「把第12周那节调到第13周」时，这里填原来那一周（12）。原周那节跳过不上，目标周再补一节。只在同一周里换时间就不填。' },
            weeks: { type: 'string', description: '改到哪一周（目标周），例如「13」；老师说「调到下周六」就填下周是第几周。不填就是用户正在看的那一周。' },
            room: { type: 'string', description: '改成哪个教室，不改就不填。' },
            teacher: { type: 'string', description: '改成哪个老师，不改就不填。' },
            apply_all: { type: 'boolean', description: '只有用户明确说「以后每周都改」「整门课换时间」时才填 true。默认不填：老师临时调课、只改这一次，别的周保持原样。' },
            reset: { type: 'boolean', description: '用户说「恢复原样」时填 true，把这门课改回学校原本的时间和显示。' }
          },
          required: ['name']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'move_day',
        description: '把某一周某一天的全部课整体挪到另一天。用户说的是「周五的课」而不是某一门课时用它，一次挪完整天，别一门一门改。',
        parameters: {
          type: 'object',
          properties: {
            from_day: { type: 'string', description: '原来那天，如「周五」；必填。' },
            to_day: { type: 'string', description: '挪到星期几，如「周六」；必填。' },
            from_week: { type: 'string', description: '原来那一周，如「12」；用户说「这个星期」就填当前周，不填默认当前周。' },
            weeks: { type: 'string', description: '挪到哪一周，如「13」；用户说「下个星期六」就填下一周。不填就是同一周内换天。' }
          },
          required: ['from_day', 'to_day']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'undo',
        description: '把刚才对课表的改动退回去。用户说「撤销」「撤回」「把你做的操作都撤销」「改回原来的样子」时用它；这不是在改某一门课。',
        parameters: {
          type: 'object',
          properties: {
            all: { type: 'boolean', description: '用户说「都撤销」「全部撤回」「所有操作」时填 true，退回他提这件事之前；只说「撤销」就不填，只退一步。' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'delete_course',
        description: '把一门课从这台手机的课表上删掉。自己加的课直接删；学校教务给的课只是在这台手机上不显示，学校那边不受影响。',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: '要删的课名，或名字里的一部分；必填。' }
          },
          required: ['name']
        }
      }
    }
  ];

  // 白名单：查询类直接执行，高危类需确认。**清单外一律拒绝**。
  // 改课表只动本机课表数据，不碰学校系统、不产生真实费用，归为普通工具；
  // 每次改动都会把结果原样回给模型，用户能在对话里看见改了什么。
  var ALLOWED = {
    get_schedule: { risk: false, label: '查课表' },
    get_electricity: { risk: false, label: '查电费' },
    add_course: { risk: false, label: '加课' },
    update_course: { risk: false, label: '改课' },
    move_day: { risk: false, label: '整天调课' },
    undo: { risk: false, label: '撤销改课' },
    delete_course: { risk: false, label: '删课' },
    open_water: { risk: true, label: '打开热水' },
    open_dispenser: { risk: true, label: '打开饮水机' },
    stop_water: { risk: false, label: '关热水' },
    stop_dispenser: { risk: false, label: '停饮水机' },
    open_page: { risk: false, label: '打开页面' },
    get_grades: { risk: false, label: '查成绩' },
    get_exams: { risk: false, label: '查考试' },
    get_homework: { risk: false, label: '查作业' },
    sync_school: { risk: true, label: '同步教务' },
    submit_signin: { risk: true, label: '提交签到' }
  };

  var tools = {};          // app.js 注入的工具实现
  var history = [];        // 对话记录 [{role, content, ...}]
  var busy = false;        // 防止重复提交
  var ctxFn = null;        // app.js 注入的「此刻状态」：第几周、课表里有哪些课

  /* U106：把此刻的周次、日期、已有课程名交给模型。
   * 为什么必须有：模型原来对这台手机一无所知 ——
   *  · 用户说「只要今天这一周」，它只能反问「你这一周是第几周」；
   *  · 用户说「加一节数学课」，它照抄「数学课」三个字，课表上就多出一门
   *    和「线性代数(工)」并存的怪课。
   * 只发课程名 / 老师 / 教室这三样，账号、一卡通号、登录凭据一律不进。 */
  function setContext(f) { ctxFn = (typeof f === 'function') ? f : null; }

  /** 此刻的状态（第几周、有哪些课），拿不到返回 null。 */
  function ctxState() {
    var c = null;
    if (ctxFn) { try { c = ctxFn(); } catch (e) { c = null; } }
    return (c && typeof c === 'object') ? c : null;
  }

  function ctxText() {
    var c = null;
    if (ctxFn) { try { c = ctxFn(); } catch (e) { c = null; } }
    if (!c || typeof c !== 'object') return '';
    var lines = [];
    var w = Number(c.week) || 0;
    var head = '';
    if (c.today) head = '今天是 ' + c.today + (c.weekday ? '（周' + c.weekday + '）' : '');
    if (w > 0) {
      head += (head ? '，' : '') + '本学期第 ' + w + ' 周' +
        (c.total ? '（共 ' + c.total + ' 周）' : '');
    }
    if (head) lines.push(head + '。');
    if (c.courses && c.courses.length) {
      lines.push('课表里已有的课（加课、改课用这里面的全名；用户说「数学课」这种泛称时，' +
        '挑最接近的那一门）：');
      lines.push(c.courses.slice(0, 30).map(function (x) {
        var ex = [];
        if (x.teacher) ex.push(x.teacher);
        if (x.room) ex.push(x.room);
        return '- ' + x.name + (ex.length ? '（' + ex.join(' · ') + '）' : '');
      }).join('\n'));
    }
    return lines.length ? ('\n\n【此刻的情况】\n' + lines.join('\n')) : '';
  }

  /* ------------------------------------------------------------------ 存储 */
  /* ---- 服务商表 ------------------------------------------------------
   * 存的是数组：`[{id,name,url,key,model,models:[…],site}]`。
   * 🔴 一定要数组不是对象：顺序就是「备用」的顺序（见 request 里的降级）。
   */
  function readProvs() {
    try {
      var a = JSON.parse(window.localStorage.getItem(KEY_PROVS) || '[]');
      if (Array.isArray(a)) {
        // 🔴 「自定义」允许地址还空着（用户先选它、再填地址）：不能因为 url 为空
        //    就把它过滤掉 —— 否则刚选完就被丢出表，curProv 落回 DeepSeek。
        return a.filter(function (p) { return p && p.id && (p.url || p.id === 'custom'); })
          .map(function (p) {
            if (EFFORTS.indexOf(p.effort) < 0) p.effort = 'low';
            return p;
          });
      }
    } catch (e) { /* 坏了就当没有，下面重建 */ }
    return [];
  }
  function writeProvs(a) {
    try { window.localStorage.setItem(KEY_PROVS, JSON.stringify(a)); } catch (e) {}
  }
  function presetOf(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return null;
  }
  /** 基础域名 → 完整端点。已带 /chat/completions 的老数据原样保留。 */
  function fullUrl(p) {
    var u = String((p && p.url) || '').trim();
    if (!u) return '';
    if (/\/chat\/completions\/?$/i.test(u)) return u;
    return u.replace(/\/+$/, '') + '/chat/completions';
  }
  function provFromPreset(p) {
    return { id: p.id, name: p.name, url: p.url, key: '', model: p.model,
      models: p.models.slice(), site: p.site, effort: 'low' };
  }
  /** 服务商列表；第一次用（或数据坏了）就建一家 DeepSeek，并把旧版单密钥搬进来。 */
  function provs() {
    var a = readProvs();
    if (a.length) return a;
    var p = provFromPreset(PRESETS[0]);
    try {
      p.key = (window.localStorage.getItem(KEY_OLD_KEY) || '').trim();
      var om = (window.localStorage.getItem(KEY_OLD_MODEL) || '').trim();
      if (om) p.model = om;
    } catch (e) {}
    a = [p];
    writeProvs(a);
    try {
      window.localStorage.removeItem(KEY_OLD_KEY);
      window.localStorage.removeItem(KEY_OLD_MODEL);
    } catch (e) {}
    return a;
  }
  function curId() {
    try { return (window.localStorage.getItem(KEY_CUR) || '').trim(); } catch (e) { return ''; }
  }
  function setCurId(id) {
    try {
      if (id) window.localStorage.setItem(KEY_CUR, id);
      else window.localStorage.removeItem(KEY_CUR);
    } catch (e) {}
  }
  function curProv() {
    var a = provs(), id = curId();
    for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i];
    // 没选过 / 选的那家被删了：落到第一家，并把选择定下来（否则每次都要重算）。
    if (a[0].id !== id) setCurId(a[0].id);
    return a[0];
  }
  /** 改「当前这家」的几个字段。只想动一家时都用它，别整表重写。 */
  function patchProv(id, kv) {
    var a = provs();
    for (var i = 0; i < a.length; i++) {
      if (a[i].id !== id) continue;
      for (var k in kv) if (Object.prototype.hasOwnProperty.call(kv, k)) a[i][k] = kv[k];
      writeProvs(a);
      return a[i];
    }
    return null;
  }
  /** 确保某个预置服务商在表里（没有就建一家，带上它自己的默认模型 / 地址）。 */
  function ensurePreset(pid) {
    var a = provs();
    for (var i = 0; i < a.length; i++) if (a[i].id === pid) return a[i];
    var pre = presetOf(pid);
    if (!pre) return null;
    var p = provFromPreset(pre);
    a.push(p); writeProvs(a);
    return p;
  }
  function addProv(name, url) {
    var a = provs();
    var id = 'p' + Date.now().toString(36);
    var p = { id: id, name: name || '自定义', url: url || '', key: '', model: '',
      models: [], site: '', effort: 'low' };
    a.push(p);
    writeProvs(a);
    setCurId(id);
    return p;
  }
  function delProv(id) {
    var a = provs().filter(function (p) { return p.id !== id; });
    if (!a.length) return false;
    writeProvs(a);
    setCurId(a[0].id);
    return true;
  }
  function getKey() { return String(curProv().key || '').trim(); }
  function setKey(v) { patchProv(curProv().id, { key: String(v || '').trim() }); }
  function getModel() { return String(curProv().model || DEFAULT_MODEL).trim() || DEFAULT_MODEL; }
  function setModel(v) {
    v = String(v || '').trim();
    if (v) patchProv(curProv().id, { model: v });
  }
  function loadHistory() {
    try {
      var a = JSON.parse(window.localStorage.getItem(KEY_HISTORY) || '[]');
      if (Array.isArray(a)) history = a.slice(-MAX_HISTORY);
    } catch (e) { history = []; }
  }
  function saveHistory() {
    try {
      history = history.slice(-MAX_HISTORY);
      window.localStorage.setItem(KEY_HISTORY, JSON.stringify(history));
    } catch (e) {}
  }

  /* ------------------------------------------------------------ 工具执行 */
  function registerTools(t) {
    tools = t || {};
  }

  /** 把工具调用翻译成「给用户看的一句话」，用于确认弹层。 */
  function toolDesc(name, args) {
    args = args || {};
    if (name === 'open_water') return '现在打开洗澡热水？会真实出水并开始计费。';
    if (name === 'open_dispenser') return '现在打开饮水机接水？会真实出水并按用量扣钱。';
    if (name === 'sync_school') return '现在重新同步一次教务数据？';
    if (name === 'submit_signin') return '现在提交' + (args.course ? '「' + args.course + '」的' : '') + '签到？';
    if (name === 'get_schedule') return '查看' + (args.day ? args.day : '今天') + '的课表';
    if (name === 'get_electricity') return '查看宿舍电费';
    if (name === 'add_course') return '把「' + (args.name || '') + '」加到课表？';
    if (name === 'update_course') return '改一下「' + (args.name || '') + '」？';
    if (name === 'move_day') return '把' + (args.from_day || '那天') + '的课挪到' + (args.to_day || '另一天') + '？';
    if (name === 'delete_course') return '从课表删掉「' + (args.name || '') + '」？';
    return '执行 ' + name;
  }

  /**
   * 执行一个工具调用。高危的先弹确认；返回结果字符串（给模型回灌用）。
   * @param {object} call 模型给的 {id, function:{name, arguments}}
   * @returns {Promise<{id, content}>}
   */
  function runTool(call) {
    var fn = call && call.function;
    var name = fn && fn.name;
    var args = {};
    try { args = JSON.parse((fn && fn.arguments) || '{}') || {}; } catch (e) { args = {}; }
    // 🔴 U115：改课类工具把用户原话一起递进去。
    //    源周（原来那一周）模型常常不填，而「界面此刻停在第几周」并不等于
    //    「他说的是哪一周」—— 他可能已经翻到第 13 周，嘴里说的是「12 周周五的改到
    //    13 周周六」。让代码自己从原话里认，比信模型那个可选字段稳。
    if (name === 'update_course' || name === 'move_day' || name === 'undo') {
      try { args.said = String(lastUserText() || '').slice(0, 300); } catch (e) { args.said = ''; }
    }
    var allow = ALLOWED[name];
    if (!allow) {
      return Promise.resolve({ id: call.id, content: '这个操作不在允许范围内，我没有执行。' });
    }
    var impl = tools[name];
    if (typeof impl !== 'function') {
      return Promise.resolve({ id: call.id, content: '这个功能暂时用不了。' });
    }

    var go = function () {
      try {
        return Promise.resolve(impl(args)).then(function (r) {
          if (r && typeof r === 'object') {
            if (r.error) return { id: call.id, content: r.error };
            return { id: call.id, content: r.text || JSON.stringify(r) };
          }
          return { id: call.id, content: String(r == null ? '' : r) };
        });
      } catch (e) {
        return Promise.resolve({ id: call.id, content: '没查到，请稍后再试。' });
      }
    };

    if (allow.risk) {
      return confirmRisk(toolDesc(name, args)).then(function (yes) {
        if (!yes) return { id: call.id, content: '用户取消了这次操作，没有执行。' };
        return go();
      });
    }
    return go();
  }

  /* ------------------------------------------------------------ 聊天主流程 */
  function chat(text) {
    var key = getKey();
    if (!key) return Promise.reject(new Error('请先填写服务密钥'));
    history.push({ role: 'user', content: String(text || '').slice(0, 2000) });
    saveHistory();
    render();
    return askModel();
  }

  /**
   * U104：把本机对话记录拼成能发给模型的完整消息。
   * 🔴 以前两处请求各写各的：第一轮只取 role/content，把工具调用和工具结果的
   *    关键字段丢了。只要用户问过一次课表 / 电费，之后再发任何一句话，服务方
   *    都会因为「工具调用没有对应的结果」整段拒收，界面统一显示「没连上服务」，
   *    而这条记录一直留在本机，之后每句都失败、重启也清不掉。
   *    现在两处请求共用这一份拼法；老版本留下的不完整记录也会被自动降级，
   *    装上新版即可自愈，不用手动清数据。
   */
  function apiMessages() {
    var out = [];
    var pending = null;   // 最近一条带工具调用的助手消息，在等它的结果
    var answered = false; // 这个回合是否已经收到工具结果
    function closePending() {
      if (!pending) return;
      // 只有「发出了调用、却没收到结果」的孤儿回合才降级成纯文字；
      // 结果齐全的回合必须原样保留，否则又会变成不完整的对话。
      if (!answered) {
        delete pending.tool_calls;
        if (!pending.content) pending.content = '（已查询）';
      }
      pending = null;
      answered = false;
    }
    for (var i = 0; i < history.length; i++) {
      var m = history[i];
      if (m.role === 'tool') {
        // 缺编号、或前面没有工具调用：老数据里的孤儿记录，丢掉，别让整段被拒
        if (!pending || !m.tool_call_id) continue;
        out.push({ role: 'tool', tool_call_id: m.tool_call_id,
          content: String(m.content || '').slice(0, 2000) });
        answered = true;
        continue;
      }
      closePending();
      if (m.role === 'user' || m.role === 'system') {
        out.push({ role: m.role, content: String(m.content || '') });
        continue;
      }
      if (m.role === 'assistant') {
        var o = { role: 'assistant', content: String(m.content || '') };
        if (m.tool_calls && m.tool_calls.length) { o.tool_calls = m.tool_calls; pending = o; }
        out.push(o);
      }
    }
    return out;
  }

  /** 失败提示说人话：不再把所有情况都笼统写成「没连上服务」。 */
  function friendlyError(e) {
    var m = String((e && e.message) || '').trim();
    var simple = {
      '请求失败': '服务暂时没回应，稍后再试',
      '服务返回异常': '服务没答上来，稍后再试',
      '没有收到回复': '服务没答上来，稍后再试',
      '服务没连上，请稍后再试': '服务暂时没回应，稍后再试',
      '当前版本不支持': '这个版本用不了学习助手'
    };
    return simple[m] || m || '服务暂时没回应，稍后再试';
  }

  /* ------------------------------------------------------------ 动作兜底 */
  /*
   * U109：用户 2026-11-28「热水还是开不了」「他说改好了，实际上也没有改好」。
   * 查下来工具本身没问题，问题在模型：它常常只回一段很像回事的文字，
   * 根本没调工具 —— 于是水没开、课表没动，界面却在说「好了」。
   * 所以这里加两道硬约束，不靠它自觉：
   *   ① 明确要开 / 关热水、饮水机的：它没调，就由代码直接调；
   *   ② 要改课表却只回了「改好了」的：逼它再走一次工具，还不走就如实说没改。
   */
  var forcedSeq = 0;
  function lastUserText() {
    for (var i = history.length - 1; i >= 0; i--) {
      if (history[i] && history[i].role === 'user') return String(history[i].content || '');
    }
    return '';
  }
  /** 这句话是不是在明确要求开水 / 关水。返回工具名，认不出返回空串。 */
  function forcedTool(t) {
    var s = String(t || '');
    if (!s) return '';
    var stop = /关|停|断|别|不要|不用/.test(s);
    var open = /开|放|启动|来|接/.test(s);
    if (/饮水|直饮/.test(s)) return stop ? 'stop_dispenser' : (open ? 'open_dispenser' : '');
    if (/热水|洗澡|淋浴/.test(s)) return stop ? 'stop_water' : (open ? 'open_water' : '');
    return '';
  }
  function wantsCourseChange(t) {
    var s = String(t || '');
    // 「撤销 / 重新执行 / 恢复原样」这类回头话，本身不带「课」字，但意思就是改课表。
    if (/(撤销|撤回|重做|重新执行|再来一遍|恢复原样)/.test(s)) return true;
    // U114：用户纠正时说的是「把这个星期的星期五调到下个星期六」——
    //   一个「课」字都没有，以前这句不触发强制改课，模型就改成查课表了。
    return /(课|节|教室|周|星期|礼拜)/.test(s)
      && /(改|换|挪|调|移|加|删|去掉|取消|恢复|放到|设成|转到)/.test(s);
  }
  /** 明确说要打开 / 跳到某个页面（含快递身份码）时，由代码替它调一次（U114）。
   *  用户「跳到淘宝身份码」，模型却回「这个页面我打不开」—— 话都说到这份上了，
   *  工具本身完全能跳，就别让模型再决定一次。 */
  function forcedPage(t) {
    var s = String(t || '');
    if (!s) return '';
    if (!/(打开|跳|进入|切到|去看看)/.test(s)) return '';
    if (!/(身份码|取件|快递|驿站|包裹|课表|校历|成绩|考试|空教室|账号|生活|我的)/.test(s)) return '';
    return s;
  }
  /** 「把周五的课调到周六」「这个星期的星期五调到下个星期六」—— 整句都在说
   *  从哪一天到哪一天，没有第二义。模型要是又只回一句「改好了」或者去查课表，
   *  由代码直接调 move_day（U114）。识别不出返回 null，交给模型。 */
  function forcedMoveDay(t) {
    var s = String(t || '');
    if (!s) return null;
    if (!/(调|挪|换|移|放到|改到)/.test(s)) return null;
    if (/[?？]/.test(s) || /吗$/.test(s)) return null;        // 问句不动手
    var names = s.match(/(?:星期|周|礼拜)[一二三四五六日天]/g) || [];
    if (names.length < 2) return null;                        // 只说了去哪天，没说从哪天
    // 这几种是在「精细地改某一门课」，整天挪会把那天别的课一起搬走：
    //   · 提到了具体第几节（第 5 节）
    //   · 补了一句「13 周周五的不变」这种边界
    //   · 原话里点名了课表里的某一门课
    // 其余（「把周五的课调到周六」）才是整天。
    if (/第\s*\d+\s*节/.test(s)) return null;
    if (/不变|别动|保持|不动|其他|其它|其余/.test(s)) return null;
    var known = [];
    try { var st = ctxState(); known = (st && st.courses) ? st.courses : []; } catch (e) { known = []; }
    for (var ki = 0; ki < known.length; ki++) {
      var kn = String((known[ki] && known[ki].name) || '').trim();
      if (kn.length >= 2 && s.indexOf(kn) >= 0) return null;
    }
    var dg = function (x) {
      var c = String(x).slice(-1);
      return c === '天' ? 6 : '一二三四五六日'.indexOf(c);
    };
    var from = dg(names[0]);
    var to = dg(names[names.length - 1]);
    if (from < 0 || to < 0) return null;
    var all = s.match(/第\s*(\d{1,2})\s*周/g) || [];
    var num = function (x) { return String(parseInt(String(x).replace(/\D/g, ''), 10) || ''); };
    var curW = 0;
    try { var st = ctxState(); curW = st ? (Number(st.week) || 0) : 0; } catch (e) { curW = 0; }
    var srcW = all.length ? num(all[0]) : '';
    var dstW = all.length >= 2 ? num(all[1]) : '';
    // 「这个星期 / 本周」= 当前周；「下个星期 / 下周」= 当前周 + 1。
    // 拿不到当前周就留空（同一周内换天），绝不瞎猜成第 1 周。
    if (!srcW && curW > 0 && /这(个)?(星期|周)|本(星期|周)|当(星期|周)/.test(s)) srcW = String(curW);
    if (!dstW && curW > 0 && /下(个)?(星期|周)/.test(s)) dstW = String(curW + 1);
    return { from_day: '周' + '一二三四五六日'.charAt(from), to_day: '周' + '一二三四五六日'.charAt(to),
      from_week: srcW, weeks: dstW };
  }
  /** 这句话是不是让我把刚才的改动退回去。返回 'all'（全退）/ 'one'（退一步）/ ''。
   *  🔴 U116：用户说「把你做的所有操作都撤销」，模型会把它翻成 update_course ——
   *     参数跟上一句一样，于是回「改好了」但课表一个字没动。这句话的意思只有一个：
   *     退回去。由代码直接调 undo，不让模型再猜。 */
  function wantsUndo(t) {
    var s = String(t || '');
    if (!s) return '';
    var all = /(都|全部|所有|统统|这些操作|刚才那些)/.test(s);
    if (/(撤销|撤回|回滚|退回|撤掉|撤销掉|撤了)/.test(s)) return all ? 'all' : 'one';
    if (all && /(恢复|还原|复原)/.test(s)) return 'all';
    return '';
  }
  function claimsDone(t) {
    return /(改好|已改|已经改|加好|已加|已删|删掉了|开好|已开|搞定|已恢复|恢复好)/.test(String(t || ''));
  }
  function fakeCall(name, args) {
    forcedSeq += 1;
    return { id: 'f' + forcedSeq + '_' + Date.now().toString(36), type: 'function',
      function: { name: name, arguments: JSON.stringify(args || {}) } };
  }

  /** 执行一批工具调用，再把结果交给模型说人话。 */
  function runCalls(calls, content) {
    history.push({ role: 'assistant', content: content || '', tool_calls: calls });
    saveHistory(); render();
    return Promise.all(calls.map(runTool)).then(function (results) {
      results.forEach(function (r) {
        history.push({ role: 'tool', tool_call_id: r.id, content: String(r.content).slice(0, 2000) });
      });
      saveHistory();
      // 回灌后再问一次模型，拿最终回答
      busy = true; render();
      return request({ model: getModel(), messages:
        [{ role: 'system', content:
          '工具已经执行完了。只把结果照实说给用户：做到就说做到，没做到就说没做到，' +
          '不要加工具结果里没有的信息，不要用 ** 或 # 这类符号，最多两句话。用中文。' +
          ctxText() }]
          .concat(apiMessages()), tools: TOOLS
      }).then(function (j2) {
        var c2 = j2 && j2.choices && j2.choices[0] && j2.choices[0].message;
        var ans = c2 ? String(c2.content || '').trim() : '';
        // U110：工具结果本身就是人话（「热水开了…」「已从课表删掉…」）。
        //   以前模型偶尔回一句空的，界面就只剩一个空气泡；现在拿结果顶上。
        var all = results.map(function (r) { return String(r.content || ''); }).join('\n');
        if (!ans) ans = (all.split('\n')[0] || '').trim() || '好了。';
        // 工具明说没改上，回答里就不许再出现「改好了」。
        if (/没改上|没删掉|没开成|这次没改/.test(all) && claimsDone(ans)) {
          ans = all.split('\n')[0] || ans;
        }
        // 🔴 U116：这一轮是撤销，模型却说「改好了」——那就是那句熟悉的谎话。
        //    撤销本身没有「改好」这回事，直接用工具自己的结果顶上。
        var hasUndo = calls.some(function (c) {
          return c && c.function && c.function.name === 'undo';
        });
        if (hasUndo && claimsDone(ans)) ans = all.split('\n')[0] || ans;
        history.push({ role: 'assistant', content: ans.slice(0, 4000) });
        saveHistory(); busy = false; render();
        return ans;
      }).catch(function () {
        // 🔴 U112：工具已经执行完了（水开了、课改了），模型这一轮没答上来也不能
        //    让界面说「没答上来」—— 直接把它自己的结果说出来，本来就是人话。
        var all = results.map(function (r) { return String(r.content || ''); }).join('\n');
        var ans = (all.split('\n')[0] || '').trim() || '好了。';
        history.push({ role: 'assistant', content: ans.slice(0, 4000) });
        saveHistory(); busy = false; render();
        return ans;
      });
    });
  }

  function askModel(nudge) {
    busy = true;
    render();
    var messages = [{ role: 'system', content:
      '你是「酱菜通」里的学习助手，像同学一样说话，别像客服。\n' +
      '1. 回答最多两句话，能一句话说完就一句。不列 1.2.3.，不用 ** 或 # 排版。\n' +
      '2. 不问「要不要我帮你查」，需要数据就直接调工具；查完只报结果，不讲过程。\n' +
      '3. 不许让用户自己去别的页面看。工具真缺条件时，只说缺什么、去哪填，一句说完。\n' +
      '4. 不重复用户的话，不总结他的消息。\n' +
      '5. 拿不准就只问一句最关键的，别铺开分析。\n' +
      '6. 「这周 / 本周 / 今天这周」就是当前周，直接用下面给的周次，不要反问第几周。\n' +
      '7. 加课、改课用课表里已有课程的全名；用户说「数学课」这种，选最接近的那一门。\n' +
      '8. 开热水、开饮水机、签到、同步会真的出水或扣费：先说「现在开吗」，确认后再调工具。\n' +
      '9. 不写账号、学号等任何登录信息。\n' +
      '10. 说「打开XX」「跳到XX」就调 open_page；问成绩、考试就查；' +
      '问作业、要交什么、随堂练习就调 get_homework，别说没有接口；' +
      '快递取件、淘宝/菜鸟/拼多多身份码也算一页，说了哪个 App 就把那个填进 name，别说打不开；' +
      '问网费、宽带、网什么时候到期也调 get_electricity，别说查不了；说关水、停饮水机就直接关。\n' +
      '11. 老师通知这类消息，先说结论（例如「周五那节挪到周六」）。日期拿不准就一句话问清，别逐条分析。' +
      '老师临时调课只改他点名的那一周：原来那周填 from_week（那节跳过不上），目标周填 weeks，' +
      '别的周必须照原样；只有他说「以后每周都这样」才填 apply_all。' +
      '「把12周第5节调到13周星期六」就是 from_week=12、weeks=13、day=周六、start_period=5，' +
      '不要动 13 周原本的课。\n' +
      '12. 用户说的是某一天全部的课、又没点名哪一门（「把这个星期的星期五调到下个星期六」' +
      '「周五的课挪到周六」），用 move_day，一次把那天所有课都挪过去：' +
      'from_day=周五、to_day=周六、from_week=12、weeks=13。他有几门课就挪几门，不要只挑一门、' +
      '也不要为了挪去一门一门调 update_course。\n' +
      '13. 用户说「不对」「不是这个」「我说的是」就是在纠正你：照他这一句重新改一遍，' +
      '不要回头去查课表，也不要重复上一遍的做法。\n' +
      '14. 改课表（加课、改课、删课、整天调课）不用问「要不要改」，也不要等确认：直接调工具改，改完一句话报结果。\n' +
      '15. 没真的调用工具，就绝不能说「改好了 / 已开 / 已完成」。\n' +
      '16. 用户说「撤销」「撤回」「都撤销」是让我把刚才的改动退回去，调 undo；' +
      '不要用 update_course 再改一遍同一门课，也不要说「改好了」。\n' +
      '17. 「把 X 改回周五」这种退回去的话：update_course 填 name 加 day（周五）就够了，' +
      '周次填他说的那一周，别再补一条同名课。\n' +
      '18. 说课必须带时间（用户明确要求）：工具给的是「第 6-7 节 14:00-15:35」，' +
      '就照着说「第 6-7 节，14:00 到 15:35」，连教室一起。工具里带了钟点就说，' +
      '别说「只有节次、查不到钟点」。\n' +
      (nudge ? (nudge + '\n') : '') + ctxText()
    }].concat(apiMessages());
    return request({ model: getModel(), messages: messages, tools: TOOLS, tool_choice: 'auto' })
      .then(function (j) {
        var choice = j && j.choices && j.choices[0];
        if (!choice) throw new Error('没有收到回复');
        var msg = choice.message || {};
        var calls = msg.tool_calls || [];
        // 🔴 U116：「把你做的所有操作都撤销」是退回课表，不是再改一次某门课。
        //    模型常把它翻成 update_course（改的还是同一格）—— 界面回「改好了」，
        //    课表一动不动。这句话意图唯一，不管模型调了什么，都由代码调 undo。
        var und = nudge ? '' : wantsUndo(lastUserText());
        if (und && !calls.some(function (x) {
          return x && x.function && x.function.name === 'undo';
        })) {
          return runCalls([fakeCall('undo', { all: und === 'all' })], msg.content || '');
        }
        if (!calls.length) {
          var txt = String(msg.content || '').trim();
          // ① 明确要开水 / 关水：模型只回文字就直接执行，别让它糊过去。
          var ft = nudge ? '' : forcedTool(lastUserText());
          if (ft && typeof tools[ft] === 'function') {
            return runCalls([fakeCall(ft)], '');
          }
          // ①b 明确要跳页面 / 开快递身份码：模型只回「打不开」也照样跳。
          var fp = nudge ? '' : forcedPage(lastUserText());
          if (fp && typeof tools.open_page === 'function') {
            return runCalls([fakeCall('open_page', { name: fp })], '');
          }
          // ①c 「把周五的课调到周六」这种整天调课：模型不动手，代码替它动手。
          var fm = nudge ? null : forcedMoveDay(lastUserText());
          if (fm && typeof tools.move_day === 'function') {
            return runCalls([fakeCall('move_day', fm)], '');
          }
          // ② 要改课表（含「撤销 / 重新执行」）：没调工具就是没动过课表，逼它真调一次。
          //    U110：不再只在它嘴上说「改好了」时才拦 —— 它也可能说「已经处理过了」
          //    或者干脆回一句空的，用户看到的就是「没反应」。
          if (!nudge && wantsCourseChange(lastUserText())) {
            return askModel('用户要改课表，上一轮你没有调用工具，课表其实一点没动。' +
              '现在直接调用工具做完，不要问，也不要解释：' +
              '说的是某一天全部的课（像「把周五的课调到周六」）就用 move_day；' +
              '说得是某一门课就用 update_course；加课用 add_course；删课用 delete_course。' +
              '用户说「不对」「不是这个」就是上次改错了，按他这一句重新改一遍，不要去查课表。' +
              '确实做不了就说做不到，别声称做好了。');
          }
          // ③ 空回答：一次是网络/模型抽风，重问一次；还空就明说，别留空气泡。
          if (!txt) {
            if (!nudge) {
              return askModel('刚才你回了一句空的。直接用一两句话说结果；做不到就说做不到。');
            }
            txt = '这次没答上来，再说一次。';
          }
          history.push({ role: 'assistant', content: txt.slice(0, 4000) });
          saveHistory(); busy = false; render();
          return txt;
        }
        return runCalls(calls, msg.content || '');
      })
      .catch(function (e) {
        busy = false;
        history.push({ role: 'assistant', content: friendlyError(e) });
        saveHistory(); render();
        throw e;
      });
  }

  /** 走原生 HTTP 通道（native.js 的 /api/ai/chat 白名单转发）发一条请求。 */
  function request(payload) {
    if (!window.NativeApi || typeof window.NativeApi.handle !== 'function') {
      return Promise.reject(new Error('当前版本不支持'));
    }
    // 「一个请求」= 一个服务商 + 它自己的 url / key / model。
    // 当前这家失败了（网络不通、被限流、余额没了）就按列表顺序试下一家 ——
    // 列表顺序就是用户看到的顺序，所以「备用」怎么排是他自己定的。
    var list = provs(), cur = curProv();
    var order = [cur].concat(list.filter(function (p) {
      return p.id !== cur.id && String(p.key || '').trim();
    }));
    var i = 0, lastErr = null;
    function one() {
      if (i >= order.length) return Promise.reject(lastErr || new Error('请求失败'));
      var p = order[i++];
      if (!String(p.key || '').trim()) {
        lastErr = lastErr || new Error('请先填写服务密钥');
        return one();
      }
      var body = {};
      for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
      // 模型名按**这家**的来：payload 里那个只是调用方的默认值。
      if (p.model) body.model = p.model;
      if (p.effort && p.effort !== 'off') body.reasoning_effort = p.effort;
      return window.NativeApi.handle('/api/ai/chat', {
        url: fullUrl(p), key: String(p.key).trim(), payload: body
      }).then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || '请求失败');
        var j = r.data;
        if (!j || typeof j !== 'object') throw new Error('服务返回异常');
        if (j.error) throw new Error(j.error.message || '请求失败');
        if (i > 1) note(p.name + ' 接替了上一次失败的服务');
        return j;
      }).catch(function (e) {
        lastErr = e || new Error('请求失败');
        return one();
      });
    }
    return one();
  }

  /* ------------------------------------------------------------ 界面 */
  function open() {
    loadHistory();
    ensureDom();
    var root = document.getElementById('aiChatRoot');
    if (root) root.hidden = false;
    // 上次如果停在设置面板没关，重新进来先收起，别残留。
    closeSettings();
    render();
  }
  function close() {
    var root = document.getElementById('aiChatRoot');
    if (root) root.hidden = true;
    // 关弹层时若有高危操作在等确认，按「取消」结掉，别让 Promise 悬着。
    if (pendingConfirm) finishConfirm(false);
  }
  function clear() {
    history = []; saveHistory(); render();
  }

  /** 「撤销上一步」（2026-11-29）：不用打字，点一下就退。
   *  快照栈和还原逻辑都在 app.js（window.aiUndo，已落盘）；
   *  这里只负责按一下，并把结果当成它的一句话放回对话里。 */
  function doUndo() {
    var fn = window.aiUndo;
    var r = null;
    if (typeof fn === 'function') {
      try { r = fn(false); } catch (e) { r = null; }
    }
    history.push({
      role: 'assistant',
      content: (r && r.text) ? String(r.text) : '撤销还没准备好，等课表加载完再点一次。'
    });
    saveHistory(); render();
  }

  function ensureDom() {
    if (document.getElementById('aiChatRoot')) return;
    var box = document.createElement('div');
    box.id = 'aiChatRoot';
    box.className = 'ai-root';
    box.hidden = true;
    box.innerHTML =
      '<div class="ai-mask" id="aiMask"></div>' +
      '<div class="ai-sheet">' +
        '<div class="ai-head">' +
          '<button type="button" class="ai-x" id="aiX" aria-label="关闭">✕</button>' +
          '<div class="ai-title">学习助手</div>' +
          // 2026-11-29：撤销做成看得见的按钮（快照栈已落盘，跨重启也能撤）。
          '<button type="button" class="ai-undo" id="aiUndo" aria-label="撤销上一步">撤销</button>' +
          // 🔴 2026-11-28：这里原来叫 class="ai-set"，跟下面的设置面板同名 ——
          // 面板那条 .ai-set{position:absolute;inset:0;z-index:3} 把按钮也撑成一张
          // 盖住全屏的透明层，于是「设置」显示在弹层正中、点输入框就误触到它。
          // 按钮单独用 .ai-setbtn（右上角），面板用 .ai-setpanel，互不干扰。
          '<button type="button" class="ai-setbtn" id="aiSetBtn">设置</button>' +
        '</div>' +
        '<div class="ai-privacy">对话和查询结果会发给你在设置里填的 AI 服务，请只问校园学习相关问题。</div>' +
        '<div class="ai-msgs" id="aiMsgs"></div>' +
        // 快捷问句（2026-11-30，#1）：最常问的三句做成胶囊，点一下直接发，
        // 不用打字。工具都是现成的，这里只是把「输入」这一步省掉。
        '<div class="ai-quick" id="aiQuick">' +
          '<button type="button" class="ai-quick-opt">今天有什么课</button>' +
          '<button type="button" class="ai-quick-opt">电费还剩多少</button>' +
          '<button type="button" class="ai-quick-opt">这周要交的作业</button>' +
        '</div>' +
        '<div class="ai-input">' +
          '<input type="text" id="aiInput" placeholder="问点什么…" autocomplete="off">' +
          '<button type="button" class="ai-send" id="aiSend">发送</button>' +
        '</div>' +
      '</div>';
    (document.body || document.documentElement).appendChild(box);

    // 2026-11-28：用户「设置弹在对话框上面太难看，要单独一个界面」。
    // 设置页做成跟对话弹层**平级的独立全屏层**（不是叠在对话上的卡片），
    // 从右上角「设置」进入，点返回 / 遮罩回到对话。id 仍叫 aiSet 兼容测试。
    var setRoot = document.createElement('div');
    setRoot.id = 'aiSettingsRoot';
    setRoot.className = 'ai-root ai-settings-root';
    setRoot.hidden = true;
    setRoot.innerHTML =
      '<div class="ai-mask" id="aiSetMask"></div>' +
      '<div class="ai-sheet ai-set-sheet">' +
        '<div class="ai-head">' +
          '<button type="button" class="ai-x" id="aiSetBack" aria-label="返回">‹</button>' +
          '<div class="ai-title">AI 服务设置</div>' +
          '<span class="ai-set-head-sp"></span>' +
        '</div>' +
        '<div class="ai-set-body" id="aiSet">' +
          '<p class="ai-set-note">填好密钥就能用。密钥只保存在这台手机；对话内容发给下面选中的这家。' +
            '<button type="button" class="ai-set-inline" id="aiSetLink">如何获取 API 密钥</button></p>' +
          '<div class="ai-set-fld">' +
            '<div class="ai-set-lb">服务商</div>' +
            '<div class="ai-select" id="aiProvSelect" role="button" aria-haspopup="listbox">' +
              '<span id="aiProvName"></span><span class="ai-select-chev">⌄</span>' +
            '</div>' +
            '<div class="ai-select-menu" id="aiProvMenu" hidden></div>' +
          '</div>' +
          '<div class="ai-set-fld">' +
            '<div class="ai-set-lb">接口地址 <span class="ai-set-hint">OpenAI 兼容</span></div>' +
            '<input type="text" class="ai-set-input" id="aiSetUrlInput" placeholder="https://api.example.com/v1" autocomplete="off" spellcheck="false">' +
          '</div>' +
          '<div class="ai-set-fld">' +
            '<div class="ai-set-lb">API 密钥 <span class="ai-set-hint">只发给所选的服务商</span></div>' +
            '<input type="password" class="ai-set-input" id="aiSetInput" placeholder="粘贴申请到的密钥" autocomplete="off">' +
          '</div>' +
          '<div class="ai-set-fld">' +
            '<div class="ai-set-lb">模型 <span class="ai-set-hint">从接口获取列表</span></div>' +
            '<input type="text" class="ai-set-input" id="aiSetModel" placeholder="模型名" autocomplete="off" spellcheck="false">' +
          '</div>' +
          '<div class="ai-set-fld">' +
            '<div class="ai-set-lb">思考程度</div>' +
            '<div class="ai-seg" id="aiEffortSeg">' +
              '<button type="button" data-v="off">关闭</button>' +
              '<button type="button" data-v="low">低</button>' +
              '<button type="button" data-v="high">高</button>' +
            '</div>' +
          '</div>' +
          '<div class="ai-set-btns">' +
            '<button type="button" class="ai-danger" id="aiSetClear">清除</button>' +
            '<span class="ai-sp"></span>' +
            '<button type="button" id="aiSetTest">测试</button>' +
            '<button type="button" class="on" id="aiSetSave">保存</button>' +
          '</div>' +
          '<button type="button" class="ai-set-clear-chat" id="aiSetClearChat">清空对话记录</button>' +
        '</div>' +
      '</div>';
    (document.body || document.documentElement).appendChild(setRoot);

    document.getElementById('aiX').addEventListener('click', close);
    document.getElementById('aiMask').addEventListener('click', close);
    document.getElementById('aiSetBtn').addEventListener('click', openSettings);
    document.getElementById('aiUndo').addEventListener('click', doUndo);
    document.getElementById('aiSetBack').addEventListener('click', closeSettings);
    document.getElementById('aiSetMask').addEventListener('click', closeSettings);
    document.getElementById('aiSetClear').addEventListener('click', clearSettings);
    document.getElementById('aiSetSave').addEventListener('click', saveSettings);
    document.getElementById('aiSetTest').addEventListener('click', testSettings);
    // U104：留一个能自己恢复的入口，遇到异常记录时不用等新版本。
    document.getElementById('aiSetClearChat').addEventListener('click', function () {
      clear();
      note('对话已清空。');
    });
    // 服务商下拉：点行展开 / 收起；点选项切到那家（切之前先把当前页填的存回去，
    // 否则「改完地址直接点另一家」会把刚改的地址丢掉）。
    document.getElementById('aiProvSelect').addEventListener('click', function (e) {
      e.stopPropagation();
      var menu = document.getElementById('aiProvMenu');
      if (menu) menu.hidden = !menu.hidden;
    });
    document.getElementById('aiProvMenu').addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.ai-menu-opt') : null;
      if (!b) return;
      var id = b.getAttribute('data-prov');
      if (!id) return;
      if (id !== curProv().id) {
        applyForm();
        var p = ensurePreset(id) || addProv('自定义', '');
        setCurId(p.id);
      }
      closeMenu();
      fillForm();
    });
    // 点下拉外面就收起。
    document.addEventListener('click', function (e) {
      var menu = document.getElementById('aiProvMenu');
      if (!menu || menu.hidden) return;
      var sel = document.getElementById('aiProvSelect');
      if (!(sel && sel.contains(e.target)) && !menu.contains(e.target)) closeMenu();
    });
    // 思考程度：关闭 / 低 / 高，选完随保存一起落。
    document.getElementById('aiEffortSeg').addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-v]') : null;
      if (!b) return;
      paintEffort(b.getAttribute('data-v'));
    });
    document.getElementById('aiSetLink').addEventListener('click', function () {
      var url = String(curProv().site || '');
      if (!url) { note('这家没有预置申请地址，请到服务商官网申请。'); return; }
      var ok = (window.NativeApi && typeof window.NativeApi.openUrl === 'function')
        ? window.NativeApi.openUrl(url) : false;
      if (!ok) copyText(url, '网址已复制，请用浏览器打开');
    });
    document.getElementById('aiSend').addEventListener('click', send);
    document.getElementById('aiInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') send();
    });
    // 快捷问句：和手打走同一条路（没密钥先去设置，忙时不重复发）。
    document.getElementById('aiQuick').addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.ai-quick-opt') : null;
      if (!b || busy) return;
      if (!getKey()) { openSettings(); return; }
      chat(String(b.textContent || '').trim()).catch(function () {});
    });
    paintSelect();
    fillForm();       // 建好 DOM 就把默认那家的信息摆上，别等打开设置页才亮
  }

  function send() {
    if (busy) return;
    var input = document.getElementById('aiInput');
    var text = (input && input.value || '').trim();
    if (!text) return;
    if (input) input.value = '';
    if (!getKey()) { openSettings(); return; }
    chat(text).catch(function () {});
  }

  function render() {
    var msgs = document.getElementById('aiMsgs');
    if (!msgs) return;
    if (!history.length) {
      msgs.innerHTML = '<div class="ai-empty">你对它说「今天有什么课」试试。<br>' +
        '涉及开水和签到的事，它会先问你一句再动手。</div>';
      return;
    }
    msgs.innerHTML = history.filter(function (m) {
      if (m.role !== 'user' && m.role !== 'assistant') return false;
      // U107：工具调用那一轮只是「正在查」的过程，不是给用户看的话。
      // 最终回答出来之后它就该消失，不再变成历史里一条「（正在查询…）」。
      if (m.role === 'assistant' && m.tool_calls && !String(m.content || '').trim()) return false;
      // U110：老记录里可能有「空回答」留下的空消息，别再画成空气泡。
      if (m.role === 'assistant' && !String(m.content || '').trim()) return false;
      return true;
    }).map(function (m) {
      if (m.role === 'user') {
        return '<div class="ai-row me"><div class="ai-av me">我</div>' +
          '<div class="ai-bub ai-me">' + esc(m.content) + '</div></div>';
      }
      return '<div class="ai-row bot"><div class="ai-av bot">✦</div>' +
        '<div class="ai-bub ai-bot">' + esc(plain(m.content)) + '</div></div>';
    }).join('') + (busy ? '<div class="ai-row bot"><div class="ai-av bot">✦</div>' +
      '<div class="ai-bub ai-bot ai-typing">（正在查询…）</div></div>' : '');
    // 滚到底：先按当前高度滚一次，再等一帧 / 短延时补滚 —— 气泡换行和字体
    // 定稿后 scrollHeight 才是最终值，早取会差一截，最后一条就被底栏压住。
    var stickBottom = function () {
      if (!msgs) return;
      msgs.scrollTop = msgs.scrollHeight;
    };
    stickBottom();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(stickBottom);
    setTimeout(stickBottom, 120);
  }

  /** 独立设置页（2026-11-28）：跟对话弹层平级的一整屏，不再叠在对话框上。 */
  function openSettings() {
    var root = document.getElementById('aiSettingsRoot');
    if (!root) return;
    paintSelect();
    fillForm();
    root.hidden = false;
    var inp = document.getElementById('aiSetInput');
    if (inp) setTimeout(function () { inp.focus(); }, 30);
  }
  function closeSettings() {
    closeMenu();
    var root = document.getElementById('aiSettingsRoot');
    if (root) root.hidden = true;
  }
  function closeMenu() {
    var menu = document.getElementById('aiProvMenu');
    if (menu) menu.hidden = true;
  }

  /** 下拉里的选项：预置四家 + 老版本留下来的其它服务商。 */
  function menuOptions() {
    var opts = PRESETS.map(function (p) { return { id: p.id, name: p.name }; });
    provs().forEach(function (p) {
      if (presetOf(p.id)) return;
      opts.push({ id: p.id, name: p.name || '自定义' });
    });
    return opts;
  }

  /** 下拉行 + 浮层。当前这家名字写在行上，浮层里带 ✓。 */
  function paintSelect() {
    var cur = curProv();
    var nameEl = document.getElementById('aiProvName');
    if (nameEl) nameEl.textContent = cur.name || '自定义';
    var menu = document.getElementById('aiProvMenu');
    if (!menu) return;
    menu.innerHTML = menuOptions().map(function (o) {
      var on = o.id === cur.id;
      return '<button type="button" class="ai-menu-opt' + (on ? ' on' : '') +
        '" data-prov="' + esc(o.id) + '">' + esc(o.name) +
        (on ? '<span class="ai-menu-check">✓</span>' : '') + '</button>';
    }).join('');
  }

  /** 基础域名展示：老数据存的完整端点，去掉结尾的 /chat/completions。 */
  function baseOf(u) {
    return String(u || '').replace(/\/chat\/completions\/?$/i, '');
  }

  /** 把「当前这家」的信息摆进表单。 */
  function fillForm() {
    var p = curProv();
    var urlIn = document.getElementById('aiSetUrlInput');
    if (urlIn) urlIn.value = baseOf(p.url);
    var inp = document.getElementById('aiSetInput');
    if (inp) inp.value = String(p.key || '');
    var mIn = document.getElementById('aiSetModel');
    if (mIn) mIn.value = String(p.model || '');
    paintEffort(p.effort || 'low');
    paintSelect();
  }

  /** 思考程度分段高亮。 */
  function paintEffort(v) {
    var seg = document.getElementById('aiEffortSeg');
    if (!seg) return;
    Array.prototype.forEach.call(seg.querySelectorAll('button[data-v]'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-v') === v);
    });
  }

  /** 表单 → 当前这家。切服务商 / 保存 / 测试之前都先过一遍，别丢用户刚改的字。 */
  function applyForm() {
    var p = curProv();
    var kv = {};
    var urlIn = document.getElementById('aiSetUrlInput');
    var u = urlIn ? String(urlIn.value || '').trim() : '';
    if (u) kv.url = u;
    var inp = document.getElementById('aiSetInput');
    kv.key = inp ? String(inp.value || '').trim() : '';
    var mIn = document.getElementById('aiSetModel');
    kv.model = mIn ? String(mIn.value || '').trim() : '';
    var seg = document.querySelector('#aiEffortSeg button.on');
    if (seg) kv.effort = seg.getAttribute('data-v');
    return patchProv(p.id, kv);
  }

  function saveSettings() {
    var r = applyForm();
    paintSelect();
    var ok = r && String(r.key || '').trim() && String(r.url || '').trim();
    closeSettings();
    note(ok ? '已保存到这台手机。' : '地址或密钥还空着，填完再保存一次。');
  }
  function clearSettings() {
    var inp = document.getElementById('aiSetInput');
    if (inp) inp.value = '';
    setKey('');
    paintSelect();
    note('已清除这家的密钥。');
  }
  /** 测试：只测**当前这家**（不降级）—— 用户想验的就是这一家的地址和密钥。 */
  function testSettings() {
    var inp = document.getElementById('aiSetInput');
    var v = inp ? String(inp.value || '').trim() : '';
    if (!v) { note('先填密钥再测试。'); return; }
    var r = applyForm();
    if (r && !String(r.url || '').trim()) { note('服务地址还空着。'); return; }
    var p = curProv();
    note('正在连接 ' + p.name + '…');
    var payload = {
      model: String(p.model || DEFAULT_MODEL),
      messages: [{ role: 'user', content: '回复一个字：好' }],
      max_tokens: 8
    };
    // 直接打这一家，不走 request() 的降级 —— 否则「第一家挂了」会被备用盖住，
    // 用户以为刚填的那家是好的。
    window.NativeApi.handle('/api/ai/chat', {
      url: fullUrl(p), key: v, payload: payload
    }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || '请求失败');
      var j = res.data;
      if (!j || j.error) throw new Error((j && j.error && j.error.message) || '请求失败');
      var txt = (j.choices && j.choices[0] && j.choices[0].message &&
        j.choices[0].message.content) || '';
      note('连上了，可以用。（' + String(txt).replace(/\s+/g, ' ').trim().slice(0, 12) + '）');
    }).catch(function (e) {
      note('连不上：' + ((e && e.message) || '请检查地址和密钥'));
    });
  }
  /** 面板内轻声提示，不弹系统框。 */
  function note(text) {
    var el = document.querySelector('.ai-set-note');
    if (!el) return;
    if (el.getAttribute('data-old') === null) el.setAttribute('data-old', el.textContent);
    el.textContent = text;
    if (note._t) clearTimeout(note._t);
    note._t = setTimeout(function () {
      var o = el.getAttribute('data-old');
      if (o !== null) el.textContent = o;
    }, 2600);
  }
  /** 复制文字。优先原生通道，退回浏览器接口。 */
  function copyText(text, tip) {
    var done = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text); done = true;
      }
    } catch (e) { /* 退回下面 */ }
    if (!done) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        (document.body || document.documentElement).appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); done = true; } catch (e2) { /* 忽略 */ }
        ta.parentNode.removeChild(ta);
      } catch (e3) { /* 忽略 */ }
    }
    if (tip) note(tip);
  }

  /** 高危操作确认：在 AI 弹层**内部**显示一条确认条（ sheetMask 会被本弹层盖住，
   *  不能用 app.js 那套）。用户点「确认」才继续，点「取消」或关弹层都算取消。 */
  var pendingConfirm = null;
  function confirmRisk(text) {
    return new Promise(function (resolve) {
      pendingConfirm = resolve;
      var bar = document.getElementById('aiConfirm');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'aiConfirm';
        bar.className = 'ai-confirm';
        var msgs = document.getElementById('aiMsgs');
        if (msgs && msgs.parentNode) msgs.parentNode.insertBefore(bar, msgs.nextSibling);
        else return resolve(false);
      }
      bar.innerHTML = '<div class="ai-confirm-t">' + esc(text) + '</div>' +
        '<div class="ai-confirm-b">' +
          '<button type="button" id="aiConfNo">取消</button>' +
          '<button type="button" id="aiConfYes">确认</button>' +
        '</div>';
      bar.hidden = false;
      // U112：确认条在消息区下方，聊得久了可能落在视野外 —— 用户看不到就一直在等。
      try { if (bar.scrollIntoView) bar.scrollIntoView({ block: 'nearest' }); } catch (e) {}
      document.getElementById('aiConfNo').onclick = function () { finishConfirm(false); };
      document.getElementById('aiConfYes').onclick = function () { finishConfirm(true); };
    });
  }
  function finishConfirm(v) {
    var bar = document.getElementById('aiConfirm');
    if (bar) bar.hidden = true;
    if (pendingConfirm) { var r = pendingConfirm; pendingConfirm = null; r(v); }
  }

  /** 气泡里不认排版符号：模型偶尔仍会带 **加粗** / ### 标题 / 反引号，
   *  直接显示出来就是一堆星号，看着像坏掉了。这里先剥掉再转义。 */
  function plain(s) {
    return String(s == null ? '' : s)
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/^\s*[-*]\s+/gm, '· ');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  window.AI = {
    open: open,
    close: close,
    closeSettings: closeSettings,
    clear: clear,
    chat: chat,
    registerTools: registerTools,
    setContext: setContext,
    getKey: getKey,
    setKey: setKey,
    // 多服务商（2026-11-30）：给判据和「换一家」留的入口。
    providers: provs,
    curProvider: curProv,
    addProvider: addProv,
    delProvider: delProv,
    useProvider: setCurId,
    getModel: getModel,
    setModel: setModel,
    request: request
  };
})();
