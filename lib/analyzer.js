export const CHAIN_ID_MAP = {
  base: "8453",
  ethereum: "1",
  eth: "1",
  arbitrum: "42161",
  polygon: "137",
  bsc: "56",
};

const SEVERITY_WEIGHTS = {
  critical: 30,
  high: 20,
  medium: 10,
  low: 5,
};

export function validateEvmAddress(address) {
  const trimmed = String(address || "").trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) {
    throw new Error("Invalid EVM contract address (expected 0x followed by 40 hex characters)");
  }
  return trimmed;
}

export function normalizeChain(chain = "base") {
  const key = String(chain || "base").trim().toLowerCase();
  const chainId = CHAIN_ID_MAP[key];
  if (!chainId) {
    throw new Error(`Unsupported chain "${chain}". Supported: ${Object.keys(CHAIN_ID_MAP).join(", ")}`);
  }
  return { chain: key === "eth" ? "ethereum" : key, chainId };
}

/**
 * Normalize DexScreener pairs & GoPlus token security payload into a deterministic risk brief.
 */
export function scoreTokenRisk(dexPairs, goPlusData, { chain = "base", address, telemetryErrors = [] }) {
  const flags = [];
  let riskScore = 0;

  const addFlag = (code, severity, detail, weight) => {
    flags.push({ code, severity, detail });
    riskScore += weight;
  };

  const pairs = Array.isArray(dexPairs) ? dexPairs : [];
  const matchingPairs = pairs.filter((p) => {
    const pChain = String(p?.chainId || "").toLowerCase();
    return !chain || pChain === chain || (chain === "ethereum" && pChain === "eth");
  });
  const sortedPairs = (matchingPairs.length ? matchingPairs : pairs)
    .slice()
    .sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0));

  const topPair = sortedPairs[0] || null;
  const addrLower = String(address || "").toLowerCase();
  const basePair = sortedPairs.find((p) => String(p?.baseToken?.address || "").toLowerCase() === addrLower) || null;
  const quotePair = sortedPairs.find((p) => String(p?.quoteToken?.address || "").toLowerCase() === addrLower) || null;
  const matchedTokenSide = basePair?.baseToken || quotePair?.quoteToken || topPair?.baseToken || null;

  const liquidityUsd = Number((basePair || topPair)?.liquidity?.usd || 0);
  const fdvUsd = Number((basePair || topPair)?.fdv || 0);
  const volume24hUsd = Number((basePair || topPair)?.volume?.h24 || 0);
  const priceUsd = basePair?.priceUsd ? String(basePair.priceUsd) : topPair?.priceUsd ? String(topPair.priceUsd) : null;
  const symbol = goPlusData?.token_symbol || matchedTokenSide?.symbol || null;
  const name = goPlusData?.token_name || matchedTokenSide?.name || null;

  if (!topPair) {
    addFlag("NO_ACTIVE_DEX_POOL", "high", "No active DEX liquidity pool found on DexScreener", 35);
  } else {
    if (liquidityUsd < 10000) {
      addFlag(
        "CRITICAL_LOW_LIQUIDITY",
        "high",
        `Top pool liquidity is very low ($${liquidityUsd.toFixed(0)} < $10,000)`,
        30
      );
    } else if (liquidityUsd < 50000) {
      addFlag(
        "MODERATE_LOW_LIQUIDITY",
        "medium",
        `Top pool liquidity is thin ($${liquidityUsd.toFixed(0)} < $50,000)`,
        12
      );
    }

    if (liquidityUsd > 0 && fdvUsd / liquidityUsd > 100) {
      addFlag(
        "EXTREME_FDV_LIQUIDITY_RATIO",
        "medium",
        `FDV/Liquidity ratio is ${(fdvUsd / liquidityUsd).toFixed(1)}x (> 100x)`,
        15
      );
    }
  }

  let security = null;
  if (goPlusData && typeof goPlusData === "object") {
    const buyTax = Number(goPlusData.buy_tax || 0);
    const sellTax = Number(goPlusData.sell_tax || 0);
    const holders = Array.isArray(goPlusData.holders) ? goPlusData.holders : [];
    const topHolderPct = holders.reduce((acc, h) => acc + Number(h.percent || 0), 0);

    security = {
      isHoneypot: String(goPlusData.is_honeypot) === "1",
      cannotSellAll: String(goPlusData.cannot_sell_all) === "1",
      isMintable: String(goPlusData.is_mintable) === "1",
      ownerChangeBalance: String(goPlusData.owner_change_balance) === "1",
      isBlacklisted: String(goPlusData.is_blacklisted) === "1",
      isOpenSource: String(goPlusData.is_open_source) === "1",
      isProxy: String(goPlusData.is_proxy) === "1",
      buyTaxPct: Number((buyTax * 100).toFixed(2)),
      sellTaxPct: Number((sellTax * 100).toFixed(2)),
      holderCount: goPlusData.holder_count ? Number(goPlusData.holder_count) : null,
      topHolderPct: holders.length ? Number((topHolderPct * 100).toFixed(1)) : null,
    };

    if (security.isHoneypot) {
      addFlag("HONEYPOT_DETECTED", "critical", "GoPlus flagged token as honeypot / cannot sell", 60);
    }
    if (security.cannotSellAll) {
      addFlag("CANNOT_SELL_ALL", "high", "GoPlus flagged restriction on selling full balance", 30);
    }
    if (security.isMintable) {
      addFlag("MINTABLE_SUPPLY", "medium", "Owner/privileged role can mint new tokens", 15);
    }
    if (security.ownerChangeBalance) {
      addFlag("OWNER_BALANCE_MUTATION", "critical", "Privileged address can modify holder balances", 45);
    }
    if (security.isBlacklisted) {
      addFlag("BLACKLIST_FUNCTION", "low", "Contract includes address blacklisting capability", 8);
    }
    if (String(goPlusData.is_open_source) === "0") {
      addFlag("UNVERIFIED_SOURCE", "medium", "Contract source code is not verified/open-source", 15);
    }
    if (buyTax > 0.05 || sellTax > 0.05) {
      addFlag(
        "HIGH_TRADING_TAX",
        sellTax > 0.15 || buyTax > 0.15 ? "high" : "medium",
        `Elevated token tax (buy ${(buyTax * 100).toFixed(1)}%, sell ${(sellTax * 100).toFixed(1)}%)`,
        sellTax > 0.15 || buyTax > 0.15 ? 25 : 12
      );
    }
    if (holders.length > 0 && topHolderPct > 0.5) {
      addFlag(
        "CONCENTRATED_HOLDERS",
        "medium",
        `Top reported holders control ${(topHolderPct * 100).toFixed(1)}% of tracked supply`,
        15
      );
    }
  } else {
    flags.push({
      code: "GOPLUS_DATA_UNAVAILABLE",
      severity: "low",
      detail: "GoPlus security payload unavailable; score reflects available market telemetry only",
    });
  }

  riskScore = Math.min(100, riskScore);
  const verdict = riskScore >= 60 ? "AVOID" : riskScore >= 25 ? "CAUTION" : "LOWER_RISK";

  return {
    chain,
    address,
    token: { name, symbol, priceUsd },
    market: {
      dexId: topPair?.dexId || null,
      pairAddress: topPair?.pairAddress || null,
      pairUrl: topPair?.url || null,
      liquidityUsd,
      fdvUsd,
      volume24hUsd,
      poolCount: sortedPairs.length,
    },
    security,
    securityTelemetryAvailable: Boolean(goPlusData),
    dexTelemetryAvailable: Boolean(topPair),
    telemetryErrors,
    riskScore,
    verdict,
    flags,
  };
}

function stripComments(line) {
  return line.replace(/\/\/.*$/, "").trim();
}

function findLineNumber(source, index) {
  return source.slice(0, index).split("\n").length;
}

/**
 * Local deterministic static analyzer for Solidity & ERC-20 security red flags.
 */
export function analyzeSolidityLocal(sourceCode, contractName = "TargetContract") {
  if (typeof sourceCode !== "string" || sourceCode.trim().length < 10) {
    throw new Error("sourceCode must be a non-empty Solidity string (min 10 chars)");
  }

  const lines = sourceCode.split("\n");
  const findings = [];
  const seen = new Set();

  const addFinding = ({ id, severity, title, line, evidence, remediation }) => {
    const key = `${id}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ id, severity, title, line, evidence: evidence.trim(), remediation });
  };

  lines.forEach((raw, idx) => {
    const line = stripComments(raw);
    if (!line) return;
    const lineNum = idx + 1;

    if (/\btx\.origin\b/.test(line)) {
      addFinding({
        id: "SOL-TX-ORIGIN",
        severity: "high",
        title: "Authentication relies on tx.origin",
        line: lineNum,
        evidence: line,
        remediation: "Replace tx.origin with msg.sender or role-based access control.",
      });
    }

    if (/\.delegatecall\s*\(/.test(line)) {
      addFinding({
        id: "SOL-DELEGATECALL",
        severity: "critical",
        title: "delegatecall exposes caller storage layout",
        line: lineNum,
        evidence: line,
        remediation: "Restrict delegatecall targets to immutable vetted implementations.",
      });
    }

    if (/\b(selfdestruct|suicide)\s*\(/.test(line)) {
      addFinding({
        id: "SOL-SELFDESTRUCT",
        severity: "high",
        title: "Use of selfdestruct/suicide detected",
        line: lineNum,
        evidence: line,
        remediation: "Remove selfdestruct and use explicit pause/withdrawal flows.",
      });
    }

    if (/\.send\s*\(/.test(line) && !/\brequire\s*\(/.test(line) && !/=/.test(line)) {
      addFinding({
        id: "SOL-UNCHECKED-SEND",
        severity: "medium",
        title: "Unchecked return value on .send()",
        line: lineNum,
        evidence: line,
        remediation: "Check the boolean return value of .send() or prefer checked .call.",
      });
    }

    if (/(block\.timestamp|blockhash\s*\(|block\.prevrandao|block\.difficulty).*%|%.*(block\.timestamp|blockhash\s*\(|block\.prevrandao|block\.difficulty)/.test(line)) {
      addFinding({
        id: "SOL-WEAK-RANDOMNESS",
        severity: "medium",
        title: "Predictable randomness via block metadata modulo",
        line: lineNum,
        evidence: line,
        remediation: "Use Chainlink VRF or commit-reveal instead of block metadata.",
      });
    }

    if (/\.latestRoundData\s*\(/.test(line)) {
      const windowText = lines
        .slice(Math.max(0, idx - 1), Math.min(lines.length, idx + 8))
        .map(stripComments)
        .join("\n");
      const checksFreshness =
        /updatedAt/.test(windowText) &&
        (/answeredInRound/.test(windowText) || /block\.timestamp\s*-/.test(windowText));
      if (!checksFreshness) {
        addFinding({
          id: "SOL-STALE-ORACLE",
          severity: "high",
          title: "Chainlink latestRoundData() missing staleness check",
          line: lineNum,
          evidence: line,
          remediation: "Validate answer > 0, updatedAt != 0, heartbeat freshness, and answeredInRound >= roundId.",
        });
      }
    }

    if (/[A-Za-z0-9_)]\s*\/\s*[A-Za-z0-9_(]+\s*\*\s*[A-Za-z0-9_(]+/.test(line)) {
      addFinding({
        id: "SOL-DIV-BEFORE-MUL",
        severity: "low",
        title: "Division before multiplication precision loss",
        line: lineNum,
        evidence: line,
        remediation: "Multiply before dividing or use Math.mulDiv.",
      });
    }

    // ERC-20 specific red-flag heuristics
    if (/\bfunction\s+(?:setTax|setFee|updateFee|setBuyFee|setSellFee)\s*\(/i.test(line)) {
      const windowText = lines.slice(idx, Math.min(lines.length, idx + 6)).map(stripComments).join(" ");
      if (!/require\s*\([^)]*(?:<=|<)\s*(?:10|15|20|25|100|500|1000)/.test(windowText)) {
        addFinding({
          id: "ERC20-UNBOUNDED-FEE",
          severity: "high",
          title: "Dynamic tax/fee setter lacks visible upper bound",
          line: lineNum,
          evidence: line,
          remediation: "Enforce a hard cap (e.g. fee <= 500 bps) in fee setter functions.",
        });
      }
    }

    if (/\bfunction\s+(?:blacklist|addToBlacklist|setBlacklisted|freezeAccount)\s*\(/i.test(line)) {
      addFinding({
        id: "ERC20-BLACKLIST",
        severity: "medium",
        title: "Privileged address blacklist/freeze control",
        line: lineNum,
        evidence: line,
        remediation: "Document centralization risk or renounce blacklist admin keys.",
      });
    }

    if (/\bfunction\s+mint\s*\(/i.test(line) && /\b(?:public|external)\b/.test(line)) {
      const windowText = lines.slice(idx, Math.min(lines.length, idx + 4)).map(stripComments).join(" ");
      if (!/\b(?:onlyOwner|onlyMinter|onlyRole)\b/.test(windowText)) {
        addFinding({
          id: "ERC20-PUBLIC-MINT",
          severity: "critical",
          title: "Public/external mint() without visible access modifier",
          line: lineNum,
          evidence: line,
          remediation: "Guard mint() with strict role checks and supply caps.",
        });
      }
    }
  });

  // Reentrancy & unchecked low-level .call
  const callRegex = /\.call(?:\s*\{[^}]*\})?\s*\(/g;
  let match;
  while ((match = callRegex.exec(sourceCode)) !== null) {
    const lineNum = findLineNumber(sourceCode, match.index);
    const snippetLine = stripComments(lines[lineNum - 1] || "");
    if (!snippetLine) continue;

    const lookahead = lines.slice(lineNum, Math.min(lines.length, lineNum + 15));
    const hasStateWriteAfter = lookahead.some((l) => {
      const clean = stripComments(l);
      if (!clean || clean.startsWith("require") || clean.startsWith("emit") || clean.startsWith("if")) {
        return false;
      }
      return (
        /[A-Za-z_][A-Za-z0-9_]*\s*\[[^\]]+\]\s*(\+=|-=|=)\s*/.test(clean) ||
        /\b(balances|shares|debt|collateral|claimed|withdrawn|rewardDebt)\b[^;]*(=|\+=|-=)/.test(clean)
      );
    });

    if (hasStateWriteAfter) {
      addFinding({
        id: "SOL-REENTRANCY",
        severity: "critical",
        title: "State updated after external low-level .call (reentrancy)",
        line: lineNum,
        evidence: snippetLine,
        remediation: "Apply Checks-Effects-Interactions and use ReentrancyGuard.",
      });
    }

    const assignsReturn =
      /\(\s*bool\s+[A-Za-z_][A-Za-z0-9_]*/.test(snippetLine) ||
      /bool\s+[A-Za-z_][A-Za-z0-9_]*\s*=/.test(snippetLine);
    const wrappedInRequire = /\brequire\s*\(/.test(snippetLine);
    if (!assignsReturn && !wrappedInRequire) {
      addFinding({
        id: "SOL-UNCHECKED-CALL",
        severity: "high",
        title: "Unchecked return value on low-level .call",
        line: lineNum,
        evidence: snippetLine,
        remediation: "Capture `(bool ok, ) = target.call(...)` and revert when `!ok`.",
      });
    }
  }

  const severitySummary = { critical: 0, high: 0, medium: 0, low: 0 };
  let score = 0;
  for (const f of findings) {
    severitySummary[f.severity] = (severitySummary[f.severity] || 0) + 1;
    score += SEVERITY_WEIGHTS[f.severity] || 0;
  }

  const riskScore = Math.min(100, score);
  const riskTier =
    riskScore >= 60 ? "CRITICAL" : riskScore >= 30 ? "HIGH" : riskScore >= 10 ? "MEDIUM" : "LOW";

  return {
    contractName: String(contractName || "TargetContract"),
    linesAnalyzed: lines.length,
    riskScore,
    riskTier,
    severitySummary,
    findingCount: findings.length,
    findings,
    recommendations: [...new Set(findings.map((f) => f.remediation))],
  };
}
