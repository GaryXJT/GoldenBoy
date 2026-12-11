import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

if (process.platform !== "win32" || process.arch !== "x64") {
  console.error("此 G0 探针仅适用于 Windows x64。");
  process.exitCode = 2;
} else {
  const require = createRequire(import.meta.url);
  const vendor = dirname(require.resolve("@openai/codex-win32-x64/package.json"));
  const executable = join(vendor, "vendor", "x86_64-pc-windows-msvc", "bin", "codex.exe");
  const root = await mkdtemp(join(tmpdir(), "gbd-windows-probe-"));
  try {
    const workspace = join(root, "workspace");
    const home = join(root, "codex");
    await mkdir(workspace);
    await mkdir(home);
    const systemRoot = process.env.SystemRoot;
    if (!systemRoot) throw new Error("缺少 SystemRoot。");
    const command = join(systemRoot, "System32", "cmd.exe");
    const result = spawnSync(executable, [
      "sandbox", "-c", 'windows.sandbox="mxc"', "--permission-profile", ":read-only",
      "--cd", workspace, "--", command, "/d", "/c", "ver",
    ], {
      cwd: workspace,
      env: {
        SystemRoot: systemRoot, WINDIR: systemRoot, COMSPEC: command,
        CODEX_HOME: home, HOME: root, USERPROFILE: root, TEMP: root, TMP: root,
      },
      encoding: "utf8",
      maxBuffer: 64 * 1024,
      timeout: 15_000,
      windowsHide: true,
    });
    if (result.status !== 0 || !/10\.0\.\d+/.test(result.stdout ?? "")) {
      console.error("Codex MXC 未通过启动探测，不尝试降级。");
      if (result.stderr) console.error(result.stderr.trim().replaceAll(root, "<probe-root>"));
      if (result.error) console.error(result.error.code ?? "PROCESS_ERROR");
      process.exitCode = 1;
    } else {
      console.log("Codex MXC 已执行只读版本命令；这不代表文件、网络和进程树隔离已通过。");
    }
  } finally {
    await rm(root, { force: true, recursive: true, maxRetries: 4, retryDelay: 100 });
  }
}
