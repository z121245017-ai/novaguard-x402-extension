export const CHAIN_PATTERNS = [
  { chain: "base", regex: /(?:basescan\.org|dexscreener\.com\/base|geckoterminal\.com\/base|chain=base|\bbase\b)/i },
  { chain: "arbitrum", regex: /(?:arbiscan\.io|dexscreener\.com\/arbitrum|geckoterminal\.com\/arbitrum|\barbitrum\b)/i },
  { chain: "polygon", regex: /(?:polygonscan\.com|dexscreener\.com\/polygon|geckoterminal\.com\/polygon|\bpolygon\b)/i },
  { chain: "bsc", regex: /(?:bscscan\.com|dexscreener\.com\/bsc|geckoterminal\.com\/bsc|\bbsc\b|binance smart chain)/i },
  { chain: "ethereum", regex: /(?:etherscan\.io|dexscreener\.com\/ethereum|geckoterminal\.com\/eth|\bethereum\b|\bmainnet\b)/i }
];

const ZERO_ADDRESS_RE = /^0x0{40}$/i;
const DEAD_ADDRESS_RE = /^0x0{36}[dD][eE][aA][dD]$/i;

/**
 * Extract unique EVM addresses (0x + 40 hex chars), prioritizing URL matches
 * and filtering out zero/burn addresses by default.
 */
export function extractEvmAddresses(text = "", url = "") {
  const seen = new Map();
  const addMatches = (source, fromUrl) => {
    if (typeof source !== "string" || !source) return;
    const matches = source.match(/0x[a-fA-F0-9]{40}/g) || [];
    for (const raw of matches) {
      if (ZERO_ADDRESS_RE.test(raw) || DEAD_ADDRESS_RE.test(raw)) continue;
      const lower = raw.toLowerCase();
      if (!seen.has(lower)) {
        seen.set(lower, { address: raw, lower, fromUrl, occurrences: 1 });
      } else {
        const entry = seen.get(lower);
        entry.occurrences += 1;
        if (fromUrl) entry.fromUrl = true;
      }
    }
  };

  addMatches(url, true);
  addMatches(text, false);

  return Array.from(seen.values()).sort((a, b) => {
    if (a.fromUrl !== b.fromUrl) return a.fromUrl ? -1 : 1;
    return b.occurrences - a.occurrences;
  });
}

/**
 * Infer target EVM chain from page URL and surrounding text. Defaults to "base".
 */
export function detectChainFromUrlAndText(url = "", text = "") {
  const urlStr = String(url || "");
  for (const entry of CHAIN_PATTERNS) {
    if (entry.regex.test(urlStr)) return entry.chain;
  }
  const snippet = String(text || "").slice(0, 8000);
  for (const entry of CHAIN_PATTERNS) {
    if (entry.regex.test(snippet)) return entry.chain;
  }
  return "base";
}

/**
 * Detect whether a text/code block looks like Solidity and extract contract name.
 */
export function extractSoliditySnippet(text = "", url = "") {
  const raw = String(text || "").trim();
  if (raw.length < 16) {
    return { found: false, contractName: null, sourceCode: "", lineCount: 0 };
  }

  const hasSoliditySignals =
    /\bpragma\s+solidity\b/i.test(raw) ||
    (/\b(?:contract|interface|library|abstract\s+contract)\s+[A-Za-z_][A-Za-z0-9_]*/.test(raw) &&
      /\bfunction\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(raw)) ||
    (/\.sol(?:[#?]|$)/i.test(String(url || "")) && /\b(?:function|mapping|event|modifier|uint256)\b/.test(raw));

  if (!hasSoliditySignals) {
    return { found: false, contractName: null, sourceCode: "", lineCount: 0 };
  }

  // Trim overly huge web pages around pragma solidity if embedded in prose
  let sourceCode = raw;
  const pragmaIdx = raw.search(/\b(?:\/\/\s*SPDX-License-Identifier:|pragma\s+solidity\b)/i);
  if (pragmaIdx > 0 && raw.length > 15000) {
    sourceCode = raw.slice(pragmaIdx, pragmaIdx + 24000);
  } else if (sourceCode.length > 24000) {
    sourceCode = sourceCode.slice(0, 24000);
  }

  const contractMatch = sourceCode.match(/\b(?:abstract\s+)?(?:contract|library|interface)\s+([A-Za-z_][A-Za-z0-9_]*)/);
  const contractName = contractMatch ? contractMatch[1] : "DetectedContract";
  const lineCount = sourceCode.split("\n").length;

  return {
    found: true,
    contractName,
    sourceCode,
    lineCount,
  };
}
