import { analyzeSolidityLocal, normalizeChain, scoreTokenRisk, validateEvmAddress } from "./lib/analyzer.js";
import {
  DEFAULT_X402_BASE_URL,
  buildX402RequestHeaders,
  decodePaymentRequiredHeader,
  parseX402Catalog,
} from "./lib/x402.js";

const FETCH_TIMEOUT_MS = 8000;

async function fetchJsonSafe(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const headersObj = {};
    res.headers.forEach((value, key) => {
      headersObj[key.toLowerCase()] = value;
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, headers: headersObj, json, text };
  } finally {
    clearTimeout(timer);
  }
}

async function handleTokenPreflight({ chain = "base", address }) {
  const validAddress = validateEvmAddress(address);
  const { chain: normChain, chainId } = normalizeChain(chain);

  const dexUrl = `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(validAddress)}`;
  const goPlusUrl = `https://api.gopluslabs.io/api/v1/token_security/${chainId}?contract_addresses=${encodeURIComponent(
    validAddress.toLowerCase()
  )}`;

  const telemetryErrors = [];
  const [dexResult, goPlusResult] = await Promise.allSettled([
    fetchJsonSafe(dexUrl, { headers: { Accept: "application/json" } }),
    fetchJsonSafe(goPlusUrl, { headers: { Accept: "application/json" } }),
  ]);

  let dexPairs = [];
  if (dexResult.status === "fulfilled" && dexResult.value.ok) {
    dexPairs = dexResult.value.json?.pairs || [];
  } else {
    const reason =
      dexResult.status === "rejected"
        ? dexResult.reason?.message || "DexScreener request failed"
        : `DexScreener HTTP ${dexResult.value.status}`;
    telemetryErrors.push(reason);
  }

  let goPlusData = null;
  if (goPlusResult.status === "fulfilled" && goPlusResult.value.ok) {
    const map = goPlusResult.value.json?.result || {};
    goPlusData = map[validAddress.toLowerCase()] || map[validAddress] || null;
    if (!goPlusData) {
      telemetryErrors.push("GoPlus returned no security record for this token/chain");
    }
  } else {
    const reason =
      goPlusResult.status === "rejected"
        ? goPlusResult.reason?.message || "GoPlus request failed"
        : `GoPlus HTTP ${goPlusResult.value.status}`;
    telemetryErrors.push(reason);
  }

  const report = scoreTokenRisk(dexPairs, goPlusData, {
    chain: normChain,
    address: validAddress,
    telemetryErrors,
  });

  await chrome.storage.local.set({
    lastTokenReport: { ...report, checkedAt: new Date().toISOString() },
  });

  return { ok: true, report };
}

async function handleSolidityPreflight({ contractName = "TargetContract", sourceCode }) {
  const analysis = analyzeSolidityLocal(sourceCode, contractName);
  await chrome.storage.local.set({
    lastSolidityReport: { ...analysis, checkedAt: new Date().toISOString() },
  });
  return { ok: true, analysis };
}

async function handleX402Discover() {
  const catalogUrl = `${DEFAULT_X402_BASE_URL}/.well-known/x402.json`;
  const healthUrl = `${DEFAULT_X402_BASE_URL}/health`;

  const [catalogRes, healthRes] = await Promise.allSettled([
    fetchJsonSafe(catalogUrl, { headers: { Accept: "application/json" } }),
    fetchJsonSafe(healthUrl, { headers: { Accept: "application/json" } }),
  ]);

  if (catalogRes.status !== "fulfilled" || !catalogRes.value.ok || !catalogRes.value.json) {
    throw new Error(
      catalogRes.status === "rejected"
        ? catalogRes.reason?.message || "Failed to reach x402 discovery endpoint"
        : `Discovery HTTP ${catalogRes.value.status}`
    );
  }

  const catalog = parseX402Catalog(catalogRes.value.json);
  const health =
    healthRes.status === "fulfilled" && healthRes.value.ok ? healthRes.value.json : null;

  return { ok: true, catalog, health };
}

async function handleX402Escalate({ endpointPath, payload, paymentHeaderValue = "" }) {
  const allowedPaths = new Set(["/api/v1/token-risk-brief", "/api/v1/solidity-triage"]);
  if (!allowedPaths.has(endpointPath)) {
    throw new Error(`Unsupported x402 escalation path: ${endpointPath}`);
  }

  const targetUrl = `${DEFAULT_X402_BASE_URL}${endpointPath}`;
  const headers = buildX402RequestHeaders(paymentHeaderValue);

  const res = await fetchJsonSafe(
    targetUrl,
    {
      method: "POST",
      headers,
      body: JSON.stringify(payload || {}),
    },
    15000
  );

  if (res.status === 402) {
    const rawHeader = res.headers["payment-required"] || res.headers["x-payment-required"] || "";
    const invoice = decodePaymentRequiredHeader(rawHeader);
    return {
      ok: true,
      status: 402,
      paymentRequired: true,
      endpointUrl: targetUrl,
      rawHeader,
      invoice,
      body: res.json || { error: res.text || "Payment required" },
    };
  }

  if (res.ok) {
    return {
      ok: true,
      status: res.status,
      paymentRequired: false,
      endpointUrl: targetUrl,
      settlementHeader: res.headers["payment-response"] || res.headers["x-payment-response"] || null,
      result: res.json,
    };
  }

  return {
    ok: false,
    status: res.status,
    endpointUrl: targetUrl,
    error: res.json?.error || res.text || `HTTP ${res.status}`,
    body: res.json,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const { type, data } = message || {};
  (async () => {
    if (type === "PREFLIGHT_TOKEN") {
      return await handleTokenPreflight(data || {});
    }
    if (type === "PREFLIGHT_SOLIDITY") {
      return await handleSolidityPreflight(data || {});
    }
    if (type === "X402_DISCOVER") {
      return await handleX402Discover();
    }
    if (type === "X402_ESCALATE") {
      return await handleX402Escalate(data || {});
    }
    return { ok: false, error: `Unknown message type: ${String(type)}` };
  })()
    .then((result) => sendResponse(result))
    .catch((err) => sendResponse({ ok: false, error: err?.message || "Unexpected error" }));

  return true;
});
