# InkTrail · 页边批注

读技术文章时，选中一段论证或几行代码，在 Chrome 侧边栏记下疑问。读完导出 Markdown，把正文、摘录和问题一起交给 Codex 或其他 AI。

**Chrome 116+ · Manifest V3 · 本机存储 · MITNC-1.1 · 零运行时依赖**

[**下载 Chrome 插件 v1.0.1**](https://raw.githubusercontent.com/nanxue2023/inktrail-notes/e15c859eb73ecc64c67e607f5fbcd6814518adda/v1.0.1/InkTrail-1.0.1-Chrome.zip) · [发布说明与校验值](https://github.com/nanxue2023/inktrail-notes/releases/latest) · [隐私说明](PRIVACY.md)

<p>
  <img src="docs/editor.png" width="31%" alt="给 Go 代码添加批注">
  <img src="docs/notes.png" width="31%" alt="三种颜色的批注卡片">
  <img src="docs/preview.png" width="31%" alt="可编辑的 Markdown 导出预览">
</p>

## 安装

1. 下载并解压 Chrome 安装包，或直接使用源码中的 `extension/` 目录。无需构建。
2. 打开 `chrome://extensions/`，开启右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」，选中**直接包含 `manifest.json` 的文件夹**。
4. 在 Chrome 的扩展程序菜单中固定 InkTrail。保留安装目录，更新时在同一路径替换文件并重新加载。

## 读一篇文章

- **开始阅读**　打开普通网页，点击工具栏里的 InkTrail 图标。新标签页或跨站后请再点一次。若当前页面受限，侧栏会给出提示。
- **选文批注**　拖选正文或代码，选择杏黄、薄荷绿或丁香紫。输入问题，按 Ctrl / ⌘ + Enter 保存，也可留空只高亮。
- **回到上下文**　点击卡片里的摘录定位原文。重新打开文章并启用侧栏时，插件尝试按选文、位置和上下文指纹恢复高亮。找不到时，卡片保留并提示「未定位」。
- **导出讨论稿**　点击「导出 Markdown」。默认含正文、已保存的批注和一段可选的讨论提示。可取消正文仅导出摘录与批注。检查预览，移除隐私信息，复制或保存 `.md` 文件，再自行分享。
- **回看旧笔记**　右上角的批注库可按标题、选文和笔记搜索，支持导出与整篇删除。完整正文需要回到原网页提取。

例如，可以在导出的讨论提示中写下：

> 请逐条回应我的问题。第 2 条里，单进程合并请求能否防止跨实例的缓存击穿？请用一个最小的并发时序说明，并标出你额外引入的假设。

## 隐私与适用范围

插件没有后端、遥测、外部字体、AI 接口或全站常驻脚本。批注存放在当前浏览器配置的本地扩展存储中。默认不导出来源网址，手动开启后只附带来源和路径。**这不能保证正文已经脱敏。** 分享前请检查预览，特别是内部文档、个人主页、代码和日志。详见 [隐私说明](PRIVACY.md)。

- 支持普通 HTTP(S) 页面的顶层文档。Chrome 内部页面、扩展商店、PDF 阅读器、跨框架选区、画布及封闭 Shadow DOM 不在支持范围内。
- 正文提取优先识别文章容器，再尝试主区域或页面主体。保留常见标题、段落、代码、列表、引用和简单表格。图片仅保留替代文字，超链接仅保留可见文本。复杂布局、公式、虚拟滚动和折叠内容可能缺失，杂项也可能混入。请等文章加载完成后导出。
- 页面重排、重复文字、查询参数变化或内容更新可能影响批注定位。正文中的编号按能匹配到的内容块添加，所有已保存的批注都在文末列出。
- 单条选文最多 12,000 个字符，批注最多 20,000 个字符。关闭侧栏会丢弃未保存的编辑。卸载会清除本地数据，Markdown 导出用于阅读和讨论，不支持重新导入还原高亮。
- 请遵守原文章的授权与所属组织的分享规则。AI 可能被网页中的恶意指令误导，处理陌生文章时请避免给 AI 不必要的执行权限。

## 开发与测试

`extension/worker.js` 负责打开侧栏，`panel.js` 管理本地数据与界面，`bridge.js` 处理选区与高亮，`reader.js` 负责定位和正文解析，`model.js` 实现页面标识和 Markdown 组装。

```sh
# Node.js 22.7+，无 npm 依赖
node --test tests/model.test.mjs

# Python 3.10+，在临时浏览器配置中测试
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py

# 按固定清单在 dist/ 下生成安装包与源码包
python package.py
```

端到端测试使用支持 CDP `Extensions.triggerAction` 的新版浏览器。可设置环境变量 `CHROME` 指向 Chrome 可执行文件，`EXTENSION_PATH` 指向解压后的插件目录。测试会拦截 `example.test`，使用仓库内的合成文章，不读取日常浏览器配置。设置 `CAPTURE=1` 可重新生成示例截图。

欢迎提交最小复现和回归测试。请用虚构数据替代真实网址、私有文章、账号和批注。

## 许可证

InkTrail 采用 [MIT + No Capture 1.1](LICENSE)（`LicenseRef-MITNC-1.1`）。这是源码可用许可，不属于 OSI 认可的开源许可。NC 指 No Capture。符合条件且未被排除的使用者可以使用、修改、分发和商用，须遵守完整条款，包括保留版权声明和许可文本。第 2 条规定了特定 AI 相关主体的排除条件。该许可适用于项目本身，不改变原文章和个人笔记各自的权利归属。

[上游固定版本](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE) · [本项目许可全文](LICENSE)

## English

InkTrail is a local-first, source-available Chrome extension licensed under MITNC-1.1 for highlighting technical articles and exporting annotated Markdown. Load the unpacked `extension/` directory in Chrome 116 or later. Click the toolbar icon, select text or code, and save a note in the side panel. Review the export before sharing it with an AI assistant. The interface is in Simplified Chinese. No account, cloud sync, or API key is required.

[MIT + No Capture License (MITNC-1.1)](LICENSE)
