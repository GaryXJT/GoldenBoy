# 数据库与本地文件设计

状态：草案 v0.1。关联：[API](api.md) · [备份与恢复](runbook.md)。

## 持久化落点

首版没有数据库服务或远端同步。以 Electron `app.getPath("userData")` 解析的每用户私有目录为根，开发和正式版分开；实际路径以设置页显示为准。SQLite 是本地文件，不需要另外安装数据库；工作文件、截图和日志保持普通文件。

- `meta/goldenboy.sqlite`：工作区、会话、运行、审计和索引；SQLite 的 WAL/SHM 放同目录。
- `workspaces/<workspaceId>/files/`：用户和 Agent 实际工作文件；仅该区与当次私有临时区授予相应工作区进程。
- `runtime/<workspaceId>/codex/`：应用管理的 Codex 线程状态，独立于系统 Codex；只有可信运行时读写。`runtime/<workspaceId>/tmp/<runId>/` 是对应命令的有界临时区。
- `artifacts/<workspaceId>/<artifactId>.<ext>`：可信层保存的截图、有限输出及预览；命令进程不可读写，防止替换成果。`staging/` 为同卷暂存，`trash/` 为待清理区；`logs/` 为轮转诊断；`backups/` 为本地备份。
- `storage.lock`：进程互斥；不以文件存在判锁，依赖 OS 持有者锁。浏览器内存分区、临时权限和一次性令牌不写盘。系统凭据库保存 API Key，DB 只保存引用；不把明文写入文件、技术日志或备份。

目录是应用自管，不自动使用公共项目目录、网盘、共享盘或网络盘。默认 OS 用户 ACL；没有额外加密工作文件和截图的承诺。本地同账户或管理员能访问其有权访问的数据，产品不提供 OS 用户之间以外的密钥隔离。

## 表、关系与索引

以下为逻辑 schema；物理实现需有外键和状态检查。主键为 `id`（UUID），除另行标明。时间落库为 UTC epoch 毫秒；JSON 字段带 `schemaVersion`、大小上限与应用校验。名字允许重复，以 ID 区分。

- **`workspaces`**：`id, name, state, revision, created_at, updated_at, last_opened_at?`。`state = creating | ready | deleting | unavailable`；文件根由 ID 算出，不存用户输入目录。索引 `(state,last_opened_at,id)`。
- **`sessions`**：`id, workspace_id → workspaces, title, thread_id?, thread_provider?, thread_revision, created_at, updated_at`；工作区一对多会话。索引 `(workspace_id,updated_at,id)`；非空上游线程 `UNIQUE(workspace_id,thread_id)`。解绑只改当前引用，旧运行自己的上游引用不变。
- **`runs`**：`id, workspace_id, session_id, state, last_seq, upstream_thread_id?, upstream_turn_id?, policy_generation, created_at, started_at?, finished_at?, reason_code?`。组合引用确保会话与工作区匹配。索引 `(session_id,created_at,id)`；在活动状态上做 `workspace_id` 部分唯一索引，杜绝并发双启动；全局并发上限由 Coordinator 调度事务保证。
- **`messages`**：`id, workspace_id, session_id, run_id?, role, status, body, created_at, updated_at`。复合外键确保 run 和 session 一致。索引 `(session_id,created_at,id)` 和 `(run_id,created_at,id)`。流式回复允许 `partial`；正常完成变 `complete`，异常时保留持久化正文并变 `interrupted`。
- **`run_events`**：主键 `(run_id,seq)`，另有 `type,occurred_at,payload_version,payload_json`。运行一对多事件；高水位 `runs.last_seq` 同一事务更新。按 run 主键范围读取和补播，不用 OFFSET 扫描历史；`created_at` 同值以 ID/seq 打破平手。不通过诊断日志保留会话文本。
- **`actions`**：`id, run_id, origin, tool, upstream_call_id?, target_summary, args_digest, revision, state, result_code?, started_at?, ended_at?`；日志摘要遮蔽敏感内容，存摘要不存可重放的完整动作。索引 `(run_id,started_at,id)`，`UNIQUE(run_id,origin,upstream_call_id)`（非空适用）。
- **`approvals`**：`id, run_id, action_id, action_revision, policy_generation, state, created_at, expires_at, decided_at?, decision_origin?`；组合外键确保动作在同运行；同动作修订 `UNIQUE(action_id,action_revision)`，索引 `(run_id,state,expires_at)`。令牌只在内存；重启撤销待审批，已批准未执行的动作不得恢复。
- **`artifacts`**：`id, workspace_id, run_id?, action_id?, kind, storage_key, filename, mime, size_bytes, sha256, width?, height?, source_summary?, status, created_at`；`storage_key` 唯一且服务端生成，复合外键保证 run/action 同工作区。`status = pending | ready | missing | deleting`；索引 `(workspace_id,created_at,id)`、`(run_id,created_at,id)`。二进制不进 SQLite。
- **`simulator_leases`**：`id, workspace_id, run_id, device_key, state, created_at, updated_at, expires_at?`；`state = starting | owned | releasing | released | needs_review`；设备活动租约部分唯一，`needs_review` 仍占位，防止盲目再认领。来源不明的启动不自动关机。
- **`jobs`**：`id, workspace_id?, kind, state, manifest_json, error_code?, created_at, updated_at`；用于导入/导出/删除、备份、暂存恢复等文件层维护。删除工作区后保留可短期查询的墓碑作业，不级联掉恢复线索；索引 `(state,updated_at,id)`。
- **`request_dedup`**：主键 `(scope,method,key)`，含 `params_digest, result_ref, created_at, expires_at`、索引 `(expires_at)`。预检拒绝含密钥字段的参数落库；凭据接口不以明文摘要做幂等。常规请求保留 7 天，活动对象对应记录不提前清除；不可重放的动作还由动作状态与审批约束保证。
- **`settings` / `schema_migrations`**：`settings` 主键 `(scope,key)`，包括主题、配额和 `credential_ref`，不包括 token 值；迁移主键 `version`，含校验摘要、执行时间和应用版本。

关系主线：工作区 → 会话 → 运行 → 事件／动作 → 审批；截图跟工作区绑定，按需指向产生它的运行与动作。复合外键所指列加对应唯一键；不可把 UI 传入的任意 ID 当作跨工作区 join 的授权。

## 事务、崩溃与维护

- Coordinator 单写；开启 `foreign_keys`、WAL、合理 `busy_timeout`；首版采用 `synchronous=FULL` 并基准验证。运行受理同事务提交用户消息、run、初始事件及幂等记录；事件落盘后广播。运行终态与消息标记同一事务。磁盘满导致无法写审计时暂停副作用动作，故障解除后再做对账。
- 成果两阶段：创建 `pending` 记录 → 同卷临时文件写完、验证尺寸/哈希并刷新 → 原子改名 → 事务标为 `ready` 并发布事件。存储崩溃后对账：可核验的 pending 文件可补完成；无法核验标 missing；孤儿进隔离区不立即删。Reader 只对 `ready` 提供内容，发现缺失更新为 `missing` 并报告。
- 导入按文件写入临时位后原子改名，返回逐项结果，不覆盖同名文件；导出需无活动写入，复制一致快照并按 manifest 标注跳过内容。导出重名由系统对话框及应用显式确认，命令不能代用户导出。删除：持久标记 `deleting` → 拒绝新操作并释放视图资源 → 同卷移动片区到 trash → 删除关联记录 → 重试清理 trash。重启继续清理任务；不复活部分删除的工作区。
- 业务历史、审批审计和成果默认保留至用户删除；不静默删除。诊断本地默认轮转 14 天或 100 MiB（先到者）；未关联临时件默认 24 小时后可清理，必须避开活动租约。默认成果软阈值 1 GiB/工作区；新成果落盘前检测容量，提示清理再继续，不自动替用户删除。历史规模超过边界后只做增量正文压缩或旧游标失效，保留审计和最终消息。
- 数据版本前向迁移，执行前创建一致备份；同版本启动重复无副作用。应用禁止用旧二进制直接打开更新的 DB。备份用 SQLite Online Backup API 等一致快照，不能热复制主文件忽略 WAL；工作区文件与成果另外纳入受控快照清单，含哈希、schema 版本和备份覆盖范围。普通导出不等于备份，备份不含凭据、浏览器会话和临时文件；线程状态仅备份已核验的白名单文件。
- 恢复不原位覆盖：用户确认备份来源，应用在新的私有数据根检验清单、哈希和版本，拒绝越界、不安全文件类型和超大小的条目。显式切换时由可信启动层使用本地数据槽 ID 指向新根（非导入绝对路径）；原目录保留。在新根重新建互斥锁、清空凭据引用和权限状态，租约放入待核对状态。
