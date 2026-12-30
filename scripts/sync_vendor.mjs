/**
 * 將經審計的離線開源前端套件（markdown-it、DOMPurify、highlight.js）
 * 同步至 dist/vendor/ 供 Tauri 完全離線打包使用。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destDir = path.join(rootDir, "dist", "vendor");

const mappings = [
  {
    src: path.join(rootDir, "node_modules", "markdown-it", "dist", "markdown-it.min.js"),
    alt: path.join(rootDir, "node_modules", "markdown-it", "dist", "browser", "markdown-it.umd.min.js"),
    dest: path.join(destDir, "markdown-it.min.js"),
  },
  {
    src: path.join(rootDir, "node_modules", "dompurify", "dist", "purify.min.js"),
    dest: path.join(destDir, "purify.min.js"),
  },
  {
    src: path.join(rootDir, "node_modules", "@highlightjs", "cdn-assets", "highlight.min.js"),
    dest: path.join(destDir, "highlight.min.js"),
  },
  {
    src: path.join(rootDir, "node_modules", "@highlightjs", "cdn-assets", "styles", "github.min.css"),
    dest: path.join(destDir, "hljs-light.css"),
  },
  {
    src: path.join(rootDir, "node_modules", "@highlightjs", "cdn-assets", "styles", "github-dark.min.css"),
    dest: path.join(destDir, "hljs-dark.css"),
  },
];

fs.mkdirSync(destDir, { recursive: true });

for (const item of mappings) {
  const sourcePath = fs.existsSync(item.src) ? item.src : item.alt;
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    console.error("[NanoMD] 找不到來源檔案:", item.src);
    process.exit(1);
  }
  fs.copyFileSync(sourcePath, item.dest);
}

console.log("[NanoMD] 已同步離線開源資源至:", destDir);
