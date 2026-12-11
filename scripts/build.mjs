import { copyFile, mkdir } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("dist", { recursive: true });

await Promise.all([
  build({
    entryPoints: { main: "src/main.ts", preload: "src/preload.ts" },
    outdir: "dist",
    outExtension: { ".js": ".cjs" },
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node24",
    external: ["electron"],
  }),
  build({
    entryPoints: { renderer: "src/renderer.tsx" },
    outdir: "dist",
    bundle: true,
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  }),
  copyFile("src/index.html", "dist/index.html"),
]);
