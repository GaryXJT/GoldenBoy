import { app, BrowserWindow, dialog, ipcMain, session, WebContentsView } from "electron";
import type { IpcMainInvokeEvent } from "electron";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { channel } from "./contract";
import { fixtureUrl } from "./fixture";
import { Storage } from "./storage";

app.setName("GoldenBoy");
const devRoot = process.env.GOLDENBOY_DATA_DIR;
if (!app.isPackaged && devRoot) {
  const root = resolve(devRoot);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  app.setPath("userData", root);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(start).catch(() => {
    dialog.showErrorBox("GoldenBoy 无法启动", "请检查本地数据目录是否可访问。");
    app.exit(1);
  });
}

function start() {
  const html = join(__dirname, "index.html");
  const trustedUrl = pathToFileURL(html).href;
  const storage = new Storage(app.getPath("userData"));
  const window = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title: "GoldenBoy",
    backgroundColor: "#191814",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false,
    },
  });
  let activeId: string | null = storage.snapshot(null).workspaces[0]?.id ?? null;
  let browser: WebContentsView | null = null;
  let capturing = false;
  let exporting = false;

  function source(event: IpcMainInvokeEvent) {
    const frame = event.senderFrame;
    if (window.isDestroyed() || event.sender !== window.webContents ||
        !frame || frame !== window.webContents.mainFrame || frame.url !== trustedUrl) {
      throw new Error("此窗口无权操作工作区。");
    }
  }

  function requireActive() {
    if (!activeId) throw new Error("请先选择工作区。");
    return activeId;
  }

  function resizeView() {
    if (!browser || window.isDestroyed()) return;
    const [width, height] = window.getContentSize();
    const x = 245;
    const y = 176;
    browser.setBounds({ x, y, width: Math.max(0, width - x - 24), height: Math.max(0, height - y - 24) });
  }

  function closeBrowser(notify = true) {
    const previous = browser;
    if (!previous) return;
    browser = null;
    if (!window.isDestroyed()) {
      window.contentView.removeChildView(previous);
      if (notify && !window.webContents.isDestroyed()) window.webContents.send(channel.browserClosed);
    }
    if (!previous.webContents.isDestroyed()) previous.webContents.close({ waitForBeforeUnload: false });
  }

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-frame-navigate", (event) => event.preventDefault());
  window.webContents.on("will-attach-webview", (event) => event.preventDefault());
  window.on("resize", resizeView);
  window.webContents.on("did-start-loading", () => closeBrowser(false));
  window.on("close", () => closeBrowser(false));
  window.on("closed", () => app.quit());
  app.once("will-quit", () => storage.close());
  app.on("second-instance", () => {
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  ipcMain.handle(channel.state, (event) => {
    source(event);
    return storage.snapshot(activeId);
  });
  ipcMain.handle(channel.create, (event, name: unknown) => {
    source(event);
    const workspace = storage.create(name);
    closeBrowser();
    activeId = workspace.id;
    return storage.snapshot(activeId);
  });
  ipcMain.handle(channel.select, (event, id: unknown) => {
    source(event);
    const workspaceId = storage.workspaceId(id);
    if (workspaceId !== activeId) closeBrowser();
    activeId = workspaceId;
    return storage.snapshot(activeId);
  });
  ipcMain.handle(channel.show, async (event) => {
    source(event);
    const workspaceId = requireActive();
    if (browser) return;
    const partition = session.fromPartition(`goldenboy-browser-${workspaceId}`);
    partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    partition.setPermissionCheckHandler(() => false);
    partition.webRequest.onBeforeRequest((request, callback) => callback({ cancel: request.url !== fixtureUrl }));
    partition.removeAllListeners("will-download");
    partition.on("will-download", (download) => download.preventDefault());

    const view = new WebContentsView({
      webPreferences: {
        session: partition,
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        spellcheck: false,
        devTools: false,
      },
    });
    const contents = view.webContents;
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-frame-navigate", (navigation) => navigation.preventDefault());
    contents.on("will-redirect", (navigation) => navigation.preventDefault());
    contents.on("will-attach-webview", (attachment) => attachment.preventDefault());
    contents.once("render-process-gone", () => {
      if (browser === view) closeBrowser();
    });
    // Keep an app-owned keyboard escape route even when the native page is focused.
    contents.on("before-input-event", (input, key) => {
      if (key.type === "keyDown" && key.key === "Escape") {
        input.preventDefault();
        closeBrowser();
        if (!window.isDestroyed()) window.webContents.focus();
      }
    });
    browser = view;
    window.contentView.addChildView(view);
    resizeView();
    try {
      await contents.loadURL(fixtureUrl);
    } catch (error) {
      if (browser === view) closeBrowser();
      throw error;
    }
  });
  ipcMain.handle(channel.hide, (event) => {
    source(event);
    closeBrowser();
  });
  ipcMain.handle(channel.capture, async (event) => {
    source(event);
    const workspaceId = requireActive();
    const view = browser;
    if (!view || capturing || view.webContents.getURL() !== fixtureUrl) throw new Error("测试页面尚未就绪。");
    capturing = true;
    try {
      const image = await view.webContents.capturePage();
      if (browser !== view || activeId !== workspaceId || window.isDestroyed()) {
        throw new Error("浏览器已关闭或工作区已切换，请重新截图。");
      }
      const { width, height } = image.getSize();
      return storage.saveScreenshot(workspaceId, image.toPNG(), width, height);
    } finally {
      capturing = false;
    }
  });
  ipcMain.handle(channel.exportArtifact, async (event, id: unknown) => {
    source(event);
    const workspaceId = requireActive();
    if (exporting) throw new Error("正在选择保存位置。");
    if (!storage.snapshot(workspaceId).artifacts.some((artifact) => artifact.id === id)) {
      throw new Error("未找到截图。");
    }
    exporting = true;
    try {
      const result = await dialog.showSaveDialog(window, {
        title: "导出截图",
        defaultPath: "GoldenBoy-截图.png",
        filters: [{ name: "PNG", extensions: ["png"] }],
      });
      if (result.canceled || !result.filePath || activeId !== workspaceId || window.isDestroyed()) return false;
      storage.exportScreenshot(workspaceId, id, result.filePath);
      return true;
    } finally {
      exporting = false;
    }
  });

  return window.loadFile(html);
}
