# NovaGuard - Web3 Token Safety & Solidity Inspector (v1.1.0)

Manifest V3 Chrome Extension + interactive GitHub Pages sandbox for **free local EVM token & Solidity security preflight**, paired with **live Base Mainnet USDC x402 Pro escalation** via [`novacraft-x402-api`](https://novacraft-x402-api-981337528602.us-central1.run.app/.well-known/x402.json).

- **Direct Download (`v1.1.0` Release ZIP, `$0.00` Free Sideload)**: [`novaguard-x402-extension-v1.1.0.zip`](https://github.com/z121245017-ai/novaguard-x402-extension/releases/download/v1.1.0/novaguard-x402-extension-v1.1.0.zip)
- **Live Interactive Sandbox**: [`https://z121245017-ai.github.io/novaguard-x402-extension/`](https://z121245017-ai.github.io/novaguard-x402-extension/)

## Install in 1 Minute (Chrome / Edge / Arc Developer Mode)

No Chrome Web Store wait required — sideload the verified `v1.1.0` release bundle directly:

1. Download [`novaguard-x402-extension-v1.1.0.zip`](https://github.com/z121245017-ai/novaguard-x402-extension/releases/download/v1.1.0/novaguard-x402-extension-v1.1.0.zip) from the official [GitHub `v1.1.0` Release](https://github.com/z121245017-ai/novaguard-x402-extension/releases/tag/v1.1.0) and unzip it into a permanent folder.
2. Open `chrome://extensions` (or `edge://extensions` / `arc://extensions`) in your browser.
3. Toggle **Developer mode** ON in the top-right corner.
4. Click **Load unpacked** and select the unzipped folder containing `manifest.json`.
5. Pin **NovaGuard** to your toolbar and click **Scan Tab** on any block explorer or Solidity page.

## Architecture

- **Free Local Preflight Layer**
  - `content.js` + `lib/extractor.js`: On-demand `activeTab` extraction of `0x[a-fA-F0-9]{40}` addresses, network inference (`base`, `ethereum`, `arbitrum`, `polygon`, `bsc`), and Solidity snippet detection.
  - `lib/analyzer.js`: Live **GoPlus Security Token API** + **DexScreener API** normalization (`scoreTokenRisk`) and deterministic local **Solidity / ERC-20 static triage** (`analyzeSolidityLocal`).
- **Live x402 Pro Escalation Layer**
  - `lib/x402.js` + `background.js`: Queries `/.well-known/x402.json`, calls `POST /api/v1/token-risk-brief` (`$0.02 USDC`) or `POST /api/v1/solidity-triage` (`$0.05 USDC`), decodes live `HTTP 402` `PAYMENT-REQUIRED` Base64 invoices (`eip155:8453`, pay-to `0x445F7447532d3e9300194E289C7C023A5f3CFc9E`), and supports optional manual `X-PAYMENT` / `PAYMENT-SIGNATURE` header replay. Zero fake payments, zero automatic spending.
- **Landing & Chrome Web Store Kit**
  - `docs/index.html` & `docs/privacy.html`: Interactive sandbox & Chrome Web Store privacy policy.
  - `assets/wechat-coffee-dark.png`: Embedded local WeChat Pay coffee support card (zero external image requests).
  - `STORE_LISTING.md` & `store-assets/`: Bilingual listing copy, permissions justification, and `1280x800` promotional screenshots.
  - `dist/novaguard-x402-extension-v1.1.0.zip`: Clean packaged extension bundle.

## Development & Verification

```bash
# Run Node unit tests
npm test

# Rebuild extension zip
npm run build:zip

# Run real Headless Chrome E2E (--load-extension + docs/index.html + live x402 402 check)
npm run verify:e2e
```
