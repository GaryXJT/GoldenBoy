import { probeCodex } from "./deepseek.mjs";

const apiKey = process.env.DEEPSEEK_API_KEY;
if (!apiKey?.trim()) {
  console.error("请在本机环境中设置 DEEPSEEK_API_KEY；不要将密钥写入项目文件。");
  process.exitCode = 2;
} else {
  try {
    const reply = await probeCodex({ apiKey });
    if (reply !== "GBD_OK") throw new Error("Unexpected smoke response");
    console.log("Codex SDK → DeepSeek Responses API：测试通过。");
  } catch {
    // Neither provider text nor child process stderr belongs in terminal logs.
    console.error("Codex → DeepSeek 连通测试失败。请检查账户、网络、模型权限和运行时版本。");
    process.exitCode = 1;
  }
}
