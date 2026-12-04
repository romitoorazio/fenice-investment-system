import { createHash } from "node:crypto";
import { STRATEGY_EOD_MODE, isVerifiedStrategyEodMark } from "./one-global-strategy-eod-mark.mjs";

// Isolated PAPER-only laboratory. Never imports the V6 OMS or any broker client.
// Source entitlements are registered out-of-band; a provider's own "verified"
// flag cannot manufacture a legal entitlement or independent-source quorum.
const MAX_QUOTE_AGE_MS = 120_000;
const MAX_SESSION_AGE_MS = 60_000;
const MAX_FX_AGE_MS = 120_000;
const MAX_INTENT_AGE_MS = 180_000;
const MAX_DIVERGENCE = 0.005;
const MAX_POSITION_FRACTION = 0.05;
const MAX_CYCLE_TURNOVER_FRACTION = 0.20;
const MAX_REGIONAL_EXPOSURE_FRACTION = 0.35;
const MAX_PRICE_IMPACT_BPS = 5;
const MIC = /^[A-Z0-9]{4}$/;
const SYMBOL = /^[A-Z0-9][A-Z0-9._:-]{0,23}$/;
const CCY = /^[A-Z]{3}$/;
const FINGERPRINT = /^[a-f0-9]{64}$/i;
const safeNumber = (value) => typeof value === "number" && Number.isFinite(value);
const norm = (value) => typeof value === "string" ? value.trim().toUpperCase() : "";
const key = (item) => norm(item?.exchangeMic) + ":" + norm(item?.ticker ?? item?.symbol);
const isoTime = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : null;
};
const fresh = (timestamp, now, maxAge) => {
  const value = isoTime(timestamp);
  return value !== null && now >= value && now - value <= maxAge;
};
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const round = (value) => Math.round(value * 10000) / 10000;
// Optional fractional shares are for the isolated PAPER laboratory only.
// Never export these quantities as broker-executable orders.
const PAPER_SHARE_SCALE = 1_000_000;
const MIN_FRACTIONAL_BUY_EURO = 20;
const roundShares = value => Math.round(value * PAPER_SHARE_SCALE) / PAPER_SHARE_SCALE;
const floorShares = value => Math.floor(value * PAPER_SHARE_SCALE) / PAPER_SHARE_SCALE;
const validPaperQuantity = (value, allowZero = false) => safeNumber(value)
  && (allowZero ? value >= 0 : value > 0)
  && Number.isSafeInteger(Math.round(value * PAPER_SHARE_SCALE))
  && Math.abs(value - roundShares(value)) < 1e-12;
const reasonsOnly = (value) => [...new Set(value)];
function legitRegistryEntry(registry, quote, now) {
  const ent = quote?.entitlement;
  if (!ent || ent.status !== "VERIFIED" || ent.usageScope !== "NON_DISPLAY_INTERNAL"
    || ent.automatedUseAllowed !== true || ent.dualControlVerified !== true
    || typeof ent.evidenceRef !== "string" || !ent.evidenceRef.trim()
    || !FINGERPRINT.test(ent.evidenceSha256 || "") || !freshEntitlement(ent.validUntil, now)) return false;
  return (registry?.sources || []).some((entry) =>
    entry?.sourceFamily === quote.sourceFamily && entry?.provider === quote.provider
    && entry?.exchangeMic === quote.exchangeMic && entry?.currency === quote.currency
    && entry?.evidenceRef === ent.evidenceRef && entry?.evidenceSha256 === ent.evidenceSha256
    && entry?.automatedUseAllowed === true && entry?.usageScope === "NON_DISPLAY_INTERNAL"
    && freshEntitlement(entry.validUntil, now));
}
function freshEntitlement(validUntil, now) {
  const limit = isoTime(validUntil);
  return limit !== null && limit > now && limit <= now + 366 * 86400_000;
}
function verifySession(mic, sessions, registry, now) {
  const matches = (sessions || []).filter((s) => norm(s?.exchangeMic) === mic);
  if (matches.length !== 1) return { ready: false, reason: "EXACT_VENUE_SESSION_MISSING_OR_AMBIGUOUS" };
  const s = matches[0];
  const registered = (registry?.sessions || []).some((entry) =>
    entry?.exchangeMic === mic && entry?.source === s.source
    && entry?.marketStateEntitled === true && freshEntitlement(entry.validUntil, now));
  if (!registered || s?.state !== "OPEN" || s?.authoritative !== true
    || !fresh(s?.observedAt, now, MAX_SESSION_AGE_MS))
    return { ready: false, reason: "VENUE_OPEN_NOT_AUTHORITATIVELY_PROVEN" };
  return { ready: true, observedAt: s.observedAt, source: s.source };
}
function verifiedQuotes(instrument, quotes, registry, now) {
  const unique = new Map();
  const id = key(instrument);
  for (const q of quotes || []) {
    if (key(q) !== id || norm(q?.currency) !== norm(instrument.currency)) continue;
    if (!safeNumber(q.price) || q.price <= 0 || q.realtime !== true
      || q.provenanceVerified !== true || q.exactVenueVerified !== true
      || !fresh(q.observedAt, now, MAX_QUOTE_AGE_MS) || !legitRegistryEntry(registry, q, now)) continue;
    // Two spellings of the same family (e.g. alpha/ALPHA) must never
    // masquerade as two independent upstream sources. Refuse whitespace,
    // control and Unicode aliases before admitting a provider quote.
    if (typeof q.sourceFamily !== "string"
      || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(q.sourceFamily)) continue;
    const familyId=q.sourceFamily.toLowerCase();
    const current = unique.get(familyId);
    if (!current || isoTime(q.observedAt) > isoTime(current.observedAt))
      unique.set(familyId, q);
  }
  // Different sourceFamily labels are NOT proof of different providers.
  // Prefer the freshest entitled family from each separate provider to avoid
  // correlated quotes being counted twice or overweighting a vendor in median.
  const byProvider = new Map();
  for (const quote of unique.values()) {
    const provider = typeof quote.provider === "string" ? quote.provider.trim().toLowerCase() : "";
    if (!provider) continue;
    const previous = byProvider.get(provider);
    if (!previous || isoTime(quote.observedAt) > isoTime(previous.observedAt)) {
      byProvider.set(provider, quote);
    }
  }
  const eligible = [...byProvider.values()];
  if (eligible.length < 2) return { ready: false, reason: "TWO_ENTITLED_INDEPENDENT_REALTIME_QUOTES_REQUIRED", families: eligible.map((q) => q.sourceFamily) };
  const prices = eligible.map((q) => q.price).sort((a, b) => a - b);
  const median = prices.length % 2 ? prices[Math.floor(prices.length / 2)]
    : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2;
  if (prices.some((price) => Math.abs(price / median - 1) > MAX_DIVERGENCE))
    return { ready: false, reason: "QUOTE_DIVERGENCE", families: eligible.map((q) => q.sourceFamily) };
  return { ready: true, price: median, families: eligible.map((q) => q.sourceFamily),
    latestObservedAt: eligible.map((q) => q.observedAt).sort().at(-1) };
}
function verifiedFx(instrument, fx, registry, now) {
  const currency = norm(instrument.currency);
  if (currency === "EUR") return { ready: true, rate: 1, source: "EUR" };
  const matches = (fx || []).filter((x) => norm(x?.from) === currency && norm(x?.to) === "EUR"
    && safeNumber(x?.rate) && x.rate > 0 && x.provenanceVerified === true
    && x.realtime === true && fresh(x.observedAt, now, MAX_FX_AGE_MS)
    && (registry?.fx || []).some((source) => source?.sourceFamily === x.sourceFamily
      && source?.from === currency && source?.to === "EUR"
      && source?.paperUseAllowed === true && freshEntitlement(source.validUntil, now)));
  if (matches.length === 0) return { ready: false, reason: "FRESH_ENTITLED_FX_TO_EUR_REQUIRED" };
  matches.sort((a,b) => isoTime(b.observedAt) - isoTime(a.observedAt));
  return { ready: true, rate: matches[0].rate, source: matches[0].sourceFamily };
}
function eventValid(previous, event) {
  if (event.prevHash !== previous) return false;
  const { hash, ...body } = event;
  return typeof hash === "string" && hash === digest(body);
}
const INITIAL_WORLD_PAPER_CASH_EURO = 1000;
export const ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID = "fenice-one-global-strategy-paper-5000-v1";
export const ONE_GLOBAL_STRATEGY_PAPER_CAPITAL_EURO = 5000;
const strategySeed = Object.freeze({
  campaignId: ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID,
  initialCapitalEuro: ONE_GLOBAL_STRATEGY_PAPER_CAPITAL_EURO,
});
const strategyGenesis = digest(strategySeed);
const LEDGER_EPSILON = 0.000001;
function verifiedLedger(input, paperCampaignId, now) {
  const strategy = paperCampaignId === ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID;
  const initialCash = strategy ? strategySeed.initialCapitalEuro : INITIAL_WORLD_PAPER_CASH_EURO;
  const genesis = strategy ? strategyGenesis : "GENESIS";
  if (input == null) return {
    cashEuro: initialCash, positions: {},
    events: [], lastHash: genesis, valid: true,
  };
  if (!safeNumber(input.cashEuro) || input.cashEuro < 0
    || !input.positions || typeof input.positions !== "object" || Array.isArray(input.positions)
    || !Array.isArray(input.events) || typeof input.lastHash !== "string") return { valid: false };
  if (strategy
    ? input.campaignId !== strategySeed.campaignId || input.initialCapitalEuro !== initialCash
    : Object.hasOwn(input, "campaignId") || Object.hasOwn(input, "initialCapitalEuro")) return { valid: false };
  // A valid event hash alone does not prove the advertised cash/positions.
  // Replay the immutable PAPER events from the fixed synthetic seed. Reject
  // inconsistent snapshots instead of trusting balances supplied by callers.
  const reconstructed = { cashEuro: initialCash, positions: {} };
  let previous = genesis;
  let lastExecution = -Infinity;
  const seenIds = new Set();
  for (const event of input.events) {
    const executedAt = isoTime(event?.executedAt);
    if (!event || !eventValid(previous, event)
      || typeof event.intentId !== "string" || seenIds.has(event.intentId)
      || typeof event.key !== "string" || !/^[A-Z0-9]{4}:[A-Z0-9][A-Z0-9._:-]{0,23}$/.test(event.key)
      || event.mic !== event.key.slice(0, 4)
      || (event.side !== "BUY" && event.side !== "SELL")
      || !validPaperQuantity(event.quantity)
      || (!Number.isSafeInteger(event.quantity) && (
        event.fractionalPaperOnly !== true
        || event.brokerConnectivityAllowed !== false
        || event.executionTransferableToBroker !== false))
      || !safeNumber(event.notionalEuro) || event.notionalEuro <= 0
      || !safeNumber(event.feeEuro) || event.feeEuro < 0
      || !safeNumber(event.simulatedUnitFillEuro) || event.simulatedUnitFillEuro <= 0
      || event.simulated !== true || event.liveTradingAllowed !== false
      || executedAt === null
      || (strategy && (executedAt < lastExecution || executedAt > now))) return { valid: false };
    lastExecution = executedAt;
    // A self-hash proves only internal consistency. Recheck the current V7
    // deterministic fill friction and fee model to reject rehashed forgeries.
    const direction = event.side === "BUY" ? 1 : -1;
    const expectedUnitFill = event.unitPrice * event.fxToEuro
      * (1 + direction * MAX_PRICE_IMPACT_BPS / 10000);
    if (!safeNumber(event.unitPrice) || event.unitPrice <= 0
      || !safeNumber(event.fxToEuro) || event.fxToEuro <= 0
      || !Number.isFinite(expectedUnitFill) || expectedUnitFill <= 0
      || Math.abs(event.simulatedUnitFillEuro - round(expectedUnitFill)) > LEDGER_EPSILON
      || Math.abs(event.notionalEuro - round(event.quantity * expectedUnitFill)) > LEDGER_EPSILON
      || Math.abs(event.feeEuro - Math.max(1, round(event.notionalEuro * .0015))) > LEDGER_EPSILON)
      return { valid: false };
    seenIds.add(event.intentId);
    previous = event.hash;
    const position = reconstructed.positions[event.key] || { quantity: 0, unitCostEuro: 0 };
    const held = position.quantity;
    const nextQuantity = roundShares(event.side === "BUY"
      ? held + event.quantity : held - event.quantity);
    if (!validPaperQuantity(nextQuantity, true)) return { valid: false };
    const totalCost = event.notionalEuro + event.feeEuro;
    const nextCost = event.side === "BUY"
      ? round((held * position.unitCostEuro + totalCost) / nextQuantity)
      : position.unitCostEuro;
    const nextCash = round(reconstructed.cashEuro +
      (event.side === "BUY" ? -totalCost : event.notionalEuro - event.feeEuro));
    if (!Number.isFinite(nextCash) || nextCash < 0 || !Number.isFinite(nextCost)
      || nextCost < 0) return { valid: false };
    reconstructed.cashEuro = nextCash;
    reconstructed.positions[event.key] = {
      quantity: nextQuantity, unitCostEuro: nextQuantity ? nextCost : 0,
    };
  }
  if (input.lastHash !== previous
    || Math.abs(input.cashEuro - reconstructed.cashEuro) > LEDGER_EPSILON) return { valid: false };
  const actualKeys = Object.keys(input.positions).sort();
  const expectedKeys = Object.keys(reconstructed.positions).sort();
  if (actualKeys.length !== expectedKeys.length
    || actualKeys.some((id, i) => id !== expectedKeys[i])) return { valid: false };
  for (const id of expectedKeys) {
    const actual = input.positions[id], expected = reconstructed.positions[id];
    if (!actual || !validPaperQuantity(actual.quantity, true)
      || actual.quantity !== expected.quantity
      || !safeNumber(actual.unitCostEuro)
      || Math.abs(actual.unitCostEuro - expected.unitCostEuro) > LEDGER_EPSILON) return { valid: false };
  }
  return { cashEuro: reconstructed.cashEuro, positions: reconstructed.positions,
    events: [...input.events], lastHash: previous, valid: true };
}
function cleanInstrument(instrument) {
  return !!(instrument && (instrument.assetClass === "equity" || instrument.assetClass === "etf")
    && MIC.test(norm(instrument.exchangeMic)) && SYMBOL.test(norm(instrument.ticker))
    && CCY.test(norm(instrument.currency))
    && typeof instrument.region === "string" && instrument.region.length >= 3
    && instrument.status === "active");
}
function appendPaperEvent(state, body) {
  const record = { ...body, prevHash: state.lastHash };
  const event = { ...record, hash: digest(record) };
  state.events.push(event);
  state.lastHash = event.hash;
}
export function runWorldPaperV7({
  instruments = [], sessions = [], quotes = [], fx = [], entitlements = {},
  intents = [], previousLedger = null, paperRunAuthorized = false, nowIso = new Date().toISOString(),
  paperCampaignId = null, strategyEodMarks = null,
} = {}) {
  const now = isoTime(nowIso);
  if (now === null) throw new Error("INVALID_WORLD_PAPER_CLOCK");
  if (paperCampaignId !== null && paperCampaignId !== ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID)
    throw new Error("INVALID_WORLD_PAPER_CAMPAIGN");
  const strategicRun = paperCampaignId === ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID;
  const delayedEod = strategyEodMarks !== null;
  const state = verifiedLedger(previousLedger, paperCampaignId, now);
  if (!state.valid) throw new Error("INVALID_WORLD_PAPER_LEDGER");
  if (!Array.isArray(instruments) || !Array.isArray(intents) || !Array.isArray(quotes)
    || !Array.isArray(sessions) || !Array.isArray(fx)) throw new Error("INVALID_WORLD_PAPER_INPUT");
  if (delayedEod && (!strategicRun || !(strategyEodMarks instanceof Map)
    || quotes.length || sessions.length || fx.length)) throw new Error("INVALID_STRATEGY_DELAYED_EOD_MODE");
  // The 2026 active V6 baseline remains entirely independent of this V7 journal.
  const accepted = new Map();
  const rows = [];
  for (const instrument of instruments) {
    if (!cleanInstrument(instrument)) continue;
    const id = key(instrument);
    if (accepted.has(id)) {
      const original = accepted.get(id);
      original.reasons.push("DUPLICATE_LISTING_IDENTITY");
      original.ready = false;
      continue;
    }
    const mark = delayedEod ? strategyEodMarks.get(id) : null;
    const closeReady = isVerifiedStrategyEodMark(mark) && mark.key === id
      && instrument.exchangeMic === "XMIL" && instrument.currency === "EUR"
      && mark.sessionDate === nowIso.slice(0, 10) && mark.observedAt <= nowIso
      && safeNumber(mark.verifiedPrice) && mark.verifiedPrice > 0;
    const session = delayedEod ? {ready:closeReady, observedAt:mark?.observedAt, reason:"VERIFIED_MILAN_CLOSE_REQUIRED"}
      : verifySession(norm(instrument.exchangeMic), sessions, entitlements, now);
    const marketQuotes = delayedEod ? {ready:closeReady, price:mark?.verifiedPrice, families:mark?.independentFamilies,
      reason:"TWO_INDEPENDENT_DELAYED_CLOSE_SOURCES_REQUIRED"} : verifiedQuotes(instrument, quotes, entitlements, now);
    const currency = delayedEod ? {ready:closeReady, rate:1, reason:"MILAN_EUR_REQUIRED"}
      : verifiedFx(instrument, fx, entitlements, now);
    const reasons = [];
    if (instrument.paperExecutionAllowed === false) reasons.push("LISTING_RESEARCH_ONLY_UNTIL_APPROVED");
    if (!session.ready) reasons.push(session.reason);
    if (!marketQuotes.ready) reasons.push(marketQuotes.reason);
    if (!currency.ready) reasons.push(currency.reason);
    const row = {
      key: id, symbol: instrument.ticker, mic: instrument.exchangeMic,
      country: instrument.country, region: instrument.region, currency: instrument.currency,
      ready: reasons.length === 0, reasons, independentFamilies: marketQuotes.families || [],
      verifiedPrice: marketQuotes.ready ? marketQuotes.price : null,
      fxToEuro: currency.ready ? currency.rate : null,
      sessionObservedAt: session.observedAt ?? null,
    };
    accepted.set(id, row);
    rows.push(row);
  }
  // Broker interfaces and LIVE release flags deliberately do not exist here.
  const fills = [], rejectedIntents = [];
  const seenIntentIds = new Set(state.events.map((e) => e.intentId));
  const bookEquity = state.cashEuro + Object.values(state.positions).reduce(
    (sum, p) => sum + p.quantity * p.unitCostEuro, 0);
  const openPositions = Object.entries(state.positions).filter(([, p]) => p.quantity > 0);
  const marketEquity = strategicRun && openPositions.every(([id]) => accepted.get(id)?.ready)
    ? round(state.cashEuro + openPositions.reduce((sum, [id, p]) => {
      const listing = accepted.get(id);
      return sum + p.quantity * listing.verifiedPrice * listing.fxToEuro;
    }, 0)) : null;
  const baseEquity = marketEquity ?? bookEquity;
  let remainingTurnover = baseEquity * MAX_CYCLE_TURNOVER_FRACTION;
  for (const intent of intents) {
    const id = norm(intent?.exchangeMic) + ":" + norm(intent?.symbol);
    const row = accepted.get(id);
    const reasons = [];
    if (paperRunAuthorized !== true) reasons.push("WORLD_PAPER_SIMULATION_NOT_AUTHORIZED");
    if (!row || row.ready !== true) reasons.push("LISTING_NOT_PAPER_ELIGIBLE");
    if (intent?.side !== "BUY" && intent?.side !== "SELL") reasons.push("INVALID_SIDE");
    if (strategicRun && intent?.side === "BUY" && marketEquity === null)
      reasons.push("STRATEGY_PAPER_MARKS_UNAVAILABLE_FOR_ENTRY");
    if (typeof intent?.id !== "string" || !/^[a-zA-Z0-9._-]{8,100}$/.test(intent.id)
      || seenIntentIds.has(intent.id)) reasons.push("DUPLICATE_OR_INVALID_INTENT_ID");
    if (intent?.approvedForWorldPaper !== true || typeof intent?.strategyId !== "string"
      || intent.strategyId.length < 3) reasons.push("MISSING_APPROVED_PAPER_STRATEGY");
    if (delayedEod
      ? isoTime(intent?.createdAt) === null || intent.createdAt.slice(0, 10) >= nowIso.slice(0, 10)
      : !fresh(intent?.createdAt, now, MAX_INTENT_AGE_MS)) reasons.push("STALE_STRATEGY_INTENT");
    if (!safeNumber(intent?.maxNotionalEuro) || intent.maxNotionalEuro <= 0)
      reasons.push("INVALID_NOTIONAL");
    if (reasons.length) {
      rejectedIntents.push({ intentId: intent?.id ?? null, key: id, reasons: reasonsOnly(reasons) });
      continue;
    }
    const held = state.positions[id]?.quantity ?? 0;
    const unitMark = row.verifiedPrice * row.fxToEuro;
    const unitFill = unitMark * (1 + (intent.side === "BUY" ? 1 : -1) * MAX_PRICE_IMPACT_BPS / 10000);
    if (strategicRun && intent.side === "BUY"
      && (!safeNumber(intent.maximumLimitPrice) || intent.maximumLimitPrice <= 0
        || row.verifiedPrice * (1 + MAX_PRICE_IMPACT_BPS / 10000) > intent.maximumLimitPrice)) {
      rejectedIntents.push({ intentId: intent.id, key: id, reasons: ["SIMULATED_PRICE_ABOVE_ENTRY_LIMIT_OR_INVALID"] });
      continue;
    }
    const unitFeeBudget = 1;
    // Do not let repeated BUY intents grow a single holding beyond the
    // aggregate 5%-of-equity exposure limit.
    const buyCapacity = Math.max(0, baseEquity * MAX_POSITION_FRACTION - held * unitMark);
    // A SELL reduces risk: do not apply the *entry* 5%-of-equity cap to it.
    // Preserve its own explicit notional cap, verified market and cycle-turnover
    // gates; a position that appreciated above 5% must be fully closable.
    const maxByRisk = Math.min(intent.maxNotionalEuro,
      intent.side === "BUY" ? buyCapacity : held*unitMark*1.00001,
      remainingTurnover, intent.side === "BUY" ? Math.max(0,state.cashEuro-unitFeeBudget) : held*unitMark*1.00001);
    const quantity = Math.min(intent.side === "SELL" ? held : Number.MAX_SAFE_INTEGER,
      intent.fractionalPaperAllowed === true
        ? floorShares(maxByRisk / unitFill)
        : Math.floor(maxByRisk / unitFill));
    const notionalEuro = round(quantity * unitFill);
    const feeEuro = Math.max(1, round(notionalEuro * .0015));
    const totalCost = notionalEuro + feeEuro;
    if (!validPaperQuantity(quantity)
      || (!Number.isSafeInteger(quantity) && intent.fractionalPaperAllowed !== true)
      || (intent.side === "BUY" && intent.fractionalPaperAllowed === true
        && notionalEuro < MIN_FRACTIONAL_BUY_EURO)
      || (intent.side === "BUY" && totalCost > state.cashEuro + 0.000001)) {
      rejectedIntents.push({ intentId: intent.id, key: id, reasons: ["RISK_BUDGET_OR_INSUFFICIENT_CASH"] });
      continue;
    }
    const position = state.positions[id] || { quantity: 0, unitCostEuro: 0 };
    if (intent.side === "SELL" && held < quantity) {
      rejectedIntents.push({ intentId: intent.id, key: id, reasons: ["POSITION_NOT_HELD"] });
      continue;
    }
    if (intent.side === "BUY") {
      const exposure = Object.entries(state.positions).reduce((sum, [k, p]) => {
        const listing = accepted.get(k);
        if (listing?.region !== row.region) return sum;
        const unitValue = strategicRun ? listing.verifiedPrice * listing.fxToEuro : p.unitCostEuro;
        return sum + p.quantity * unitValue;
      }, 0);
      if (exposure + totalCost > baseEquity * MAX_REGIONAL_EXPOSURE_FRACTION) {
        rejectedIntents.push({ intentId: intent.id, key: id, reasons: ["REGION_EXPOSURE_LIMIT"] });
        continue;
      }
    }
    const nextQuantity = roundShares(intent.side === "BUY" ? held + quantity : held - quantity);
    const nextCost = intent.side === "BUY"
      ? round((held * position.unitCostEuro + totalCost) / nextQuantity)
      : position.unitCostEuro;
    state.positions[id] = { quantity: nextQuantity, unitCostEuro: nextQuantity ? nextCost : 0 };
    state.cashEuro = round(state.cashEuro + (intent.side === "BUY" ? -totalCost : notionalEuro-feeEuro));
    remainingTurnover = Math.max(0, remainingTurnover-notionalEuro);
    const fill = { intentId: intent.id, key: id, region: row.region, mic: row.mic,
      side: intent.side, quantity, unitPrice: row.verifiedPrice,
      fxToEuro: row.fxToEuro, simulatedUnitFillEuro: round(unitFill),
      notionalEuro, feeEuro, executedAt: nowIso,
      evidenceFamilies: row.independentFamilies, simulated: true, liveTradingAllowed: false,
      ...(delayedEod ? {marketEvidenceMode:STRATEGY_EOD_MODE,sessionDate:nowIso.slice(0, 10)} : {}),
      ...(!Number.isSafeInteger(quantity) ? {
        fractionalPaperOnly: true, brokerConnectivityAllowed: false,
        executionTransferableToBroker: false,
      } : {}),
    };
    appendPaperEvent(state, fill);
    fills.push(fill);
    seenIntentIds.add(intent.id);
  }
  const regions = [...new Set(rows.map(r=>r.region))].sort().map(region => {
    const section = rows.filter(r=>r.region===region);
    return { region, listedInPilot: section.length,
      verifiedPaperListings: section.filter(r=>r.ready).length,
      blockedListings: section.filter(r=>!r.ready).length,
      simulatedFills: fills.filter(f=>f.region===region).length };
  });
  return {
    version: 1, mode: "WORLD_PAPER_V7_ISOLATED", generatedAt: nowIso,
    paperRunAuthorized: paperRunAuthorized === true,
    liveTradingAllowed: false, brokerConnectivityAllowed: false,
    modifiesV6: false, sourceRightsUnverifiedByDefault: true,
    controls: { maxQuoteAgeSeconds: 120, maxSessionAgeSeconds: 60,
      maxFxAgeSeconds: 120, independentSourceFamiliesRequired: 2,
      maxPositionFraction: MAX_POSITION_FRACTION, maxCycleTurnoverFraction: MAX_CYCLE_TURNOVER_FRACTION,
      maxRegionalExposureFraction: MAX_REGIONAL_EXPOSURE_FRACTION },
    summary: { pilotListings: rows.length, regions: regions.length,
      independentlyVerifiedListings: rows.filter(r=>r.ready).length,
      proposedIntents: intents.length, filledPaperOrders: fills.length, rejectedIntents: rejectedIntents.length },
    regions, listings: rows, fills, rejectedIntents,
    ...(strategicRun ? { markToMarketEquityEuro: marketEquity } : {}),
    paperLedger: {
      ...(strategicRun ? strategySeed : {}),
      cashEuro: state.cashEuro, positions: state.positions, events: state.events, lastHash: state.lastHash,
    },
  };
}
