# 画布内容节点

参考 [basketikun/infinite-canvas 多格式渲染器](https://github.com/basketikun/infinite-canvas/tree/1eff1c64671eeb46873b4ae859f7dcc17b028899/plugins/multi-format-renderer)，功能内置在画布中，无需安装插件。

## 操作

在画布底栏选择「添加节点 → 内容」，也可从连线末端创建。默认使用 Markdown，选中节点后可在工具栏切换 HTML、Markdown、SVG。切换格式保留原文，不会转换源码或调用模型。

节点内显示静态预览。通过「源码」打开下方的编辑器，放大后可在源码和预览间切换。有效编辑进入画布自动保存和撤销历史。校验未通过时，编辑器显示未保存提示，画布保留上次通过校验的内容。复制和下载均使用原文，扩展名分别为 .html、.md 和 .svg。

## 上下游和项目

- 文字、脚本和其他内容节点可以作为上游。预览中的 `{{input}}` 按连线顺序汇总上游文本，段落之间留一空行。HTML 和 SVG 仅在文字位置插入，不改写属性和样式。
- 下游接收原始源码，按文字引用编号。模板在预览时展开，复制、下载、传给下游时保留占位符。
- 类型为 `document`，格式字段为 `document_format`，源码字段为 `document_source`。单节点源码上限为 256 KiB，按 UTF-8 字节计算。画布总大小和 Agent 工具参数仍受现有上限约束。
- 复制节点、复制画布和项目 ZIP 保留格式和源码。只读分享包含源码和预览，分享前请确认内容可公开。
- Agent 和本机 MCP 复用现有工具。创建时向 `create_text_node` 传入 `documentFormat` 和 `content`，用 `get_node` 获取 `documentFormat`、`documentSource`，通过 `update_node` 修改这两个字段。内容节点不支持媒体附件、脚本分镜绑定和生成参数。

## 预览边界

- HTML 与 SVG 共用[静态内容允许列表](../internal/service/canvas_content_policy.json)。前端通过 parse5 离线解析，服务端通过 Go HTML 解析器校验。交互元素、事件属性、表单和外部资源不在支持范围内。
- HTML 通过独立的沙箱 iframe 和内容安全策略显示。SVG 用图片预览，不插入主页面 DOM。Markdown 复用消息组件，禁用原始 HTML，链接和图片仅显示文本。
- 下载的源码文件在站外打开时不受本站预览沙箱保护。

## 回归验证

- [服务端校验、复制、分享及 Agent 工具](../internal/service/canvas_content_test.go)
- [模板、连线、剪贴板和历史](../web/tests/canvas-content.test.mjs)
- [项目 ZIP 往返](../web/tests/canvas-project-transfer.test.mjs)
- [桌面和窄屏浏览器验证](../web/tests/canvas-content-browser.mjs)
