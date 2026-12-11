import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { createRoot } from "react-dom/client";
import type { Desktop, Snapshot } from "./contract";
import "./theme.css";

declare global {
  interface Window { goldenboy: Desktop }
}

const api = window.goldenboy;
const time = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });

function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [showing, setShowing] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const active = snapshot?.workspaces.find(({ id }) => id === snapshot.activeId);

  useEffect(() => {
    let active = true;
    api.state().then((state) => {
      if (active) setSnapshot(state);
    }).catch(() => {
      if (active) setNotice("未能加载工作区，请重新启动应用。");
    });
    const unsubscribe = api.onBrowserClosed(() => setShowing(false));
    return () => { active = false; unsubscribe(); };
  }, []);

  async function act(action: () => Promise<void>, fallback: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice("");
    try {
      await action();
    } catch {
      setNotice(fallback);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    void act(async () => {
      setSnapshot(await api.create(name));
      setShowing(false);
      setName("");
    }, "无法创建工作区，请检查名称和本地存储。");
  }

  return (
    <div className="shell">
      <aside className="rail" aria-label="工作区列表">
        <div className="brand"><span className="mark" aria-hidden="true">G</span> GoldenBoy</div>
        <p className="eyebrow">本机工作区</p>
        <nav className="workspaces" aria-label="工作区">
          {snapshot?.workspaces.map((workspace) =>
            <button key={workspace.id} disabled={busy || workspace.id === snapshot.activeId}
              aria-current={workspace.id === snapshot.activeId ? "true" : undefined}
              title={workspace.name}
              onClick={() => void act(async () => {
                setSnapshot(await api.select(workspace.id));
                setShowing(false);
              }, "无法打开工作区。")}>
              {workspace.name}
            </button>
          )}
        </nav>
        <form className="create" onSubmit={create}>
          <label htmlFor="workspace-name">新工作区</label>
          <input id="workspace-name" ref={nameInput} value={name} onChange={(event) => setName(event.target.value)}
            placeholder="例如：网页核对" maxLength={80} required />
          <button className="primary" type="submit" disabled={busy || !snapshot || !name.trim()}>创建工作区</button>
        </form>
        <small className="environment">本地预览 · Windows 优先</small>
      </aside>
      <main>
        <header className="heading">
          <p className="eyebrow">本机 · 开发预览</p>
          <h1 title={active?.name}>{active?.name ?? "从一个工作区开始"}</h1>
        </header>
        {active && <div className="toolbar glass" role="group" aria-label="受管浏览器">
          {showing ? <>
            <button className="primary" disabled={busy} onClick={() => void act(async () => {
              await api.capture();
              setSnapshot(await api.state());
              setNotice("截图已保存到当前工作区。");
            }, "未能保存截图，请确认页面已打开且本地空间充足。")}>保存截图</button>
            <button disabled={busy} onClick={() => void act(async () => {
              await api.hideBrowser();
              setShowing(false);
              requestAnimationFrame(() => openButton.current?.focus());
            }, "无法关闭浏览器。")}>关闭浏览器</button>
          </> : <button ref={openButton} className="primary" disabled={busy} onClick={() => void act(async () => {
            await api.showBrowser();
            setShowing(true);
          }, "无法打开离线测试页。")}>打开浏览器测试页</button>}
          <span className="badge">独立会话 · 离线夹具</span>
        </div>}
        <p className="notice" role="status">{notice}</p>
        {!showing && (active ?
          <section aria-labelledby="artifacts-heading" className="panel">
            <h2 id="artifacts-heading">截图成果</h2>
            {!snapshot?.artifacts.length && <p>还没有截图。打开浏览器测试页并保存截图即可看到结果。</p>}
            <ul className="artifacts">
              {snapshot?.artifacts.map((artifact) => <li key={artifact.id}>
                <div><strong>浏览器截图</strong><small>{time.format(artifact.createdAt)} · {artifact.width} × {artifact.height} · {Math.ceil(artifact.bytes / 1024)} KiB</small></div>
                <button disabled={busy} onClick={() => void act(async () => {
                  if (await api.exportArtifact(artifact.id)) setNotice("截图已导出。");
                }, "未能导出截图；请检查文件是否仍在，或选择一个未被占用的文件名。")}>导出 PNG</button>
              </li>)}
            </ul>
            <p className="development">Codex / DeepSeek 正在独立验证；Agent 命令和公开网站访问尚未开放。</p>
          </section> :
          <section className="panel">
            <h2>打开页面，保存结果</h2>
            <p>创建一个本地工作区，试用它的独立浏览器和截图成果。</p>
            <button onClick={() => nameInput.current?.focus()}>填写工作区名称</button>
          </section>
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
