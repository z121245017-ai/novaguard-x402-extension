import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { analyzeSolidityLocal, normalizeChain, scoreTokenRisk, validateEvmAddress } from "../lib/analyzer.js";
import { detectChainFromUrlAndText, extractEvmAddresses, extractSoliditySnippet } from "../lib/extractor.js";
import {
  EXPECTED_PAY_TO,
  buildX402RequestHeaders,
  decodePaymentRequiredHeader,
  formatUsdcAtomic,
  parseX402Catalog,
} from "../lib/x402.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("extractEvmAddresses prioritizes URL addresses and filters zero/dead noise", () => {
  const url = "https://basescan.org/token/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
  const body =
    "Zero: 0x0000000000000000000000000000000000000000 Burn: 0x000000000000000000000000000000000000dEaD Pool: 0x4200000000000000000000000000000000000006 0x4200000000000000000000000000000000000006";
  const found = extractEvmAddresses(body, url);
  assert.equal(found.length, 2);
  assert.equal(found[0].address, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
  assert.equal(found[0].fromUrl, true);
  assert.equal(found[1].address, "0x4200000000000000000000000000000000000006");
});

test("detectChainFromUrlAndText identifies explorers and defaults to base", () => {
  assert.equal(detectChainFromUrlAndText("https://arbiscan.io/address/0x123", ""), "arbitrum");
  assert.equal(detectChainFromUrlAndText("https://etherscan.io/token/0x123", ""), "ethereum");
  assert.equal(detectChainFromUrlAndText("https://dexscreener.com/bsc/0x123", ""), "bsc");
  assert.equal(detectChainFromUrlAndText("https://example.com", "random text"), "base");
});

test("extractSoliditySnippet detects contract name and ignores plain prose", () => {
  const nonSol = extractSoliditySnippet("Just a normal DeFi dashboard page without Solidity code.");
  assert.equal(nonSol.found, false);

  const sol = extractSoliditySnippet(`
    pragma solidity ^0.8.20;
    contract TreasuryVault {
      function sweep() external {}
    }
  `);
  assert.equal(sol.found, true);
  assert.equal(sol.contractName, "TreasuryVault");
  assert.ok(sol.lineCount >= 4);
});

test("analyzeSolidityLocal detects critical/high Solidity & ERC-20 red flags", () => {
  const vulnerable = `pragma solidity ^0.8.20;
contract RiskyTokenVault {
    mapping(address => uint256) public balances;
    function withdraw(uint256 amt) external {
        require(tx.origin == msg.sender);
        msg.sender.call{value: amt}("");
        balances[msg.sender] -= amt;
    }
    function setTax(uint256 fee) external {}
    function mint(address to, uint256 amount) public {}
    function price() external view returns (int256) {
        (, int256 answer, , , ) = feed.latestRoundData();
        return answer;
    }
}`;
  const res = analyzeSolidityLocal(vulnerable, "RiskyTokenVault");
  const ids = new Set(res.findings.map((f) => f.id));
  assert.equal(res.riskTier, "CRITICAL");
  assert.ok(ids.has("SOL-TX-ORIGIN"));
  assert.ok(ids.has("SOL-REENTRANCY"));
  assert.ok(ids.has("SOL-UNCHECKED-CALL"));
  assert.ok(ids.has("ERC20-UNBOUNDED-FEE"));
  assert.ok(ids.has("ERC20-PUBLIC-MINT"));
  assert.ok(ids.has("SOL-STALE-ORACLE"));
  assert.throws(() => analyzeSolidityLocal("short"), /non-empty Solidity string/);
});

test("scoreTokenRisk normalizes healthy, honeypot, and missing GoPlus telemetry", () => {
  const healthy = scoreTokenRisk(
    [{ chainId: "base", dexId: "aerodrome", liquidity: { usd: 2500000 }, fdv: 10000000, volume: { h24: 500000 }, baseToken: { symbol: "USDC", name: "USD Coin" } }],
    { is_honeypot: "0", is_open_source: "1", buy_tax: "0", sell_tax: "0", holders: [{ percent: "0.06" }] },
    { chain: "base", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
  );
  assert.equal(healthy.verdict, "LOWER_RISK");
  assert.equal(healthy.riskScore, 0);

  const rug = scoreTokenRisk(
    [{ chainId: "base", liquidity: { usd: 3000 }, fdv: 2000000 }],
    { is_honeypot: "1", owner_change_balance: "1", buy_tax: "0.10", sell_tax: "0.40", is_open_source: "0" },
    { chain: "base", address: "0x1111111111111111111111111111111111111111" }
  );
  assert.equal(rug.verdict, "AVOID");
  assert.equal(rug.riskScore, 100);

  const noGoPlus = scoreTokenRisk([], null, { chain: "base", address: "0x2222222222222222222222222222222222222222" });
  assert.equal(noGoPlus.securityTelemetryAvailable, false);
  assert.ok(noGoPlus.flags.some((f) => f.code === "GOPLUS_DATA_UNAVAILABLE"));
  assert.ok(noGoPlus.flags.some((f) => f.code === "NO_ACTIVE_DEX_POOL"));

  // Regression: when queried address is quoteToken in highest-liquidity pair, match queried token symbol
  const quoteMatched = scoreTokenRisk(
    [
      {
        chainId: "base",
        liquidity: { usd: 1800000 },
        baseToken: { address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", symbol: "NVDAc", name: "NVIDIA" },
        quoteToken: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", name: "USD Coin" },
      },
    ],
    null,
    { chain: "base", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
  );
  assert.equal(quoteMatched.token.symbol, "USDC");
});

test("validateEvmAddress and normalizeChain enforce valid inputs", () => {
  assert.equal(validateEvmAddress(" 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 "), "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
  assert.throws(() => validateEvmAddress("0x1234"), /Invalid EVM contract address/);
  assert.deepEqual(normalizeChain("eth"), { chain: "ethereum", chainId: "1" });
  assert.throws(() => normalizeChain("unknownchain"), /Unsupported chain/);
});

test("x402 catalog & HTTP 402 PAYMENT-REQUIRED decoder handle live v2 invoices", () => {
  assert.equal(formatUsdcAtomic("20000"), "$0.02 USDC");
  assert.equal(formatUsdcAtomic("50000"), "$0.05 USDC");

  const catalog = parseX402Catalog({
    x402Version: 2,
    service: "NovaCraft x402 API",
    payTo: EXPECTED_PAY_TO,
    network: "eip155:8453",
    resources: [
      { method: "POST", path: "/api/v1/token-risk-brief", priceUsd: "$0.02" },
      { method: "POST", path: "/api/v1/solidity-triage", priceUsd: "$0.05" },
    ],
  });
  assert.equal(catalog.resources.length, 2);
  assert.equal(catalog.payTo, EXPECTED_PAY_TO);

  const samplePayload = {
    x402Version: 2,
    error: "Payment required",
    resource: { url: "https://novacraft-x402-api-981337528602.us-central1.run.app/api/v1/token-risk-brief" },
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: "20000",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: EXPECTED_PAY_TO,
        maxTimeoutSeconds: 300,
        extra: { name: "USD Coin", version: "2" },
      },
    ],
  };
  const b64 = Buffer.from(JSON.stringify(samplePayload), "utf8").toString("base64");
  const decoded = decodePaymentRequiredHeader(b64);
  assert.equal(decoded.x402Version, 2);
  assert.equal(decoded.primaryAccept.amountFormatted, "$0.02 USDC");
  assert.equal(decoded.primaryAccept.payTo, EXPECTED_PAY_TO);

  const unpaidHeaders = buildX402RequestHeaders("");
  assert.equal(unpaidHeaders["X-PAYMENT"], undefined);
  const replayHeaders = buildX402RequestHeaders("signed-receipt-token");
  assert.equal(replayHeaders["X-PAYMENT"], "signed-receipt-token");
  assert.equal(replayHeaders["PAYMENT-SIGNATURE"], "signed-receipt-token");
});

test("manifest.json minimal permissions and zip package exclusion integrity", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, "1.1.0");
  assert.ok(manifest.name.length <= 75, `manifest.name exceeds 75 chars: ${manifest.name.length}`);
  assert.deepEqual(manifest.permissions.sort(), ["activeTab", "scripting", "storage"]);
  assert.equal(manifest.host_permissions.length, 3);
  assert.ok(!manifest.host_permissions.some((h) => h.includes("<all_urls>")));

  const zipPath = path.join(ROOT, "dist", "novaguard-x402-extension-v1.1.0.zip");
  assert.ok(fs.existsSync(zipPath), "Built zip archive must exist");
  const listing = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);

  assert.ok(listing.includes("manifest.json"));
  assert.ok(listing.includes("background.js"));
  assert.ok(listing.includes("content.js"));
  assert.ok(listing.includes("popup.html"));
  assert.ok(listing.includes("icons/icon16.png"));
  assert.ok(listing.includes("icons/icon48.png"));
  assert.ok(listing.includes("icons/icon128.png"));
  assert.ok(listing.includes("assets/wechat-coffee-dark.png"));

  for (const forbidden of ["node_modules", ".git", "tests/", "store-assets/", "docs/", "dist/"]) {
    assert.ok(!listing.some((f) => f.startsWith(forbidden)), `Zip must exclude ${forbidden}`);
  }
});
