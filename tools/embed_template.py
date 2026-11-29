#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 plugins/_template.js 内嵌进 web/app.js（「我也做一个」预填用）。

GitHub 新建文件页支持 `?filename=&value=`：把模板整份塞过去，作者点开就是
一份填好的骨架。App 运行时读不到仓库文件（那时还没到 GitHub），所以只能在
打包前把模板抄进 app.js 里的一个常量。

改完 plugins/_template.js 记得重跑：
    python tools/embed_template.py
"""
import io
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TPL = os.path.join(ROOT, 'plugins', '_template.js')
APP = os.path.join(ROOT, 'web', 'app.js')
BEGIN = '/* @@PLUGIN_TPL_BEGIN@@ */'
END = '/* @@PLUGIN_TPL_END@@ */'


def main():
    with io.open(TPL, encoding='utf-8', newline='') as f:
        text = f.read()
    with io.open(APP, encoding='utf-8', newline='') as f:
        src = f.read()

    i = src.find(BEGIN)
    j = src.find(END)
    if i < 0 or j < 0 or j < i:
        raise SystemExit('app.js 里找不到 @@PLUGIN_TPL_BEGIN@@ / END 标记')

    lit = json.dumps(text, ensure_ascii=False)
    block = BEGIN + '\nconst PLUGIN_TPL_TEXT = ' + lit + ';\n' + END
    out = src[:i] + block + src[j + len(END):]
    with io.open(APP, 'w', encoding='utf-8', newline='') as f:
        f.write(out)

    print('已内嵌模板：%d 字符（JSON 字面量 %d 字节）' % (len(text), len(lit)))


if __name__ == '__main__':
    main()
