import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/Users/zhufan/Code/today-qa/web-e2e/node_modules/playwright/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ZIP_PATH = path.join(ROOT, "dist", "novaguard-x402-extension-v1.1.0.zip");
const STORE_DIR = path.join(ROOT, "store-assets");
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function startStaticServer(rootDir) {
  const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".png": "image/png",
    ".json": "application/json",
  };
  const server = http.createServer((req, res) => {
    const reqPath = (req.url || "/").split("?")[0];
    const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
    const abs = path.resolve(rootDir, rel);
    if (!abs.startsWith(rootDir) || !fs.existsSync(abs)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(abs);
    res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
    fs.createReadStream(abs).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function renderPromotionalFrame(browser, title, subtitle, popupScreenshotB64, outPath) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(`<!DOCTYPE html>
<html>
<head>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    width: 1280px;
    height: 800px;
    background: radial-gradient(circle at 20% 20%, rgba(0, 229, 163, 0.14), transparent 45%),
                radial-gradient(circle at 80% 80%, rgba(56, 189, 248, 0.14), transparent 50%),
                #060a12;
    color: #eaf0fa;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    display: grid;
    grid-template-columns: 1fr 480px;
    align-items: center;
    padding: 56px 72px;
    gap: 48px;
  }
  .badge {
    display: inline-block;
    font-family: monospace;
    font-size: 14px;
    color: #00e5a3;
    background: rgba(0, 229, 163, 0.12);
    border: 1px solid rgba(0, 229, 163, 0.35);
    padding: 6px 14px;
    border-radius: 999px;
    margin-bottom: 20px;
  }
  h1 {
    font-size: 46px;
    line-height: 1.15;
    margin: 0 0 18px;
    letter-spacing: -0.02em;
  }
  p {
    font-size: 20px;
    line-height: 1.5;
    color: #93a4be;
    margin: 0 0 28px;
  }
  .meta {
    font-family: monospace;
    font-size: 14px;
    color: #38bdf8;
  }
  .frame {
    background: #0d1524;
    border: 1px solid #26395a;
    border-radius: 16px;
    padding: 12px;
    box-shadow: 0 28px 80px rgba(0, 0, 0, 0.65);
    display: flex;
    justify-content: center;
  }
  img {
    width: 420px;
    height: auto;
    max-height: 670px;
    object-fit: contain;
    border-radius: 10px;
  }
</style>
</head>
<body>
  <div>
    <div class="badge">NovaGuard x402 · Manifest V3 Extension</div>
    <h1>${title}</h1>
    <p>${subtitle}</p>
    <div class="meta">Free Local Preflight · Base USDC x402 Pro (eip155:8453)</div>
  </div>
  <div class="frame">
    <img src="data:image/png;base64,${popupScreenshotB64}" />
  </div>
</body>
</html>`);
  await page.screenshot({ path: outPath });
  await page.close();
}

async function run() {
  fs.mkdirSync(STORE_DIR, { recursive: true });
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "novaguard-e2e-"));
  const unpackedDir = path.join(tempRoot, "extension");
  const userDataDir = path.join(tempRoot, "chrome-profile");
  fs.mkdirSync(unpackedDir, { recursive: true });
  fs.mkdirSync(userDataDir, { recursive: true });

  execFileSync("unzip", ["-q", ZIP_PATH, "-d", unpackedDir]);
  console.log(`Unzipped extension to ${unpackedDir}`);

  const { server, baseUrl } = await startStaticServer(path.join(ROOT, "docs"));
  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: CHROME_PATH,
    headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      "--headless=new",
      "--enable-unsafe-extension-debugging",
      "--no-sandbox",
    ],
  });

  const errors = [];
  try {
    const browser = context.browser();
    const browserCdp = await browser.newBrowserCDPSession();
    const { id: extensionId } = await browserCdp.send("Extensions.loadUnpacked", {
      path: unpackedDir,
    });
    assert.ok(extensionId, "Extension ID returned by Extensions.loadUnpacked");

    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
    }
    const swUrl = sw.url();
    assert.ok(swUrl.includes(extensionId), `Service worker URL ${swUrl} matches ${extensionId}`);
    console.log(`Loaded MV3 extension ID: ${extensionId} (${swUrl})`);

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 420, height: 640 });
    popup.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`popup console.error: ${msg.text()}`);
    });
    popup.on("pageerror", (err) => errors.push(`popup pageerror: ${err.message}`));

    await popup.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: "domcontentloaded" });

    // 1. Verify live x402 discovery from Cloud Run
    await popup.waitForFunction(
      () => document.getElementById("x402StatusText")?.textContent?.includes("x402 Online"),
      null,
      { timeout: 15000 }
    );
    console.log("Verified live Cloud Run /.well-known/x402.json -> x402 Online");

    // 2. Run live Token Preflight for Base USDC
    await popup.click("#sampleUsdcBtn");
    await popup.click("#runTokenBtn");
    await popup.waitForSelector("#tokenResult:not(.hidden)", { timeout: 15000 });
    const verdict = await popup.textContent("#tokenVerdictBadge");
    const symbol = await popup.textContent("#tokenSymbol");
    assert.equal(symbol.trim(), "USDC", `Expected USDC symbol, got ${symbol}`);
    console.log(`Token preflight rendered: ${symbol} (${verdict})`);
    const tokenPopupPng = (await popup.screenshot()).toString("base64");

    // 3. Run Solidity Triage
    await popup.click('button[data-tab="solidity"]');
    await popup.click("#loadSampleSolBtn");
    await popup.click("#runSolidityBtn");
    await popup.waitForSelector("#solidityResult:not(.hidden)", { timeout: 5000 });
    const solTier = await popup.textContent("#solRiskTier");
    const solCount = Number(await popup.textContent("#solFindingCount"));
    assert.equal(solTier.trim(), "CRITICAL");
    assert.ok(solCount >= 3, `Expected >=3 findings, got ${solCount}`);
    console.log(`Solidity triage rendered: ${solTier} (${solCount} findings)`);
    const solPopupPng = (await popup.screenshot()).toString("base64");

    // 4. Escalate to live HTTP 402 Payment Required challenge
    await popup.click("#escalateSolidityBtn");
    await popup.waitForSelector("#x402InvoiceCard:not(.hidden)", { timeout: 15000 });
    const invoiceBadge = await popup.textContent("#x402HttpBadge");
    const amountBadge = await popup.textContent("#x402AmountBadge");
    const rawJson = await popup.textContent("#x402RawJson");
    assert.ok(invoiceBadge.includes("402"));
    assert.ok(amountBadge.includes("$0.05 USDC"));
    assert.ok(rawJson.includes("0x445F7447532d3e9300194E289C7C023A5f3CFc9E"));
    console.log(`Live x402 402 challenge verified: ${invoiceBadge} | ${amountBadge}`);
    const x402PopupPng = (await popup.screenshot()).toString("base64");

    // 5. Verify Coffee Support modal + local QR load + Base USDC copy + persistence across reload
    await popup.click("#openCoffeeTopBtn");
    await popup.waitForSelector("#coffeeModal:not(.hidden)", { timeout: 5000 });
    const coffeeImgOk = await popup.$eval(".modal-qr-img", (img) => img.complete && img.naturalWidth > 0);
    assert.equal(coffeeImgOk, true, "Local wechat-coffee-dark.png must load cleanly in modal");
    await popup.click("#copyTipAddrBtn");
    await popup.waitForFunction(
      () => document.getElementById("copyTipAddrBtn")?.textContent?.trim() === "Copied!",
      null,
      { timeout: 3000 }
    );
    const copyLabel = await popup.textContent("#copyTipAddrBtn");
    assert.equal(copyLabel.trim(), "Copied!");
    const coffeePopupPng = (await popup.screenshot()).toString("base64");

    await popup.click("#coffeeSupportedBtn");
    await popup.waitForFunction(() => document.getElementById("coffeeModal")?.classList.contains("hidden"));
    await popup.reload({ waitUntil: "domcontentloaded" });
    await popup.waitForFunction(
      () => !document.getElementById("coffeeThanksPill")?.classList.contains("hidden"),
      null,
      { timeout: 5000 }
    );
    const thanksText = await popup.textContent("#coffeeThanksPill");
    assert.ok(thanksText.includes("Appreciated"), `Expected Appreciated pill after reload, got ${thanksText}`);
    console.log("Coffee Support modal & persistence verified.");

    await popup.close();

    // 6. Render promotional 1280x800 Store Assets from real extension views
    await renderPromotionalFrame(
      context,
      "Instant EVM Token Risk Preflight",
      "Normalize live GoPlus Security & DexScreener liquidity telemetry before you swap or approve.",
      tokenPopupPng,
      path.join(STORE_DIR, "01-token-preflight-1280x800.png")
    );
    await renderPromotionalFrame(
      context,
      "Local Solidity & ERC-20 Static Triage",
      "Detect reentrancy, tx.origin, delegatecall, stale oracles, and unbounded tax traps offline.",
      solPopupPng,
      path.join(STORE_DIR, "02-solidity-triage-1280x800.png")
    );
    await renderPromotionalFrame(
      context,
      "Live HTTP 402 Base USDC Escalation",
      "Inspect real x402 v2 invoices ($0.02–$0.05 USDC) with zero hidden fees and manual X-PAYMENT replay.",
      x402PopupPng,
      path.join(STORE_DIR, "03-x402-invoice-1280x800.png")
    );
    await renderPromotionalFrame(
      context,
      "Non-Intrusive Coffee Support (v1.1.0)",
      "Local WeChat Pay coffee card + one-click Base USDC tip address, persisted gently with zero nags.",
      coffeePopupPng,
      path.join(STORE_DIR, "05-coffee-support-1280x800.png")
    );

    // 6. Test docs/index.html & docs/privacy.html on desktop (1440x900) & mobile (390x844)
    const docsPage = await context.newPage({ viewport: { width: 1440, height: 900 } });
    docsPage.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`docs console.error: ${msg.text()}`);
    });
    docsPage.on("pageerror", (err) => errors.push(`docs pageerror: ${err.message}`));

    await docsPage.goto(`${baseUrl}/index.html`, { waitUntil: "networkidle" });
    await docsPage.click("#demoSolBtn");
    const solDemoOut = await docsPage.textContent("#demoSolOut");
    assert.ok(solDemoOut.includes("SOL-TX-ORIGIN") && solDemoOut.includes("SOL-REENTRANCY"));

    await docsPage.click("#demoTokenOfflineBtn");
    const simOut = await docsPage.textContent("#demoTokenOut");
    assert.ok(simOut.includes("AVOID") && simOut.includes("HONEYPOT_DETECTED"));

    await docsPage.click("#demoTokenBtn");
    await docsPage.waitForFunction(
      () => !document.getElementById("demoTokenOut")?.textContent?.includes("Fetching live"),
      null,
      { timeout: 15000 }
    );
    const liveDemoOut = await docsPage.textContent("#demoTokenOut");
    assert.ok(liveDemoOut.includes("USDC") || liveDemoOut.includes("LOWER_RISK"));

    const docsCoffeeOk = await docsPage.$eval("#support img", (img) => img.complete && img.naturalWidth > 0);
    assert.equal(docsCoffeeOk, true, "docs/index.html coffee QR card must render cleanly");

    await docsPage.setViewportSize({ width: 1280, height: 800 });
    await docsPage.screenshot({ path: path.join(STORE_DIR, "04-landing-sandbox-1280x800.png") });

    // Mobile viewport check
    await docsPage.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await docsPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    assert.equal(mobileOverflow, false, "Mobile docs/index.html must have zero horizontal overflow");

    await docsPage.goto(`${baseUrl}/privacy.html`, { waitUntil: "domcontentloaded" });
    const privacyTitle = await docsPage.textContent("h1");
    assert.ok(privacyTitle.includes("Privacy Policy"));
    await docsPage.close();

    assert.equal(errors.length, 0, `Unexpected console/page errors:\n${errors.join("\n")}`);
    console.log("All Headless Chrome E2E checks passed with 0 console/page errors!");
  } finally {
    await context.close();
    server.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
