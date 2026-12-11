import { contextBridge, ipcRenderer } from "electron";
import { channel, type Desktop } from "./contract";

const api: Desktop = {
  state: () => ipcRenderer.invoke(channel.state),
  create: (name) => ipcRenderer.invoke(channel.create, name),
  select: (id) => ipcRenderer.invoke(channel.select, id),
  showBrowser: () => ipcRenderer.invoke(channel.show),
  hideBrowser: () => ipcRenderer.invoke(channel.hide),
  capture: () => ipcRenderer.invoke(channel.capture),
  exportArtifact: (id) => ipcRenderer.invoke(channel.exportArtifact, id),
  onBrowserClosed(callback) {
    const handler = () => callback();
    ipcRenderer.on(channel.browserClosed, handler);
    return () => { ipcRenderer.removeListener(channel.browserClosed, handler); };
  },
};

contextBridge.exposeInMainWorld("goldenboy", api);
