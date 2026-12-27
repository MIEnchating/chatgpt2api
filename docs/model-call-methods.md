# 模型调用方式

管理员在设置 → 模型配置中，通过每个文本、图片、视频、音频模型旁的配置按钮打开统一选择器。普通用户不显示模型服务、调用协议、适配器编辑与导入导出入口；即使拥有其他系统设置权限，也不能读取调用方式目录或修改模型服务配置。可以搜索名称、协议和路径，并按内置、自定义、插件来源筛选；没有安装的来源显示为空，不生成不可执行的占位条目。

文本内置四种方式：

| 方式 | 请求端点 | 认证 |
| --- | --- | --- |
| Chat Completions | `/v1/chat/completions` | Bearer |
| Responses | `/v1/responses` | Bearer |
| Messages | `/v1/messages` | `x-api-key`、`anthropic-version: 2023-06-01` |
| Gemini 原生 | `/v1beta/models/{model}:generateContent` | `x-goog-api-key` |

Gemini 流式请求使用 `:streamGenerateContent?alt=sse`。Messages、Gemini 均转换消息、系统提示词和函数工具，保留原生签名及工具历史，归一化文本、思考输出、结束原因和用量。流式请求必须收到终止事件；连接提前结束会报错，不把半段输出当作成功结果。文本任务和 Agent 按具体型号和实际调用方式提供思考等级。Messages 使用 `output_config.effort`，Gemini 使用 `generationConfig.thinkingConfig.thinkingLevel`。

## 文本思考等级

在个人设置中选择“文本思考等级偏好”。智能生成、[代码动画](motion-generation.md)、画布 Agent、文本与脚本节点、工作流及契约分析均按当前模型和实际调用协议确定可用档位。外接 Codex 直接使用连接返回的档位。

1. 优先采用当前会话或任务中手动选择且仍可用的档位。
2. 如果没有可用的手动选择，采用账号偏好。
3. 如果偏好为空或当前协议不支持该档位，采用可用列表的第一档，例如“低”或“关闭”。切换模型不会覆盖原偏好。

“关闭”表示显式关闭推理。没有可用档位的模型隐藏等级控件，请求中省略等级参数。旧记录中的 `auto` 视作未选择。模型、思考等级和生成参数保存在服务端的用户偏好及会话数据中。

## 调用方式与分组

渠道必须实际支持所选协议。选择器不会将原生请求降级为 Chat Completions。站内图片引用沿用已有的身份校验及图片转换；直接调用原生 Gemini 文本任务时，图片内容使用内联 data URL，不能把普通网页图片地址当作 Gemini 文件 URI。

管理员在“模型分组”中可以配置组内文本调用方式及图片协议/能力，分别保存于 `model_call_methods.text_groups` 和 `image_groups`。组内当前模型、后续新增模型和移入的模型动态继承；移出后停止继承。单个模型的配置优先于分组，选择“恢复分组继承”可删除单独覆盖。分组改名同步迁移配置；合并分组时已有目标组配置优先。管理员的单模型文本选择保存于 `model_call_methods.text_models`。Agent 不提供协议设置或画布级覆盖，旧画布的 Chat/Responses 和 `callMethodId` 覆盖不再应用。思考强度在输入框中按模型保存，默认流式输出，不提供单次执行上限入口。普通用户只选择模型，服务端应用管理员绑定的调用方式，并忽略用户提交或旧画布遗留的协议覆盖；未绑定时沿用文本任务 Chat、Agent Responses 的默认协议。

内置调用方式可另存为自定义配置。文本允许调整名称和同一渠道下的相对端点；图片复用已有协议与能力编辑器。自定义配置可以导出、预览导入并合并，同 ID 的导入项替换原配置；模型和分组绑定不随文件导出。最终保存由服务端严格校验，拒绝未知字段、重复 ID、错误协议及越界路径。配置文件不包含 API Key 或渠道凭据。

视频复用已发布契约、契约编辑器、版本管理以及已有插件生成和导入导出。选用其他视频契约时先打开针对当前模型的编辑稿，审核并发布后才生效；已存在的模型匹配冲突由原有契约校验处理。音频当前提供已有的 OpenAI Speech 方式。

协议字段依据官方 SDK：

- [Anthropic Message](https://github.com/anthropics/anthropic-sdk-python/blob/main/src/anthropic/types/message.py) 与 [流式事件](https://github.com/anthropics/anthropic-sdk-python/tree/main/src/anthropic/types)。
- [Google Gen AI 类型定义](https://github.com/googleapis/python-genai/blob/main/google/genai/types.py)，包括 `FunctionCall`、`FunctionResponse`、`Part.thought_signature`、`GenerateContentResponseUsageMetadata`。

验证覆盖配置持久化和非法更新、原生请求与工具历史、签名、流式完成和中断、认证请求头、用量以及浏览器选择、另存、导入导出和按模型恢复。原生通道的真实外网调用仍取决于部署者提供的渠道及有效凭据。

## 本次验证

- 管理员权限、设置保存、模型配置与 Agent 相关前端回归：233 项通过。新增浏览器验证覆盖文本选择、另存、导入导出、按模型恢复、390px 窄屏、图片协议选择和视频契约另存编辑器，截图位于 `assets/model-call-methods-20261203/`；普通用户电脑及手机界面见 `assets/model-call-methods-access-20261203/`。
- `npm run build`、`npm run lint`，以及 `internal/protocol`、`internal/config` 的完整测试和 `internal/service`、`internal/httpapi` 中相关协议、文本任务、Agent 调用回归。
- 后端开发服务继续使用 `PORT=8090 go run ./internal`，前端复用 8002 Vite 服务。没有修改实际渠道和模型配置，没有进行真实付费上游调用。

分组继承验证覆盖前后端分组算法、组内新增/移组、改名/合并、单模型覆盖和恢复，以及分组图片的实际生成/编辑调用链。管理页面截图见 `assets/model-group-methods-20261203/`。
