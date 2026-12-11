# 构建、部署与启动

状态：已有 Windows 开发预览；候选构建、Rust Runner 和已签名安装包仍为目标流程。开发预览见 [README](../README.md)。关联：[任务](tasks.md) · [运维](runbook.md) · [版本记录](changelog.md)。

## 构建目标与依赖

- **桌面端**：Electron/React/TypeScript，开发预览使用 Node.js 24 和 npm 锁文件；发布时验证 Electron 内置 Node 的原生模块 ABI、Codex SDK 的 Node 版本要求与进程通道。不依赖全局 Electron 或 Codex。
- **原生层**：Rust stable 钉住具体版，使用 `Cargo.lock`；Windows x64 用 MSVC 构建目标与匹配 Windows SDK；macOS arm64 用对应 Apple 工具链、部署目标，签名验证真机。原生依赖含 SQLite 驱动（若使用原生模块）与 Rust helper；在发布机重建与 Electron ABI 匹配。
- **Codex**：打包与 SDK 验证结果匹配的 CLI/App Server 原生运行时和平台辅助二进制，验证散列及许可证、NOTICE 与再分发条件；不得搜索 PATH 里未知版本继续。若再分发条件或可信来源未验证，候选包停止发布，不在启动后悄悄下载替代二进制。
- **浏览器**：复用 Electron 内置 Chromium，不要求用户另装 Chrome。本地出口组件与应用同进程体系或私有子进程；禁止打开公开监听端口。若实现需要仅应用可达的回环数据端点，必须在测试中证明访问边界及不可被工作区命令调用。
- **iOS 模拟器**：只在运行 Mac 上需要完整 Xcode、正确活动开发目录、兼容 runtime 和预配置设备；安装器不代装或接管 Xcode。Windows 安装包不含模拟器组件。

## 开发环境目标命令

1. 在对应平台检出后，从锁文件安装 `npm ci`。Rust 组件引入后，在 Runner crate 目录用 `cargo build --locked`。
2. `npm run dev` 构建并启动桌面预览。先验证本地浏览器夹具；真实 DeepSeek 模型调用使用 `npm run probe:codex` 和本机测试凭据。平台和权限探测通过后才能运行 Agent 沙箱任务。
3. 运行 `npm run typecheck`、`npm test`；Rust 引入后追加 `cargo fmt --check`、`cargo clippy --locked`、`cargo test --locked`，发布候选另跑真实 App Server、OS 隔离和设备用例。
4. 后续在目标原生 runner 上生成安装包，不把开发开关、网页夹具、任意 CDP 调试开关、源码密钥和模拟服务带进发布构建。

## 发布打包与安装

- **Windows x64（首发）**：计划标准用户、每用户安装的签名安装包；采用受发布方案支持的 Authenticode 签名与时间戳，签应用和随包可执行组件。Win10 19045 只做兼容性实测，不能提前宣称支持。安装或配置不能要求用户关闭系统安全功能。
- **macOS arm64（后续）**：计划签名 DMG，Apple Developer ID、hardened runtime、签名所有嵌套 helper、提交 notarization 并 stapling，验证干净实机 Gatekeeper。是否需额外 entitlement 据 POC 最小化，不能为通过而禁用 Chromium sandbox。
- **发布清单**：版本、commit、目标 OS/架构、受支持 OS build/Xcode、Electron/Codex/SDK/Rust helper 版本及协议、schema 版本、SHA-256、签名验证信息、许可证/SBOM、已知问题、支持/不支持的能力。只发布已验收的平台构建，保留前版签名安装包。
- **分发**：首版人工下载验签，无强制自动更新；升级前应用做本地快照。签名密钥由 CI 受保护密钥服务提供，不进入仓库、日志、构建产物和普通开发机。构建物校验、签名后实机测试、发布证据归档。

## 用户首次启动与升级

1. 下载适合 OS/架构的构建，并核对来源、版本、校验和。按平台标准方式安装、启动；无需公网部署 Node 服务、Rust 守护进程或数据库。
2. 由诊断页检查本地目录可写、锁与 DB、helper/Codex 版本、OS 沙箱、浏览器出口。即使没有有效 Codex 连接，也应可打开本地历史/诊断。
3. 连接 Codex，用空白工作区完成一次文本、一条允许的工作区检查、公开页面截图；Mac 可再用测试设备做模拟器联通性检查。
4. 升级：先停止活动运行，执行一致备份，安装签名新版，迁移成功后验历史与成果；失败按 [运维手册](runbook.md) 恢复到独立目录并保留失败现场。默认卸载不删除用户数据；数据清理需另行选择。

开发机和 CI 不能替代相应平台的发布验收；明确支持范围以当前版本正式清单为准。
