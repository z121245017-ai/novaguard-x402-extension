(() => {
  const CHAIN_PATTERNS = [
    { chain: "base", regex: /(?:basescan\.org|dexscreener\.com\/base|geckoterminal\.com\/base|chain=base|\bbase\b)/i },
    { chain: "arbitrum", regex: /(?:arbiscan\.io|dexscreener\.com\/arbitrum|geckoterminal\.com\/arbitrum|\barbitrum\b)/i },
    { chain: "polygon", regex: /(?:polygonscan\.com|dexscreener\.com\/polygon|geckoterminal\.com\/polygon|\bpolygon\b)/i },
    { chain: "bsc", regex: /(?:bscscan\.com|dexscreener\.com\/bsc|geckoterminal\.com\/bsc|\bbsc\b|binance smart chain)/i },
    { chain: "ethereum", regex: /(?:etherscan\.io|dexscreener\.com\/ethereum|geckoterminal\.com\/eth|\bethereum\b|\bmainnet\b)/i }
  ];

  function extractContext() {
    const url = window.location.href || "";
    const title = document.title || "";
    const selectedText = String(window.getSelection ? window.getSelection().toString() : "").trim();

    const codeNodes = Array.from(
      document.querySelectorAll("pre, code, textarea, .blob-code-inner, .ace_content, .CodeMirror-code")
    );
    const codeText = codeNodes
      .map((el) => (el.value !== undefined ? el.value : el.innerText || el.textContent || ""))
      .filter((t) => t && t.trim().length > 20)
      .join("\n")
      .slice(0, 60000);

    const bodyText = (document.body ? document.body.innerText || "" : "").slice(0, 100000);
    const combinedText = [selectedText, codeText, bodyText].filter(Boolean).join("\n");

    const seen = new Map();
    const collect = (src, fromUrl) => {
      if (!src) return;
      const matches = src.match(/0x[a-fA-F0-9]{40}/g) || [];
      for (const addr of matches) {
        if (/^0x0{40}$/i.test(addr) || /^0x0{36}dead$/i.test(addr)) continue;
        const lower = addr.toLowerCase();
        if (!seen.has(lower)) {
          seen.set(lower, { address: addr, fromUrl, occurrences: 1 });
        } else {
          const item = seen.get(lower);
          item.occurrences += 1;
          if (fromUrl) item.fromUrl = true;
        }
      }
    };
    collect(url, true);
    collect(combinedText, false);

    const addresses = Array.from(seen.values())
      .sort((a, b) => {
        if (a.fromUrl !== b.fromUrl) return a.fromUrl ? -1 : 1;
        return b.occurrences - a.occurrences;
      })
      .slice(0, 12);

    let chain = "base";
    for (const p of CHAIN_PATTERNS) {
      if (p.regex.test(url)) {
        chain = p.chain;
        break;
      }
    }
    if (chain === "base") {
      const head = bodyText.slice(0, 8000);
      for (const p of CHAIN_PATTERNS) {
        if (p.regex.test(head)) {
          chain = p.chain;
          break;
        }
      }
    }

    const solCandidate = selectedText.length > 20 ? selectedText : codeText || bodyText;
    const hasSolidity =
      /\bpragma\s+solidity\b/i.test(solCandidate) ||
      (/\b(?:contract|interface|library|abstract\s+contract)\s+[A-Za-z_][A-Za-z0-9_]*/.test(solCandidate) &&
        /\bfunction\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(solCandidate));

    let solidity = { found: false, contractName: null, sourceCode: "", lineCount: 0 };
    if (hasSolidity) {
      let trimmed = solCandidate.trim();
      const pragmaIdx = trimmed.search(/\b(?:\/\/\s*SPDX-License-Identifier:|pragma\s+solidity\b)/i);
      if (pragmaIdx > 0 && trimmed.length > 15000) {
        trimmed = trimmed.slice(pragmaIdx, pragmaIdx + 24000);
      } else if (trimmed.length > 24000) {
        trimmed = trimmed.slice(0, 24000);
      }
      const match = trimmed.match(/\b(?:abstract\s+)?(?:contract|library|interface)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      solidity = {
        found: true,
        contractName: match ? match[1] : "DetectedContract",
        sourceCode: trimmed,
        lineCount: trimmed.split("\n").length,
      };
    }

    return {
      url,
      title,
      chain,
      addresses,
      primaryAddress: addresses[0]?.address || "",
      solidity,
    };
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage && !window.__NOVAGUARD_LISTENER__) {
    window.__NOVAGUARD_LISTENER__ = true;
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === "EXTRACT_CONTEXT") {
        sendResponse({ ok: true, context: extractContext() });
      }
    });
  }

  return extractContext();
})();
