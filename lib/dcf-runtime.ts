import type { FundamentalResearchReport } from "@/lib/research";
import type { TerminalReport } from "@/lib/terminal";
import type { DcfCompany, DcfReport, DcfRobustness, DcfScenario, DcfSensitivityCell } from "@/lib/dcf";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Number(value) || 0));
const round = (value: number | undefined, digits = 2) => {
  if (!Number.isFinite(value)) return undefined;
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
};

function isPreCommercial(company: FundamentalResearchReport["companies"][number]) {
  const sector = String(company.sector || "").toLowerCase();
  return /biotecnologia|farmaci|gene editing|scoperta di farmaci/.test(sector) && Number(company.financials.netIncome) < 0 && Number(company.financials.revenue || 0) < 250_000_000;
}

function stageFor(company: FundamentalResearchReport["companies"][number]) {
  if (isPreCommercial(company)) return "pre-commerciale" as const;
  return Number(company.financials.revenueGrowth3YPercent) >= 10 ? "crescita" as const : "maturo" as const;
}

function inferredShares(company: FundamentalResearchReport["companies"][number]) {
  const netIncome = Number(company.financials.netIncome);
  const eps = Number(company.financials.dilutedEps);
  if (!Number.isFinite(netIncome) || !Number.isFinite(eps) || eps === 0 || Math.sign(netIncome) !== Math.sign(eps)) return undefined;
  const shares = netIncome / eps;
  return Number.isFinite(shares) && shares > 0 ? shares : undefined;
}

function calculateScenario(args: {
  id: DcfScenario["id"];
  label: string;
  fcf: number;
  cash: number;
  debt: number;
  shares: number;
  startGrowth: number;
  terminalGrowth: number;
  discountRate: number;
  currentPrice: number;
}): DcfScenario {
  const years = 5;
  let projected = args.fcf;
  let presentValue = 0;
  const endGrowth = Math.max(args.terminalGrowth + 0.5, 3);
  for (let year = 1; year <= years; year += 1) {
    const progress = (year - 1) / (years - 1);
    const growth = args.startGrowth + (endGrowth - args.startGrowth) * progress;
    projected *= 1 + growth / 100;
    presentValue += projected / ((1 + args.discountRate / 100) ** year);
  }
  const terminalValue = projected * (1 + args.terminalGrowth / 100) / ((args.discountRate - args.terminalGrowth) / 100);
  const enterpriseValue = presentValue + terminalValue / ((1 + args.discountRate / 100) ** years);
  const equityValue = enterpriseValue + args.cash - args.debt;
  const fairValue = equityValue > 0 ? equityValue / args.shares : undefined;
  return {
    id: args.id,
    label: args.label,
    revenueGrowthStartPercent: round(args.startGrowth, 1) ?? 0,
    terminalGrowthPercent: args.terminalGrowth,
    discountRatePercent: args.discountRate,
    forecastYears: years,
    enterpriseValue: round(enterpriseValue, 0),
    equityValue: round(equityValue, 0),
    fairValuePerShare: round(fairValue, 2),
    upsidePercent: Number.isFinite(fairValue) ? round((Number(fairValue) / args.currentPrice - 1) * 100, 1) : undefined,
  };
}

function buildRobustness(args: {
  fcf: number;
  cash: number;
  debt: number;
  shares: number;
  startGrowth: number;
  currentPrice: number;
}): DcfRobustness {
  const discountRates = [8.5, 9.5, 10.5];
  const terminalGrowthRates = [1.5, 2.5, 3.5];
  const sensitivityCells: DcfSensitivityCell[] = [];

  for (const discountRate of discountRates) {
    for (const terminalGrowth of terminalGrowthRates) {
      const scenario = calculateScenario({
        id: "base",
        label: "Sensitivity",
        fcf: args.fcf,
        cash: args.cash,
        debt: args.debt,
        shares: args.shares,
        startGrowth: args.startGrowth,
        terminalGrowth,
        discountRate,
        currentPrice: args.currentPrice,
      });
      sensitivityCells.push({
        discountRatePercent: discountRate,
        terminalGrowthPercent: terminalGrowth,
        fairValuePerShare: scenario.fairValuePerShare,
        upsidePercent: scenario.upsidePercent,
      });
    }
  }

  const fairValues = sensitivityCells
    .map((cell) => cell.fairValuePerShare)
    .filter((value): value is number => Number.isFinite(value) && Number(value) > 0)
    .sort((a, b) => a - b);

  if (fairValues.length !== sensitivityCells.length || fairValues.length === 0) {
    return {
      state: "NON DISPONIBILE",
      sensitivityCells,
      supportingCells: 0,
      totalCells: sensitivityCells.length,
      supportPercent: 0,
      note: "La matrice non è completa: Fenice non classifica la robustezza della valutazione.",
    };
  }

  const fairValueMin = fairValues[0];
  const fairValueMax = fairValues[fairValues.length - 1];
  const middle = Math.floor(fairValues.length / 2);
  const fairValueMedian = fairValues.length % 2
    ? fairValues[middle]
    : (fairValues[middle - 1] + fairValues[middle]) / 2;
  const supportingCells = sensitivityCells.filter((cell) => Number(cell.fairValuePerShare) >= args.currentPrice).length;
  const supportPercent = sensitivityCells.length ? (supportingCells / sensitivityCells.length) * 100 : 0;
  const valuationSpreadPercent = fairValueMedian > 0 ? ((fairValueMax - fairValueMin) / fairValueMedian) * 100 : undefined;
  const prudentMarginPercent = args.currentPrice > 0 ? (fairValueMin / args.currentPrice - 1) * 100 : undefined;
  const state: DcfRobustness["state"] = !Number.isFinite(valuationSpreadPercent)
    ? "NON DISPONIBILE"
    : Number(valuationSpreadPercent) <= 35
      ? "BASSA FRAGILITÀ"
      : Number(valuationSpreadPercent) <= 70
        ? "MEDIA FRAGILITÀ"
        : "ALTA FRAGILITÀ";

  return {
    state,
    sensitivityCells,
    supportingCells,
    totalCells: sensitivityCells.length,
    supportPercent: round(supportPercent, 1) ?? 0,
    fairValueMin: round(fairValueMin, 2),
    fairValueMedian: round(fairValueMedian, 2),
    fairValueMax: round(fairValueMax, 2),
    valuationSpreadPercent: round(valuationSpreadPercent, 1),
    prudentMarginPercent: round(prudentMarginPercent, 1),
    note: "Sensibilità 3×3: crescita iniziale invariata; Fenice varia solo tasso di sconto (8,5/9,5/10,5%) e crescita terminale (1,5/2,5/3,5%). Non modifica score o decisioni.",
  };
}

function priceObservedAt(asset: TerminalReport["assets"][number] | undefined, calculatedAt: string): string | null {
  const value = asset?.technical?.observedAt;
  // The DCF uses the daily research price, not the separate intraday quote.
  if (!asset || typeof asset.price !== 'number' || !Number.isFinite(asset.price) || asset.price <= 0 ||
      asset.price !== asset.technical?.price ||
      typeof value !== 'string' || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString() !== value || Date.parse(value) > Date.parse(calculatedAt)) return null;
  return value;
}

function buildCompany(
  company: FundamentalResearchReport["companies"][number],
  asset: TerminalReport["assets"][number] | undefined,
  generatedAt: string,
): DcfCompany {
  const stage = stageFor(company);
  const currency = company.financials.currency;
  const priceCurrency = asset?.currency;
  const currentPrice = Number(asset?.price);
  const revenue = Number(company.financials.revenue);
  const operatingCashFlow = Number(company.financials.operatingCashFlow);
  const capitalExpenditure = Number(company.financials.capitalExpenditure);
  const fcf = Number(company.financials.freeCashFlow);
  const cash = Math.max(0, Number(company.financials.cash || 0));
  const debt = Math.max(0, Number(company.financials.debt || 0));
  const shares = inferredShares(company);
  const completeness = Number(company.scores.dataCompleteness || 0);
  const quality = Number(company.scores.quality || 0);
  const capexRevenuePercent = Number.isFinite(capitalExpenditure) && revenue > 0 ? (capitalExpenditure / revenue) * 100 : undefined;
  const fcfMarginPercent = Number.isFinite(fcf) && revenue > 0 ? (fcf / revenue) * 100 : undefined;
  const suspiciousCapex =
    !Number.isFinite(operatingCashFlow) ||
    !Number.isFinite(capitalExpenditure) ||
    capitalExpenditure <= 0 ||
    !Number.isFinite(fcf) ||
    fcf > operatingCashFlow * 1.001 ||
    (["NVDA", "AMZN"].includes(company.ticker) && Number(capexRevenuePercent) < 2) ||
    Number(fcfMarginPercent) > 55;
  const common = {
    symbol: company.ticker,
    name: company.name,
    sector: company.sector,
    businessStage: stage,
    currency,
    observedAt: priceObservedAt(asset, generatedAt),
    calculatedAt: generatedAt,
    source: "SEC EDGAR + Fenice World Terminal (daily research reference, not a live quote)",
    currentPrice: Number.isFinite(currentPrice) ? currentPrice : undefined,
    freeCashFlow: Number.isFinite(fcf) ? fcf : undefined,
    cash,
    debt,
    dilutedShares: round(shares, 0),
  };

  if (stage === "pre-commerciale") return {
    ...common,
    status: "non applicabile",
    confidence: Math.round(clamp(completeness * 0.65 + quality * 0.35, 0, 100)),
    score: 25,
    scenarios: [],
    rationale: ["Il DCF tradizionale non è adatto a una società pre-commerciale con free cash flow negativo."],
    warnings: ["Servono un modello probabilistico della pipeline clinica, autonomia di cassa e scenari di diluizione."],
  };
  if (suspiciousCapex) return {
    ...common,
    status: "dati insufficienti",
    confidence: Math.round(clamp(completeness * 0.45 + quality * 0.25, 0, 55)),
    score: 35,
    scenarios: [],
    rationale: ["Il free cash flow non supera il controllo di qualità su operating cash flow e investimenti."],
    warnings: [
      `Capex/ricavi indicativo: ${round(capexRevenuePercent, 2) ?? "n/d"}%; margine FCF: ${round(fcfMarginPercent, 1) ?? "n/d"}%.`,
      "Il DCF resta bloccato finché il capex non viene riconciliato con cash-flow statement e note del filing.",
    ],
  };
  if (!Number.isFinite(fcf) || fcf <= 0 || !Number.isFinite(shares) || Number(shares) <= 0) return {
    ...common,
    status: "dati insufficienti",
    confidence: Math.round(clamp(completeness * 0.6 + quality * 0.4, 0, 100)),
    score: 35,
    scenarios: [],
    rationale: ["Free cash flow positivo e azioni diluite confrontabili non sono entrambi disponibili."],
    warnings: ["Nessun fair value viene prodotto con dati incompleti."],
  };
  if (!common.observedAt) return { ...common, status: "dati insufficienti", confidence: 35, score: 35, scenarios: [],
    rationale: ["Timestamp del prezzo di riferimento mancante o non riconciliato."],
    warnings: ["Il calcolo non può trasformare un prezzo senza provenienza in un dato recente."] };
  if (!asset || !Number.isFinite(currentPrice) || currentPrice <= 0 || (currency && priceCurrency && currency !== priceCurrency)) return {
    ...common,
    status: "non confrontabile",
    confidence: Math.round(clamp(completeness * 0.6 + quality * 0.4 - 15, 0, 100)),
    score: 50,
    scenarios: [],
    rationale: [`Bilancio espresso in ${currency || "valuta non definita"} e prezzo espresso in ${priceCurrency || "valuta non definita"}.`],
    warnings: ["ADR, rapporto di conversione o cambio devono essere verificati prima di stimare il valore per azione."],
  };

  const growth = Number(company.financials.revenueGrowth3YPercent || 0);
  const baseGrowth = clamp(growth * 0.65, 3, 18);
  const scenarios = [
    calculateScenario({ id: "prudente", label: "Prudente", fcf, cash, debt, shares: Number(shares), startGrowth: clamp(baseGrowth - 4, 0, 12), terminalGrowth: 2, discountRate: 11.5, currentPrice }),
    calculateScenario({ id: "base", label: "Base", fcf, cash, debt, shares: Number(shares), startGrowth: baseGrowth, terminalGrowth: 2.5, discountRate: 9.5, currentPrice }),
    calculateScenario({ id: "espansivo", label: "Espansivo", fcf, cash, debt, shares: Number(shares), startGrowth: clamp(baseGrowth + 3, 4, 22), terminalGrowth: 3, discountRate: 8.5, currentPrice }),
  ];
  const low = scenarios[0].fairValuePerShare;
  const base = scenarios[1].fairValuePerShare;
  const high = scenarios[2].fairValuePerShare;
  const upside = Number.isFinite(base) ? (Number(base) / currentPrice - 1) * 100 : undefined;
  const extremeValuation = Number.isFinite(base) && (Number(base) > currentPrice * 4 || Number(base) < currentPrice * 0.1);
  const confidence = Math.round(clamp(completeness * 0.5 + quality * 0.35 + 15 - Math.abs(baseGrowth - growth) * 0.3 - (extremeValuation ? 25 : 0), 0, 95));
  const robustness = buildRobustness({ fcf, cash, debt, shares: Number(shares), startGrowth: baseGrowth, currentPrice });
  const warnings = [
    "Le azioni diluite sono inferite dai dati SEC e devono essere confrontate con il filing.",
    "L’intervallo di scenari è più importante del valore centrale.",
    ...(Number(fcfMarginPercent) > 35 ? [`Margine FCF elevato (${round(fcfMarginPercent, 1)}%): usare una media pluriennale prima di investire.`] : []),
    ...(extremeValuation ? ["Il valore centrale è estremo rispetto al prezzo: score e confidenza sono ridotti e il risultato richiede riconciliazione manuale."] : []),
    ...(robustness.state === "ALTA FRAGILITÀ" ? ["La valutazione è molto sensibile a tasso di sconto e crescita terminale: evitare di trattare il fair value base come stima puntuale affidabile."] : []),
  ];
  return {
    ...common,
    status: "disponibile",
    confidence,
    score: Math.round(clamp(50 + clamp(Number(upside), -70, 70) * 0.6 + (confidence - 60) * 0.15 - (extremeValuation ? 20 : 0), 5, 95)),
    fairValueLow: low,
    fairValueBase: base,
    fairValueHigh: high,
    upsideBasePercent: round(upside, 1),
    scenarios,
    robustness,
    rationale: [
      `Free cash flow di partenza ${round(fcf, 0)} ${currency}.`,
      `Capex/ricavi verificato al ${round(capexRevenuePercent, 2)}%.`,
      `Crescita iniziale scenario base ${round(baseGrowth, 1)}%, poi progressivamente ridotta.`,
      `Azioni diluite stimate da utile netto/EPS: ${round(shares, 0)}.`,
      `Scostamento scenario base rispetto al prezzo: ${round(upside, 1)}%.`,
      `Robustezza: ${robustness.supportingCells}/${robustness.totalCells} celle della matrice di sensibilità hanno fair value almeno pari al prezzo corrente; fragilità ${robustness.state.toLowerCase()}.`,
    ],
    warnings,
  };
}

export function buildRuntimeDcf(fundamental: FundamentalResearchReport, terminal: TerminalReport): DcfReport {
  const generatedAt = new Date().toISOString();
  const sourceTime = Date.parse(terminal.generatedAt);
  const age = Date.parse(generatedAt) - sourceTime;
  const freshTerminal = typeof terminal.generatedAt === "string" &&
    Number.isFinite(sourceTime) && new Date(sourceTime).toISOString() === terminal.generatedAt &&
    age >= 0 && age <= 24 * 3600000;
  // Stale inputs cannot produce a comparable current valuation.
  const assets = new Map((freshTerminal ? terminal.assets : []).map((asset) => [asset.symbol, asset]));
  const companies = fundamental.companies.map((company) => buildCompany(company, assets.get(company.ticker), generatedAt));
  companies.sort((left, right) => {
    const order: Record<DcfCompany["status"], number> = { disponibile: 0, "non confrontabile": 1, "dati insufficienti": 2, "non applicabile": 3 };
    return order[left.status] - order[right.status] || right.score - left.score;
  });
  const availableCount = companies.filter((company) => company.status === "disponibile").length;
  return {
    version: 3,
    generatedAt,
    mode: availableCount >= 4 ? "live" : companies.length ? "partial" : "bootstrap",
    source: {
      name: "Fenice DCF Scenario Engine",
      state: availableCount >= 4 ? "operativo" : companies.length ? "parziale" : "errore",
      detail: `${availableCount}/${companies.length} società con DCF confrontabile; gli altri casi sono bloccati per qualità FCF, valuta, fase o dati insufficienti.`,
    },
    companyCount: companies.length,
    availableCount,
    coveragePercent: companies.length ? Math.round(availableCount / companies.length * 100) : 0,
    methodology: [
      "Free cash flow annuale SEC collegato al prezzo del World Terminal.",
      "Controllo qualità obbligatorio su operating cash flow, capex, margine FCF e coerenza dei valori.",
      "Tre scenari a cinque anni con crescita progressivamente decrescente.",
      "Prudente: sconto 11,5%, crescita terminale 2%.",
      "Base: sconto 9,5%, crescita terminale 2,5%.",
      "Espansivo: sconto 8,5%, crescita terminale 3%.",
      "Matrice di sensibilità 3×3 separata: crescita base invariata, tasso di sconto 8,5/9,5/10,5% e crescita terminale 1,5/2,5/3,5%.",
      "La fragilità della valutazione misura la dispersione dei fair value nella matrice e non modifica il DCF score.",
      "Cassa e debito inclusi nel ponte enterprise-equity.",
      "Azioni diluite inferite da utile netto/EPS.",
      "Blocco automatico quando valuta del bilancio e del prezzo non coincidono.",
      "Nessun DCF tradizionale per società pre-commerciali.",
    ],
    companies,
    warnings: [
      ...(!freshTerminal ? ["Snapshot Terminal scaduto, futuro o non verificabile: prezzi e valutazioni correnti non disponibili."] : []),
      "Il DCF usa ancora un free cash flow annuale: il dataset corrente non contiene una serie pluriennale FCF sufficiente per una normalizzazione storica difendibile.",
      "Non sono ancora inclusi compensi azionari, acquisizioni future e costo del capitale specifico per società.",
      "La matrice di sensibilità misura quanto il fair value dipende dalle ipotesi, ma non sostituisce una normalizzazione pluriennale del free cash flow.",
      "Fair value, upside e supporto della matrice sono scenari di ricerca, non obiettivi garantiti né segnali di acquisto.",
    ],
  };
}
