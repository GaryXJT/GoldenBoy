import { randomUUID } from "node:crypto";
import { constants, copyFileSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Artifact, Snapshot, Workspace } from "./contract";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export class Storage {
  private readonly db: DatabaseSync;

  constructor(private readonly root: string) {
    const meta = join(root, "meta");
    mkdirSync(meta, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(meta, "goldenboy.sqlite"));
    try {
      const { user_version } = this.db.prepare("PRAGMA user_version").get() as { user_version: number };
      if (user_version > 1) throw new Error("不支持此版本的本地工作区。");
      this.db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = FULL;
        PRAGMA foreign_keys = ON;
        BEGIN;
        CREATE TABLE IF NOT EXISTS workspaces (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS artifacts (
          id TEXT PRIMARY KEY, workspaceId TEXT NOT NULL REFERENCES workspaces(id),
          width INTEGER NOT NULL, height INTEGER NOT NULL, bytes INTEGER NOT NULL,
          createdAt INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS artifacts_workspace_date ON artifacts(workspaceId,createdAt,id);
        PRAGMA user_version = 1;
        COMMIT;
      `);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close() {
    this.db.close();
  }

  create(value: unknown): Workspace {
    if (typeof value !== "string") throw new Error("请输入工作区名称。");
    const name = value.trim().normalize("NFC");
    if (name.length === 0 || name.length > 80 || /[\u0000-\u001f\u007f]/u.test(name)) {
      throw new Error("工作区名称须为 1–80 个字符。");
    }
    const id = randomUUID();
    const createdAt = Date.now();
    const workspaceRoot = join(this.root, "workspaces", id);
    mkdirSync(join(workspaceRoot, "files"), { recursive: true, mode: 0o700 });
    try {
      this.db.prepare("INSERT INTO workspaces VALUES (?, ?, ?)").run(id, name, createdAt);
    } catch (error) {
      rmSync(workspaceRoot, { recursive: true, force: true });
      throw error;
    }
    return { id, name, createdAt };
  }

  workspaceId(id: unknown): string {
    if (typeof id !== "string" || !uuid.test(id)) throw new Error("未找到工作区。");
    if (!this.db.prepare("SELECT id FROM workspaces WHERE id = ?").get(id)) {
      throw new Error("未找到工作区。");
    }
    return id;
  }

  snapshot(workspaceId: string | null): Snapshot {
    const workspaces = this.db.prepare("SELECT * FROM workspaces ORDER BY createdAt DESC, id").all() as Workspace[];
    const artifacts = workspaceId ? this.db.prepare(`
      SELECT id,width,height,bytes,createdAt FROM artifacts WHERE workspaceId = ?
      ORDER BY createdAt DESC,id
    `).all(workspaceId) as Artifact[] : [];
    return { workspaces, activeId: workspaceId, artifacts };
  }

  saveScreenshot(workspaceId: string, png: Buffer, width: number, height: number): Artifact {
    const id = randomUUID();
    const artifact = { id, width, height, bytes: png.length, createdAt: Date.now() };
    if (png.length === 0 || png.length > 16 * 1024 * 1024 || width <= 0 || height <= 0) {
      throw new Error("截图为空或超出大小限制。");
    }
    const file = this.filePath(workspaceId, id);
    mkdirSync(join(this.root, "artifacts", workspaceId), { recursive: true, mode: 0o700 });
    try {
      writeFileSync(file, png, { flag: "wx", mode: 0o600, flush: true });
      this.db.prepare("INSERT INTO artifacts VALUES (?, ?, ?, ?, ?, ?)").run(
        id, workspaceId, width, height, png.length, artifact.createdAt,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") rmSync(file, { force: true });
      throw error;
    }
    return artifact;
  }

  exportScreenshot(workspaceId: string, id: unknown, target: string) {
    if (typeof id !== "string" || !uuid.test(id)) throw new Error("未找到截图。");
    const row = this.db.prepare("SELECT bytes FROM artifacts WHERE workspaceId = ? AND id = ?").get(workspaceId, id);
    if (!row) throw new Error("未找到截图。");
    const path = this.filePath(workspaceId, id);
    const info = statSync(path, { throwIfNoEntry: false });
    if (!info?.isFile() || info.size !== row.bytes) throw new Error("本地截图缺失或不完整。");
    copyFileSync(path, target, constants.COPYFILE_EXCL);
  }

  private filePath(workspaceId: string, id: string) {
    return join(this.root, "artifacts", workspaceId, `${id}.png`);
  }
}
