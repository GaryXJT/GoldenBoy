# GoldenBoy

基于 Electron、TypeScript 和 Node.js 的本地工作区。当前是 G0 开发预览，不是可发布的 `0.1.0`。

## 在 Windows 运行

需要 Node.js 24 和 npm。安装依赖用 `npm ci`，再用 `npm run dev` 构建并打开桌面窗口。创建工作区后打开「浏览器测试页」，手动展开测试内容，保存截图，关闭浏览器后在「截图成果」导出 PNG。不同工作区有各自的 Chromium 会话、工作文件目录和成果索引。

当前开发机系统 Node 是 20；依赖已安装时，可以不改全局 Node，直接用 `npx.cmd --yes --package=node@24.14.0 -c "node scripts/build.mjs && node node_modules/electron/cli.js ."` 启动。

开发预览将数据保存到 Electron 的 `userData` 目录，默认无后台任务；本地 SQLite 记录工作区与截图索引，图片落为单独的 PNG。不自动使用项目目录。测试使用临时数据目录，不修改实际工作区。

## Codex SDK 与 DeepSeek

运行时固定依赖 `@openai/codex-sdk`；模型提供方为 DeepSeek，默认 `deepseek-flash`、`https://api.deepseek.com`、`responses` 协议。通过本机进程环境提供 `DEEPSEEK_API_KEY`，然后运行 `npm run probe:codex`。不要将密钥放进项目、命令参数或日志。该命令只用固定文本走一轮真实模型调用；不发送本机文档、工作区内容或截图。

SDK 探针使用一次性的 Codex 本地目录，关闭 Shell、联网搜索和权限扩大，不读取普通 Codex 用户配置。它不是已验证的生产 Agent 执行环境。`npm test` 使用假的本地 Responses 服务验证同一个 SDK 与 bundled CLI，不需要付费凭据或访问 DeepSeek。

## 验证与边界

- `npm run typecheck` 校验 Electron、IPC 与界面类型；`npm test` 运行 Windows Electron 回归和 SDK Responses 集成测试。
- 受管浏览器现阶段仅加载随应用附带的离线测试页，不接管外部 Chromium、不允许公网/私网导航。手动截图默认留在本地。
- Rust OS 沙箱、公开网页出口、App Server 工具/审批和 Agent 对话尚未集成；没有通过验证前的无沙箱回退。macOS 和 iOS 模拟器不在这一轮预览。
- `npm run probe:windows` 用独立临时配置显式探测 bundled Codex 的 Windows MXC。当前 Win10 19045 返回原生 MXC 不可用，不能据此开启 Agent 命令。还需在支持候选主机验收文件、网络、进程树，并单独验证后续 Rust 路径。

路线与边界见 [PRD](prd.md)、[技术设计](docs/tdd.md) 和 [测试计划](docs/test-plan.md)。
