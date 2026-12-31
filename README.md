# GlobalCostCalc MCP Server

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/evanspirk-art/globalcostcalc-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/evanspirk-art/globalcostcalc-mcp-server/actions/workflows/ci.yml)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen.svg)](package.json)
[![MCP 2024-11-05](https://img.shields.io/badge/MCP-2024--11--05-purple.svg)](https://modelcontextprotocol.io/)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-0-success.svg)](package.json)
[![Glama Score](https://glama.ai/mcp/servers/evanspirk-art/globalcostcalc-mcp-server/badges/score.svg)](https://glama.ai/mcp/servers/evanspirk-art/globalcostcalc-mcp-server)

Zero-dependency MIT-licensed **Model Context Protocol (MCP)** stdio server delivering deterministic **2026 & 2027** calculations for:

- **Cross-border import duty, customs fees & landed cost** (US, EU `DE`/`FR`/`ES`, UK, AU, JP)
- **Freelancer & self-employed take-home tax** (US, GB, ES, FR, DE, JP)
- **US S-Corp (Form 1120-S) vs. LLC (Schedule C)** tax & Section 199A QBI comparison
- **E-commerce marketplace seller fees & unit margin** (Amazon FBA, Shopify DTC, Etsy, TikTok Shop)

Every formula mirrors the live engines at [globalcostcalc.com](https://globalcostcalc.com/) and the public CORS-open rate dataset at [globalcostcalc.com/data/2027-rates.json](https://globalcostcalc.com/data/2027-rates.json). No API keys, no network calls, no third-party dependencies.

---

## Connect Instantly — Zero-Install Remote HTTP MCP (Recommended)

No Node.js install or API key needed. Point any Streamable HTTP MCP client directly at our live edge endpoint:

- **Endpoint:** `https://globalcostcalc.com/api/mcp` (MCP `2025-03-26`, zero auth, CORS open)
- **Server Card:** `https://globalcostcalc.com/.well-known/mcp/server-card.json`

```bash
claude mcp add --transport http globalcostcalc https://globalcostcalc.com/api/mcp
```

---

## Try Online on Glama & MCP Inspector

<a href="https://glama.ai/mcp/servers/evanspirk-art/globalcostcalc-mcp-server">
  <img width="380" height="200" src="https://glama.ai/mcp/servers/evanspirk-art/globalcostcalc-mcp-server/badge" alt="GlobalCostCalc MCP Server" />
</a>

Visit the [GlobalCostCalc MCP Server listing on Glama](https://glama.ai/mcp/servers/evanspirk-art/globalcostcalc-mcp-server) or the hosted [Glama Remote Connector](https://glama.ai/mcp/connectors/com.globalcostcalc/global-cost-calc-mcp-server) before installing to:

- browse the server's tools and check its quality score
- test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

---

## Install Locally via stdio (Offline Fallback)

Requires **Node.js 18+**.

### Quick Run via `npx`

```bash
npx -y github:evanspirk-art/globalcostcalc-mcp-server
```

### Claude Desktop / Cursor / Windsurf / VS Code

Copy into `claude_desktop_config.json`, `.cursor/mcp.json`, `~/.codeium/windsurf/mcp_config.json`, or `.vscode/mcp.json` (see also [`examples/mcp-config.json`](examples/mcp-config.json)):

```json
{
  "mcpServers": {
    "globalcostcalc": {
      "command": "npx",
      "args": ["-y", "github:evanspirk-art/globalcostcalc-mcp-server"]
    }
  }
}
```

### Local Clone Config

```bash
git clone https://github.com/evanspirk-art/globalcostcalc-mcp-server.git
cd globalcostcalc-mcp-server
node index.js
```

```json
{
  "mcpServers": {
    "globalcostcalc": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/globalcostcalc-mcp-server/index.js"]
    }
  }
}
```

### ChatGPT Custom GPT / Gemini Gems (No-Install Feed)

Point any Custom GPT Knowledge source or Action directly to the CORS-open 2027 statutory JSON feed:

- **Rates JSON:** `https://globalcostcalc.com/data/2027-rates.json`
- **Full Technical Reference:** `https://globalcostcalc.com/llms-full.txt`
- **RSS 2.0 Rate Changelog:** `https://globalcostcalc.com/feed.xml`

### Registry Metadata

This repository ships ready-to-index manifests for:

- **Official MCP Registry:** [`server.json`](server.json) (`io.github.evanspirk-art/globalcostcalc-mcp-server`)
- **Smithery:** [`smithery.yaml`](smithery.yaml)
- **Glama:** [`glama.json`](glama.json)

The server supports both **newline-delimited JSON-RPC 2.0** (standard MCP stdio transport) and **`Content-Length`-framed JSON-RPC 2.0** messages (`protocolVersion: "2024-11-05"`).

---

## Available Tools

| Tool | Scope | Key 2026–2027 Rules Modeled | Web Calculator |
| :--- | :--- | :--- | :--- |
| `calculate_landed_cost_2027` | US, DE, FR, ES, UK, AU, JP | US FY2027 CBP MPF (`$2.77` informal / `0.3464%`, `$34.58–$670.86` formal), `0.125%` ocean HMF, USMCA/KORUS FTA MPF exemptions (`MX`/`CA`/`KR`), FOB basis; EU `€3` flat duty + `€2` Union Handling Fee below `€150` CIF + VAT (`DE 19%`/`FR 20%`/`ES 21%`); UK `£135` waiver + `20%` VAT; AU `A$1,000` waiver + `10%` GST + ABF IPC (`A$50`/`A$152`) + DAFF (`A$48` air / `A$71` sea); JP `60%` personal factor / `¥10,000` exemption / `10%` JCT | [globalcostcalc.com](https://globalcostcalc.com/) |
| `calculate_freelance_tax_2027` | US, GB, ES, FR, DE, JP (`2027` default & `2026`) | US IRS Rev. Proc. 2026-35 (`$16,600`/`$33,200` std. ded., `$192,300` SSA cap, `0.9%` Addl Medicare, `20%` QBI capped); GB HMRC Income Tax + Class 4 NIC (`6%`/`2%`); ES RDL 46/2026 (`1.0%` MEI, Tarifa Plana `€89.51/mo`); FR URSSAF (`12.3%–25.6%`) + `50%` ACRE; DE `€12,564` Grundfreibetrag; JP Blue Return `¥650,000`, `2.1%` reconstruction surtax, `10%` resident tax | [Freelance Tax](https://globalcostcalc.com/freelance-tax/) |
| `compare_scorp_vs_llc_2027` | US (`2027` default & `2026`) | Schedule C LLC vs. Form 1120-S S-Corp: employer FICA `7.65%` (SS capped at `$192,300`/`$184,500`) + FUTA `0.6%` (capped at `$7,000`), employee FICA + `0.9%` Addl Medicare above `$200k`/`$250k`, `k1Profit = max(0, profit - w2Salary - erPayroll - overhead)`, **Section 199A QBI `20%` strictly on K-1 profit (not W-2 salary)**, high-income QBI W-2 wage limit & SSTB phase-out check, state tax %, plus break-even profit sweep in `$1,000` increments | [S-Corp vs. LLC](https://globalcostcalc.com/scorp-vs-llc/) |
| `compare_marketplace_fees_2027` | US, DE, ES, FR, JP | Side-by-side unit economics across **Amazon FBA** (US `$5.59` benchmark effective Jan 15, 2027), **Shopify DTC** (payment fees + optional monthly plan amortization), **Etsy** (listing, tx, payment, optional 15% Offsite Ads), and **TikTok Shop** (referral + affiliate) | [Marketplace Fees](https://globalcostcalc.com/marketplace-fees/) |

---

## Ecosystem & Related Resources

- **Interactive Web Calculators:** [globalcostcalc.com](https://globalcostcalc.com/) | [S-Corp vs. LLC](https://globalcostcalc.com/scorp-vs-llc/) | [Freelance Tax](https://globalcostcalc.com/freelance-tax/) | [Marketplace Fees](https://globalcostcalc.com/marketplace-fees/)
- **Free Embeddable Widgets (WP Plugin & Shopify):** [globalcostcalc.com/embed/](https://globalcostcalc.com/embed/)
- **Free CSV/Excel 2027 Templates:** [globalcostcalc.com/templates/](https://globalcostcalc.com/templates/)
- **HS Duty Cheat-Sheet & VS Hub:** [globalcostcalc.com/compare/](https://globalcostcalc.com/compare/)
- **CORS-Open 2027 Rates JSON:** [globalcostcalc.com/data/2027-rates.json](https://globalcostcalc.com/data/2027-rates.json)
- **Open-Source MIT JSON Dataset Repo:** [evanspirk-art/global-landed-cost-2027](https://github.com/evanspirk-art/global-landed-cost-2027)
- **Bulk 100–5,000 SKU Landed-Cost API / MCP (Apify Actor #1):** [ecommerce-landed-cost-tariff-margin-calculator](https://apify.com/retrobriggs/ecommerce-landed-cost-tariff-margin-calculator)
- **UCP / ACP Agentic Commerce Feed Compiler & Audit (Apify Actor #2):** [agentic-commerce-ucp-acp-feed-compiler](https://apify.com/retrobriggs/agentic-commerce-ucp-acp-feed-compiler)

## Disclaimer

Calculations are deterministic estimates built from published FY2027/2026 customs notices, IRS inflation adjustments (Rev. Proc. 2026-35 / 2025-32), SSA wage-base notices, HMRC, RDL 46/2026, URSSAF, BMF, and NTA references. Verify formal customs entries, state franchise/S-Corp fees, and tax filings with a licensed customs broker or CPA.

## License

[MIT](LICENSE) © 2026 GlobalCostCalc

## Free Public Zero-Auth REST API, Google Sheets & ChatGPT Actions

Call these exact deterministic 2026-2027 engines straight from HTTP, Google Sheets, Zapier/Make/n8n, or ChatGPT Custom GPT Actions (zero API key, open CORS `*`):

- **Interactive Playground & Docs:** https://globalcostcalc.com/api-docs/
- **OpenAPI 3.1 Spec (ChatGPT Actions):** https://globalcostcalc.com/openapi.json
- **Live JSON / CSV / Scalar Endpoint:** `https://globalcostcalc.com/api/v1/calculate`

### Copy-Paste Google Sheets Formulas (`=IMPORTDATA`)

```excel
=IMPORTDATA("https://globalcostcalc.com/api/v1/calculate?tool=duty&dest=US&origin=CN&unitCost=45&qty=10&shipping=120&baseDuty=5&extraTariff=25&format=value&field=totalLandedCost")
=IMPORTDATA("https://globalcostcalc.com/api/v1/calculate?tool=freelance&country=US&taxYear=2027&gross=150000&expenses=15000&usState=CA&format=value&field=netTakeHomeAnnual")
=IMPORTDATA("https://globalcostcalc.com/api/v1/calculate?tool=scorp&taxYear=2027&profit=150000&w2Salary=65000&state=TX&format=value&field=netSavings")
=IMPORTDATA("https://globalcostcalc.com/api/v1/calculate?tool=marketplace&preset=US_MKT&price=49&landedCost=13&format=value&field=byId.amazon.netProfit")
```

### Quick `curl` Example

```bash
curl -s "https://globalcostcalc.com/api/v1/calculate?tool=duty&dest=US&origin=CN&unitCost=45&qty=10&shipping=120&baseDuty=5&extraTariff=25"
```

Pass `format=csv` for a flat 2-row CSV table or `format=value&field=<key>` for a single spreadsheet cell.
