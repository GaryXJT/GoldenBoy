import { Codex } from "@openai/codex-sdk";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const deepseekEndpoint = "https://api.deepseek.com";
export const deepseekModel = "deepseek-flash";
export const smokePrompt = 'Reply in plain text with exactly GBD_OK. Do not call tools.';

export async function probeCodex({
  apiKey,
  model = deepseekModel,
  endpoint = deepseekEndpoint,
  signal = AbortSignal.timeout(90_000),
}) {
  if (typeof apiKey !== "string" || !apiKey.trim()) throw new Error("缺少 DEEPSEEK_API_KEY。");
  if (model !== deepseekModel && model !== "deepseek-v4-pro") throw new Error("不受支持的 DeepSeek 模型。");
  if (endpoint !== deepseekEndpoint &&
      !(apiKey === "fixture-not-a-credential" && /^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint))) {
    throw new Error("不受支持的模型地址。");
  }
  const root = await mkdtemp(join(tmpdir(), "goldenboy-codex-"));
  try {
    const codexHome = join(root, "codex");
    const workingDirectory = join(root, "workspace");
    await mkdir(codexHome);
    await mkdir(workingDirectory);
    const homeEnv = Object.fromEntries(
      Object.entries(process.env).filter(([key, value]) =>
        value && ["SYSTEMROOT", "WINDIR", "COMSPEC"].includes(key.toUpperCase())),
    );
    const codex = new Codex({
      env: {
        ...homeEnv,
        HOME: root,
        USERPROFILE: root,
        CODEX_HOME: codexHome,
        TEMP: root,
        TMP: root,
        DEEPSEEK_API_KEY: apiKey.trim(),
      },
      config: {
        model_provider: "deepseek",
        model_providers: {
          deepseek: {
            name: "DeepSeek",
            base_url: endpoint,
            wire_api: "responses",
            env_key: "DEEPSEEK_API_KEY",
            requires_openai_auth: false,
            supports_websockets: false,
            request_max_retries: 0,
            stream_max_retries: 0,
          },
        },
        features: { shell_tool: false, standalone_web_search: false },
        skills: { bundled: { enabled: false } },
        web_search: "disabled",
        project_doc_max_bytes: 0,
        shell_environment_policy: { inherit: "none", exclude: ["*KEY*", "*TOKEN*"] },
      },
    });

    const thread = codex.startThread({
      model,
      workingDirectory,
      skipGitRepoCheck: true,
      sandboxMode: "read-only",
      approvalPolicy: "never",
      networkAccessEnabled: false,
    });
    const { events } = await thread.runStreamed(smokePrompt, { signal });
    let response = "";
    let completed = false;
    for await (const event of events) {
      if (event.type === "item.completed" && event.item.type === "agent_message") response = event.item.text;
      if (event.type === "turn.completed") completed = true;
      if (event.type === "turn.failed") throw new Error("Codex 收到模型调用失败事件。");
    }
    if (!completed || !response) throw new Error("Codex 未返回已完成的文本。");
    return response.trim();
  } finally {
    await rm(root, { force: true, recursive: true, maxRetries: 4, retryDelay: 100 });
  }
}
