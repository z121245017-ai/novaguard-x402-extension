# Chrome Web Store Submission Kit — NovaGuard (v1.1.0)

## 1. Store Listing Copy (English / 中文双语)

### Extension Title (<= 75 chars, verified 50 chars)
- **EN**: `NovaGuard - Web3 Token Safety & Solidity Inspector`
- **ZH**: `NovaGuard - Web3 代币安全检测与 Solidity 智能合约审计`

### Short Summary (<= 132 chars)
- **EN**: `Free local EVM token & Solidity security preflight (GoPlus + DexScreener) with optional Base USDC x402 Pro escalation.`
- **ZH**: `免费本地 EVM 代币与 Solidity 安全预检（GoPlus + DexScreener + 静态规则），按需一键触发 Base USDC x402 深度研判。`

### Category & Language
- **Category**: `Developer Tools`
- **Primary Language**: `English (United States)` (with bilingual documentation)
- **Homepage URL**: `https://z121245017-ai.github.io/novaguard-x402-extension/`
- **Privacy Policy URL**: `https://z121245017-ai.github.io/novaguard-x402-extension/privacy.html`
- **Direct GitHub Release `v1.1.0` ZIP (Free Sideload)**: `https://github.com/z121245017-ai/novaguard-x402-extension/releases/download/v1.1.0/novaguard-x402-extension-v1.1.0.zip`

### Detailed Description (EN)
NovaGuard x402 is a lightweight, zero-tracking Web3 security preflight extension built on Manifest V3.

**What it does for free (zero wallet connection, zero API keys):**
- **Active-Tab Context Extraction**: When you open the popup or click *Scan Tab*, NovaGuard extracts EVM contract addresses (`0x...`), infers the network (`Base`, `Ethereum`, `Arbitrum`, `Polygon`, `BSC`), and detects Solidity source snippets on block explorers or GitHub `.sol` pages.
- **Live Token Preflight**: Queries public GoPlus Token Security and DexScreener liquidity endpoints to compute a deterministic 0–100 risk score (`LOWER_RISK` / `CAUTION` / `AVOID`), surfacing honeypot flags, buy/sell taxes, owner balance-mutation risks, unverified source, and thin liquidity.
- **Local Solidity & ERC-20 Static Triage**: Runs deterministic pattern checks locally in your browser (reentrancy CEI violations, `tx.origin` auth, arbitrary `delegatecall`, `selfdestruct`, stale Chainlink `latestRoundData()`, unchecked `.call`/`.send()`, unbounded fee setters, and unguarded public `mint()`).

**Optional x402 Pro Escalation (Pay-per-call via Base Mainnet USDC):**
- Connects to `https://novacraft-x402-api-981337528602.us-central1.run.app` (`/.well-known/x402.json`).
- Surfaces live `HTTP 402 Payment Required` invoices (`PAYMENT-REQUIRED` Base64 header) for `POST /api/v1/token-risk-brief` (`$0.02 USDC`) and `POST /api/v1/solidity-triage` (`$0.05 USDC`) payable to `0x445F7447532d3e9300194E289C7C023A5f3CFc9E` on Base (`eip155:8453`).
- Supports manual replay with a user-supplied `X-PAYMENT` / `PAYMENT-SIGNATURE` receipt header—never signs transactions automatically and never stores private keys.

### 详细说明 (ZH)
NovaGuard x402 是一款基于 Manifest V3 的零追踪 Web3 安全预检扩展：
- **免费本地预检**：点击弹窗或 *Scan Tab* 时，仅在本地提取当前标签页的 EVM 合约地址（`0x...`）与 Solidity 代码片段，结合 GoPlus 安全接口与 DexScreener 流动性数据输出 0–100 风险评分与静态漏洞位置。
- **可选 x402 Pro 深度研判**：原生对接线上 Cloud Run x402 v2 服务，实时展示 `HTTP 402 Payment Required` 账单（Base Mainnet USDC：`token-risk-brief` `$0.02`，`solidity-triage` `$0.05`），支持用户手动填写已签名 `X-PAYMENT` 凭证回放，不索取私钥、不自动扣费。

---

## 2. Permissions & Host Permissions Justification

| Permission / Host | Justification for Chrome Web Store Review |
| :--- | :--- |
| `activeTab` | Grants temporary read access to the currently active tab *only* when the user explicitly clicks the extension icon or *Scan Tab*, used to extract `0x...` contract addresses and Solidity snippets from block explorers or code pages. No background tab tracking. |
| `scripting` | Injects `content.js` on demand into the active tab after user gesture (`activeTab`), avoiding broad `<all_urls>` content-script injection. |
| `storage` | Stores the most recent local preflight report in `chrome.storage.local` on the user's device. |
| `https://api.gopluslabs.io/*` | Fetches public token security telemetry (honeypot, tax, mintability, holder concentration) for the user-selected contract address. |
| `https://api.dexscreener.com/*` | Fetches public DEX liquidity pool, FDV, and 24h volume telemetry for the user-selected token address. |
| `https://novacraft-x402-api-981337528602.us-central1.run.app/*` | Fetches `/.well-known/x402.json` service metadata and performs optional user-triggered `POST` escalation requests returning `HTTP 402` invoices or paid Gemini triage responses. |

---

## 3. Privacy Practice Disclosures (Chrome Web Store Dashboard)

- **Single Purpose**: Security preflight inspection of EVM token contracts and Solidity source snippets, with optional HTTP 402 escalation.
- **Data Collection**:
  - Personally identifiable information: **Not collected**
  - Financial and payment information: **Not collected** (no private keys or wallet seed phrases; optional user-pasted `X-PAYMENT` proof header is forwarded directly to the x402 server without persistence)
  - Web history / user activity: **Not collected**
  - Website content: **Processed locally on-demand** only when user triggers tab scan; only the selected contract address or Solidity snippet is sent to the selected API endpoint.
- **Data Use Certifications**:
  - Data is NOT sold to third parties.
  - Data is NOT used for advertising or creditworthiness.

---

## 4. Promotional Screenshots (`store-assets/`, `1280x800`)

1. `store-assets/01-token-preflight-1280x800.png` — Live Token Preflight result (Base USDC) rendered from actual Chromium extension popup.
2. `store-assets/02-solidity-triage-1280x800.png` — Local Solidity static vulnerability triage findings rendered from actual Chromium extension popup.
3. `store-assets/03-x402-invoice-1280x800.png` — Live `HTTP 402 Payment Required` Base USDC invoice card decoded from Cloud Run x402 service.
4. `store-assets/04-landing-sandbox-1280x800.png` — Interactive web landing & preflight sandbox (`docs/index.html`) at `1280x800`.
5. `store-assets/05-coffee-support-1280x800.png` — Non-intrusive Coffee Support modal (`assets/wechat-coffee-dark.png` + Base USDC tip copy) rendered from actual Chromium extension popup.
