#!/usr/bin/env node
/**
 * GlobalCostCalc MCP Server (Zero-Dependency Node ESM, stdio JSON-RPC 2.0)
 * MIT License — https://globalcostcalc.com/
 *
 * Deterministic 2026/2027 formulas mirroring:
 * - https://globalcostcalc.com/ (customs & landed cost)
 * - https://globalcostcalc.com/freelance-tax/ (US/GB/ES/FR/DE/JP self-employed tax)
 * - https://globalcostcalc.com/scorp-vs-llc/ (US S-Corp 1120-S vs Schedule C LLC)
 * - https://globalcostcalc.com/marketplace-fees/ (Amazon FBA, Shopify, Etsy, TikTok Shop)
 * - https://globalcostcalc.com/data/2027-rates.json (public JSON rate dataset)
 *
 * Supports both newline-delimited JSON-RPC (standard MCP stdio transport)
 * and Content-Length framed JSON-RPC messages on stdin/stdout.
 */

const SERVER_NAME = 'globalcostcalc-mcp-server';
const SERVER_VERSION = '1.0.0';
const PROTOCOL_VERSION = '2024-11-05';

const LINKS = {
  home: 'https://globalcostcalc.com/',
  freelance: 'https://globalcostcalc.com/freelance-tax/',
  scorp: 'https://globalcostcalc.com/scorp-vs-llc/',
  marketplace: 'https://globalcostcalc.com/marketplace-fees/',
  ratesJson: 'https://globalcostcalc.com/data/2027-rates.json',
  apifyLandedCost: 'https://apify.com/retrobriggs/ecommerce-landed-cost-tariff-margin-calculator',
  apifyUcpAcp: 'https://apify.com/retrobriggs/agentic-commerce-ucp-acp-feed-compiler'
};

/* =========================================================================
 * Helpers
 * ========================================================================= */

function clampNum(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  if (n < min) return min;
  if (typeof max === 'number' && n > max) return max;
  return n;
}

function roundCurrency(val, decimals) {
  const factor = Math.pow(10, decimals || 0);
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

function calcProgressive(taxable, bands) {
  if (taxable <= 0) return 0;
  let tax = 0;
  let prev = 0;
  for (let i = 0; i < bands.length; i++) {
    const cap = bands[i][0];
    const rate = bands[i][1];
    if (taxable <= prev) break;
    tax += (Math.min(taxable, cap) - prev) * rate;
    prev = cap;
  }
  return tax;
}

/* =========================================================================
 * 1. Landed Cost & Customs Engine (2026 / FY2027)
 * ========================================================================= */

const LANDED_REGIMES = {
  US: {
    code: 'US',
    currency: 'USD',
    symbol: '$',
    decimals: 2,
    vatRate: 0,
    basis: 'FOB',
    mpfFormalRate: 0.003464,
    mpfFormalMin: 34.58,
    mpfFormalMax: 670.86,
    mpfInformalAuto: 2.77,
    hmfRate: 0.00125,
    formalThreshold: 2500,
    defaultBrokerFee: 18.00
  },
  DE: {
    code: 'DE',
    currency: 'EUR',
    symbol: '€',
    decimals: 2,
    vatRate: 19.0,
    basis: 'CIF',
    euLowValueThreshold: 150,
    euFlatDutyPerHeading: 3.00,
    euHandlingFeePerHeading: 2.00,
    defaultBrokerFee: 14.50
  },
  FR: {
    code: 'FR',
    currency: 'EUR',
    symbol: '€',
    decimals: 2,
    vatRate: 20.0,
    basis: 'CIF',
    euLowValueThreshold: 150,
    euFlatDutyPerHeading: 3.00,
    euHandlingFeePerHeading: 2.00,
    defaultBrokerFee: 15.00
  },
  ES: {
    code: 'ES',
    currency: 'EUR',
    symbol: '€',
    decimals: 2,
    vatRate: 21.0,
    basis: 'CIF',
    euLowValueThreshold: 150,
    euFlatDutyPerHeading: 3.00,
    euHandlingFeePerHeading: 2.00,
    defaultBrokerFee: 14.00
  },
  UK: {
    code: 'UK',
    currency: 'GBP',
    symbol: '£',
    decimals: 2,
    vatRate: 20.0,
    basis: 'CIF',
    ukDutyThreshold: 135,
    defaultBrokerFee: 12.00
  },
  JP: {
    code: 'JP',
    currency: 'JPY',
    symbol: '¥',
    decimals: 0,
    vatRate: 10.0,
    basis: 'CIF_OR_60PCT',
    jpExemptionThreshold: 10000,
    jpPersonalFactor: 0.60,
    defaultBrokerFee: 1500
  },
  AU: {
    code: 'AU',
    currency: 'AUD',
    symbol: 'A$',
    decimals: 2,
    vatRate: 10.0,
    basis: 'FOB_VOTI',
    auLowValueThreshold: 1000,
    auIpcMid: 50.00,
    auIpcHigh: 152.00,
    auBioAir: 48.00,
    auBioOcean: 71.00,
    defaultBrokerFee: 65.00
  }
};

function calculateLandedCost2027(input) {
  const inp = input || {};
  const rawDest = String(inp.destination || 'US').trim().toUpperCase();
  const destKey = rawDest === 'GB' ? 'UK' : rawDest;
  const regime = LANDED_REGIMES[destKey] || LANDED_REGIMES.US;
  const origin = String(inp.origin || '').trim().toUpperCase();
  const shipmentType = inp.shipmentType === 'personal' ? 'personal' : 'commercial';
  const shippingMode = inp.shippingMode === 'ocean' ? 'ocean' : 'air';
  const quantity = Math.max(1, Math.floor(clampNum(inp.quantity === undefined ? 1 : inp.quantity, 1)));
  const unitCost = clampNum(inp.unitCost, 0);
  const shipping = clampNum(inp.shipping, 0);
  const insurance = clampNum(inp.insurance, 0);
  const baseDutyRate = clampNum(inp.baseDutyRate, 0, 100);
  const extraTariffRate = clampNum(inp.extraTariffRate, 0, 200);
  const tariffHeadings = Math.max(1, Math.floor(clampNum(inp.tariffHeadings === undefined ? 1 : inp.tariffHeadings, 1)));
  const brokerFee = clampNum(inp.brokerFee, 0);
  const sellingPrice = clampNum(inp.sellingPrice, 0);

  const goodsTotal = unitCost * quantity;
  const freightAndIns = shipping + insurance;
  const cifValue = goodsTotal + freightAndIns;

  let customsBase = cifValue;
  let dutyTotal = 0;
  let mpfFee = 0;
  let hmfFee = 0;
  let govProcessingFee = 0;
  let importTaxTotal = 0;
  let ruleNoteKey = 'standard';
  let entryType = 'standard';

  const isDomestic =
    (origin === 'US' && regime.code === 'US') ||
    (origin === 'GB' && regime.code === 'UK') ||
    (origin === 'JP' && regime.code === 'JP') ||
    (origin === 'AU' && regime.code === 'AU');

  if (isDomestic) {
    customsBase = 0;
    dutyTotal = 0;
    mpfFee = 0;
    hmfFee = 0;
    govProcessingFee = 0;
    importTaxTotal = 0;
    entryType = 'domestic';
    ruleNoteKey = 'domestic_no_customs';
  } else if (regime.code === 'US') {
    // FY2027 CBP rules (effective Oct 1, 2026): FOB basis, no $800 commercial de minimis
    customsBase = goodsTotal;
    dutyTotal = customsBase * ((baseDutyRate + extraTariffRate) / 100);

    // 19 CFR 24.23(c): Qualifying USMCA (MX/CA) & KORUS (KR) entries with 0% total duty pay $0 MPF
    const isFtaMpfExempt =
      (origin === 'MX' || origin === 'CA' || origin === 'KR') &&
      baseDutyRate === 0 &&
      extraTariffRate === 0;

    const requiresFormal = goodsTotal > regime.formalThreshold || extraTariffRate > 0;
    if (goodsTotal === 0) {
      mpfFee = 0;
      entryType = 'zero';
    } else if (isFtaMpfExempt) {
      mpfFee = 0;
      entryType = 'us_fta_exempt';
      ruleNoteKey = 'us_fta_mpf_exempt';
    } else if (requiresFormal) {
      const rawMpf = goodsTotal * regime.mpfFormalRate;
      mpfFee = Math.min(regime.mpfFormalMax, Math.max(regime.mpfFormalMin, rawMpf));
      entryType = 'us_formal';
      ruleNoteKey = 'us_formal_2026';
    } else {
      mpfFee = regime.mpfInformalAuto;
      entryType = 'us_informal';
      ruleNoteKey = 'us_informal_2026';
    }
    if (goodsTotal > 0 && shipmentType === 'commercial' && shippingMode === 'ocean') {
      hmfFee = goodsTotal * regime.hmfRate;
    }
    govProcessingFee = mpfFee + hmfFee;
    importTaxTotal = 0;
  } else if (regime.code === 'DE' || regime.code === 'FR' || regime.code === 'ES') {
    // EU 2026-2027: <= EUR 150 flat EUR 3/heading; Nov 1, 2026 adds EUR 2/line Union Handling Fee (commercial non-EU)
    customsBase = cifValue;
    const isIntraEu = origin === 'DE' || origin === 'IE';
    if (isIntraEu) {
      dutyTotal = 0;
      govProcessingFee = 0;
      importTaxTotal = goodsTotal === 0 ? 0 : cifValue * (regime.vatRate / 100);
      entryType = 'eu_intra';
      ruleNoteKey = 'eu_intra_customs_free';
    } else if (goodsTotal === 0) {
      dutyTotal = 0;
      govProcessingFee = 0;
      importTaxTotal = 0;
    } else {
      if (goodsTotal <= regime.euLowValueThreshold) {
        dutyTotal = regime.euFlatDutyPerHeading * tariffHeadings;
        entryType = 'eu_low_value';
        ruleNoteKey = 'eu_flat_3eur_2026';
      } else {
        dutyTotal = cifValue * ((baseDutyRate + extraTariffRate) / 100);
        entryType = 'eu_standard';
        ruleNoteKey = 'eu_standard_cif';
      }
      if (shipmentType === 'commercial') {
        govProcessingFee = regime.euHandlingFeePerHeading * tariffHeadings;
      }
      importTaxTotal = (cifValue + dutyTotal + govProcessingFee) * (regime.vatRate / 100);
    }
  } else if (regime.code === 'UK') {
    customsBase = cifValue;
    if (goodsTotal === 0) {
      dutyTotal = 0;
      importTaxTotal = 0;
    } else {
      if (goodsTotal <= regime.ukDutyThreshold) {
        dutyTotal = 0;
        entryType = 'uk_under_135';
        ruleNoteKey = 'uk_under_135_vat';
      } else {
        dutyTotal = cifValue * ((baseDutyRate + extraTariffRate) / 100);
        entryType = 'uk_standard';
        ruleNoteKey = 'uk_standard_cif';
      }
      importTaxTotal = (cifValue + dutyTotal) * (regime.vatRate / 100);
    }
  } else if (regime.code === 'AU') {
    if (goodsTotal === 0) {
      customsBase = 0;
      dutyTotal = 0;
      govProcessingFee = 0;
      importTaxTotal = 0;
    } else if (goodsTotal <= regime.auLowValueThreshold) {
      customsBase = goodsTotal;
      dutyTotal = 0;
      govProcessingFee = 0;
      importTaxTotal = cifValue * (regime.vatRate / 100);
      entryType = 'au_low_value';
      ruleNoteKey = 'au_under_1000_gst';
    } else {
      customsBase = goodsTotal;
      dutyTotal = goodsTotal * ((baseDutyRate + extraTariffRate) / 100);
      const ipc = goodsTotal >= 10000 ? regime.auIpcHigh : regime.auIpcMid;
      const bio = shippingMode === 'ocean' ? regime.auBioOcean : regime.auBioAir;
      govProcessingFee = ipc + bio;
      importTaxTotal = (cifValue + dutyTotal) * (regime.vatRate / 100);
      entryType = 'au_formal';
      ruleNoteKey = 'au_formal_over_1000';
    }
  } else if (regime.code === 'JP') {
    if (goodsTotal === 0) {
      customsBase = 0;
      dutyTotal = 0;
      importTaxTotal = 0;
    } else if (shipmentType === 'personal') {
      customsBase = goodsTotal * regime.jpPersonalFactor;
      if (customsBase <= regime.jpExemptionThreshold) {
        dutyTotal = 0;
        importTaxTotal = 0;
        entryType = 'jp_personal_exempt';
        ruleNoteKey = 'jp_personal_exempt';
      } else {
        dutyTotal = customsBase * ((baseDutyRate + extraTariffRate) / 100);
        importTaxTotal = (customsBase + dutyTotal) * (regime.vatRate / 100);
        entryType = 'jp_personal_taxed';
        ruleNoteKey = 'jp_personal_60pct';
      }
    } else {
      customsBase = cifValue;
      dutyTotal = cifValue * ((baseDutyRate + extraTariffRate) / 100);
      importTaxTotal = (cifValue + dutyTotal) * (regime.vatRate / 100);
      entryType = 'jp_commercial';
      ruleNoteKey = 'jp_commercial_cif';
    }
  }

  const totalFees = govProcessingFee + brokerFee;
  const customsAndTaxes = dutyTotal + importTaxTotal + totalFees;
  const totalLandedCost = goodsTotal + freightAndIns + customsAndTaxes;
  const landedCostPerUnit = totalLandedCost / quantity;

  const d = regime.decimals;
  const r = (v) => roundCurrency(v, d);

  const profitPerUnit = sellingPrice > 0 ? sellingPrice - landedCostPerUnit : 0;
  const netMarginPct = sellingPrice > 0 ? (profitPerUnit / sellingPrice) * 100 : 0;
  const totalProfit = profitPerUnit * quantity;
  const effectiveBorderOverheadPct = goodsTotal > 0 ? (customsAndTaxes / goodsTotal) * 100 : 0;

  return {
    destination: regime.code,
    origin: origin || null,
    currency: regime.currency,
    symbol: regime.symbol,
    decimals: d,
    basis: regime.basis,
    shipmentType,
    shippingMode,
    quantity,
    entryType,
    ruleNoteKey,
    goodsTotal: r(goodsTotal),
    freightAndIns: r(freightAndIns),
    customsBase: r(customsBase),
    dutyTotal: r(dutyTotal),
    importTaxTotal: r(importTaxTotal),
    mpfFee: r(mpfFee),
    hmfFee: r(hmfFee),
    govProcessingFee: r(govProcessingFee),
    brokerFee: r(brokerFee),
    totalFees: r(totalFees),
    customsAndTaxes: r(customsAndTaxes),
    totalLandedCost: r(totalLandedCost),
    landedCostPerUnit: r(landedCostPerUnit),
    effectiveBorderOverheadPct: roundCurrency(effectiveBorderOverheadPct, 1),
    sellingPrice: r(sellingPrice),
    profitPerUnit: r(profitPerUnit),
    netMarginPct: roundCurrency(netMarginPct, 1),
    totalProfit: r(totalProfit),
    shares: totalLandedCost > 0 ? {
      goods: roundCurrency((goodsTotal / totalLandedCost) * 100, 1),
      freight: roundCurrency((freightAndIns / totalLandedCost) * 100, 1),
      duty: roundCurrency((dutyTotal / totalLandedCost) * 100, 1),
      tax: roundCurrency((importTaxTotal / totalLandedCost) * 100, 1),
      fees: roundCurrency((totalFees / totalLandedCost) * 100, 1)
    } : { goods: 0, freight: 0, duty: 0, tax: 0, fees: 0 },
    source_url: LINKS.home,
    rates_dataset_url: LINKS.ratesJson,
    bulk_api_url: LINKS.apifyLandedCost
  };
}

/* =========================================================================
 * 2. Freelance / Self-Employed Tax Engine (2026 & 2027)
 * ========================================================================= */

const FREELANCE_COUNTRIES = {
  US: { code: 'US', currency: 'USD', workHoursYear: 1840 },
  GB: { code: 'GB', currency: 'GBP', workHoursYear: 1760 },
  ES: { code: 'ES', currency: 'EUR', workHoursYear: 1760 },
  FR: { code: 'FR', currency: 'EUR', workHoursYear: 1680 },
  DE: { code: 'DE', currency: 'EUR', workHoursYear: 1720 },
  JP: { code: 'JP', currency: 'JPY', workHoursYear: 1800 }
};

const ES_BRACKETS_2026 = [
  { maxNetMo: 670, cuota: 205.88 },
  { maxNetMo: 900, cuota: 226.47 },
  { maxNetMo: 1166.7, cuota: 267.65 },
  { maxNetMo: 1300, cuota: 299.56 },
  { maxNetMo: 1500, cuota: 302.68 },
  { maxNetMo: 1700, cuota: 302.68 },
  { maxNetMo: 1850, cuota: 358.85 },
  { maxNetMo: 2030, cuota: 380.69 },
  { maxNetMo: 2330, cuota: 402.54 },
  { maxNetMo: 2760, cuota: 433.74 },
  { maxNetMo: 3190, cuota: 464.95 },
  { maxNetMo: 3620, cuota: 496.15 },
  { maxNetMo: 4050, cuota: 527.36 },
  { maxNetMo: 6000, cuota: 558.56 },
  { maxNetMo: Infinity, cuota: 607.35 }
];

const FR_ACTIVITIES = {
  bnc_ssi: { urssaf: 0.256, abatement: 0.34, vlRate: 0.022 },
  bnc_cipav: { urssaf: 0.232, abatement: 0.34, vlRate: 0.022 },
  bic_service: { urssaf: 0.212, abatement: 0.50, vlRate: 0.017 },
  bic_goods: { urssaf: 0.123, abatement: 0.71, vlRate: 0.010 }
};

const US_IRS_PARAMS = {
  '2027': {
    authority: 'IRS Rev. Proc. 2026-35 & SSA 2027 wage base',
    ssCap: 192300,
    stdDedSingle: 16600,
    stdDedMfj: 33200,
    qbiThresholdSingle: 208300,
    qbiThresholdMfj: 416600,
    qbiPhaseInSingle: 75000,
    qbiPhaseInMfj: 150000,
    bandsSingle: [[12800, 0.10], [52025, 0.12], [109125, 0.22], [208325, 0.24], [264550, 0.32], [661375, 0.35], [Infinity, 0.37]],
    bandsMfj: [[25600, 0.10], [104050, 0.12], [218250, 0.22], [416650, 0.24], [529100, 0.32], [793650, 0.35], [Infinity, 0.37]]
  },
  '2026': {
    authority: 'IRS Rev. Proc. 2025-32 & SSA 2026 wage base',
    ssCap: 184500,
    stdDedSingle: 16100,
    stdDedMfj: 32200,
    qbiThresholdSingle: 201750,
    qbiThresholdMfj: 403500,
    qbiPhaseInSingle: 75000,
    qbiPhaseInMfj: 150000,
    bandsSingle: [[12400, 0.10], [50400, 0.12], [105700, 0.22], [201775, 0.24], [256225, 0.32], [640600, 0.35], [Infinity, 0.37]],
    bandsMfj: [[24800, 0.10], [100800, 0.12], [211400, 0.22], [403550, 0.24], [512450, 0.32], [768700, 0.35], [Infinity, 0.37]]
  }
};

function calculateFreelanceTax2027(input) {
  const inp = input || {};
  const rawCountry = String(inp.country || 'US').trim().toUpperCase();
  const countryKey = rawCountry === 'UK' ? 'GB' : rawCountry;
  const c = FREELANCE_COUNTRIES[countryKey] || FREELANCE_COUNTRIES.US;
  const taxYear = String(inp.taxYear) === '2026' ? '2026' : '2027';
  const is2027 = taxYear === '2027';
  const gross = clampNum(inp.grossAnnual, 0);
  const expenses = Math.min(gross, clampNum(inp.expensesAnnual, 0));
  const netBeforeTax = Math.max(0, gross - expenses);
  const specialRelief = Boolean(inp.specialRelief);
  const stateOrLocalPct = clampNum(inp.extraTaxPct, 0);
  const monthlyHealth = clampNum(inp.monthlyHealth, 0);
  const frType = FR_ACTIVITIES[inp.frActivity] ? inp.frActivity : 'bnc_ssi';
  const usFiling = inp.usFiling === 'mfj' ? 'mfj' : 'single';
  const rawHrs = Number(inp.billableHours);
  const billableHours = (Number.isFinite(rawHrs) && rawHrs > 0) ? Math.max(100, rawHrs) : c.workHoursYear;

  let socialSecurity = 0;
  let incomeTax = 0;
  let extraTax = 0;
  let healthAnnual = monthlyHealth * 12;
  let ruleNoteKey = 'us_1099';

  if (c.code === 'US') {
    const p = US_IRS_PARAMS[taxYear];
    const isMfj = usFiling === 'mfj';
    const seBase = netBeforeTax * 0.9235;
    const ssPart = Math.min(seBase, p.ssCap) * 0.124;
    const medPart = seBase * 0.029;
    const addMedPart = Math.max(0, seBase - (isMfj ? 250000 : 200000)) * 0.009;
    socialSecurity = ssPart + medPart + addMedPart;
    const halfSE = (ssPart + medPart) * 0.5;
    const stdDed = isMfj ? p.stdDedMfj : p.stdDedSingle;
    const agi = Math.max(0, netBeforeTax - halfSE - healthAnnual);
    const preQbiTaxable = Math.max(0, agi - stdDed);
    const qbiBase = Math.max(0, netBeforeTax - halfSE - healthAnnual);
    const qbi = specialRelief ? Math.min(qbiBase, preQbiTaxable) * 0.20 : 0;
    const taxableFed = Math.max(0, preQbiTaxable - qbi);
    incomeTax = calcProgressive(taxableFed, isMfj ? p.bandsMfj : p.bandsSingle);
    extraTax = Math.max(0, agi) * (stateOrLocalPct / 100);
    ruleNoteKey = specialRelief ? (isMfj ? 'us_1099_mfj_qbi' : 'us_1099_qbi') : (isMfj ? 'us_1099_mfj' : 'us_1099');
  } else if (c.code === 'GB') {
    const personalAllowance = Math.max(0, 12570 - Math.max(0, netBeforeTax - 100000) * 0.5);
    const taxableUK = Math.max(0, netBeforeTax - personalAllowance);
    incomeTax = calcProgressive(taxableUK, [[37700, 0.20], [125140, 0.40], [Infinity, 0.45]]);
    const nicBand1 = Math.max(0, Math.min(netBeforeTax, 50270) - 12570) * 0.06;
    const nicBand2 = Math.max(0, netBeforeTax - 50270) * 0.02;
    socialSecurity = nicBand1 + nicBand2;
    healthAnnual = 0;
    ruleNoteKey = personalAllowance < 12570 ? 'gb_taper' : 'gb_sole';
  } else if (c.code === 'ES') {
    const meiScale = is2027 ? (31.60 / 31.50) : 1.0;
    const netMo = (netBeforeTax * 0.93) / 12;
    if (specialRelief) {
      socialSecurity = (is2027 ? 89.51 : 88.64) * 12;
      ruleNoteKey = 'es_tarifa_plana';
    } else {
      let cuotaMo = 607.35;
      for (let i = 0; i < ES_BRACKETS_2026.length; i++) {
        if (netMo <= ES_BRACKETS_2026[i].maxNetMo) {
          cuotaMo = ES_BRACKETS_2026[i].cuota;
          break;
        }
      }
      socialSecurity = cuotaMo * meiScale * 12;
      ruleNoteKey = 'es_ingresos_reales';
    }
    const esIrpf = [[12450, 0.19], [20200, 0.24], [35200, 0.30], [60000, 0.37], [300000, 0.45], [Infinity, 0.47]];
    const irpfBase = Math.max(0, netBeforeTax - socialSecurity);
    incomeTax = Math.max(0, calcProgressive(irpfBase, esIrpf) - calcProgressive(Math.min(irpfBase, 5550), esIrpf));
    healthAnnual = 0;
  } else if (c.code === 'FR') {
    const act = FR_ACTIVITIES[frType];
    const urssafRate = specialRelief ? act.urssaf * 0.5 : act.urssaf;
    socialSecurity = gross * urssafRate;
    const taxableIR = Math.max(0, gross * (1 - act.abatement));
    incomeTax = calcProgressive(taxableIR, [[11497, 0.00], [29315, 0.11], [83823, 0.30], [180294, 0.41], [Infinity, 0.45]]);
    healthAnnual = 0;
    ruleNoteKey = specialRelief ? 'fr_acre' : 'fr_urssaf';
  } else if (c.code === 'DE') {
    const taxableDE = Math.max(0, netBeforeTax - healthAnnual * 0.8);
    const deBands = is2027
      ? [[12564, 0.00], [17800, 0.18], [70601, 0.31], [277825, 0.42], [Infinity, 0.45]]
      : [[12348, 0.00], [17443, 0.18], [68480, 0.31], [277825, 0.42], [Infinity, 0.45]];
    incomeTax = calcProgressive(taxableDE, deBands);
    socialSecurity = 0;
    ruleNoteKey = specialRelief ? 'de_klein' : 'de_freiberufler';
  } else if (c.code === 'JP') {
    const blueDed = specialRelief ? 650000 : 100000;
    const basicDed = 480000;
    socialSecurity = healthAnnual;
    healthAnnual = 0;
    const taxableJP = Math.max(0, netBeforeTax - blueDed - basicDed - socialSecurity);
    incomeTax = calcProgressive(taxableJP, [
      [1950000, 0.05], [3300000, 0.10], [6950000, 0.20], [9000000, 0.23], [18000000, 0.33], [40000000, 0.40], [Infinity, 0.45]
    ]) * 1.021;
    extraTax = taxableJP * 0.10;
    ruleNoteKey = specialRelief ? 'jp_blue' : 'jp_white';
  }

  const totalTaxesAndSocial = socialSecurity + incomeTax + extraTax + healthAnnual;
  const netTakeHomeAnnual = Math.max(0, netBeforeTax - totalTaxesAndSocial);
  const netTakeHomeMonthly = netTakeHomeAnnual / 12;
  const effectiveRatePct = gross > 0 ? (totalTaxesAndSocial / gross) * 100 : 0;
  const effectiveHourlyNet = netTakeHomeAnnual / billableHours;
  const taxSetAsideMonthly = totalTaxesAndSocial / 12;

  return {
    taxYear,
    country: c.code,
    currency: c.currency,
    decimals: 0,
    ruleNoteKey,
    gross: roundCurrency(gross, 0),
    expenses: roundCurrency(expenses, 0),
    netBeforeTax: roundCurrency(netBeforeTax, 0),
    socialSecurity: roundCurrency(socialSecurity, 0),
    incomeTax: roundCurrency(incomeTax, 0),
    extraTax: roundCurrency(extraTax, 0),
    healthAnnual: roundCurrency(healthAnnual, 0),
    totalTaxesAndSocial: roundCurrency(totalTaxesAndSocial, 0),
    netTakeHomeAnnual: roundCurrency(netTakeHomeAnnual, 0),
    netTakeHomeMonthly: roundCurrency(netTakeHomeMonthly, 0),
    taxSetAsideMonthly: roundCurrency(taxSetAsideMonthly, 0),
    effectiveRatePct: roundCurrency(effectiveRatePct, 1),
    effectiveHourlyNet: roundCurrency(effectiveHourlyNet, c.code === 'JP' ? 0 : 2),
    shares: gross > 0 ? {
      takeHome: roundCurrency((netTakeHomeAnnual / gross) * 100, 1),
      expenses: roundCurrency((expenses / gross) * 100, 1),
      incomeTax: roundCurrency(((incomeTax + extraTax) / gross) * 100, 1),
      social: roundCurrency(((socialSecurity + healthAnnual) / gross) * 100, 1)
    } : { takeHome: 0, expenses: 0, incomeTax: 0, social: 0 },
    source_url: LINKS.freelance
  };
}

/* =========================================================================
 * 3. US S-Corp (1120-S) vs LLC (Schedule C) Engine (2026 & 2027)
 * ========================================================================= */

function computeEntityScenario(opts) {
  const taxYear = opts.taxYear;
  const isMfj = opts.filingStatus === 'mfj';
  const profit = opts.profit;
  const w2Salary = Math.min(profit, opts.w2Salary);
  const overhead = opts.overhead;
  const stateTaxPct = opts.stateTaxPct;
  const healthAnnual = opts.healthAnnual;
  const applyQbi = opts.applyQbi;
  const isSstb = opts.isSstb;
  const otherIncome = opts.otherIncome;

  const p = US_IRS_PARAMS[taxYear];
  const stdDed = isMfj ? p.stdDedMfj : p.stdDedSingle;
  const addMedThreshold = isMfj ? 250000 : 200000;
  const qbiThreshold = isMfj ? p.qbiThresholdMfj : p.qbiThresholdSingle;
  const qbiPhaseIn = isMfj ? p.qbiPhaseInMfj : p.qbiPhaseInSingle;
  const bands = isMfj ? p.bandsMfj : p.bandsSingle;

  // --- LLC (Schedule C Sole Proprietorship / Single-Member LLC) ---
  const seBase = profit * 0.9235;
  const llcSs = Math.min(seBase, p.ssCap) * 0.124;
  const llcMed = seBase * 0.029;
  const llcAddMed = Math.max(0, seBase - addMedThreshold) * 0.009;
  const llcSeTax = llcSs + llcMed + llcAddMed;
  const llcHalfSe = (llcSs + llcMed) * 0.5;
  const llcAgi = Math.max(0, profit - llcHalfSe - healthAnnual + otherIncome);
  const llcPreQbiTaxable = Math.max(0, llcAgi - stdDed);
  const llcQbiIncome = Math.max(0, profit - llcHalfSe - healthAnnual);
  let llcQbi = 0;
  let llcQbiStatus = 'disabled';
  if (applyQbi) {
    const rawQbi = llcQbiIncome * 0.20;
    const cap20 = llcPreQbiTaxable * 0.20;
    if (llcPreQbiTaxable <= qbiThreshold) {
      llcQbi = Math.min(rawQbi, cap20);
      llcQbiStatus = llcQbi < rawQbi ? 'capped_at_20pct_taxable' : 'full_20pct';
    } else {
      const t = Math.min(1, (llcPreQbiTaxable - qbiThreshold) / qbiPhaseIn);
      // Solo LLC with $0 W-2 employee wages: phased out linearly for both SSTB and non-SSTB
      llcQbi = Math.min(rawQbi * (1 - t), cap20);
      llcQbiStatus = t >= 1
        ? (isSstb ? 'eliminated_sstb' : 'eliminated_no_w2_wages')
        : (isSstb ? 'phaseout_sstb' : 'phaseout_w2_wage_limit');
    }
  }
  const llcFedTaxable = Math.max(0, llcPreQbiTaxable - llcQbi);
  const llcFedTax = calcProgressive(llcFedTaxable, bands);
  const llcStateTax = Math.max(0, llcAgi) * (stateTaxPct / 100);
  const llcTotalTax = llcSeTax + llcFedTax + llcStateTax;
  const llcNetTakeHome = Math.max(0, profit + otherIncome - llcTotalTax);

  // --- S-Corp (Form 1120-S + Owner-Employee W-2) ---
  const erSs = Math.min(w2Salary, p.ssCap) * 0.062;
  const erMed = w2Salary * 0.0145;
  const erFuta = Math.min(w2Salary, 7000) * 0.006;
  const erPayroll = erSs + erMed + erFuta;

  const eeSs = Math.min(w2Salary, p.ssCap) * 0.062;
  const eeMed = w2Salary * 0.0145;
  const eeAddMed = Math.max(0, w2Salary - addMedThreshold) * 0.009;
  const eePayroll = eeSs + eeMed + eeAddMed;
  const scorpPayrollTax = erPayroll + eePayroll;

  const k1Profit = Math.max(0, profit - w2Salary - erPayroll - overhead);
  const scorpAgi = Math.max(0, w2Salary + k1Profit - healthAnnual + otherIncome);
  const scorpPreQbiTaxable = Math.max(0, scorpAgi - stdDed);

  // Section 199A QBI applies ONLY to S-Corp K-1 profit, NOT to W-2 salary
  const scorpQbiIncome = k1Profit;
  const w2WageLimit = w2Salary * 0.50;
  let scorpQbi = 0;
  let scorpQbiStatus = 'disabled';
  if (applyQbi) {
    const rawQbi = scorpQbiIncome * 0.20;
    const cap20 = scorpPreQbiTaxable * 0.20;
    if (scorpPreQbiTaxable <= qbiThreshold) {
      scorpQbi = Math.min(rawQbi, cap20);
      scorpQbiStatus = scorpQbi < rawQbi ? 'capped_at_20pct_taxable' : 'full_20pct_k1_only';
    } else {
      const t = Math.min(1, (scorpPreQbiTaxable - qbiThreshold) / qbiPhaseIn);
      if (isSstb) {
        if (t >= 1) {
          scorpQbi = 0;
          scorpQbiStatus = 'eliminated_sstb';
        } else {
          const adjQbi = rawQbi * (1 - t);
          const adjW2 = w2WageLimit * (1 - t);
          const reduction = Math.max(0, adjQbi - adjW2) * t;
          scorpQbi = Math.min(adjQbi - reduction, cap20);
          scorpQbiStatus = 'phaseout_sstb';
        }
      } else {
        const excess = Math.max(0, rawQbi - w2WageLimit);
        scorpQbi = Math.min(rawQbi - excess * t, cap20);
        scorpQbiStatus = excess > 0
          ? (t >= 1 ? 'capped_w2_wage_limit' : 'phaseout_w2_wage_limit')
          : 'full_k1_passes_w2_test';
      }
    }
  }
  const scorpFedTaxable = Math.max(0, scorpPreQbiTaxable - scorpQbi);
  const scorpFedTax = calcProgressive(scorpFedTaxable, bands);
  const scorpStateTax = Math.max(0, scorpAgi) * (stateTaxPct / 100);
  const scorpTotalCost = scorpPayrollTax + scorpFedTax + scorpStateTax + overhead;
  const scorpNetTakeHome = Math.max(0, profit + otherIncome - scorpTotalCost);

  const annualSavings = llcTotalTax - scorpTotalCost;

  return {
    annualSavings,
    llc: {
      seTax: llcSeTax,
      ssTax: llcSs,
      medicareTax: llcMed,
      additionalMedicareTax: llcAddMed,
      halfSeDeduction: llcHalfSe,
      agi: llcAgi,
      preQbiTaxable: llcPreQbiTaxable,
      qbiEligibleIncome: llcQbiIncome,
      qbiDeduction: llcQbi,
      qbiStatus: llcQbiStatus,
      fedTaxable: llcFedTaxable,
      fedIncomeTax: llcFedTax,
      stateTax: llcStateTax,
      totalTaxAndOverhead: llcTotalTax,
      netTakeHome: llcNetTakeHome
    },
    scorp: {
      w2Salary,
      k1Profit,
      employerPayrollTax: erPayroll,
      employerFica: erSs + erMed,
      employerFuta: erFuta,
      employeePayrollTax: eePayroll,
      employeeAdditionalMedicare: eeAddMed,
      totalPayrollTax: scorpPayrollTax,
      overhead,
      agi: scorpAgi,
      preQbiTaxable: scorpPreQbiTaxable,
      qbiEligibleIncome: scorpQbiIncome,
      qbiW2WageLimit50Pct: w2WageLimit,
      qbiDeduction: scorpQbi,
      qbiStatus: scorpQbiStatus,
      fedTaxable: scorpFedTaxable,
      fedIncomeTax: scorpFedTax,
      stateTax: scorpStateTax,
      totalTaxAndOverhead: scorpTotalCost,
      netTakeHome: scorpNetTakeHome
    }
  };
}

function compareScorpVsLlc2027(input) {
  const inp = input || {};
  const taxYear = String(inp.taxYear) === '2026' ? '2026' : '2027';
  const filingStatus = inp.filingStatus === 'mfj' ? 'mfj' : 'single';
  const profit = clampNum(inp.netBusinessProfit, 0);
  const w2SalaryAssumed = inp.reasonableW2Salary === undefined || inp.reasonableW2Salary === null;
  const rawW2 = w2SalaryAssumed ? Math.round(profit * 0.45) : clampNum(inp.reasonableW2Salary, 0);
  const overhead = clampNum(inp.scorpAnnualOverhead === undefined ? 2500 : inp.scorpAnnualOverhead, 0);
  const stateTaxPct = clampNum(inp.stateTaxPct === undefined ? 5.0 : inp.stateTaxPct, 0, 20);
  const healthAnnual = clampNum(inp.healthInsuranceAnnual, 0);
  const applyQbi = inp.applyQbi === undefined ? true : Boolean(inp.applyQbi);
  const isSstb = Boolean(inp.isSstb);
  const otherIncome = clampNum(inp.otherIncome, 0);

  const p = US_IRS_PARAMS[taxYear];
  const res = computeEntityScenario({
    taxYear, filingStatus, profit, w2Salary: rawW2, overhead, stateTaxPct, healthAnnual, applyQbi, isSstb, otherIncome
  });

  // Estimate break-even net profit in $1,000 increments using the active W-2 salary ratio
  const salaryRatio = profit > 0
    ? Math.min(0.85, Math.max(0.25, res.scorp.w2Salary / profit))
    : 0.45;
  let breakEvenNetProfit = null;
  for (let testProfit = 20000; testProfit <= 500000; testProfit += 1000) {
    const testW2 = Math.round(testProfit * salaryRatio);
    const sweep = computeEntityScenario({
      taxYear, filingStatus, profit: testProfit, w2Salary: testW2, overhead, stateTaxPct, healthAnnual, applyQbi, isSstb, otherIncome
    });
    if (sweep.annualSavings > 0) {
      breakEvenNetProfit = testProfit;
      break;
    }
  }

  const r = (v) => roundCurrency(v, 0);
  const totalBase = profit + otherIncome;

  return {
    taxYear,
    authority: p.authority,
    filingStatus,
    currency: 'USD',
    inputsUsed: {
      netBusinessProfit: r(profit),
      reasonableW2Salary: r(res.scorp.w2Salary),
      w2SalaryAssumed,
      salaryToProfitPct: profit > 0 ? roundCurrency((res.scorp.w2Salary / profit) * 100, 1) : 0,
      scorpAnnualOverhead: r(overhead),
      stateTaxPct: roundCurrency(stateTaxPct, 2),
      healthInsuranceAnnual: r(healthAnnual),
      applyQbi,
      isSstb,
      otherIncome: r(otherIncome)
    },
    irsParameters: {
      ssaWageBase: p.ssCap,
      standardDeduction: filingStatus === 'mfj' ? p.stdDedMfj : p.stdDedSingle,
      qbiThreshold: filingStatus === 'mfj' ? p.qbiThresholdMfj : p.qbiThresholdSingle,
      qbiPhaseInRange: filingStatus === 'mfj' ? p.qbiPhaseInMfj : p.qbiPhaseInSingle,
      futaCap: 7000,
      futaRatePct: 0.6
    },
    llc: {
      seTax: r(res.llc.seTax),
      ssTax: r(res.llc.ssTax),
      medicareTax: r(res.llc.medicareTax),
      additionalMedicareTax: r(res.llc.additionalMedicareTax),
      halfSeDeduction: r(res.llc.halfSeDeduction),
      agi: r(res.llc.agi),
      preQbiTaxable: r(res.llc.preQbiTaxable),
      qbiEligibleIncome: r(res.llc.qbiEligibleIncome),
      qbiDeduction: r(res.llc.qbiDeduction),
      qbiStatus: res.llc.qbiStatus,
      fedTaxable: r(res.llc.fedTaxable),
      fedIncomeTax: r(res.llc.fedIncomeTax),
      stateTax: r(res.llc.stateTax),
      totalTaxAndOverhead: r(res.llc.totalTaxAndOverhead),
      netTakeHome: r(res.llc.netTakeHome),
      effectiveRatePct: totalBase > 0 ? roundCurrency((res.llc.totalTaxAndOverhead / totalBase) * 100, 1) : 0
    },
    scorp: {
      w2Salary: r(res.scorp.w2Salary),
      k1Profit: r(res.scorp.k1Profit),
      employerPayrollTax: r(res.scorp.employerPayrollTax),
      employerFica: r(res.scorp.employerFica),
      employerFuta: r(res.scorp.employerFuta),
      employeePayrollTax: r(res.scorp.employeePayrollTax),
      employeeAdditionalMedicare: r(res.scorp.employeeAdditionalMedicare),
      totalPayrollTax: r(res.scorp.totalPayrollTax),
      overhead: r(res.scorp.overhead),
      agi: r(res.scorp.agi),
      preQbiTaxable: r(res.scorp.preQbiTaxable),
      qbiEligibleIncome: r(res.scorp.qbiEligibleIncome),
      qbiW2WageLimit50Pct: r(res.scorp.qbiW2WageLimit50Pct),
      qbiDeduction: r(res.scorp.qbiDeduction),
      qbiStatus: res.scorp.qbiStatus,
      fedTaxable: r(res.scorp.fedTaxable),
      fedIncomeTax: r(res.scorp.fedIncomeTax),
      stateTax: r(res.scorp.stateTax),
      totalTaxAndOverhead: r(res.scorp.totalTaxAndOverhead),
      netTakeHome: r(res.scorp.netTakeHome),
      effectiveRatePct: totalBase > 0 ? roundCurrency((res.scorp.totalTaxAndOverhead / totalBase) * 100, 1) : 0
    },
    comparison: {
      recommendedEntity: res.annualSavings > 0 ? 'scorp' : 'llc',
      annualScorpSavings: r(res.annualSavings),
      monthlyScorpSavings: r(res.annualSavings / 12),
      payrollTaxSavingsBeforeQbi: r(res.llc.seTax - res.scorp.totalPayrollTax),
      qbiDeductionDifference: r(res.scorp.qbiDeduction - res.llc.qbiDeduction),
      estimatedBreakEvenNetProfit: breakEvenNetProfit,
      breakEvenSalaryRatioPct: roundCurrency(salaryRatio * 100, 1)
    },
    note: 'Estimate for planning only (excludes state franchise/S-Corp minimum taxes such as CA $800, local payroll taxes, and SUTA). Consult a CPA for IRS reasonable compensation documentation.',
    source_url: LINKS.scorp
  };
}

/* =========================================================================
 * 4. E-Commerce Marketplace Fee & Net Margin Engine (2026 / 2027)
 * ========================================================================= */

const MARKETPLACE_PRESETS = {
  US: {
    country: 'US', currency: 'USD', decimals: 2,
    sellingPrice: 59, landedCost: 16, monthlyUnits: 200,
    amazonReferralPct: 15.0, amazonFbaFee: 5.59, amazonRefundPct: 3.0, amazonTacosPct: 10.0,
    shopifyPayPct: 2.9, shopifyPayFixed: 0.30, shopifyShipCost: 6.80, shopifyCacPct: 18.0, shopifyPlanMonthly: 0,
    etsyTxPct: 6.5, etsyPayPct: 3.0, etsyPayFixed: 0.25, etsyListingFee: 0.20, etsyOffsiteAds: false, etsyOffsitePct: 15.0, etsyShipCost: 6.80,
    tiktokReferralPct: 6.0, tiktokShipCost: 6.80, tiktokAffiliatePct: 10.0
  },
  DE: {
    country: 'DE', currency: 'EUR', decimals: 2,
    sellingPrice: 55, landedCost: 15, monthlyUnits: 200,
    amazonReferralPct: 15.0, amazonFbaFee: 4.90, amazonRefundPct: 3.0, amazonTacosPct: 10.0,
    shopifyPayPct: 1.9, shopifyPayFixed: 0.25, shopifyShipCost: 5.90, shopifyCacPct: 18.0, shopifyPlanMonthly: 0,
    etsyTxPct: 6.5, etsyPayPct: 4.0, etsyPayFixed: 0.30, etsyListingFee: 0.19, etsyOffsiteAds: false, etsyOffsitePct: 15.0, etsyShipCost: 5.90,
    tiktokReferralPct: 7.0, tiktokShipCost: 5.90, tiktokAffiliatePct: 10.0
  },
  ES: {
    country: 'ES', currency: 'EUR', decimals: 2,
    sellingPrice: 49, landedCost: 13, monthlyUnits: 200,
    amazonReferralPct: 15.0, amazonFbaFee: 4.70, amazonRefundPct: 3.0, amazonTacosPct: 10.0,
    shopifyPayPct: 1.9, shopifyPayFixed: 0.25, shopifyShipCost: 5.50, shopifyCacPct: 18.0, shopifyPlanMonthly: 0,
    etsyTxPct: 6.5, etsyPayPct: 4.0, etsyPayFixed: 0.30, etsyListingFee: 0.19, etsyOffsiteAds: false, etsyOffsitePct: 15.0, etsyShipCost: 5.50,
    tiktokReferralPct: 7.0, tiktokShipCost: 5.50, tiktokAffiliatePct: 10.0
  },
  FR: {
    country: 'FR', currency: 'EUR', decimals: 2,
    sellingPrice: 52, landedCost: 14, monthlyUnits: 200,
    amazonReferralPct: 15.0, amazonFbaFee: 4.90, amazonRefundPct: 3.0, amazonTacosPct: 10.0,
    shopifyPayPct: 1.9, shopifyPayFixed: 0.25, shopifyShipCost: 5.80, shopifyCacPct: 18.0, shopifyPlanMonthly: 0,
    etsyTxPct: 6.5, etsyPayPct: 4.0, etsyPayFixed: 0.30, etsyListingFee: 0.19, etsyOffsiteAds: false, etsyOffsitePct: 15.0, etsyShipCost: 5.80,
    tiktokReferralPct: 7.0, tiktokShipCost: 5.80, tiktokAffiliatePct: 10.0
  },
  JP: {
    country: 'JP', currency: 'JPY', decimals: 0,
    sellingPrice: 6800, landedCost: 1900, monthlyUnits: 200,
    amazonReferralPct: 15.0, amazonFbaFee: 680, amazonRefundPct: 2.5, amazonTacosPct: 10.0,
    shopifyPayPct: 3.4, shopifyPayFixed: 0, shopifyShipCost: 750, shopifyCacPct: 18.0, shopifyPlanMonthly: 0,
    etsyTxPct: 6.5, etsyPayPct: 3.5, etsyPayFixed: 40, etsyListingFee: 30, etsyOffsiteAds: false, etsyOffsitePct: 15.0, etsyShipCost: 750,
    tiktokReferralPct: 7.0, tiktokShipCost: 750, tiktokAffiliatePct: 10.0
  }
};

function buildMarketplaceChannel(id, P, C, N, platformFees, fulfillmentFees, marketingFees, fixedSum, varPctSum, dec) {
  const totalFees = platformFees + fulfillmentFees + marketingFees;
  const netProfit = P - C - totalFees;
  const netMarginPct = P > 0 ? (netProfit / P) * 100 : 0;
  const monthlyNetProfit = netProfit * N;
  const denom = 1 - (varPctSum / 100);
  const breakEvenPrice = denom > 0.01 ? (C + fixedSum) / denom : null;

  const base = P > 0 ? P : 1;
  const cogsPct = Math.min(100, (C / base) * 100);
  const platPct = Math.min(100 - cogsPct, (platformFees / base) * 100);
  const shipPct = Math.min(100 - cogsPct - platPct, (fulfillmentFees / base) * 100);
  const mktPct = Math.min(100 - cogsPct - platPct - shipPct, (marketingFees / base) * 100);
  const profPct = netProfit > 0 ? Math.max(0, 100 - cogsPct - platPct - shipPct - mktPct) : 0;

  return {
    id,
    platformFees: roundCurrency(platformFees, dec),
    fulfillmentFees: roundCurrency(fulfillmentFees, dec),
    marketingFees: roundCurrency(marketingFees, dec),
    totalFees: roundCurrency(totalFees, dec),
    netProfit: roundCurrency(netProfit, dec),
    netMarginPct: roundCurrency(netMarginPct, 1),
    monthlyNetProfit: roundCurrency(monthlyNetProfit, 0),
    breakEvenPrice: breakEvenPrice !== null ? roundCurrency(breakEvenPrice, dec) : null,
    shares: {
      cogs: roundCurrency(cogsPct, 1),
      platform: roundCurrency(platPct, 1),
      ship: roundCurrency(shipPct, 1),
      mkt: roundCurrency(mktPct, 1),
      profit: roundCurrency(profPct, 1)
    }
  };
}

function compareMarketplaceFees2027(input) {
  const inp = input || {};
  const mktKey = String(inp.market || 'US').trim().toUpperCase();
  const preset = MARKETPLACE_PRESETS[mktKey] || MARKETPLACE_PRESETS.US;
  const pick = (k) => (inp[k] === undefined || inp[k] === null ? preset[k] : inp[k]);

  const currency = inp.currency || preset.currency;
  const dec = currency === 'JPY' ? 0 : 2;
  const P = clampNum(pick('sellingPrice'), 0, 10000000);
  const C = clampNum(pick('landedCost'), 0, 10000000);
  const N = Math.max(1, Math.floor(clampNum(pick('monthlyUnits'), 1, 1000000)));

  // 1. Amazon FBA (US $5.59 benchmark effective Jan 15, 2027)
  const amzRefPct = clampNum(pick('amazonReferralPct'), 0, 60);
  const amzFba = clampNum(pick('amazonFbaFee'), 0, 1000000);
  const amzRefndPct = clampNum(pick('amazonRefundPct'), 0, 50);
  const amzTacosPct = clampNum(pick('amazonTacosPct'), 0, 80);
  const amazon = buildMarketplaceChannel(
    'amazon', P, C, N,
    P * (amzRefPct / 100),
    amzFba,
    P * ((amzRefndPct + amzTacosPct) / 100),
    amzFba,
    amzRefPct + amzRefndPct + amzTacosPct,
    dec
  );

  // 2. Shopify Store (DTC) with optional monthly plan amortization
  const shpPayPct = clampNum(pick('shopifyPayPct'), 0, 20);
  const shpPayFix = clampNum(pick('shopifyPayFixed'), 0, 10000);
  const shpShip = clampNum(pick('shopifyShipCost'), 0, 1000000);
  const shpCacPct = clampNum(pick('shopifyCacPct'), 0, 80);
  const shpPlanMonthly = clampNum(pick('shopifyPlanMonthly'), 0, 100000);
  const shpPlanPerUnit = shpPlanMonthly / N;
  const shopify = buildMarketplaceChannel(
    'shopify', P, C, N,
    (P * (shpPayPct / 100)) + shpPayFix + shpPlanPerUnit,
    shpShip,
    P * (shpCacPct / 100),
    shpPayFix + shpPlanPerUnit + shpShip,
    shpPayPct + shpCacPct,
    dec
  );

  // 3. Etsy
  const etsyTxPct = clampNum(pick('etsyTxPct'), 0, 40);
  const etsyPayPct = clampNum(pick('etsyPayPct'), 0, 20);
  const etsyPayFix = clampNum(pick('etsyPayFixed'), 0, 10000);
  const etsyList = clampNum(pick('etsyListingFee'), 0, 10000);
  const etsyOffOn = Boolean(pick('etsyOffsiteAds'));
  const etsyOffPct = etsyOffOn ? clampNum(pick('etsyOffsitePct'), 0, 30) : 0;
  const etsyShip = clampNum(pick('etsyShipCost'), 0, 1000000);
  const etsy = buildMarketplaceChannel(
    'etsy', P, C, N,
    (P * ((etsyTxPct + etsyPayPct) / 100)) + etsyPayFix + etsyList,
    etsyShip,
    P * (etsyOffPct / 100),
    etsyPayFix + etsyList + etsyShip,
    etsyTxPct + etsyPayPct + etsyOffPct,
    dec
  );

  // 4. TikTok Shop
  const ttRefPct = clampNum(pick('tiktokReferralPct'), 0, 40);
  const ttShip = clampNum(pick('tiktokShipCost'), 0, 1000000);
  const ttAffPct = clampNum(pick('tiktokAffiliatePct'), 0, 60);
  const tiktok = buildMarketplaceChannel(
    'tiktok', P, C, N,
    P * (ttRefPct / 100),
    ttShip,
    P * (ttAffPct / 100),
    ttShip,
    ttRefPct + ttAffPct,
    dec
  );

  const channels = [amazon, shopify, etsy, tiktok];
  let best = channels[0];
  for (let i = 1; i < channels.length; i++) {
    if (channels[i].netProfit > best.netProfit) best = channels[i];
  }

  return {
    market: preset.country,
    currency,
    decimals: dec,
    sellingPrice: roundCurrency(P, dec),
    landedCost: roundCurrency(C, dec),
    monthlyUnits: N,
    amazonFbaBenchmarkNote: preset.country === 'US' ? 'Includes Jan 15, 2027 US FBA benchmark ($5.59/unit, +$0.19 avg update)' : undefined,
    shopifyPlanFeePerUnit: shpPlanPerUnit > 0 ? roundCurrency(shpPlanPerUnit, dec) : 0,
    channels,
    byId: { amazon, shopify, etsy, tiktok },
    bestChannelId: best.id,
    bestNetProfit: best.netProfit,
    bestNetMarginPct: best.netMarginPct,
    bestMonthlyNetProfit: best.monthlyNetProfit,
    source_url: LINKS.marketplace,
    bulk_landed_cost_api_url: LINKS.apifyLandedCost,
    ucp_acp_feed_audit_url: LINKS.apifyUcpAcp
  };
}

/* =========================================================================
 * MCP Tool Definitions
 * ========================================================================= */

const TOOLS = [
  {
    name: 'calculate_landed_cost_2027',
    description:
      'Calculate deterministic 2026/FY2027 import duty, customs fees, VAT/GST/JCT, total landed cost, and unit margin for US, EU (DE/FR/ES), UK, AU, and JP. Includes FY2027 CBP MPF ($2.77 informal / 0.3464% $34.58-$670.86 formal), 0.125% US ocean HMF, USMCA/KORUS FTA MPF exemptions (MX/CA/KR), EU EUR 3 flat duty + EUR 2 Union Handling Fee (<= EUR 150 CIF), UK GBP 135 waiver, AU A$1,000 GST/IPC/DAFF, and JP 60% personal-use rule.',
    inputSchema: {
      type: 'object',
      properties: {
        destination: {
          type: 'string',
          enum: ['US', 'DE', 'FR', 'ES', 'UK', 'JP', 'AU'],
          default: 'US',
          description: 'Destination customs jurisdiction.'
        },
        origin: {
          type: 'string',
          description: 'Optional ISO-2 origin country code (e.g. CN, MX, CA, KR, DE, IE, GB, JP, AU, US) used for domestic, intra-EU, and FTA MPF exemptions.'
        },
        shipmentType: {
          type: 'string',
          enum: ['commercial', 'personal'],
          default: 'commercial',
          description: 'Commercial B2B/B2C import or personal-use shipment.'
        },
        shippingMode: {
          type: 'string',
          enum: ['air', 'ocean'],
          default: 'air',
          description: 'Transport mode (ocean adds 0.125% US HMF on commercial entries and A$71 vs A$48 AU DAFF biosecurity).'
        },
        unitCost: {
          type: 'number',
          minimum: 0,
          description: 'Product unit cost in the destination currency.'
        },
        quantity: {
          type: 'integer',
          minimum: 1,
          default: 1,
          description: 'Number of units in the shipment.'
        },
        shipping: {
          type: 'number',
          minimum: 0,
          default: 0,
          description: 'Total international freight cost in destination currency.'
        },
        insurance: {
          type: 'number',
          minimum: 0,
          default: 0,
          description: 'Total cargo insurance cost in destination currency.'
        },
        baseDutyRate: {
          type: 'number',
          minimum: 0,
          maximum: 100,
          default: 0,
          description: 'Base HTS/HS ad valorem duty percentage (0-100).'
        },
        extraTariffRate: {
          type: 'number',
          minimum: 0,
          maximum: 200,
          default: 0,
          description: 'Additional tariff percentage such as Section 301/232 (0-200).'
        },
        tariffHeadings: {
          type: 'integer',
          minimum: 1,
          default: 1,
          description: 'Number of distinct HS tariff headings (applies to EU EUR 3 duty and EUR 2 handling fee rules).'
        },
        brokerFee: {
          type: 'number',
          minimum: 0,
          default: 0,
          description: 'Optional carrier disbursement or customs broker clearance fee in destination currency.'
        },
        sellingPrice: {
          type: 'number',
          minimum: 0,
          default: 0,
          description: 'Optional retail selling price per unit for profit and margin calculation.'
        }
      },
      required: ['unitCost'],
      additionalProperties: false
    }
  },
  {
    name: 'calculate_freelance_tax_2027',
    description:
      'Calculate deterministic 2027 (default) or 2026 freelancer and self-employed take-home pay, income tax, and social contributions across US (Rev. Proc. 2026-35, $16,600/$33,200 std ded, $192,300 SSA cap, 0.9% Addl Medicare, 20% QBI), GB (HMRC Income Tax + Class 4 NIC), ES (RDL 46/2026 MEI 1.0% & Tarifa Plana), FR (URSSAF + ACRE), DE (Grundfreibetrag EUR 12,564), and JP (Blue Return JPY 650,000, 2.1% surtax, 10% resident tax).',
    inputSchema: {
      type: 'object',
      properties: {
        country: {
          type: 'string',
          enum: ['US', 'GB', 'ES', 'FR', 'DE', 'JP'],
          default: 'US',
          description: 'Tax jurisdiction code.'
        },
        taxYear: {
          type: 'string',
          enum: ['2027', '2026'],
          default: '2027',
          description: 'Tax year parameters to apply.'
        },
        grossAnnual: {
          type: 'number',
          minimum: 0,
          description: 'Annual gross freelance revenue in local currency.'
        },
        expensesAnnual: {
          type: 'number',
          minimum: 0,
          default: 0,
          description: 'Annual deductible business expenses in local currency.'
        },
        usFiling: {
          type: 'string',
          enum: ['single', 'mfj'],
          default: 'single',
          description: 'US filing status (single or married filing jointly).'
        },
        specialRelief: {
          type: 'boolean',
          default: false,
          description: 'Enable country-specific relief: US 20% QBI deduction, ES Tarifa Plana, FR 50% ACRE discount, or JP Blue Return (JPY 650,000).'
        },
        extraTaxPct: {
          type: 'number',
          minimum: 0,
          maximum: 25,
          default: 0,
          description: 'US state/local income tax percentage.'
        },
        monthlyHealth: {
          type: 'number',
          minimum: 0,
          default: 0,
          description: 'Monthly health insurance (US), health/pension (DE), or NHI + Kokumin Nenkin (JP).'
        },
        frActivity: {
          type: 'string',
          enum: ['bnc_ssi', 'bnc_cipav', 'bic_service', 'bic_goods'],
          default: 'bnc_ssi',
          description: 'France Micro-Entrepreneur activity category.'
        },
        billableHours: {
          type: 'number',
          minimum: 100,
          description: 'Optional annual billable hours for effective hourly net calculation.'
        }
      },
      required: ['grossAnnual'],
      additionalProperties: false
    }
  },
  {
    name: 'compare_scorp_vs_llc_2027',
    description:
      'Compare US single-member LLC (Schedule C) vs S-Corp (Form 1120-S) for 2027 (default) or 2026 under IRS Rev. Proc. 2026-35 / 2025-32. Models employer FICA (7.65%, SS capped at $192,300/$184,500) + FUTA (0.6% up to $7,000), employee FICA + 0.9% Addl Medicare, K-1 profit, Section 199A QBI 20% strictly on K-1 profit (not W-2 salary), high-income QBI W-2 wage limitation check, progressive brackets, state tax %, and estimated break-even net profit in $1,000 increments.',
    inputSchema: {
      type: 'object',
      properties: {
        taxYear: {
          type: 'string',
          enum: ['2027', '2026'],
          default: '2027',
          description: 'IRS tax year.'
        },
        filingStatus: {
          type: 'string',
          enum: ['single', 'mfj'],
          default: 'single',
          description: 'Federal filing status.'
        },
        netBusinessProfit: {
          type: 'number',
          minimum: 0,
          description: 'Annual net business profit (USD) before owner W-2 payroll, SE tax, and S-Corp overhead.'
        },
        reasonableW2Salary: {
          type: 'number',
          minimum: 0,
          description: 'Annual reasonable W-2 salary paid to S-Corp owner-employee (USD). Defaults to 45% of netBusinessProfit if omitted.'
        },
        scorpAnnualOverhead: {
          type: 'number',
          minimum: 0,
          default: 2500,
          description: 'Annual S-Corp compliance cost (payroll provider, Form 1120-S prep, state filings).'
        },
        stateTaxPct: {
          type: 'number',
          minimum: 0,
          maximum: 20,
          default: 5.0,
          description: 'Flat effective state income tax rate percentage.'
        },
        healthInsuranceAnnual: {
          type: 'number',
          minimum: 0,
          default: 0,
          description: 'Annual self-employed / 2%+ shareholder health insurance premium (USD).'
        },
        applyQbi: {
          type: 'boolean',
          default: true,
          description: 'Apply Section 199A 20% QBI deduction (for S-Corp, applied only to K-1 profit and tested against 50% W-2 wage limit above IRS threshold).'
        },
        isSstb: {
          type: 'boolean',
          default: false,
          description: 'True if business is a Specified Service Trade or Business (consulting, law, health, accounting, etc.) subject to QBI phase-out above IRS threshold.'
        },
        otherIncome: {
          type: 'number',
          minimum: 0,
          default: 0,
          description: 'Optional other household taxable income (e.g., spouse W-2 wages) in USD.'
        }
      },
      required: ['netBusinessProfit'],
      additionalProperties: false
    }
  },
  {
    name: 'compare_marketplace_fees_2027',
    description:
      'Compare net profit, fees, break-even price, and margin per unit across Amazon FBA (US $5.59 benchmark effective Jan 15, 2027), Shopify DTC (with optional monthly plan fee amortization), Etsy, and TikTok Shop.',
    inputSchema: {
      type: 'object',
      properties: {
        market: {
          type: 'string',
          enum: ['US', 'DE', 'ES', 'FR', 'JP'],
          default: 'US',
          description: 'Regional fee preset.'
        },
        sellingPrice: { type: 'number', minimum: 0, description: 'Retail selling price per unit.' },
        landedCost: { type: 'number', minimum: 0, description: 'Landed COGS per unit.' },
        monthlyUnits: { type: 'integer', minimum: 1, default: 200, description: 'Monthly unit volume.' },
        amazonReferralPct: { type: 'number', minimum: 0, maximum: 60 },
        amazonFbaFee: { type: 'number', minimum: 0, description: 'FBA fulfillment fee per unit (US 2027 default: 5.59).' },
        amazonRefundPct: { type: 'number', minimum: 0, maximum: 50 },
        amazonTacosPct: { type: 'number', minimum: 0, maximum: 80 },
        shopifyPayPct: { type: 'number', minimum: 0, maximum: 20 },
        shopifyPayFixed: { type: 'number', minimum: 0 },
        shopifyShipCost: { type: 'number', minimum: 0 },
        shopifyCacPct: { type: 'number', minimum: 0, maximum: 80 },
        shopifyPlanMonthly: { type: 'number', minimum: 0, default: 0, description: 'Optional Shopify monthly plan fee amortized across monthlyUnits.' },
        etsyTxPct: { type: 'number', minimum: 0, maximum: 40 },
        etsyPayPct: { type: 'number', minimum: 0, maximum: 20 },
        etsyPayFixed: { type: 'number', minimum: 0 },
        etsyListingFee: { type: 'number', minimum: 0 },
        etsyOffsiteAds: { type: 'boolean', default: false },
        etsyOffsitePct: { type: 'number', minimum: 0, maximum: 30 },
        etsyShipCost: { type: 'number', minimum: 0 },
        tiktokReferralPct: { type: 'number', minimum: 0, maximum: 40 },
        tiktokShipCost: { type: 'number', minimum: 0 },
        tiktokAffiliatePct: { type: 'number', minimum: 0, maximum: 60 }
      },
      required: ['sellingPrice', 'landedCost'],
      additionalProperties: false
    }
  }
];

const HANDLERS = {
  calculate_landed_cost_2027: calculateLandedCost2027,
  calculate_freelance_tax_2027: calculateFreelanceTax2027,
  compare_scorp_vs_llc_2027: compareScorpVsLlc2027,
  compare_marketplace_fees_2027: compareMarketplaceFees2027
};

/* =========================================================================
 * JSON-RPC 2.0 Stdio Transport (Newline-delimited & Content-Length framing)
 * ========================================================================= */

let useContentLengthFraming = false;

function writeMessage(payload) {
  const json = JSON.stringify(payload);
  if (useContentLengthFraming) {
    const byteLen = Buffer.byteLength(json, 'utf8');
    process.stdout.write('Content-Length: ' + byteLen + '\r\n\r\n' + json);
  } else {
    process.stdout.write(json + '\n');
  }
}

function sendResult(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  writeMessage({ jsonrpc: '2.0', id, error });
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    sendError(null, -32600, 'Invalid Request');
    return;
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  const id = hasId ? msg.id : null;
  const method = msg.method;

  if (msg.jsonrpc !== '2.0' || typeof method !== 'string') {
    if (hasId) sendError(id, -32600, 'Invalid Request');
    return;
  }

  // Notifications carry no id and expect no response
  if (!hasId) {
    return;
  }

  if (method === 'initialize') {
    sendResult(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {
        tools: {
          listChanged: false
        }
      },
      serverInfo: {
        name: SERVER_NAME,
        version: SERVER_VERSION
      }
    });
    return;
  }

  if (method === 'ping') {
    sendResult(id, {});
    return;
  }

  if (method === 'tools/list') {
    sendResult(id, { tools: TOOLS });
    return;
  }

  if (method === 'tools/call') {
    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    const toolName = params.name;
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const handler = Object.prototype.hasOwnProperty.call(HANDLERS, toolName) ? HANDLERS[toolName] : null;

    if (!handler) {
      sendResult(id, {
        content: [{ type: 'text', text: 'Unknown tool: ' + String(toolName) }],
        isError: true
      });
      return;
    }

    try {
      const output = handler(args);
      sendResult(id, {
        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
        isError: false
      });
    } catch (err) {
      sendResult(id, {
        content: [{ type: 'text', text: 'Tool execution error: ' + (err && err.message ? err.message : String(err)) }],
        isError: true
      });
    }
    return;
  }

  sendError(id, -32601, 'Method not found: ' + method);
}

function processRawJson(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    sendError(null, -32700, 'Parse error');
    return;
  }
  handleMessage(parsed);
}

let buffer = Buffer.alloc(0);

function drainBuffer() {
  while (buffer.length > 0) {
    // Trim leading CR/LF/whitespace before checking framing mode
    const preview = buffer.slice(0, Math.min(buffer.length, 32)).toString('ascii');
    if (/^\s*Content-Length:/i.test(preview)) {
      useContentLengthFraming = true;
      let headerEnd = buffer.indexOf('\r\n\r\n');
      let sepLen = 4;
      if (headerEnd === -1) {
        headerEnd = buffer.indexOf('\n\n');
        sepLen = 2;
      }
      if (headerEnd === -1) return; // Wait for complete headers

      const headerStr = buffer.slice(0, headerEnd).toString('ascii');
      const match = /Content-Length:\s*(\d+)/i.exec(headerStr);
      if (!match) {
        buffer = buffer.slice(headerEnd + sepLen);
        sendError(null, -32700, 'Invalid Content-Length header');
        continue;
      }
      const contentLen = parseInt(match[1], 10);
      const totalLen = headerEnd + sepLen + contentLen;
      if (buffer.length < totalLen) return; // Wait for full payload

      const body = buffer.slice(headerEnd + sepLen, totalLen).toString('utf8');
      buffer = buffer.slice(totalLen);
      processRawJson(body);
    } else {
      const nlIndex = buffer.indexOf('\n');
      if (nlIndex === -1) return; // Wait for newline terminator

      const line = buffer.slice(0, nlIndex).toString('utf8');
      buffer = buffer.slice(nlIndex + 1);
      processRawJson(line);
    }
  }
}

process.stdin.on('data', (chunk) => {
  const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
  buffer = buffer.length === 0 ? buf : Buffer.concat([buffer, buf]);
  drainBuffer();
});

process.stdin.on('end', () => {
  if (buffer.length > 0) {
    const tail = buffer.toString('utf8').trim();
    buffer = Buffer.alloc(0);
    if (tail && !/^Content-Length:/i.test(tail)) {
      processRawJson(tail);
    }
  }
});

process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
