# 内置创作模块

管理员在「角色权限 → 菜单访问」中勾选父菜单，再按角色勾选可用模块并保存。普通用户从原来的画布和创作台进入。角色文档没有设置限制时，所有内置模块默认开放，仍沿用原有菜单与 API 权限。管理员拥有全部模块权限。

| 父菜单 | 子项 | 标识 | 关闭后的行为 |
| --- | --- | --- | --- |
| 无限画布 | 内容节点 | `document` | 不可新增或编辑源码与格式，保留静态预览 |
| 无限画布 | 全景图 | `panorama` | 不可新增、替换或生成全景图，已有全景可查看，普通图片仍可导入 |
| 无限画布 | 导演台 | `director` | 不可新增或打开场景编辑器，原场景数据保留 |
| 创作台 | 代码动画 | `motion` | 隐藏导航和历史重试，拒绝动画工作区访问和动画任务提交，已保存的成片不受影响 |

角色保存后，后续请求按新权限校验。已打开的页面在重新验证会话后更新入口，刷新可立即重新读取。关闭模块不会删除历史项目。已有受限节点可以移动、改名、缩放、分组、删除和作为已有结果引用。新增输入连线、编辑节点内容、复制节点及导入包含受限节点的项目会被拒绝。重新开放后可以继续编辑。

## 实现边界

借鉴 [infinite-canvas 的插件贡献机制](https://github.com/basketikun/infinite-canvas/tree/1eff1c64671eeb46873b4ae859f7dcc17b028899/plugins)，在编译时注册站点内置能力。站点没有插件市场、外部下载源、第三方脚本上传或用户安装入口。

- [节点定义](../web/src/app/canvas/canvas-node-specs.ts) 按 `CanvasNode["type"]` 登记名称、说明、尺寸、初始参数、编辑器及工具栏。空画布、底栏、双击和拖线菜单使用同一组可创建类型。组节点由选区生成。
- [图标](../web/src/app/canvas/canvas-node-icons.ts) 和 [渲染器](../web/src/app/canvas/canvas-node-renderers.tsx) 按类型完整映射。画布引擎处理拖动、缩放、选区等公共交互，页面为编辑器和工具栏提供当前模型、历史记录和操作回调。
- 导演台、脚本工作区和全景查看器在实际使用时加载。[代码动画入口](../web/src/app/motion/page.tsx) 校验会话后加载工作区，编辑分镜和下载工程各自按需加载。
- [前端模块目录](../web/src/lib/creation-modules.ts) 与 [服务端模块策略](../internal/service/creation_modules.go) 使用相同标识。角色创建和更新接收 `disabled_modules` 字符串数组，省略字段保留原值，空数组取消限制，非法标识拒绝保存。角色和会话使用现有存储文档，无新增表。
- 画布写入在保存前比较归一化后的节点与输入连线。业务内容变动时按画布所有者重新查角色，覆盖长时间运行的 Agent。代码动画在工作区和任务入口各自校验，普通视频仍走原有接口。限制作用于站点创作操作，静态前端资源和已有分享仍按原有规则提供。

## 回归验证

- 仓库根目录运行 `go test ./internal/service ./internal/httpapi -run 'Test(RoleModulesPersist|CreationModulePermissions)'`，覆盖旧会话、角色持久化、Agent、旧节点布局、保存、导入和动画接口。
- 在 `web/` 运行 `bun test tests/canvas-modules.test.mjs tests/route-preload.test.mjs tests/canvas-clipboard.test.mjs`。
- 复用 Vite 服务运行 `node tests/creation-modules-browser.mjs`。测试用隔离数据拦截 API，检查角色编辑、受限入口和实际加载请求。可用 `PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH` 指定本机 Playwright 与浏览器。导演台 iframe 使用空测试页，不执行场景渲染。
