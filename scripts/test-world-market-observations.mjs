import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { collectWorldMarketObservations, verifyWorldFunnelCollection } from "./collect-world-market-observations.mjs";

const repo = {full_name:"romitoorazio/fenice-investment-system"};
const funnelRun = {id: 47898816719, workflow_id:389096392, path:".github/workflows/world-equity-funnel.yml",
  head_repository:repo, head_branch:"main", status:"completed", conclusion:"failure", event:"schedule", run_attempt:1};
const funnelEvent = {action:"completed", repository:repo, workflow:{id:389096392,path:funnelRun.path}, workflow_run:funnelRun};
const successfulCollector = {name:"collect", conclusion:"success", run_id:funnelRun.id, steps:[{
  name:"Keep individual selected references only as expiring workflow artifact", conclusion:"success",
}]};
assert.equal(verifyWorldFunnelCollection(funnelEvent, {jobs:[successfulCollector, {name:"publish", conclusion:"failure"}]}), true);
assert.equal(verifyWorldFunnelCollection({...funnelEvent,workflow:{id:389096392,path:"wrong.yml"}}, {jobs:[successfulCollector]}), false);
for (const delta of [{workflow_id:1}, {head_branch:"topic"}, {run_attempt:2},
  {event:"pull_request"}, {head_repository:{full_name:"fork/fenice"}}, {status:"in_progress"}]) {
  assert.equal(verifyWorldFunnelCollection({...funnelEvent, workflow_run:{...funnelRun,...delta}}, {jobs:[successfulCollector]}), false);
}
for (const delta of [{conclusion:"failure"}, {run_id:42}, {steps:[]}, {steps:[{...successfulCollector.steps[0],conclusion:"skipped"}]}]) {
  assert.equal(verifyWorldFunnelCollection(funnelEvent, {jobs:[{...successfulCollector,...delta}]}), false);
}

let instant = Date.parse("2026-11-04T02:23:00.000Z");
const now = () => instant;
const venues = [
  ["XTKS", "JP", "7203", "JPY", "XJPX"],
  ["XHKG", "HK", "0700", "HKD"],
  ["XMIL", "IT", "ENEL", "EUR"],
  ["XNAS", "US", "MSFT", "USD"],
  ["BVMF", "BR", "VALE3", "BRL"],
  ["XJSE", "ZA", "NPN", "ZAR"],
  ["XSAU", "SA", "2222", "SAR"],
];
const catalogue = {
  generatedAt: new Date(instant).toISOString(),
  status: "PRIVATE_RESEARCH_REFERENCES_ONLY",
  safety: { researchOnly: true },
  venues: Object.fromEntries(venues.map(([mic, country, , , operatingMic = mic]) => [mic, { country, operatingMic }])),
  references: venues.map(([mic, venueCountry, ticker, currency]) => ({ mic, venueCountry, ticker, currency, referenceOnly: true, paperAllowed: false })),
};
const states = (open = true) => [
  ...venues.map(([mic, , , , operatingMic = mic]) => ({ code: operatingMic, is_market_open: mic === "XNAS" ? false : open })),
  { code: "XASX", is_market_open: true },
];
const seen = [];
const request = (kind, params) => {
  if (kind === "market_state") return states();
  const mic = params.get("mic_code");
  const [, , symbol, currency] = venues.find(row => row[0] === mic);
  assert.equal(params.get("symbol"), symbol);
  assert.equal(params.get("interval"), "1min");
  seen.push(mic);
  return { symbol, currency, mic_code: mic === "XTKS" ? "XJPX" : mic, timestamp: now() / 1000, close: 123.4567 };
};
const run = (requestFn = request, previous = null, book = catalogue) => collectWorldMarketObservations({
  catalogue: book, previous, request: requestFn, now, delay: async () => {},
});

const first = await run();
assert.equal(first.venuesTracked, 9);
assert.equal(first.venuesWithExactState, 8);
assert.equal(first.quoteRequests, 4);
assert.equal(first.records.XNAS.quoteStatus, "NO_OPEN_SESSION_HINT");
assert.equal(first.records.XASX.quoteStatus, "NO_LISTING_REFERENCE");
assert.equal(first.records.XTKS.exactMicState, false);
assert.equal(first.records.XTKS.stateMic, "XJPX");

instant += 3_600_000;
const second = await run(request, first);
assert.equal(second.quoteRequests, 6 - first.coverage.freshRightsUnverified);
assert.equal(second.recoveryRequests, 0);
assert.deepEqual(new Set(seen), new Set(["XTKS", "XHKG", "XMIL", "BVMF", "XJSE", "XSAU"]));
assert.equal([first, second].find(result => result.records.XTKS.lastQuoteAttemptAt)?.records.XTKS.quoteStatus, "MIC_UNVERIFIED");
for (const result of [first, second]) {
  assert.equal(result.liveTradingAllowed, false);
  assert.equal(result.brokerConnectivityAllowed, false);
  assert.equal(result.paperEligible, false);
  assert(!JSON.stringify(result).includes("123.4567"));
  assert(Object.values(result.records).every(record => record.authoritativeSessionVerified === false));
}

const limited = await run(kind => kind === "market_state" ? states() : { code: 429 });
assert.equal(limited.quoteRequests, 1);
const failed = await run(kind => {
  assert.equal(kind, "market_state");
  return { code: 503 };
});
assert.equal(failed.marketStateAvailable, false);
assert.equal(failed.quoteRequests, 0);
assert.equal(failed.venuesTracked, 7);

const duplicate = await run((kind, params) => kind === "market_state"
  ? [...states(), { code: "XMIL", is_market_open: false }]
  : request(kind, params));
assert.equal(duplicate.records.XMIL.state, "UNVERIFIED");
assert.equal(duplicate.records.XMIL.exactMicState, false);
assert.equal((await run(request, null, { ...catalogue, generatedAt: "2026-10-01T00:00:00.000Z" })).quoteRequests, 0);
// The coverage must count exact identities, not request totals or array positions.
assert.equal(first.coverage.references, 7);
assert.equal(first.coverage.attempted, 4);
assert.equal(second.coverage.attempted, 6);
assert.equal(second.coverage.qualifiedPaper, 0);
assert.equal(second.coverage.candidates, 0);
const sample = { ...catalogue,
  generatedAt: new Date(instant).toISOString(),
  venues: { XMIL: { country: "IT", operatingMic: "XMIL" } },
  references: ["AAA", "BBB", "CCC", "DDD", "AAA"].map(ticker => ({
    mic: "XMIL", venueCountry: "IT", ticker, currency: "EUR", referenceOnly: true, paperAllowed: false,
  })),
};
const sampled = [];
const sampleRequest = (kind, params) => {
  if (kind === "market_state") return [{ code: "XMIL", is_market_open: true }];
  const symbol = params.get("symbol");
  sampled.push(symbol);
  return { symbol, currency: "EUR", mic_code: "XMIL", timestamp: now() / 1000, close: 123.4567 };
};
const a = await run(sampleRequest, null, sample);
assert.equal(a.quoteRequests, 4, "one open venue can use the full existing budget");
assert.equal(a.coverage.attempted, 4, "spare requests probe distinct listings");
assert.deepEqual(sampled, ["AAA", "BBB", "CCC", "DDD"]);
instant += 3_600_000;
const newListing = { ...sample.references[0], ticker: "EEE" };
const b = await run(sampleRequest, a, { ...sample, references: [...sample.references].reverse().concat(newListing) });
assert.equal(sampled[4], "EEE", "an unobserved listing leads even after catalogue reordering");
assert.equal(b.coverage.attempted, 5);
assert.equal(b.quoteRequests, 1, "recent confirmed listings cannot bypass cooldown");
assert.equal(b.recoveryRequests, 0);
instant += 3_600_000;
const c = await run(sampleRequest, b, sample);
assert.deepEqual(new Set(sampled), new Set(["AAA", "BBB", "CCC", "DDD", "EEE"]));
assert.equal(c.quoteRequests, 0, "all confirmed listings remain within cooldown");
assert.equal(c.coverage.references, 4);
assert.equal(c.coverage.attempted, 4);
assert.equal(c.coverage.freshRightsUnverified, 4);
assert.equal(c.records.XMIL.scanCoverage.attempted, 4);
assert(Object.values(c.scanHistory).every(item =>
  Object.keys(item).sort().join(",") === "attemptedAt,status"));
assert(!JSON.stringify(c).includes("123.4567"));

const mixedVenues = ["XMIL", "XNAS", "XHKG"];
const mixed = { ...catalogue,
  references: [...sample.references, newListing, ...catalogue.references.filter(row => row.mic === "XHKG" || row.mic === "XNAS"), {
    ...catalogue.references.find(row => row.mic === "XNAS"), ticker: "AAPL",
  }],
};
const recentVenueAttempt = { lastQuoteAttemptAt: new Date(instant - 1000).toISOString() };
const mixedPrior = { ...a, records: { ...a.records, XNAS: recentVenueAttempt, XHKG: recentVenueAttempt } };
const mixedProbes = [];
await run((kind, params) => {
  if (kind === "market_state") return mixedVenues.map(code => ({ code, is_market_open: true }));
  const mic = params.get("mic_code");
  mixedProbes.push(mic);
  return { code: 404 };
}, mixedPrior, mixed);
assert.deepEqual(new Set(mixedProbes.slice(0, 3)), new Set(mixedVenues));
assert.equal(mixedProbes[0], "XMIL", "venue order still follows the oldest venue attempt");
assert.equal(mixedProbes[3], "XNAS", "the spare slot favors an unobserved listing over a recent probe");

const expired = await run(sampleRequest, c, { ...sample, generatedAt: "2026-10-01T00:00:00.000Z" });
assert.equal(expired.coverage.references, 0);
assert.equal(expired.coverage.attempted, 0);
assert.deepEqual(expired.scanHistory, {});

// A late quote proves identity and price presence, not freshness. Allow one
// bounded recheck while preserving three discovery slots and all PAPER locks.
instant = Date.parse("2026-11-04T08:23:00.000Z");
const retryBook = { ...catalogue, generatedAt: new Date(instant).toISOString(),
  venues: Object.fromEntries(venues.filter(([mic]) => mic !== "XTKS").map(([mic,country]) => [mic,{country,operatingMic:mic}])),
  references: catalogue.references.filter(row => row.mic !== "XTKS") };
const retryKey = createHash("sha256").update("XNAS|MSFT|USD").digest("hex");
const retryAt = new Date(instant - 4 * 3_600_000).toISOString();
const retryHistory = { scanHistory: { [retryKey]: { attemptedAt: retryAt, status: "STALE_OR_FUTURE_TRADE" } },
  records: { XNAS: { lastQuoteAttemptAt: retryAt } } };
const retrySymbols = [];
const retryRequest = (kind, params) => {
  if (kind === "market_state") return Object.keys(retryBook.venues).map(code => ({ code, is_market_open: true }));
  retrySymbols.push(params.get("symbol"));
  return { code: 404 };
};
const recovered = await run(retryRequest, retryHistory, retryBook);
assert.equal(recovered.quoteRequests, 4);
assert.equal(recovered.recoveryRequests, 1);
assert.equal(new Set(retrySymbols).size, 4);
assert(retrySymbols.includes("MSFT"));
assert.equal(recovered.quoteOutcomes.NOT_FOUND_OR_INVALID_IDENTIFIER, 4);
assert.equal(recovered.coverage.freshRightsUnverified, 0);
assert.equal(recovered.coverage.qualifiedPaper, 0);
assert.equal(recovered.coverage.candidates, 0);
assert.equal(recovered.paperEligible, false);
retrySymbols.length = 0;
const tooRecent = await run(retryRequest, { ...retryHistory, scanHistory: { [retryKey]: {
  attemptedAt: new Date(instant - 60_000).toISOString(), status: "STALE_OR_FUTURE_TRADE" } } }, retryBook);
assert.equal(tooRecent.recoveryRequests, 0);
assert(!retrySymbols.includes("MSFT"), "cooldown also blocks ordinary discovery");
retrySymbols.length = 0;
const tooOld = await run(retryRequest, { ...retryHistory, scanHistory: { [retryKey]: {
  attemptedAt: new Date(instant - 25 * 3_600_000).toISOString(), status: "STALE_OR_FUTURE_TRADE" } } }, retryBook);
assert.equal(tooOld.recoveryRequests, 0);
assert(!retrySymbols.includes("MSFT"));
const missingTimestamp = { ...retryHistory, scanHistory: { [retryKey]: { attemptedAt: retryAt, status: "TIMESTAMP_MISSING" } } };
const sparseBook = { ...retryBook, references: retryBook.references.filter(row => row.mic === "XNAS") };
retrySymbols.length = 0;
const sparseRecovery = await run(retryRequest, missingTimestamp, sparseBook);
assert.equal(sparseRecovery.quoteRequests, 1);
assert.equal(sparseRecovery.recoveryRequests, 1);
assert.deepEqual(retrySymbols, ["MSFT"]);
const secondKey = createHash("sha256").update("XMIL|ENEL|EUR").digest("hex");
const twoConfirmed = { scanHistory: { ...missingTimestamp.scanHistory, [secondKey]: { attemptedAt: retryAt, status: "TIMESTAMP_MISSING" } } };
const twoBook = { ...retryBook, references: retryBook.references.filter(row => ["XNAS", "XMIL"].includes(row.mic)) };
const twoRecovery = await run(retryRequest, twoConfirmed, twoBook);
assert.equal(twoRecovery.quoteRequests, 1);
assert.equal(twoRecovery.recoveryRequests, 1);
const stringRate = await run(kind => kind === "market_state" ? states() : { code: "429" }, null, catalogue);
assert.equal(stringRate.quoteRequests, 1);
assert.equal(stringRate.quoteOutcomes.RATE_LIMIT, 1);
const planDenied = await run(kind => kind === "market_state" ? states() : { code: 403, message: "Upgrade subscription plan" }, null, catalogue);
assert.equal(planDenied.quoteOutcomes.PLAN_ACCESS_DENIED, 4);
const genericDenied = await run(kind => kind === "market_state" ? states() : { code: 403, message: "Not authorized" }, null, catalogue);
assert.equal(genericDenied.quoteOutcomes.NO_ACCESS, 4);
assert.equal(genericDenied.quoteOutcomes.PLAN_ACCESS_DENIED, undefined);
assert(!JSON.stringify(planDenied).includes("Upgrade subscription plan"));

// Regression: with four open venues and three rotating confirmed identities,
 // recovery must not consume the same venue's only discovery turn indefinitely.
const fairnessMics = ["XNAS", "XMIL", "XHKG", "BVMF"];
const fairnessBook = { ...catalogue, generatedAt: new Date(instant).toISOString(),
  venues: Object.fromEntries(fairnessMics.map(mic => [mic, catalogue.venues[mic]])),
  references: [...catalogue.references.filter(row => fairnessMics.includes(row.mic)),
    ...["AAPL", "NVDA", "UNSEEN"].map(ticker => ({
      ...catalogue.references.find(row => row.mic === "XNAS"), ticker,
    }))],
};
const confirmed = ["MSFT", "AAPL", "NVDA"];
let fairnessHistory = {
  scanHistory: Object.fromEntries(confirmed.map((symbol, i) => [
    createHash("sha256").update("XNAS|" + symbol + "|USD").digest("hex"),
    { attemptedAt: new Date(instant - (3 + i) * 3_600_000).toISOString(), status: "STALE_OR_FUTURE_TRADE" },
  ])),
  records: Object.fromEntries(fairnessMics.map(mic => [mic, {
    lastQuoteAttemptAt: new Date(instant - (mic === "XNAS" ? 1 : 2) * 3_600_000).toISOString(),
  }])),
};
const discoveryBeforeRecovery = fairnessHistory.records.XNAS.lastQuoteAttemptAt;
for (let cycle = 0; cycle < 10; cycle++) {
  const calls = [];
  fairnessHistory = await run((kind, params) => {
    if (kind === "market_state") return fairnessMics.map(code => ({ code, is_market_open: true }));
    const mic = params.get("mic_code");
    const symbol = params.get("symbol");
    calls.push(symbol);
    if (mic === "XNAS" && confirmed.includes(symbol)) {
      return { symbol, currency: "USD", mic_code: mic, timestamp: now() / 1000 - 7200, close: 100 };
    }
    return { code: 404 };
  }, fairnessHistory, fairnessBook);
  assert.equal(fairnessHistory.quoteRequests, 4);
  assert(fairnessHistory.recoveryRequests <= 1);
  assert.equal(new Set(calls).size, calls.length);
  assert.equal(fairnessHistory.paperEligible, false);
  assert.equal(fairnessHistory.liveTradingAllowed, false);
  if (cycle === 0) {
    assert(!calls.includes("UNSEEN"), "the last-ranked discovery may yield one turn");
    assert.equal(fairnessHistory.records.XNAS.lastDiscoveryAttemptAt, discoveryBeforeRecovery,
      "recovery must not advance discovery time");
  }
  if (cycle === 1) {
    assert(calls.includes("UNSEEN"), "the skipped discovery gets priority on the next cycle");
    assert.equal(fairnessHistory.records.XNAS.lastDiscoveryAttemptAt, new Date(instant).toISOString());
  }
  instant += 3_600_000;
}

console.log("World market collection: venue fairness, bounded recovery, provider error classification and PAPER/LIVE lock PASS");
