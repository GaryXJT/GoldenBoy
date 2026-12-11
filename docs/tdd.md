# 技术设计文档（TDD）

状态：草案 v0.1。关联：[PRD](../prd.md) · [API](api.md) · [数据](database.md) · [发布门槛](test-plan.md)。

交付顺序：优先验收 Windows 浏览器任务的完整链路；macOS 沙箱与模拟器可并行开展 POC，独立验收后交付，不作为 Windows 首发依赖。

## 架构与信任边界

- **Renderer：Electron + React + TypeScript。** 负责对话、文件列表、成果和控制 UI；无 Node 集成，开启 renderer sandbox、`contextIsolation` 和严格 CSP；只加载打包 UI。Preload 只暴露固定方法，Main 校验 schema、窗口、主框架来源和工作区绑定，不透传 `ipcRenderer`、进程、路径或 URL 打开能力。所有模型输出和网页内容均不可信；禁止渲染 HTML、脚本或模型生成的可执行组件。
- **Main：可信 Electron 适配层。** 管窗体、系统对话框、预览协议、`WebContentsView` 和用户接管；提供固定宿主能力。窗口的可见状态不是授权。任意网页不继承可信 preload，浏览器组件与主 UI 分离。
- **Coordinator：Node.js 可信子进程。** 管理工作区、运行状态、审计和审批；唯一数据库写入者。与 Main 通过继承的私有进程通道通信；不监听 HTTP 端口。按 `workspaceId → sessionId → runId` 验证引用，从服务端 ID 推导根目录；运行时策略、连接凭据和宿主动作都不接收模型提供的替代配置。
- **AgentAdapter：Node 对接 Codex。** 为每个有活动运行的工作区按需启动受管 Codex 实例；不同工作区使用独立本地线程状态目录。上游原始事件归一化， UI 和存储不依赖上游字段。未授权的 MCP、技能、连接器、项目/用户配置和自定义二进制不进入运行环境；无法确认加载隔离则禁止启动该运行。
- **Sandbox Runner：Rust 可信控制器 + 受约束子进程。** 只接受已校验的命令规格或探测请求，经私有继承管道到 Coordinator；应用自有命令和校验工具由它启动，不把 Runner 接口给模型或网页直接访问。工作区进程不继承 DB、浏览器、审批、模型代理或控制通道句柄。浏览器和模拟器在宿主侧操作，不伪装成 Rust 沙箱内的 GUI。
- **Simulator Broker：可信 Node 适配器，仅 macOS。** 组合固定的 Xcode 子命令，不执行模型拼接字符串。所有宿主工具经同一策略和审计流水线。

## Codex 接入决策

1. **SDK 可直接接入。** Node 层实现统一 `AgentAdapter`，用 `@openai/codex-sdk` 验证创建/续跑线程、流式输出、取消和分平台沙箱参数。所查 TypeScript 实现通过 `codex exec --experimental-json` 启动 CLI；不能由这里推断它提供交互式审批回调或自定义工具回调。SDK 路径作为最小集成验证，首版 UI 不暴露额外的运行时开关。
2. **首版完整客户端首选 Codex App Server。** 通过 stdio JSONL 建立单客户端会话：握手 → 创建/续接线程 → 启动/取消 turn → 消费通知或处理服务端请求。应用内浏览器/模拟器以受控工具呈现；首选 POC 以 `dynamicTools` / `item/tool/call` 测试注册、工具回调、取消和返回，属于实验接口，必须钉住版本。客户端核查上游 thread/turn 与当前运行绑定；未知请求默认拒绝或按协议返回错误。若动态工具达不到契约，候选是单工作区专用的内置 stdio MCP 适配，需证明不暴露泛用宿主 API、跨运行调用不可发生；未通过 POC 不承诺 Agent 浏览器/模拟器可用。
3. **两条执行路径不可混为一谈。** Codex 自带命令/文件动作依赖其自身 OS 沙箱能力和受控客户端配置；GoldenBoy 自有命令由 Rust Runner 强制执行相同的最低策略。上游工作目录、可写根和权限选项由 Coordinator 固定；验证内置命令、文件修改、工具重连、审批/权限升级和配置覆盖路径。不能证明有相同约束的内置能力，须禁用；不能单独禁用则不启该 Agent profile。不能假设上游自带 Shell 路由到 Rust，也不能把拒绝提示词当隔离。首版不接受 `danger-full-access`，不使用表示上游不再施加隔离的 `externalSandbox`。
4. **审批归属。** Codex 审批请求映射为应用审批；不允许扩张工作区根、外放命令网络或切换高权限模式。其他宿主工具必须走产品 Broker。模型身份或报错均不得修改权限。缺内置命令审计或可靠终止的上游路径不能发布。
5. **模型与鉴权。** `0.1.0` 默认通过 Codex 使用 DeepSeek `deepseek-flash`，定向到官方 `https://api.deepseek.com` 的 Responses 协议，无模型中转。G0 探针从进程环境 `DEEPSEEK_API_KEY` 获取凭据；正式 UI 通过平台凭据服务。仅向受信模型客户端注入凭据，不进入项目、Agent 命令环境或工具响应。配置缺失返回 `MODEL_AUTH_REQUIRED`；凭据服务不可用时可仅保存在当前进程内，关闭后需重填。不得默读宿主 Codex 登录目录。多轮状态、图片和工具调用仍需实测；DeepSeek Responses 无服务器会话续接，Codex 负责携带上下文。参考 [DeepSeek Codex 集成](https://api-docs.deepseek.com/quick_start/agent_integrations/codex/)。

## OS 沙箱与资源

最低策略：工作区 `files/` 和每次运行私有 `tmp/` 可读写；最小可执行文件和系统运行库白名单只读；进程默认无网络，不可访问其他工作区、个人资料、App 数据、Codex 私有状态、已登录浏览器、IPC 句柄、宿主设备或键鼠。净化 `HOME`、`PATH`、代理和密钥环境；句柄继承按允许列表。路径必须在打开时基于根句柄核对实际对象，拒绝越界符号链接、junction/reparse point、设备路径、ADS、硬链接、卷变化及检查后替换，不能只比较路径字符串。导入导出同样处理，避免覆盖用户文件。

- **Windows x64：** Rust POC 采用按工作区隔离的 AppContainer、最小访问 ACL、不授网络 capabilities；Job Object 管进程树、资源限额和关闭终止，子进程进入 Job 后再启动。不能将 Job Object 或普通 restricted token 单独视作文件读取/网络隔离。Codex 自带 Windows 方案以钉住版本支持的 MXC/原生策略为候选，不能切成弱约束；单独记录 Win10 19045、受支持 Win11、文件系统及企业策略探测结果。
- **macOS arm64：** Rust POC 参考 Codex 的 Seatbelt 策略能力，以最小系统只读根和显式网络/控制权限拒绝为目标；上游与 Rust 分别验收。Seatbelt 命令行入口和系统版本兼容性有风险，发布前实机验证，不把它当稳定公开 API 承诺。追踪进程组及受管后代，普通进程组覆盖不了脱离的子进程，验证独立存活及回收能力，失败时不开放相应命令功能。
- **Linux（P1）：** 参考 `bubblewrap`/user namespace + seccomp；发行版、禁用 user namespace、Wayland 和 cgroup 可用性单独评估。不要用 `chroot` 或容器标签代替验收。
- **探测与资源：** 启动和策略/版本变化后做允许/拒绝样本检查；执行前验证策略 generation，后端能力不明时返回 `SANDBOX_UNAVAILABLE`。默认单工作区一条活动运行、全局两条；受管命令 120 秒默认、600 秒上限，缓冲限量并显示截断；审批 120 秒。全局限制可在基准后改，但策略默认最小。

## 受控浏览器

基线：每工作区内存分区、生命周期内共享，退出应用清除；可见 Chromium `WebContentsView`，禁用 preload、Node、下载、外链协议、媒体/设备权限、文件选择和任意弹窗。由 Main 的窄工具集做导航、快照、滚动、动作、页面截图；浏览器引擎自带 OS sandbox 不得被构建参数禁用。可访问性 `ref` 绑定视图、导航代数和快照代数；失效后返回 `STALE_REF`，重新读页面，不重试旧点击。生产没有公开 CDP 端口，也不暴露任意 JavaScript/DevTools 方法。控制权切换由可信界面接收，不把首次接管点击发给网页；停止发新动作并等待在途动作结算，期间禁用 Agent 读取、截图和操作。交回后清空旧引用和操作许可，必要时用户可关闭页面再继续。

浏览器网络与 Shell 网络独立。HTTP(S) 公开目的地仅在受控浏览器通道可用。Agent 在每条运行首次访问新顶层 origin（含跨源重定向）需确认；一次性批准用于建立该 run 和该视图的临时 origin 访问权限，不授权点击或输入，接管或结束即失效；被动公开资源可按策略加载。使用应用控制的工作区出口做 DNS/实际连接目的地址校验，并限制 Chromium 绕过路径；导航、重定向、子资源、WebSocket、代理和 DNS 变化做回归，拒绝 loopback、私网、链路本地及非 HTTP(S) URL；拦截未支持的直连协议/通道。从网页自动动作触发请求不等同于获得新权限：Agent 点击/输入每次批准；不开放自主提交敏感或不可逆业务动作。HTTP 方法不是副作用的可靠分类；第三方网站本身可有状态变化，不承诺浏览器是外部事务的可回滚沙箱。出口无法验证时禁用联网导航，不靠提示文案兜底。

截图默认只在本机；允许模型看图时审批每张指定图，工具返回图片内容仅在经验证的上游通道。默认返回成果 ID 和尺寸、不回传原始图或可读绝对路径。接管后的凭据、密码字段、剪贴板、DOM 表单值与隐藏内容不采集；不能保证网页显式展示的内容不含隐私，用户预览并决定发送。

## iOS 模拟器

检查 `Xcode` 活动开发目录、`simctl` 可用性、runtime 和用户在设置中选定的专用测试 UDID。通过系统 `xcrun simctl` 固定子命令列举、启动、状态、截图、关闭；启停分别审批，`bootstatus` 和截图都有限时。可选打开 Simulator.app 显示界面，不将 `open` 暴露给模型；应用级租约避免多个工作区抢同一测试 UDID。设备已由外部启动时拒绝认领；崩溃重启后按持久租约和 `simctl` 状态展示，不自动关闭归属不明确的设备。不在非 macOS 触发探测命令；只在隔离的模拟器测试设备验收，不承诺完整桌面隔离。

## 运行、一致性与诊断

运行状态由 Coordinator 确认，详见 [API](api.md)。一条运行的事件序列单调，先提交后发布，流式增量批量写入；浏览器接管和审批取消立即使对应能力 token 失效。停止：冻结新动作 → 撤销待处理审批 → 请求 `turn/interrupt` 和 Broker/Runner 停止 → 超时回收受管进程并对账。不能确认的外部副作用标记 `unknown`，运行标记 `interrupted`；明确确认停止才是 `cancelled`。崩溃时保留持久化事件、对账租约、未决动作与文件，重启不重放；页面快照与批准不得跨进程复用。

关闭主窗或退出由 Main 发起同一停止流程，再销毁会话和受管进程；退出不能把任务转交给托盘或守护进程。异常退出沿用中断恢复，不把已由宿主启动且归属不明的模拟器作为普通子进程清理。

日志只记录 ID、错误码、版本、耗时、动作种类和有限脱敏诊断；不记密钥、网页内容、文件内容、截图、表单值或完整环境。关键结果可在本地事件审计中查看，敏感参数只存最小摘要或遮蔽值。工作区路径可被用户导出，不可被 Agent 通过诊断工具取得。

## POC 退出条件

从真实 Codex 运行验证文件读写、默认禁网、命令终止和上游权限不可扩张；一条 turn 中调用浏览器工具、等待确认、返回结果并取消；确认跨工作区隔离；确认真实 Win10/Win11/macOS 的支持差异和 Browser 出口可封闭；确认 Xcode 的受管设备链路。每项保留版本、复现步骤和失败原因，未通过的能力按 PRD 降级，不能把 POC 当已实现。

参考：[Codex 源码](https://github.com/openai/codex/tree/main) · [TypeScript SDK](https://developers.openai.com/codex/sdk) · [SDK CLI 包装实现](https://github.com/openai/codex/blob/main/sdk/typescript/src/exec.ts) · [App Server](https://developers.openai.com/codex/app-server) · [Codex 平台沙箱](https://developers.openai.com/codex/agent-approvals-security) · [Electron 安全](https://www.electronjs.org/docs/latest/tutorial/security) · [Windows AppContainer](https://learn.microsoft.com/en-us/windows/win32/secauthz/appcontainer-isolation) · [Apple Xcode 命令行工具](https://developer.apple.com/documentation/xcode/xcode-command-line-tool-reference)。
