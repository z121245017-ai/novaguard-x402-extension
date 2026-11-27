import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT, "dist");
const ZIP_NAME = "novaguard-x402-extension-v1.1.0.zip";
const ZIP_PATH = path.join(DIST_DIR, ZIP_NAME);

const INCLUDE_PATHS = [
  "manifest.json",
  "background.js",
  "content.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "lib",
  "icons",
  "assets",
];

function main() {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  if (fs.existsSync(ZIP_PATH)) {
    fs.unlinkSync(ZIP_PATH);
  }

  for (const rel of INCLUDE_PATHS) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      throw new Error(`Missing required extension file/dir: ${rel}`);
    }
  }

  execFileSync("zip", ["-r", "-q", ZIP_PATH, ...INCLUDE_PATHS, "-x", "*.DS_Store"], {
    cwd: ROOT,
  });

  const stat = fs.statSync(ZIP_PATH);
  console.log(`Built ${ZIP_PATH} (${stat.size} bytes)`);
}

main();
