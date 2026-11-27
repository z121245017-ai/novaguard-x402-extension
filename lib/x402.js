export const DEFAULT_X402_BASE_URL = "https://novacraft-x402-api-981337528602.us-central1.run.app";
export const EXPECTED_PAY_TO = "0x445F7447532d3e9300194E289C7C023A5f3CFc9E";
export const EXPECTED_NETWORK = "eip155:8453";
export const EXPECTED_USDC_ASSET = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

/**
 * Format 6-decimal USDC atomic units (e.g. "20000" -> "$0.02 USDC").
 */
export function formatUsdcAtomic(amountAtomic) {
  const num = Number(amountAtomic);
  if (!Number.isFinite(num) || num < 0) return "$0.00 USDC";
  const usd = num / 1_000_000;
  return `$${usd.toFixed(usd < 0.01 && usd > 0 ? 4 : 2)} USDC`;
}

function decodeBase64Utf8(b64) {
  const normalized = String(b64 || "")
    .trim()
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(padded, "base64").toString("utf8");
  }
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Parse /.well-known/x402.json metadata from NovaCraft x402 API.
 */
export function parseX402Catalog(json) {
  if (!json || typeof json !== "object") {
    throw new Error("Invalid x402 catalog payload");
  }
  const resources = Array.isArray(json.resources) ? json.resources : [];
  return {
    x402Version: json.x402Version ?? 2,
    service: json.service || "NovaCraft x402 API",
    payTo: json.payTo || EXPECTED_PAY_TO,
    network: json.network || EXPECTED_NETWORK,
    facilitator: json.facilitator || "https://facilitator.payai.network",
    resources: resources.map((r) => ({
      method: r.method || "POST",
      path: r.path,
      priceUsd: r.priceUsd || "",
      network: r.network || json.network || EXPECTED_NETWORK,
      description: r.description || "",
      url: r.url || `${DEFAULT_X402_BASE_URL}${r.path}`,
    })),
  };
}

/**
 * Decode Base64-encoded PAYMENT-REQUIRED / X-PAYMENT-REQUIRED header from an HTTP 402 response.
 */
export function decodePaymentRequiredHeader(headerValue) {
  if (!headerValue || typeof headerValue !== "string") {
    return null;
  }
  try {
    const decodedText = decodeBase64Utf8(headerValue);
    const parsed = JSON.parse(decodedText);
    const accepts = Array.isArray(parsed.accepts)
      ? parsed.accepts.map((a) => ({
          scheme: a.scheme || "exact",
          network: a.network || EXPECTED_NETWORK,
          amountAtomic: String(a.amount ?? ""),
          amountFormatted: formatUsdcAtomic(a.amount),
          asset: a.asset || EXPECTED_USDC_ASSET,
          assetName: a.extra?.name || "USD Coin",
          payTo: a.payTo || EXPECTED_PAY_TO,
          maxTimeoutSeconds: a.maxTimeoutSeconds ?? 300,
        }))
      : [];

    return {
      x402Version: parsed.x402Version ?? 2,
      error: parsed.error || "Payment required",
      resource: parsed.resource || null,
      accepts,
      primaryAccept: accepts[0] || null,
      raw: parsed,
    };
  } catch (err) {
    return {
      parseError: err?.message || "Failed to decode PAYMENT-REQUIRED header",
      rawHeader: headerValue,
    };
  }
}

/**
 * Build request headers for x402 Pro Escalation.
 * Never fabricates payments: only attaches payment headers if the user explicitly provides a real receipt.
 */
export function buildX402RequestHeaders(paymentHeaderValue = "") {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const trimmed = String(paymentHeaderValue || "").trim();
  if (trimmed) {
    headers["X-PAYMENT"] = trimmed;
    headers["PAYMENT-SIGNATURE"] = trimmed;
  }
  return headers;
}
