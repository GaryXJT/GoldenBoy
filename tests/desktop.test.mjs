import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { _electron as electron } from "playwright";

test("Electron persists local screenshots and keeps artifacts scoped to a workspace", { timeout: 45_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "gbd-测试-"));
  const launch = () => electron.launch({ args: ["."], env: { ...process.env, GOLDENBOY_DATA_DIR: root } });
  let app;
  try {
    app = await launch();
    const window = await app.firstWindow();
    await window.getByRole("heading", { name: "从一个工作区开始" }).waitFor();
    assert.equal(await window.evaluate(() => typeof globalThis.require), "undefined");
    const create = async (name) => {
      await window.getByLabel("新工作区").fill(name);
      await window.getByRole("button", { name: "创建工作区" }).click();
      await window.getByRole("heading", { name, exact: true }).waitFor();
    };
    await create("截图任务 A");
    await window.getByRole("button", { name: "打开浏览器测试页" }).click();
    await window.getByRole("button", { name: "保存截图" }).waitFor();
    const managedPage = await app.evaluate(async ({ webContents }) => {
      const view = webContents.getAllWebContents().find((contents) => contents.getURL().startsWith("data:text/html"));
      if (!view) throw new Error("独立浏览器视图缺失。");
      return view.executeJavaScript("({title: document.title, bridge: typeof window.goldenboy, node: typeof window.require})");
    });
    assert.deepEqual(managedPage, { title: "GoldenBoy · 浏览器测试页", bridge: "undefined", node: "undefined" });
    await window.getByRole("button", { name: "保存截图" }).click();
    await window.getByText("截图已保存到当前工作区。").waitFor();
    await window.getByRole("button", { name: "关闭浏览器" }).click();
    await window.getByRole("button", { name: "导出 PNG" }).waitFor();

    const [workspace] = await readdir(join(root, "artifacts"));
    const [shot] = await readdir(join(root, "artifacts", workspace));
    const bytes = await readFile(join(root, "artifacts", workspace, shot));
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.ok(bytes.readUInt32BE(16) > 200 && bytes.readUInt32BE(20) > 200);
    const target = join(root, "导出截图.png");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, target);
    await window.getByRole("button", { name: "导出 PNG" }).click();
    await window.getByText("截图已导出。").waitFor();
    assert.deepEqual(await readFile(target), bytes);
    await assert.rejects(window.evaluate((id) => globalThis.goldenboy.exportArtifact(id), shot.slice(0, -4)));
    assert.deepEqual(await readFile(target), bytes);

    await create("截图任务 B");
    await window.getByText("还没有截图。", { exact: false }).waitFor();
    assert.equal(await window.getByRole("button", { name: "导出 PNG" }).count(), 0);
    await assert.rejects(window.evaluate(() => globalThis.goldenboy.select("../meta")));
    await assert.rejects(window.evaluate((id) => globalThis.goldenboy.exportArtifact(id), shot.slice(0, -4)));
    await app.close();
    app = await launch();
    const restarted = await app.firstWindow();
    await restarted.getByRole("button", { name: "截图任务 A" }).click();
    await restarted.getByRole("button", { name: "导出 PNG" }).waitFor();
  } finally {
    if (app) await app.close().catch(() => {});
    await rm(root, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 });
  }
});
