"""把 plugins/ 下指定的插件打成「随包预装」（build 时跑）。

产物 web/builtin_plugins.js：

    window.__BUILTIN_PLUGINS__ = { "study-ui": { name, tag, ver, code, src } };

app.js 的 pluginBootBuiltin() 开机读它、装进「已装插件」表 —— 于是装上 App
就有效果，用户在「我的 → 插件」里也能看到、也能卸。

为什么要预装：插件市场是从远端清单装的，而这一版要「下载完就换界面」，
不能等上架。预装的插件照样能在本机卸载，卸过之后不会再自己回来。

用法：
    python tools/embed_builtin.py                 # 预装 BUILTIN 里列的插件
    python tools/embed_builtin.py --only study-ui # 只装一个
    python tools/embed_builtin.py --clear         # 清空（正式发版想留空就它）
"""
import glob
import io
import re
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "web", "builtin_plugins.js")

# 要预装的插件 id。以后想预装别的，往这里加一行。
# 2026-12-02 正式版 1.0.9：全部撤空。
#   千恋万花按用户拍板「只带 Java 接口、不上传插件本体」——
#   Cg*.java / AndroidCg 桥 / Manifest 组件 / jxufe.cn 白名单都编译进 APK，
#   但界面插件不随包预装、不进市场，装上正式包看不到那张卡片。
#   将来要发插件本体时，才把 game-qlwh 加回这里 + 重新生成 builtin_plugins.js。
BUILTIN = []

HEAD = """/* 自动生成，别手改 —— 改插件后重跑 tools/embed_builtin.py
 * 这里列的是**随包预装**的插件：装上 App 就有，卸载后不会再回来。
 */
"""


def newest(pid):
    files = [p for p in glob.glob(os.path.join(ROOT, "plugins", pid, "*.js"))
             if os.path.basename(p)[0].isdigit()]
    if not files:
        return None
    return sorted(files)[-1]


def meta_of(pid, src):
    """从文件头的 @name / @tag 里取名字（取不到就用 id）。

    🔴 不能只看 `* @name` —— 第一行是 `/* @name 学习界面`，前面带 `/*`。
       用正则匹配「行里出现 @name 后面那串」才两种写法都吃得到。
    """
    name, tag = pid, "插件"
    for line in src.split("\n")[:8]:
        t = line.strip()
        m = re.search(r"@name\s+(.+?)\s*$", t)
        if m and name == pid:
            name = m.group(1).strip()
        m2 = re.search(r"@tag\s+(.+?)\s*$", t)
        if m2 and tag == "插件":
            tag = m2.group(1).strip()
        if t == "*/":
            break
    return name, tag


def main():
    if "--clear" in sys.argv:
        with io.open(OUT, "w", encoding="utf-8", newline="\n") as f:
            f.write(HEAD + "window.__BUILTIN_PLUGINS__ = {};\n")
        print("已清空 " + OUT)
        return

    only = None
    if "--only" in sys.argv:
        i = sys.argv.index("--only")
        only = sys.argv[i + 1] if i + 1 < len(sys.argv) else None

    ids = [only] if only else BUILTIN
    pack = {}
    for pid in ids:
        src_path = newest(pid)
        if not src_path:
            print("跳过 %s（plugins/%s 下没有版本文件）" % (pid, pid))
            continue
        with io.open(src_path, encoding="utf-8") as f:
            src = f.read()
        name, tag = meta_of(pid, src)
        ver = os.path.basename(src_path)[:-3]
        pack[pid] = {"name": name, "tag": tag, "ver": ver, "code": 1, "src": src}
        print("预装 %s v%s（%d 字符）← %s" % (pid, ver, len(src), os.path.basename(src_path)))

    with io.open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(HEAD)
        f.write("window.__BUILTIN_PLUGINS__ = ")
        f.write(json.dumps(pack, ensure_ascii=False))
        f.write(";\n")
    print("已写入 " + OUT)


if __name__ == "__main__":
    main()
