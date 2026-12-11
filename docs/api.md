# API 接口文档

状态：草案 v0.1；应用协议 `v1`。关联：[架构](tdd.md) · [本地存储](database.md)。

## 协议和基本类型

- Renderer 仅使用 Preload 暴露的类型化入口。请求由 Electron `invoke` 类机制传输，事件通过绑定当前窗口的订阅通道；不启动 REST/WebSocket 服务。下文名称是稳定的逻辑方法名，实现可映射内部频道。
- 请求信封：`version: 1`、`requestId: UUID`、`method`、`params`。成功：`version`、`requestId`、`ok: true`、`result`。错误：`ok: false`、`error { code, messageKey, retryable, details? }`；固定信封其他字段照常存在。`details` 只允许契约中的字段，不能塞日志堆栈、凭据或宿主绝对路径。
- 工作区/会话/运行/动作/审批/成果均为不透明 UUID；Codex thread/turn ID 仅内部使用。时间对外用 UTC ISO 8601，大小字节，耗时毫秒。相对路径用 `/`，Resolve 时进行平台验证。列表默认 50、最大 100 项；分页游标不是权限凭据，服务端校验排序游标、资源与窗口作用域。消息正文上限基线 64 KiB，IPC JSON 信封 256 KiB；产物 bytes 不经过普通 IPC。
- `requestId` 用于追踪；重复变更用调用方生成的 `idempotencyKey: UUID`。以工作区或应用级作用域 + 方法 + key 去重；同 key 不同有效参数返回 `CONFLICT`。成功提交与幂等记录同一事务；返回任务/资源 ID，由 UI 查询后续状态。已批准的宿主动作不会因调用重试而重复执行。

## 可见能力

`system.capabilities.get()` → `platform { os, arch, version }`、`capabilities[] { key, status, reasonCode?, remediationKey?, generation }`。基线键：`agent.chat`、`workspace.exec`、`browser.control`、`ios.simulator`。状态 `checking | available | unavailable`。`browser.control` 表示浏览器 Broker 能工作，Agent 使用它还要求 `agent.chat` 及工具桥就绪。`system.diagnostics.export()` → 打开系统保存对话框，完成后返回 `saved | cancelled`。

`settings.model.get()` → `provider, authState, modelLabel?`；`settings.model.setCredential({apiKey, persistence})` → `authState`（`persistence: session | device`）；`settings.model.clearCredential()` 清除凭据与会话缓存（不删除历史）。已打开的运行被安全停止或拒绝变更；旧凭据不复用。UI/API 永不返回明文。

`settings.preferences.get()` → `{theme,reducedMotion}`；`settings.preferences.update({theme?,reducedMotion?})` → 最新偏好。`theme: system | light | dark`；`reducedMotion: system | on`，不得覆盖系统已启用的减少动态效果。

## 渲染器调用

创建、导入、导出、删除、发起运行、停止、控制权变更和审批决定均带 `idempotencyKey`，此处不逐项重复。

- **`workspace.create({name})`** → `{workspaceId, status}`。**`workspace.list({cursor?,limit?})`** → `{items,nextCursor?}`。**`workspace.open({workspaceId})`** → `{workspace, capabilities, activeRunId?}` 并更新窗口资源作用域；切走不会自动结束运行。**`workspace.close({workspaceId})`** → 关闭该窗口作用域；有活动运行返回 `CONFLICT`，与 `workspace.open` 切换视图不同。
- **`workspace.import({workspaceId})`** → Main 调用户原生文件选择器，复制后返回 `{items[], rejected[], cancelled}`；不接收 Renderer 传入宿主路径。**`workspace.export({workspaceId, includeFiles})`** → `{jobId?,cancelled}`，冻结写入或在无活动运行时启动一致导出。**`workspace.delete({workspaceId, expectedRevision})`** → `{jobId}`；先确认、拒绝活动运行、结束工具会话；具体文件清理可恢复，查询 **`maintenance.get({jobId})`** → `{state,errorCode?}`。
- **`workspace.files.list({workspaceId,parent?,cursor?,limit?})`** → `{items[{name,relativePath,type,size?,modifiedAt}],nextCursor?}`。预览需走有授权的内部资源协议，不直接 URL 打开文件；危险/不可预览格式仅可导出，文件列表不枚举私有目录。
- **`session.create({workspaceId,title?})`** → `{sessionId}`。**`session.list({workspaceId,cursor?,limit?})`** → 会话摘要。**`session.history({workspaceId,sessionId,before?,limit?})`** → 按 `(createdAt,id)` 分页返回消息及运行摘要。**`session.thread.reset({workspaceId,sessionId,expectedRevision})`** → `{sessionRevision}`，无活动运行时解绑上游线程；本地历史保留，新线程不会自动取得历史全部内容。
- **`run.start({workspaceId,sessionId,text})`** → `{runId,state:"queued"}`。`run.start` 成功不代表已成功连接 Codex；异步错误通过事件报告。**`run.get({workspaceId,runId})`** → 当前状态、最后序号、未决审批项和摘要。**`run.stop({workspaceId,runId})`** → `{runId,state}`；不静默开始新运行。
- **`run.events.list({workspaceId,runId,afterSeq,limit?})`** → `{events,lastSeq,hasMore}`；游标过期返回 `CURSOR_EXPIRED`，可取快照。**`run.subscribe({workspaceId,runId,afterSeq})`** → `{subscriptionId, highWatermark}`；**`run.unsubscribe({subscriptionId})`** → 空成功。
- **`approval.decide({workspaceId,runId,approvalId,actionRevision,decision})`** → `{approvalId,state}`，`decision: allow_once | deny`。已显示的操作摘要与服务器动作摘要一致才批准；超时、目标变化或运行结束后审批为过期，不存在重新激活。相同幂等请求返回原值，不同决定返回冲突。
- **`browser.attach({workspaceId})`** → `{viewId,state,owner,origin?}`，挂载工作区已有或新建的受管视图。**`browser.control.set({workspaceId,viewId,owner})`** → `{owner,generation}`，`owner: user | agent`，服务器等待安全交接完成再确认。**`browser.navigateUser({workspaceId,viewId,url})`** → `{navigationId}`；需用户控制权，仍受出口和协议策略。更换标签或导航都更新 `generation`。**`browser.captureUser({workspaceId,viewId})`** → `{artifactId}`，用户主动保存当前受管页面；不外发、不授权 Agent 读取接管状态。
- **`artifact.list({workspaceId,runId?,cursor?,limit?})`** → 成果摘要与游标。**`artifact.open({workspaceId,artifactId})`** → `{previewUrl,expiresAt,mime}`，短期、仅本窗口的应用资源 URL；服务端按 ID 查记录和路径，禁用 `file://` 和执行型 MIME。**`artifact.export({workspaceId,artifactId})`** → `{saved,cancelled}`，Main 打开系统保存对话框。
- **`simulator.devices.list()`** → `{devices[{deviceId,name,runtime,state,managed}]}`，只在支持的 macOS 查询。**`simulator.devices.setManaged({deviceId,managed,idempotencyKey})`** → `{deviceId,managed}`，用户从设置页勾选；拒绝更改正在运行或有租约的设备。**`simulator.leases.list({workspaceId})`** → 本工作区受管实例和状态；不返回原始 `simctl` 命令能力。
- **`storage.backup.create({idempotencyKey})`** → `{jobId?,cancelled}`，原生对话框选目标，验证无活动作业后创建完整应用数据快照。**`storage.restore.stage({idempotencyKey})`** → `{jobId?,cancelled}`，从用户选择的备份验证后暂存到新的私有数据根。**`storage.restore.activate({jobId,idempotencyKey})`** → `{restartRequired}`，在明确确认和无活动运行后切换；旧目录保留，不接受 Renderer 提供的绝对路径。进度用 `maintenance.get`。

工作区切换会释放旧窗口订阅和预览能力，由应用级只读摘要更新左栏的运行状态；工作区实时资源订阅不被其他窗口继承。

## 事件、状态机与重连

- 持久事件：`{ seq, workspaceId, sessionId, runId, type, at, payload }`，单 run 从 1 单调递增，`seq` 为安全整数。`run.state` 返回 `state, reasonCode?`；`message.delta` 返回 `messageId, offset, text`（offset 为 UTF-8 字节偏移，由客户端按消息顺序拼接）；`message.final` 对应持久消息可重新读取；`tool.started`/`tool.finished` 返回 `actionId,tool,targetSummary,status?`；`approval.requested`/`approval.resolved` 返回 `approvalId,actionRevision,actionSummary,expiresAt,state`；`artifact.ready` 返回 `artifactId` 和元数据。`browser.ownerChanged` 归档归属变化，不记页面内容。
- 临时应用事件：`system.capabilities.changed`、`workspace.summary.changed`、`maintenance.changed` 和 `stream.resync_required` 用于刷新界面，不使用运行 `seq`。未识别的持久事件类型可跳过展示，但已处理 `seq` 仍前进，不允许触发行为。
- 开订阅前先绑定监听；服务端原子登记订阅并取高水位。客户端补读 `(afterSeq, highWatermark]`，同时缓存更晚事件，按 `seq` 合并去重。检测到缺口、队列溢出或 Coordinator 重启则停止用陈旧状态授权；重新 `run.get` / 拉历史并续订。大段增量批量持久化，终态与消息完成事件提交后才推送。
- 运行初态 `queued` → `running`；可往返 `awaiting_approval` / `waiting_user` → `running`。活动状态可转 `stopping` 或正常终结：`succeeded | failed | interrupted`；`stopping` 完成转 `cancelled` 或 `interrupted`。终态不可迁回；失败后只能开启新运行。重启后非终态转 `interrupted`，有原动作可能已执行的将结果标为 `unknown`。
- 审批 `pending → approved | denied | expired | revoked`，均只转换一次；`approved` 不表示动作已运行。动作记录 `pending → executing → succeeded | failed | cancelled | unknown`，`pending` 也可直接变 `blocked | cancelled`。因停止结果不明确的动作只做对账，不重发。审批 `actionRevision` 与一次性执行令牌绑定 run、动作摘要、当前所有权、策略 generation 和超时，动作前原子消费。

## 可信层内部契约

- **Main ↔ Coordinator**：私有进程通道，约束对称；仅 Main 能发用户决策和系统对话框结果。**Node ↔ Rust**：仅继承管道，长度上限、有版本的 NDJSON（stdout 协议、stderr 脱敏诊断）：`hello`、`probe`、`spawn`、`cancel`、`shutdown`。`spawn` 含 `jobId, workspaceToken, toolchainId, programId, args[], cwdRel, timeoutMs, policyGeneration`；不接受模型传入宿主绝对路径/任意环境变量；命令输出 `started/output/exit` 带 `jobId`，限制输出长度并标记截断。匹配序号、版本和对象；超长/损坏帧关闭通道、标记受影响任务中断。
- **Agent 工具**：`browser.open(url)`、`browser.snapshot(viewId)`、`browser.scroll(viewId, direction)`、`browser.click(viewId, ref)`、`browser.type(viewId, ref, text)`、`browser.screenshot(viewId)`、`simulator.list()`、`simulator.boot(deviceId)`、`simulator.status(leaseId)`、`simulator.screenshot(leaseId)`、`simulator.shutdown(leaseId)`、`artifact.share(artifactId)`。所有工具由绑定可信会话取得 workspace/run；`deviceId` 为已配置的受管 ID，非任意 UDID；截图返回成果摘要，`artifact.share` 单独审批后才返回图片给模型。上传、任意 JS、系统按键、原始 `simctl` 参数和 CDP 均无工具。
- **超时**：浏览器动作基线 15 s、导航 30 s；模拟器引导 180 s；审批 120 s，等待期间不计入单次工具执行超时。取消时落审计；模型和网络时限可在基准后定版，不能无限悬挂。

## 错误码

- 输入和状态：`INVALID_ARGUMENT`、`NOT_FOUND`（含越界引用）、`CONFLICT`、`BUSY`、`PROTOCOL_MISMATCH`、`CURSOR_EXPIRED`、`STALE_REF`、`APPROVAL_EXPIRED`、`USER_CONTROLLED`。
- 策略和环境：`POLICY_DENIED`、`SANDBOX_UNAVAILABLE`、`BROWSER_NETWORK_BLOCKED`、`UNSUPPORTED_PLATFORM`、`SIMULATOR_UNAVAILABLE`、`MODEL_AUTH_REQUIRED`、`MODEL_UNAVAILABLE`、`THREAD_UNAVAILABLE`。
- 执行和存储：`TIMEOUT`、`CANCELLED`、`STORAGE_FULL`、`STORAGE_UNAVAILABLE`、`ARTIFACT_MISSING`、`INTERNAL`。`retryable` 指环境修复或重新读取后可以发起明确的新请求，并不授权系统自动重试任何可能产生副作用的动作。
