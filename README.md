# GlobalCostCalc MCP Server

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/evanspirk-art/globalcostcalc-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/evanspirk-art/globalcostcalc-mcp-server/actions/workflows/ci.yml)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen.svg)](package.json)
[![MCP 2024-11-05](https://img.shields.io/badge/MCP-2024--11--05-purple.svg)](https://modelcontextprotocol.io/)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-0-success.svg)](package.json)

Zero-dependency MIT-licensed **Model Context Protocol (MCP)** stdio server delivering deterministic **2026 & 2027** calculations for:

- **Cross-border import duty, customs fees & landed cost** (US, EU `DE`/`FR`/`ES`, UK, AU, JP)
- **Freelancer & self-employed take-home tax** (US, GB, ES, FR, DE, JP)
- **US S-Corp (Form 1120-S) vs. LLC (Schedule C)** tax & Section 199A QBI comparison
- **E-commerce marketplace seller fees & unit margin** (Amazon FBA, Shopify DTC, Etsy, TikTok Shop)

Every formula mirrors the live engines at [globalcostcalc.com](https://globalcostcalc.com/) and the public CORS-open rate dataset at [globalcostcalc.com/data/2027-rates.json](https://globalcostcalc.com/data/2027-rates.json). No API keys, no network calls, no third-party dependencies.

---

## Quickstart

Requires **Node.js 18+**.

### Run directly via `npx`

```bash
npx -y github:evanspirk-art/globalcostcalc-mcp-server
```

### Or clone and run locally

```bash
git clone https://github.com/evanspirk-art/globalcostcalc-mcp-server.git
cd globalcostcalc-mcp-server
node index.js
```

### Claude Desktop / Cursor / VS Code MCP Config

Copy from [`examples/mcp-config.json`](examples/mcp-config.json):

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

Or zero-clone via `npx`:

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

## Example Tool Calls

### 1. `calculate_landed_cost_2027`

Input:

```json
{
  "destination": "US",
  "origin": "CN",
  "shipmentType": "commercial",
  "shippingMode": "ocean",
  "unitCost": 35,
  "quantity": 100,
  "shipping": 400,
  "insurance": 50,
  "baseDutyRate": 5,
  "extraTariffRate": 25,
  "brokerFee": 18,
  "sellingPrice": 79
}
```

Output (abbreviated):

```json
{
  "destination": "US",
  "currency": "USD",
  "basis": "FOB",
  "entryType": "us_formal",
  "goodsTotal": 3500,
  "freightAndIns": 450,
  "customsBase": 3500,
  "dutyTotal": 1050,
  "mpfFee": 34.58,
  "hmfFee": 4.38,
  "govProcessingFee": 38.96,
  "brokerFee": 18,
  "totalLandedCost": 5056.96,
  "landedCostPerUnit": 50.57,
  "profitPerUnit": 28.43,
  "netMarginPct": 36,
  "source_url": "https://globalcostcalc.com/",
  "bulk_api_url": "https://apify.com/retrobriggs/ecommerce-landed-cost-tariff-margin-calculator"
}
```

### 2. `compare_scorp_vs_llc_2027`

Input:

```json
{
  "taxYear": "2027",
  "filingStatus": "single",
  "netBusinessProfit": 150000,
  "reasonableW2Salary": 67500,
  "scorpAnnualOverhead": 2500,
  "stateTaxPct": 5,
  "applyQbi": true
}
```

Key output fields:

- `llc.seTax` vs. `scorp.totalPayrollTax`
- `llc.qbiDeduction` vs. `scorp.qbiDeduction` (S-Corp applies QBI strictly to K-1 profit, never W-2 wages)
- `scorp.qbiW2WageLimit50Pct` & `scorp.qbiStatus` (high-income IRS Section 199A wage-limit test)
- `comparison.annualScorpSavings`, `comparison.recommendedEntity`, `comparison.estimatedBreakEvenNetProfit`

### 3. `calculate_freelance_tax_2027`

Input:

```json
{
  "country": "US",
  "taxYear": "2027",
  "grossAnnual": 120000,
  "expensesAnnual": 15000,
  "usFiling": "single",
  "specialRelief": true,
  "extraTaxPct": 5,
  "monthlyHealth": 450
}
```

### 4. `compare_marketplace_fees_2027`

Input:

```json
{
  "market": "US",
  "sellingPrice": 59,
  "landedCost": 16,
  "monthlyUnits": 200,
  "shopifyPlanMonthly": 39
}
```

---

## Ecosystem & Related Resources

- **Interactive Web Calculators:** [globalcostcalc.com](https://globalcostcalc.com/) | [S-Corp vs. LLC](https://globalcostcalc.com/scorp-vs-llc/) | [Freelance Tax](https://globalcostcalc.com/freelance-tax/) | [Marketplace Fees](https://globalcostcalc.com/marketplace-fees/)
- **Free CSV/Excel 2027 Templates:** [globalcostcalc.com/templates/](https://globalcostcalc.com/templates/)
- **HS Duty Cheat-Sheet & VS Hub:** [globalcostcalc.com/compare/](https://globalcostcalc.com/compare/)
- **CORS-Open 2027 Rates JSON:** [globalcostcalc.com/data/2027-rates.json](https://globalcostcalc.com/data/2027-rates.json)
- **Free Embeddable Calculator Widgets:** [globalcostcalc.com/embed/](https://globalcostcalc.com/embed/)
- **Open-Source MIT JSON Dataset Repo:** [evanspirk-art/global-landed-cost-2027](https://github.com/evanspirk-art/global-landed-cost-2027)
- **Bulk 100–5,000 SKU Landed-Cost API / MCP (Apify Actor #1):** [ecommerce-landed-cost-tariff-margin-calculator](https://apify.com/retrobriggs/ecommerce-landed-cost-tariff-margin-calculator)
- **UCP / ACP Agentic Commerce Feed Compiler & Audit (Apify Actor #2):** [agentic-commerce-ucp-acp-feed-compiler](https://apify.com/retrobriggs/agentic-commerce-ucp-acp-feed-compiler)

## Disclaimer

Calculations are deterministic estimates built from published FY2027/2026 customs notices, IRS inflation adjustments (Rev. Proc. 2026-35 / 2025-32), SSA wage-base notices, HMRC, RDL 46/2026, URSSAF, BMF, and NTA references. Verify formal customs entries, state franchise/S-Corp fees, and tax filings with a licensed customs broker or CPA.

## License

[MIT](LICENSE) © 2026 GlobalCostCalc
