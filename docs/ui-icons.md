# 全局 UI 图标

整个前端使用 `@phosphor-icons/react`，覆盖页面、导航、表单、弹窗、提示消息、聊天、画布与媒体控件。`web/components.json` 的图标库也设置为 `phosphor`，后续添加 shadcn 组件沿用同一套图标。

- 默认使用 `regular` 描边。只有应用主侧边栏（含移动端主导航）的入口图标随选中或展开状态切换为 `fill`，使用同一图案的官方变体，不对描边路径强行设置填充色。
- `web/src/components/ui/icon-style.tsx` 仅提供默认尺寸与描边，不读取控件状态。主导航通过 `NavigationIcon` 按当前路由传递选中状态，主侧边栏内的通知、任务入口按弹层状态传递；不向弹层内容传播图标状态。
- 普通按钮、开关、页签、选择器、业务侧栏、弹窗、播放器和导演台图标保持描边，不因选中或展开自动变实心。停止等固定图案的实心绘制不属于选中态切换。
- 尺寸仍由各共享控件的尺寸规格约束；主侧边栏状态不能由文字颜色或 `secondary` 外观猜测。
- 图表、画布连线、进度环与外观预览属于数据图形，保留其 SVG 表达；站点标识与用户资产也不作为功能图标替换。
- 模型厂商标识使用 `ModelProviderIcon`，由 `lib/model-providers.ts` 统一映射；本地资源位于 `web/public/providers/`，来自 MIT 许可的 `@lobehub/icons-static-svg` 1.107.0，许可证随资源保留。品牌标识保留原色，单色标识在深色主题反相；功能按钮继续使用 Phosphor。
- 分组图标自动识别只读取分组名称，不读取组内模型；管理员可选择内置厂商或通用图标，选择保存在 `model_groups.icons` 中，手动配置优先，重命名时迁移、合并时保留目标分组配置。

## 输入框与常用操作

- 画布、工作流、创作台智能生成与子代理共用 `components/agent/agent-icon.ts` 导出的 `AgentIcon`（`Infinity`）。画布入口同时显示「Agent」文字。提示词优化使用 `Sparkle`。
- 添加附件、上传或替换文件、从资产中选择内容的入口靠左。参考图和附件用 `Paperclip`，文件上传用 `UploadSimple`，同时提供多种添加方式的菜单用 `PlusCircle`。
- 提示词库、创作技能、模型、参数、思考强度和发送组成右侧工具组，换行时每行靠右。提示词库用 `BookOpenText`，创作技能用 `PuzzlePiece`，参数用 `SlidersHorizontal`，设置用 `GearSix`。素材库和我的资产分别沿用导航的 `Books` 和 `Images`。
- 无限画布 Agent 的图片和视频模型用 `SlidersHorizontal`，与创作技能一起放在对话顶栏右侧的设置组。输入栏的生成模式紧跟左侧的添加按钮，显示文字和下拉箭头，菜单用勾选标记指示当前模式，三个模式均不加前置图标。
- 手动切换模型和推理强度时，共用 `Marker` 分隔提示，分别用 `Cube` 和 `Brain` 展示变更前后的值。无限画布、创作台和代码动画将每次变更记在当时的聊天回合之后，随消息滚动，不计入模型上下文。无聊天记录的表单保留即时提示。
- 发送用 `ArrowUp`，加入消息队列用 `ListPlus`，取消发送用 `X`，暂停和继续用 `PauseCircle` 与 `PlayCircle`，停止生成用实心 `Square`。重试或刷新用 `ArrowClockwise`，重置用 `ArrowCounterClockwise`，复用提示词用 `Quotes`。
- 画布引用、附件和结果复用 `canvas-node-icons.ts` 的 `nodeMeta`。普通音频用 `Waveform`，配乐用 `MusicNotes`，单张图片用 `ImageSquare`，视频用 `VideoCamera`。

## 第三方界面

3D 导演台是独立的预构建应用。`node web/scripts/update-director-icons.mjs` 从安装的 Phosphor 包生成全部 39 个图标的描边路径，只替换图标工厂及图标定义，保留场景与消息桥接代码。`--check` 验证产物可重复生成。许可证保留在导演台目录。

视频播放器采用 Video.js 官方建议的本地皮肤源码方式。`node web/scripts/update-video-skin.mjs` 从当前安装版本的 source map 恢复皮肤文件到 `web/src/components/videojs`，沿用官方布局、键盘、菜单和播放器组件，仅将图标替换为 Phosphor，将加载状态复用共享 Spinner。`--check` 验证源码与当前依赖一致。Apache-2.0 许可证随源码保存。更新依赖时需重新生成并检查交互。

## 验证

- `web/tests/architecture-boundaries.test.mjs` 扫描全量源码，禁止其他图标库和新增自绘功能图标。
- `web/tests/icon-style-browser.mjs` 在真实 Vite 页面验证浅色/深色、主导航图标切换、其他控件选中或展开后保持描边、播放器操作及导演台切换。使用隔离浏览器和本地生成的短视频，不访问真实用户媒体或发起模型请求。
- 图标修改仍执行前端构建、lint 和受影响回归；截图保存在 `assets/`。
