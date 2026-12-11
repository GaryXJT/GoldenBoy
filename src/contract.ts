export const channel = {
  state: "goldenboy:state",
  create: "goldenboy:workspace:create",
  select: "goldenboy:workspace:select",
  show: "goldenboy:browser:show",
  hide: "goldenboy:browser:hide",
  capture: "goldenboy:browser:capture",
  exportArtifact: "goldenboy:artifact:export",
  browserClosed: "goldenboy:browser:closed",
} as const;

export type Workspace = { id: string; name: string; createdAt: number };
export type Artifact = {
  id: string;
  width: number;
  height: number;
  bytes: number;
  createdAt: number;
};
export type Snapshot = {
  workspaces: Workspace[];
  activeId: string | null;
  artifacts: Artifact[];
};

export interface Desktop {
  state(): Promise<Snapshot>;
  create(name: string): Promise<Snapshot>;
  select(id: string): Promise<Snapshot>;
  showBrowser(): Promise<void>;
  hideBrowser(): Promise<void>;
  capture(): Promise<Artifact>;
  exportArtifact(id: string): Promise<boolean>;
  onBrowserClosed(callback: () => void): () => void;
}
