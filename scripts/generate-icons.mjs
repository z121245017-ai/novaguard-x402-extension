import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/Users/zhufan/Code/today-qa/web-e2e/node_modules/playwright/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ICONS_DIR = path.join(ROOT, "icons");

const ICON_SVG = (size) => `<!DOCTYPE html>
<html>
<head>
<style>
  html, body { margin: 0; padding: 0; width: ${size}px; height: ${size}px; background: transparent; overflow: hidden; }
  svg { display: block; width: ${size}px; height: ${size}px; }
</style>
</head>
<body>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0b1324"/>
      <stop offset="100%" stop-color="#11223d"/>
    </linearGradient>
    <linearGradient id="shieldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#00e5a3"/>
      <stop offset="100%" stop-color="#38bdf8"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="120" height="120" rx="26" fill="url(#bgGrad)" stroke="#1f3456" stroke-width="4"/>
  <path d="M64 20 L100 34 V63 C100 86 84 103 64 111 C44 103 28 86 28 63 V34 Z"
        fill="rgba(0, 229, 163, 0.10)" stroke="url(#shieldGrad)" stroke-width="7" stroke-linejoin="round"/>
  <path d="M48 63 L59 74 L81 50"
        fill="none" stroke="#00e5a3" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="96" cy="94" r="14" fill="#080d16" stroke="#38bdf8" stroke-width="4"/>
  <path d="M90 88 L102 100 M102 88 L90 100" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round"/>
</svg>
</body>
</html>`;

async function main() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  const browser = await chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--no-sandbox"],
  });

  try {
    for (const size of [16, 48, 128]) {
      const page = await browser.newPage({
        viewport: { width: size, height: size },
        deviceScaleFactor: 1,
      });
      await page.setContent(ICON_SVG(size));
      const outPath = path.join(ICONS_DIR, `icon${size}.png`);
      await page.screenshot({ path: outPath, omitBackground: true });
      await page.close();
      console.log(`Generated ${outPath} (${fs.statSync(outPath).size} bytes)`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
