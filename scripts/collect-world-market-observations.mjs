import { appendFile, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { classifyQuote } from "../lib/market/world-v7-provider-probe.mjs";

const micPattern = /^[A-Z0-9]{4}$/;
const quoteBudget = 4;
const day = 86_400_000;
const quoteRetryCooldown = 3 * 3_600_000;
const identityConfirmedStatuses = new Set(["FRESH_RESEARCH_QUOTE_RIGHTS_UNVERIFIED", "STALE_OR_FUTURE_TRADE", "TIMESTAMP_MISSING"]);
const quoteDelay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
// Persist only a digest of the reference identity and diagnostic outcome.
// Never retain provider prices, timestamps of trades or investment scores here.
const referenceKey = target => createHash("sha256")
  .update([target.exchangeMic, target.symbol, target.currency].join("|")).digest("hex");
const knownQuoteStatuses = new Set([
  "FRESH_RESEARCH_QUOTE_RIGHTS_UNVERIFIED", "RATE_LIMIT", "NO_ACCESS",
  "PLAN_ACCESS_DENIED", "NOT_FOUND_OR_INVALID_IDENTIFIER", "PROVIDER_ERROR",
  "SYMBOL_MISMATCH", "MIC_UNVERIFIED", "CURRENCY_MISMATCH", "PRICE_UNAVAILABLE",
  "TIMESTAMP_MISSING", "STALE_OR_FUTURE_TRADE", "DATA_GAP", "UNVERIFIED",
  "INVALID_REQUEST_CLOCK",
]);

export function verifyWorldFunnelCollection(event, result) {
  const run = event?.workflow_run;
  const repo = "romitoorazio/fenice-investment-system";
  if (event?.action !== "completed" || event.repository?.full_name !== repo
      || event.workflow?.id !== 389096392 || event.workflow.path !== ".github/workflows/world-equity-funnel.yml"
      || run?.workflow_id !== 389096392 || run.path !== ".github/workflows/world-equity-funnel.yml"
      || run.head_repository?.full_name !== repo || run.head_branch !== "main"
      || run.status !== "completed" || !["failure", "success"].includes(run.conclusion)
      || !["schedule", "push", "workflow_dispatch"].includes(run.event) || run.run_attempt !== 1
      || !Number.isSafeInteger(run.id) || !Array.isArray(result?.jobs)) return false;
  const collectors = result.jobs.filter(job => job.name === "collect" && job.run_id === run.id);
  if (collectors.length !== 1 || collectors[0].conclusion !== "success") return false;
  const uploads = (collectors[0].steps ?? []).filter(step =>
    step.name === "Keep individual selected references only as expiring workflow artifact");
  return uploads.length === 1 && uploads[0].conclusion === "success";
}

export async function collectWorldMarketObservations({ catalogue, previous, request, now, delay = quoteDelay }) {
  const started = now();
  const catalogueAge = started - Date.parse(catalogue?.generatedAt);
  const catalogueUsable = catalogueAge >= 0 && catalogueAge <= 10 * day
    && catalogue?.status === "PRIVATE_RESEARCH_REFERENCES_ONLY" && catalogue?.safety?.researchOnly === true;
  const venues = new Map();
  const references = new Map();
  const seenReferences = new Set();
  if (catalogueUsable) {
    for (const [mic, venue] of Object.entries(catalogue.venues ?? {})) {
      if (micPattern.test(mic) && micPattern.test(venue?.operatingMic) && /^[A-Z]{2}$/.test(venue.country)) {
        venues.set(mic, { operatingMic: venue.operatingMic, country: venue.country });
      }
    }
    for (const row of Array.isArray(catalogue.references) ? catalogue.references : []) {
      if (!micPattern.test(row?.mic) || !/^[A-Z0-9][A-Z0-9._-]{0,19}$/.test(row.ticker)
        || !/^[A-Z]{3}$/.test(row.currency) || row.referenceOnly !== true || row.paperAllowed !== false) continue;
      if (!venues.has(row.mic) && /^[A-Z]{2}$/.test(row.venueCountry)) {
        venues.set(row.mic, { operatingMic: row.mic, country: row.venueCountry });
      }
      if (!venues.has(row.mic)) continue;
      if (!references.has(row.mic)) references.set(row.mic, []);
      const target = { symbol: row.ticker, currency: row.currency, exchangeMic: row.mic };
      const key = referenceKey(target);
      if (seenReferences.has(key)) continue;
      seenReferences.add(key);
      references.get(row.mic).push({ ...target, key });
    }
  }

  const payload = await request("market_state");
  const observed = now();
  const states = new Map();
  for (const row of Array.isArray(payload) ? payload : []) {
    if (!micPattern.test(row?.code)) continue;
    const state = typeof row.is_market_open === "boolean" ? row.is_market_open : null;
    states.set(row.code, states.has(row.code) ? null : state);
    if (!venues.has(row.code)) venues.set(row.code, { operatingMic: row.code, country: null });
  }

  const records = {};
  const pending = [];
  // Carry forward bounded diagnostics only for references in the current
  // catalogue. A missing/expired catalogue or history never fabricates coverage.
  const scanHistory = {};
  for (const key of seenReferences) {
    const prior = previous?.scanHistory?.[key];
    const at = Date.parse(prior?.attemptedAt);
    if (Number.isFinite(at) && at <= started && at >= started - 10 * day &&
        knownQuoteStatuses.has(prior?.status)) {
      scanHistory[key] = { attemptedAt: new Date(at).toISOString(), status: prior.status };
    }
  }
  const lastListingAttempt = target => Date.parse(scanHistory[target.key]?.attemptedAt) || 0;
  for (const [mic, venue] of [...venues].sort(([a], [b]) => a.localeCompare(b))) {
    const exact = states.has(mic);
    const stateMic = exact ? mic : venue.operatingMic;
    const open = states.get(stateMic) ?? null;
    const targets = references.get(mic) ?? [];
    const prior = previous?.records?.[mic];
    const attempted = Date.parse(prior?.lastQuoteAttemptAt);
    const lastAttempt = attempted <= started ? attempted : NaN;
    // Legacy records have only the quote timestamp; explicit null means no discovery yet.
    const discovered = prior && Object.hasOwn(prior, "lastDiscoveryAttemptAt")
      ? Date.parse(prior.lastDiscoveryAttemptAt) : lastAttempt;
    const lastDiscovery = discovered <= started ? discovered : NaN;
    records[mic] = {
      country: venue.country,
      stateMic,
      state: open === null ? "UNVERIFIED" : open ? "PROVIDER_REPORTED_OPEN" : "PROVIDER_REPORTED_CLOSED",
      authoritativeSessionVerified: false,
      exactMicState: exact && open !== null,
      quoteStatus: open !== true ? "NO_OPEN_SESSION_HINT" : targets.length ? "WAITING_FOR_QUOTE_BUDGET" : "NO_LISTING_REFERENCE",
      lastQuoteAttemptAt: Number.isFinite(lastAttempt) ? new Date(lastAttempt).toISOString() : null,
      lastDiscoveryAttemptAt: Number.isFinite(lastDiscovery) ? new Date(lastDiscovery).toISOString() : null,
      quoteIndex: Number.isFinite(lastAttempt) && Number.isSafeInteger(prior.quoteIndex) ? prior.quoteIndex : null,
    };
    if (open === true && targets.length) {
      // Use exact identity history even when the catalogue order changes.
      const listings = targets.map((target, index) => ({ target, index }))
        .sort((a, b) => lastListingAttempt(a.target) - lastListingAttempt(b.target));
      pending.push({ mic, listings, lastAttempt: lastDiscovery });
    }
  }

  // Unobserved or longest-waiting venues go first. Rotate ties by hour so a
  // fresh history also gives every venue the same priority over repeated runs.
  const tieStart = pending.length ? Math.floor(started / 3_600_000) % pending.length : 0;
  const queue = [...pending.slice(tieStart), ...pending.slice(0, tieStart)]
    .sort((a, b) => (a.lastAttempt || 0) - (b.lastAttempt || 0));
  // Confirmed identities are not ordinary discovery probes while their
  // diagnostic history is retained. Only the bounded recovery path can
  // recheck them; an expired history can later be rediscovered.
  const discoveryQueue = queue.map(({ mic, listings }) => ({ mic,
    listings: listings.filter(({ target }) => !identityConfirmedStatuses.has(scanHistory[target.key]?.status)),
  })).filter(({ listings }) => listings.length);
  // Give each open venue with an unconfirmed listing a turn first.
  const probes = discoveryQueue.slice(0, quoteBudget).map(({ mic, listings }) => ({ mic, ...listings[0] }));
  const spareSlots = quoteBudget - probes.length;
  if (spareSlots > 0) {
    const spareListings = discoveryQueue.flatMap(({ mic, listings }) => listings.slice(1).map(listing => ({ mic, ...listing })))
      .sort((a, b) => lastListingAttempt(a.target) - lastListingAttempt(b.target));
    probes.push(...spareListings.slice(0, spareSlots));
  }
  // At most one recovery, without displacing more than one discovery.
  // Never reuse an earlier quote or grant freshness or rights from history.
  const recovery = queue.flatMap(({ mic, listings }) => listings.map(listing => ({ mic, ...listing })))
    .filter(({ target }) => {
      const prior = scanHistory[target.key];
      const age = started - Date.parse(prior?.attemptedAt);
      return identityConfirmedStatuses.has(prior?.status) && age >= quoteRetryCooldown && age <= day;
    })
    .sort((a, b) => lastListingAttempt(a.target) - lastListingAttempt(b.target))[0];
  if (recovery) {
    if (probes.length < quoteBudget) probes.push({ ...recovery, recovery: true });
    else {
      const sameVenue = probes.findLastIndex(probe => probe.mic === recovery.mic);
      // Preserve the first three discovery turns unless the same venue has
      // another discovery probe. Recovery never advances discovery priority.
      const sameVenueCount = probes.filter(probe => probe.mic === recovery.mic).length;
      const replace = sameVenue >= 0 && sameVenueCount > 1 ? sameVenue : probes.length - 1;
      probes[replace] = { ...recovery, recovery: true };
    }
  }
  let quoteRequests = 0;
  let recoveryRequests = 0;
  const quoteOutcomes = {};
  for (const { mic, target, index, recovery } of probes) {
    if (quoteRequests) await delay(1300);
    const params = new URLSearchParams({ symbol: target.symbol, mic_code: mic, interval: "1min" });
    const raw = await request("quote", params);
    const at = new Date(now()).toISOString();
    const quote = classifyQuote(target, raw, at);
    Object.assign(records[mic], { quoteStatus: quote.status, lastQuoteAttemptAt: at, quoteIndex: index });
    if (!recovery) records[mic].lastDiscoveryAttemptAt = at;
    scanHistory[target.key] = { attemptedAt: at, status: quote.status };
    quoteRequests++;
    if (recovery) recoveryRequests++;
    quoteOutcomes[quote.status] = (quoteOutcomes[quote.status] ?? 0) + 1;
    if (quote.status === "RATE_LIMIT") break;
  }

  // Separate catalogue coverage, attempts and valid single-provider observations.
  // A fresh quote is still not an investment candidate or executable evidence.
  const coverage = { references: seenReferences.size, attempted: 0,
    freshRightsUnverified: 0, qualifiedPaper: 0, candidates: 0 };
  for (const [mic, record] of Object.entries(records)) {
    const targets = references.get(mic) ?? [];
    const attempted = targets.filter(target => scanHistory[target.key]).length;
    const freshRightsUnverified = targets.filter(target =>
      scanHistory[target.key]?.status === "FRESH_RESEARCH_QUOTE_RIGHTS_UNVERIFIED").length;
    record.scanCoverage = { references: targets.length, attempted, freshRightsUnverified };
    coverage.attempted += attempted;
    coverage.freshRightsUnverified += freshRightsUnverified;
  }
  return {
    version: 2,
    mode: "WORLDWIDE_RESEARCH_DIAGNOSTIC",
    observedAt: new Date(observed).toISOString(),
    catalogueAvailable: catalogueUsable,
    marketStateAvailable: states.size > 0,
    venuesTracked: venues.size,
    venuesWithExactState: Object.values(records).filter(record => record.exactMicState).length,
    quoteRequests,
    recoveryRequests,
    quoteOutcomes,
    coverage,
    scanHistory,
    records,
    paperEligible: false,
    liveTradingAllowed: false,
    brokerConnectivityAllowed: false,
  };
}

async function readOptional(file) {
  if (!file) return null;
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [catalogueFile, previousFile, output] = process.argv.slice(2);
  if (!output) throw Error("WORLD_MARKET_OBSERVATION_OUTPUT_REQUIRED");
  const key = process.env.TWELVE_DATA_API_KEY?.trim();
  if (!key) throw Error("WORLD_MARKET_PROVIDER_KEY_UNAVAILABLE");
  const request = async (endpoint, params = new URLSearchParams()) => {
    try {
      const response = await fetch(`https://api.twelvedata.com/${endpoint}?${params}`, {
        headers: { Authorization: `apikey ${key}`, Accept: "application/json" },
        signal: AbortSignal.timeout(10_000), redirect: "error",
      });
      if (response.ok) return await response.json();
      const error = { code: response.status, status: "error" };
      if (response.status === 400 || response.status === 403 || response.status === 404) {
        const payload = await response.json().catch(() => null);
        // The classifier converts provider text into a fixed reason. The text
        // itself is never included in the report or logs.
        if (typeof payload?.message === "string") error.message = payload.message.slice(0, 400);
      }
      return error;
    } catch {
      return { code: 503, status: "error" };
    }
  };
  const [catalogue, previous] = await Promise.all([readOptional(catalogueFile), readOptional(previousFile)]);
  const result = await collectWorldMarketObservations({ catalogue, previous, request, now: Date.now });
  await writeFile(output, JSON.stringify(result, null, 2) + "\n", { mode: 0o600 });
  const { observedAt, catalogueAvailable, marketStateAvailable, venuesTracked, venuesWithExactState, quoteRequests, recoveryRequests, quoteOutcomes, coverage } = result;
  console.log(JSON.stringify({ observedAt, catalogueAvailable, marketStateAvailable, venuesTracked, venuesWithExactState, quoteRequests, recoveryRequests, quoteOutcomes, coverage }));
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, [
      "## Raccolta mondiale", "",
      `- Stati esatti riportati dal provider: ${venuesWithExactState}/${venuesTracked} MIC osservati`,
      `- Controlli di quotazione eseguiti: ${quoteRequests}/${quoteBudget} (ricontrolli identità: ${recoveryRequests})`,
      `- Esiti del ciclo: ${Object.entries(quoteOutcomes).map(([status, count]) => `${status}: ${count}`).join(", ") || "nessun controllo"}`,
      `- Riferimenti distinti controllati negli ultimi 10 giorni: ${result.coverage.attempted}/${result.coverage.references}`,
      `- Ultimo controllo con quotazione fresca e diritti non verificati: ${result.coverage.freshRightsUnverified}`,
      "- Candidati finanziari qualificati da questo processo: 0 (solo diagnostica)",
      `- Catalogo di riferimento disponibile: ${catalogueAvailable ? "sì" : "no"}`,
      "- Crediti di certificazione PAPER: 0",
      "- Broker e ordini LIVE: disabilitati", "",
    ].join("\n"));
  }
}
