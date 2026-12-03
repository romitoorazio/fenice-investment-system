import { appendFile, readFile, writeFile } from "node:fs/promises";
import {
  isAlpacaPaperCandidate,
  isTwelveDataPaperCandidate,
  isTwelveDataUsRealtimeVenue,
  normalizeExecutionSymbol,
} from "../lib/trading/execution-market-data.ts";
import { DEFAULT_MARKET_DATA_QUORUM_LIMITS } from "../lib/trading/market-data-quorum.ts";
import { diagnosticQuoteAgeSeconds, diagnosticQuoteFresh, chooseAlpacaIexDiagnosticPrice, recheckProviderProbeQuote, providerProbeMarketOpen } from "../lib/intelligence/paper-provider-probe-truth.mjs";
import { fetchAlpacaPaperClock } from "../lib/market/alpaca-paper-clock-runtime.mjs";
import { parseTwelveDataQuoteTime, unwrapTwelveDataBatchQuote } from "../lib/trading/twelve-data-batch.mjs";

const targetSymbols = [...new Set(String(process.env.FENICE_FEASIBILITY_SYMBOLS || "SPY,QQQ,AAPL,MSFT,ASML,TSM,NVDA")
  .split(",")
  .map(normalizeExecutionSymbol)
  .filter(Boolean))]
  .slice(0, 8);
const alpacaKey = String(process.env.APCA_API_KEY_ID || "").trim();
const alpacaSecret = String(process.env.APCA_API_SECRET_KEY || "").trim();
const twelveKey = String(process.env.TWELVE_DATA_API_KEY || "").trim();
const maxAgeSeconds = DEFAULT_MARKET_DATA_QUORUM_LIMITS.maxQuoteAgeSeconds;
const maxSpreadPercent = DEFAULT_MARKET_DATA_QUORUM_LIMITS.maxSpreadPercent;

function quoteAgeSeconds(observedAt) {
  const age=diagnosticQuoteAgeSeconds(observedAt,Date.now());
  return age===null?Number.POSITIVE_INFINITY:age;
}

function roundedAge(observedAt) {
  const age = quoteAgeSeconds(observedAt);
  return Number.isFinite(age) ? Number(age.toFixed(1)) : null;
}

function crossSourceSpread(firstPrice, secondPrice) {
  const first = Number(firstPrice);
  const second = Number(secondPrice);
  if (!Number.isFinite(first) || first <= 0 || !Number.isFinite(second) || second <= 0) return null;
  const median = (first + second) / 2;
  return Number((((Math.max(first, second) - Math.min(first, second)) / median) * 100).toFixed(4));
}

async function requestJson(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "error",
      headers: {
        accept: "application/json",
        "user-agent": "FeniceInvestmentSystem/2.0 paper-provider-feasibility",
        ...headers,
      },
    });
    if (!response.ok) throw new Error(`HTTP_${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function probeAlpaca(symbol) {
  if (!alpacaKey || !alpacaSecret) return { configured: false, ok: false, freshVerifiedQuote: false, reason: "credentials-missing" };
  try {
    const payload = await requestJson(
      `https://data.alpaca.markets/v2/stocks/${encodeURIComponent(symbol)}/quotes/latest?feed=iex`,
      { "APCA-API-KEY-ID": alpacaKey, "APCA-API-SECRET-KEY": alpacaSecret },
    );
    const quote = payload?.quote || {};
    const initial=chooseAlpacaIexDiagnosticPrice({quote,now:Date.now(),maxAgeSeconds});
    if(initial.freshVerifiedQuote)return {configured:true,...initial};
    // Read-only extra probe only when IEX quote is unusable. Active V6 untouched.
    try{
      const data=await requestJson(
        `https://data.alpaca.markets/v2/stocks/${encodeURIComponent(symbol)}/trades/latest?feed=iex`,
        {"APCA-API-KEY-ID":alpacaKey,"APCA-API-SECRET-KEY":alpacaSecret},
      );
      return {configured:true,...chooseAlpacaIexDiagnosticPrice({
        quote,trade:data?.trade,now:Date.now(),maxAgeSeconds,
      })};
    }catch{
      return {configured:true,...initial,fallbackRequestFailed:true};
    }
  } catch (error) {
    return { configured: true, ok: false, freshVerifiedQuote: false, reason: /^HTTP_[0-9]{3}$/.test(error?.message || "") ? error.message : "alpaca-fetch-failed" };
  }
}

async function probeTwelveBatch(instruments) {
  const bySymbol = new Map();
  if (!twelveKey) {
    for (const instrument of instruments) bySymbol.set(instrument.symbol, { configured: false, ok: false, freshVerifiedQuote: false, reason: "credentials-missing" });
    return bySymbol;
  }
  if (!instruments.length) return bySymbol;

  try {
    const symbols = instruments.map((instrument) => instrument.symbol).join(",");
    const payload = await requestJson(`https://api.twelvedata.com/quote?symbol=${encodeURIComponent(symbols)}&interval=1min&apikey=${encodeURIComponent(twelveKey)}`);
    for (const instrument of instruments) {
      const row = unwrapTwelveDataBatchQuote(payload, instrument.symbol);
      if (!row) {
        bySymbol.set(instrument.symbol, { configured: true, ok: false, freshVerifiedQuote: false, reason: "symbol-missing" });
        continue;
      }
      const returnedSymbol = normalizeExecutionSymbol(row?.symbol || instrument.symbol);
      const price = Number(row?.close ?? row?.price);
      const quoteTime = parseTwelveDataQuoteTime(row);
      const venueVerified = isTwelveDataUsRealtimeVenue(row);
      const valid = returnedSymbol === instrument.symbol
        && Number.isFinite(price) && price > 0
        && Boolean(quoteTime.observedAt)
        && venueVerified;
      bySymbol.set(instrument.symbol, {
        configured: true,
        ok: valid,
        freshVerifiedQuote: valid
          && quoteTime.paperTimestampVerified === true
          && diagnosticQuoteFresh(quoteTime.observedAt,Date.now(),maxAgeSeconds),
        observedAt: quoteTime.observedAt || null,
        ageSeconds: quoteTime.observedAt ? roundedAge(quoteTime.observedAt) : null,
        price: Number.isFinite(price) ? price : null,
        venueVerified,
        timestampVerified: quoteTime.paperTimestampVerified === true,
        timestampSource: quoteTime.source || null,
        provenance: "authenticated-twelve-data-batch-quote",
        reason: valid ? null : "invalid-or-non-us-realtime-quote",
      });
    }
  } catch (error) {
    for (const instrument of instruments) {
      bySymbol.set(instrument.symbol, { configured: true, ok: false, freshVerifiedQuote: false, reason: /^HTTP_[0-9]{3}$/.test(error?.message || "") ? error.message : "twelve-data-fetch-failed" });
    }
  }
  return bySymbol;
}

function markdown(report) {
  const lines = [
    "## Fenice provider feasibility lab",
    "",
    "Read-only diagnostic. No PAPER state, order, broker, campaign evidence or LIVE setting is modified.",
    `Sampling state: ${report.state}; quote providers queried: ${report.quoteProvidersQueried}.`,
    `Current quorum spread limit: ${report.maxSpreadPercent}%.`,
    "",
    "| Symbol | Venue | Alpaca fresh | Alpaca basis | Twelve Data fresh | Spread % | Quorum-compatible |",
    "| --- | --- | --- | --- | --- | ---: | --- |",
  ];
  for (const row of report.targets) {
    lines.push(`| ${row.symbol} | ${row.exchangeMic || "unknown"} | ${row.alpaca.freshVerifiedQuote ? "yes" : "no"} | ${row.alpaca.priceBasis || "n/a"} | ${row.twelveData.freshVerifiedQuote ? "yes" : "no"} | ${row.crossSourceSpreadPercent ?? "n/a"} | ${row.quorumCompatible ? "yes" : "no"} |`);
  }
  return `${lines.join("\n")}\n`;
}

const master = JSON.parse(await readFile("data/instrument-master.json", "utf8"));
const masterBySymbol = new Map(
  (Array.isArray(master?.instruments) ? master.instruments : [])
    .map((instrument) => [normalizeExecutionSymbol(instrument?.ticker || instrument?.symbol), instrument]),
);
const instruments = targetSymbols.map((symbol) => {
  const source = masterBySymbol.get(symbol) || {};
  const candidate = { symbol, assetClass: source.assetClass, exchangeMic: source.exchangeMic, country: source.country };
  return {
    symbol,
    assetClass: source.assetClass || "unknown",
    exchangeMic: source.exchangeMic || null,
    country: source.country || null,
    alpacaCandidate: isAlpacaPaperCandidate(candidate),
    twelveDataCandidate: isTwelveDataPaperCandidate(candidate),
  };
});

const marketSession = await fetchAlpacaPaperClock({keyId:alpacaKey,secretKey:alpacaSecret,
  fetcher:(url,options)=>fetch(url,{...options,redirect:"error"})});
const marketOpen = providerProbeMarketOpen(marketSession);
const twelveMap = marketOpen
  ? await probeTwelveBatch(instruments.filter((instrument) => instrument.twelveDataCandidate))
  : new Map();
const targets = [];
for (const instrument of instruments) {
  const skipped = { ok: false, freshVerifiedQuote: false, reason: "authoritative-open-session-unavailable" };
  const alpaca = !marketOpen ? { configured: Boolean(alpacaKey && alpacaSecret), ...skipped } : instrument.alpacaCandidate
    ? await probeAlpaca(instrument.symbol)
    : { configured: Boolean(alpacaKey && alpacaSecret), ok: false, freshVerifiedQuote: false, reason: "not-paper-candidate" };
  const twelveData = !marketOpen ? { configured: Boolean(twelveKey), ...skipped } : instrument.twelveDataCandidate
    ? (twelveMap.get(instrument.symbol) || { configured: Boolean(twelveKey), ok: false, freshVerifiedQuote: false, reason: "not-returned" })
    : { configured: Boolean(twelveKey), ok: false, freshVerifiedQuote: false, reason: "not-paper-candidate" };
  const spread = crossSourceSpread(alpaca.midpoint, twelveData.price);
  const dualSourceFeasible = alpaca.freshVerifiedQuote === true && twelveData.freshVerifiedQuote === true;
  const withinCurrentQuorumSpreadLimit = spread !== null && spread <= maxSpreadPercent;
  targets.push({
    ...instrument,
    alpaca,
    twelveData,
    crossSourceSpreadPercent: spread,
    withinCurrentQuorumSpreadLimit,
    dualSourceFeasible,
    quorumCompatible: dualSourceFeasible && withinCurrentQuorumSpreadLimit,
  });
}

const reportNow = Date.now();
const sessionStillOpen = providerProbeMarketOpen(marketSession, reportNow);
for (const row of targets) {
  row.alpaca = recheckProviderProbeQuote(row.alpaca, reportNow, maxAgeSeconds);
  row.twelveData = recheckProviderProbeQuote(row.twelveData, reportNow, maxAgeSeconds);
  row.crossSourceSpreadPercent = crossSourceSpread(row.alpaca.midpoint, row.twelveData.price);
  row.withinCurrentQuorumSpreadLimit = row.crossSourceSpreadPercent !== null && row.crossSourceSpreadPercent <= maxSpreadPercent;
  row.dualSourceFeasible = sessionStillOpen && row.alpaca.freshVerifiedQuote && row.twelveData.freshVerifiedQuote;
  row.quorumCompatible = row.dualSourceFeasible && row.withinCurrentQuorumSpreadLimit;
}

const report = {
  generatedAt: new Date(reportNow).toISOString(),
  state: !marketOpen ? "SKIPPED_NO_OPEN_SESSION" : sessionStillOpen ? "OPEN_SESSION_SAMPLED" : "SESSION_EXPIRED_DURING_PROBE",
  quoteProvidersQueried: marketOpen,
  marketSession,
  sessionFreshAtReport: sessionStillOpen,
  diagnosticOnly: true,
  paperStateModified: false,
  campaignEvidenceModified: false,
  brokerConnectivityAllowed: false,
  liveTradingAllowed: false,
  maxAgeSeconds,
  maxSpreadPercent,
  quorumCompatibleSymbols: targets.filter((row) => row.quorumCompatible).map((row) => row.symbol),
  // Computed comparisons are diagnostic metadata; do not retain raw vendor
  // prices in reports, public artifacts or reviewed data handoffs.
  targets: targets.map(row => {
    const alpaca={...row.alpaca}, twelveData={...row.twelveData};
    delete alpaca.midpoint;
    delete twelveData.price;
    return {...row,alpaca,twelveData};
  }),
};

const outputPath = String(process.env.FENICE_PROVIDER_FEASIBILITY_REPORT || "paper-provider-feasibility.json").trim();
await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown(report));
console.log(`Fenice provider feasibility: ${targets.map((row) => `${row.symbol}=${row.quorumCompatible ? "QUORUM_COMPATIBLE" : row.dualSourceFeasible ? "SPREAD_BLOCKED" : "NOT_CONFIRMED"}`).join(", ")}; diagnosticOnly=true; paperStateModified=false; liveTradingAllowed=false; brokerConnectivityAllowed=false.`);
