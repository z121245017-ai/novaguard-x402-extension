const SAMPLE_SOLIDITY = `pragma solidity ^0.8.20;

contract VulnerableVault {
    mapping(address => uint256) public balances;
    address public owner;

    function withdraw(uint256 amount) external {
        require(tx.origin == owner || balances[msg.sender] >= amount, "denied");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "transfer failed");
        balances[msg.sender] -= amount;
    }

    function setFee(uint256 newFeeBps) external {
        // unbounded setter example
    }
}`;

const SAMPLE_USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const COFFEE_STORAGE_KEY = "novaguard_coffee_supported_v1";
const TIP_USDC_ADDRESS = "0x445F7447532d3e9300194E289C7C023A5f3CFc9E";

const $ = (id) => document.getElementById(id);

function loadCoffeeSupported() {
  return new Promise((resolve) => {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.get([COFFEE_STORAGE_KEY], (res) => {
        resolve(Boolean(res?.[COFFEE_STORAGE_KEY]));
      });
      return;
    }
    try {
      resolve(localStorage.getItem(COFFEE_STORAGE_KEY) === "1");
    } catch {
      resolve(false);
    }
  });
}

function saveCoffeeSupported(flag) {
  const val = Boolean(flag);
  return new Promise((resolve) => {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.set({ [COFFEE_STORAGE_KEY]: val }, () => resolve());
      return;
    }
    try {
      localStorage.setItem(COFFEE_STORAGE_KEY, val ? "1" : "0");
    } catch {
      // ignore
    }
    resolve();
  });
}

function renderCoffeeState(supported) {
  const isSupported = Boolean(supported);
  $("coffeeFooterCard").classList.toggle("hidden", isSupported);
  $("coffeeThanksPill").classList.toggle("hidden", !isSupported);
  $("openCoffeeTopBtn").textContent = isSupported ? "☕ Appreciated" : "☕ Buy Coffee";
}

function openCoffeeModal() {
  $("coffeeModal").classList.remove("hidden");
}

function closeCoffeeModal() {
  $("coffeeModal").classList.add("hidden");
}

async function copyTipAddress() {
  const btn = $("copyTipAddrBtn");
  try {
    await navigator.clipboard.writeText(TIP_USDC_ADDRESS);
  } catch {
    const tmp = document.createElement("textarea");
    tmp.value = TIP_USDC_ADDRESS;
    tmp.style.position = "fixed";
    tmp.style.opacity = "0";
    document.body.appendChild(tmp);
    tmp.select();
    try {
      document.execCommand("copy");
    } catch {
      // ignore if restricted
    }
    tmp.remove();
  }
  btn.textContent = "Copied!";
  setTimeout(() => {
    btn.textContent = "Copy Base USDC";
  }, 1500);
}

function sendBgMessage(type, data = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, data }, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(resp || { ok: false, error: "Empty response from background" });
      }
    });
  });
}

function formatUsd(num) {
  const n = Number(num || 0);
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function shortenAddr(addr) {
  if (!addr || addr.length < 12) return addr || "";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function tierClassForVerdict(verdict) {
  if (verdict === "AVOID" || verdict === "CRITICAL" || verdict === "HIGH") return "tier-danger";
  if (verdict === "CAUTION" || verdict === "MEDIUM") return "tier-caution";
  return "tier-safe";
}

function sevBadgeClass(sev) {
  if (sev === "critical" || sev === "high") return "tier-danger";
  if (sev === "medium") return "tier-caution";
  return "tier-safe";
}

function switchTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `panel-${tabName}`);
  });
}

function renderExtractedContext(ctx) {
  if (!ctx) return;
  const parts = [];
  if (ctx.addresses?.length) {
    parts.push(`${ctx.addresses.length} EVM addr`);
  }
  if (ctx.solidity?.found) {
    parts.push(`Solidity: ${ctx.solidity.contractName}`);
  }
  $("tabContextSummary").textContent = parts.length
    ? `${ctx.chain.toUpperCase()} · ${parts.join(" · ")}`
    : ctx.title || "No contract or Solidity detected on tab";

  if (ctx.chain && $("chainSelect").querySelector(`option[value="${ctx.chain}"]`)) {
    $("chainSelect").value = ctx.chain;
  }

  if (ctx.primaryAddress && !$("tokenAddressInput").value.trim()) {
    $("tokenAddressInput").value = ctx.primaryAddress;
  }

  const chips = $("extractedChips");
  chips.innerHTML = "";
  if (ctx.addresses?.length) {
    chips.classList.remove("hidden");
    ctx.addresses.slice(0, 5).forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.textContent = shortenAddr(item.address);
      btn.title = item.address;
      btn.addEventListener("click", () => {
        $("tokenAddressInput").value = item.address;
      });
      chips.appendChild(btn);
    });
  } else {
    chips.classList.add("hidden");
  }

  if (ctx.solidity?.found) {
    $("contractNameInput").value = ctx.solidity.contractName || "DetectedContract";
    if (!$("soliditySourceInput").value.trim()) {
      $("soliditySourceInput").value = ctx.solidity.sourceCode;
    }
  }
}

async function scanActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https?:/i.test(tab.url)) {
      $("tabContextSummary").textContent = "Manual mode (open an http/https tab to scan)";
      return;
    }
    const injected = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
    const ctx = injected?.[0]?.result;
    if (ctx) renderExtractedContext(ctx);
  } catch (err) {
    $("tabContextSummary").textContent = `Tab scan skipped (${err?.message || "restricted page"})`;
  }
}

function renderTokenReport(report) {
  $("tokenError").classList.add("hidden");
  $("tokenResult").classList.remove("hidden");

  $("tokenSymbol").textContent = report.token?.symbol || "UNKNOWN";
  $("tokenName").textContent = report.token?.name || "";
  $("tokenAddrMono").textContent = `${report.chain.toUpperCase()} · ${report.address}`;
  $("tokenScoreValue").textContent = `${report.riskScore}/100`;

  const badge = $("tokenVerdictBadge");
  badge.textContent = report.verdict;
  badge.className = `verdict-badge ${tierClassForVerdict(report.verdict)}`;

  $("metricLiquidity").textContent = formatUsd(report.market?.liquidityUsd);
  $("metricFdv").textContent = formatUsd(report.market?.fdvUsd);
  $("metricVol").textContent = formatUsd(report.market?.volume24hUsd);

  if (report.security) {
    $("metricTax").textContent = `${report.security.buyTaxPct}% / ${report.security.sellTaxPct}%`;
  } else {
    $("metricTax").textContent = "N/A";
  }

  const pills = $("securityPills");
  pills.innerHTML = "";
  if (report.security) {
    const items = [
      { label: report.security.isHoneypot ? "Honeypot: YES" : "Honeypot: NO", cls: report.security.isHoneypot ? "bad" : "ok" },
      { label: report.security.isOpenSource ? "Verified Source" : "Unverified", cls: report.security.isOpenSource ? "ok" : "warn" },
      { label: report.security.isMintable ? "Mintable" : "Fixed Mint", cls: report.security.isMintable ? "warn" : "ok" },
      { label: report.security.ownerChangeBalance ? "Owner Mutates Bal" : "No Bal Mutation", cls: report.security.ownerChangeBalance ? "bad" : "ok" },
    ];
    items.forEach((it) => {
      const span = document.createElement("span");
      span.className = `sec-pill ${it.cls}`;
      span.textContent = it.label;
      pills.appendChild(span);
    });
  }

  const list = $("tokenFlagsList");
  list.innerHTML = "";
  if (!report.flags?.length) {
    const li = document.createElement("li");
    li.className = "flag-item";
    li.textContent = "No risk flags triggered across DEX liquidity or GoPlus checks.";
    list.appendChild(li);
  } else {
    report.flags.forEach((f) => {
      const li = document.createElement("li");
      li.className = "flag-item";
      li.innerHTML = `
        <div class="flag-head">
          <span class="flag-code">${escapeHtml(f.code)}</span>
          <span class="flag-sev ${sevBadgeClass(f.severity)}">${escapeHtml(f.severity)}</span>
        </div>
        <div>${escapeHtml(f.detail)}</div>
      `;
      list.appendChild(li);
    });
  }
}

function renderSolidityReport(analysis) {
  $("solidityError").classList.add("hidden");
  $("solidityResult").classList.remove("hidden");

  $("solContractTitle").textContent = analysis.contractName || "TargetContract";
  $("solLinesMeta").textContent = `${analysis.linesAnalyzed} lines analyzed locally`;
  $("solRiskScore").textContent = `${analysis.riskScore}/100`;

  const tier = $("solRiskTier");
  tier.textContent = analysis.riskTier;
  tier.className = `verdict-badge ${tierClassForVerdict(analysis.riskTier)}`;
  $("solFindingCount").textContent = String(analysis.findingCount);

  const list = $("solFindingsList");
  list.innerHTML = "";
  if (!analysis.findings?.length) {
    const li = document.createElement("li");
    li.className = "flag-item";
    li.textContent = "No static high-risk patterns matched. Consider full manual or x402 Gemini triage.";
    list.appendChild(li);
  } else {
    analysis.findings.forEach((f) => {
      const li = document.createElement("li");
      li.className = "flag-item";
      li.innerHTML = `
        <div class="flag-head">
          <span class="flag-code">${escapeHtml(f.id)} · L${f.line}</span>
          <span class="flag-sev ${sevBadgeClass(f.severity)}">${escapeHtml(f.severity)}</span>
        </div>
        <div>${escapeHtml(f.title)}</div>
        <div class="flag-evidence">${escapeHtml(f.evidence)}</div>
        <div class="flag-remediation">${escapeHtml(f.remediation)}</div>
      `;
      list.appendChild(li);
    });
  }
}

function renderX402Catalog(catalog) {
  $("x402NetworkVal").textContent = catalog.network || "eip155:8453";
  $("x402PayToVal").textContent = catalog.payTo || "";
  const container = $("x402CatalogList");
  container.innerHTML = "";
  (catalog.resources || []).forEach((ep) => {
    const div = document.createElement("div");
    div.className = "catalog-item";
    div.innerHTML = `
      <span class="mono">${escapeHtml(ep.method)} ${escapeHtml(ep.path)}</span>
      <span class="amount-badge">${escapeHtml(ep.priceUsd)}</span>
    `;
    container.appendChild(div);
  });
}

function renderX402Outcome(resp) {
  $("x402Error").classList.add("hidden");
  $("x402InvoiceCard").classList.add("hidden");
  $("x402SuccessCard").classList.add("hidden");

  if (!resp.ok && resp.status !== 402) {
    $("x402Error").textContent = resp.error || "x402 request failed";
    $("x402Error").classList.remove("hidden");
    return;
  }

  if (resp.paymentRequired) {
    $("x402InvoiceCard").classList.remove("hidden");
    const accept = resp.invoice?.primaryAccept;
    $("x402HttpBadge").textContent = "HTTP 402 PAYMENT REQUIRED";
    $("x402AmountBadge").textContent = accept?.amountFormatted || "Base USDC";

    const rows = [
      ["Scheme / Network", `${accept?.scheme || "exact"} · ${accept?.network || "eip155:8453"}`],
      ["Pay-To", accept?.payTo || "0x445F7447532d3e9300194E289C7C023A5f3CFc9E"],
      ["Asset", `${accept?.assetName || "USD Coin"} (${shortenAddr(accept?.asset)})`],
      ["Atomic Amount", accept?.amountAtomic || "--"],
      ["Header Replay", "Supply signed X-PAYMENT / PAYMENT-SIGNATURE above"],
    ];
    const body = $("x402InvoiceBody");
    body.innerHTML = "";
    rows.forEach(([k, v]) => {
      const row = document.createElement("div");
      row.className = "kv-row";
      row.innerHTML = `<span class="kv-k">${escapeHtml(k)}</span><span class="kv-v mono">${escapeHtml(v)}</span>`;
      body.appendChild(row);
    });
    $("x402RawJson").textContent = JSON.stringify(resp.invoice?.raw || resp.body || {}, null, 2);
    return;
  }

  $("x402SuccessCard").classList.remove("hidden");
  $("x402SuccessJson").textContent = JSON.stringify(resp.result || {}, null, 2);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function runTokenPreflight() {
  const chain = $("chainSelect").value;
  const address = $("tokenAddressInput").value.trim();
  $("tokenError").classList.add("hidden");
  $("runTokenBtn").disabled = true;
  $("runTokenBtn").textContent = "Checking GoPlus + DexScreener...";
  try {
    const resp = await sendBgMessage("PREFLIGHT_TOKEN", { chain, address });
    if (!resp.ok) {
      $("tokenError").textContent = resp.error || "Token preflight failed";
      $("tokenError").classList.remove("hidden");
    } else {
      renderTokenReport(resp.report);
    }
  } finally {
    $("runTokenBtn").disabled = false;
    $("runTokenBtn").textContent = "Run Free Preflight";
  }
}

async function runSolidityPreflight() {
  const contractName = $("contractNameInput").value.trim() || "TargetContract";
  const sourceCode = $("soliditySourceInput").value;
  $("solidityError").classList.add("hidden");
  $("runSolidityBtn").disabled = true;
  try {
    const resp = await sendBgMessage("PREFLIGHT_SOLIDITY", { contractName, sourceCode });
    if (!resp.ok) {
      $("solidityError").textContent = resp.error || "Solidity triage failed";
      $("solidityError").classList.remove("hidden");
    } else {
      renderSolidityReport(resp.analysis);
    }
  } finally {
    $("runSolidityBtn").disabled = false;
  }
}

async function refreshX402Discovery() {
  const pill = $("x402StatusPill");
  const text = $("x402StatusText");
  pill.className = "status-pill status-checking";
  text.textContent = "Checking x402...";
  const resp = await sendBgMessage("X402_DISCOVER");
  if (resp.ok && resp.catalog) {
    pill.className = "status-pill status-online";
    text.textContent = "x402 Online";
    renderX402Catalog(resp.catalog);
  } else {
    pill.className = "status-pill status-offline";
    text.textContent = "x402 Offline";
  }
}

async function invokeX402(routePathOverride = null) {
  const endpointPath = routePathOverride || $("x402RouteSelect").value;
  $("x402RouteSelect").value = endpointPath;

  const payload =
    endpointPath === "/api/v1/token-risk-brief"
      ? {
          chain: $("chainSelect").value || "base",
          address: $("tokenAddressInput").value.trim() || SAMPLE_USDC_BASE,
        }
      : {
          contractName: $("contractNameInput").value.trim() || "VaultSample",
          sourceCode: $("soliditySourceInput").value.trim() || SAMPLE_SOLIDITY,
        };

  const paymentHeaderValue = $("xPaymentHeaderInput").value.trim();
  $("x402InvokeBtn").disabled = true;
  $("x402InvokeBtn").textContent = "Contacting Cloud Run x402...";
  try {
    const resp = await sendBgMessage("X402_ESCALATE", {
      endpointPath,
      payload,
      paymentHeaderValue,
    });
    renderX402Outcome(resp);
  } finally {
    $("x402InvokeBtn").disabled = false;
    $("x402InvokeBtn").textContent = "Request Live 402 Invoice / Replay";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  $("scanTabBtn").addEventListener("click", scanActiveTab);
  $("runTokenBtn").addEventListener("click", runTokenPreflight);
  $("sampleUsdcBtn").addEventListener("click", () => {
    $("chainSelect").value = "base";
    $("tokenAddressInput").value = SAMPLE_USDC_BASE;
  });

  $("loadSampleSolBtn").addEventListener("click", () => {
    $("contractNameInput").value = "VulnerableVault";
    $("soliditySourceInput").value = SAMPLE_SOLIDITY;
  });
  $("runSolidityBtn").addEventListener("click", runSolidityPreflight);

  $("escalateTokenBtn").addEventListener("click", () => {
    switchTab("x402");
    invokeX402("/api/v1/token-risk-brief");
  });

  $("escalateSolidityBtn").addEventListener("click", () => {
    switchTab("x402");
    invokeX402("/api/v1/solidity-triage");
  });

  $("x402InvokeBtn").addEventListener("click", () => invokeX402());
  $("x402RefreshBtn").addEventListener("click", refreshX402Discovery);

  $("openCoffeeTopBtn").addEventListener("click", openCoffeeModal);
  $("openCoffeeFooterBtn").addEventListener("click", openCoffeeModal);
  $("coffeeThanksPill").addEventListener("click", openCoffeeModal);
  $("closeCoffeeModalBtn").addEventListener("click", closeCoffeeModal);
  $("coffeeLaterBtn").addEventListener("click", closeCoffeeModal);
  $("coffeeModal").addEventListener("click", (ev) => {
    if (ev.target === $("coffeeModal")) closeCoffeeModal();
  });
  $("copyTipAddrBtn").addEventListener("click", copyTipAddress);
  $("coffeeSupportedBtn").addEventListener("click", async () => {
    await saveCoffeeSupported(true);
    renderCoffeeState(true);
    closeCoffeeModal();
  });

  loadCoffeeSupported().then(renderCoffeeState);
  scanActiveTab();
  refreshX402Discovery();
});
