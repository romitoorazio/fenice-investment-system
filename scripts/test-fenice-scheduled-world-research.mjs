import assert from "node:assert/strict";
import { generateGroundedExplanation } from "../lib/ai/fenice-generative-research.ts";
import { runScheduledWorldResearch, readScheduledWorldResearch } from "../lib/ai/fenice-scheduled-world-research.ts";

const now = Date.parse("2026-11-30T07:20:00.000Z");
const iso = new Date(now).toISOString();
const terminal = {
  generatedAt: iso,
  worldResearch: { brokerOrdersAllowed: false, paperEligible: 0, verifiedExecutableQuotes: 0 },
  assets: [["ENEL", "XMIL", "EUR"], ["AAPL", "XNAS", "USD"], ["7203", "XTKS", "JPY"]].map(([symbol, exchangeMic, currency]) => ({
    symbol, name: symbol, assetClass: "Azioni", currency, price: 20, riskScore: 40,
    technical: {
      exchangeMic, source: "Yahoo Finance chart (synthetic)", observedAt: "2026-11-27T08:00:00.000Z",
      timestampSemantics: "DAILY_CANDLE_SESSION_BUCKET_NOT_LAST_TRADE",
      dailyBarCompletion: { status: "RESEARCH_SESSION_COMPLETED" }, scores: { dataCompleteness: 100, trend: 80 },
      indicators: { rsi14: 60, sma20: 18, sma50: 17 }, returns: { oneMonthPercent: 8, threeMonthPercent: 12 },
    },
  })),
};
const context = {
  committee: { generatedAt: iso, sourceGate: "GREEN" },
  quality: { generatedAt: iso, intelligenceConfidence: 95 },
  sources: { generatedAt: iso, critical: { gate: "GREEN", ready: 1, total: 1 } },
  campaign: {}, calibration: {},
};
function memory() {
  const records = new Map();
  return {
    async createResearchObservation({ hash, body }) {
      if (records.has(hash)) {
        assert.equal(records.get(hash), body);
        return { created: false, verified: true };
      }
      records.set(hash, body);
      return { created: true, verified: true };
    },
    async readResearchObservation(hash) {
      return records.has(hash) ? { body: Buffer.from(records.get(hash)) } : null;
    },
  };
}
const env = {
  FENICE_AI_SCHEDULED_RESEARCH_ENABLED: "true", FENICE_GENERATIVE_AI_ENABLED: "true",
  FENICE_AI_MANUAL_ONLY: "true", FENICE_AI_OWNER_TOKEN: "test".repeat(9),
  OPENAI_API_KEY: ["sk", "example".repeat(4)].join("-"),
};
let calls = 0;
const explanation = "Il radar individua temi da approfondire attraverso le evidenze tecniche riportate.";
const args = {
  archive: memory(), now, env, loadTerminal: async () => terminal, loadContext: async () => context,
  reserveBudget: async () => ({ allowed: true, reservedCents: 2, warning: false }),
  generate: options => generateGroundedExplanation({
    ...options, clock: () => now,
    fetchImpl: async (_url, init) => {
      calls++;
      const request = JSON.parse(init.body);
      assert.equal(request.model, "gpt-4o-mini");
      assert.match(request.messages[1].content, /data\/terminal-intelligence\.json/);
      return Response.json({ choices: [{ message: { content: explanation } }] });
    },
  }),
};
const results = await Promise.all([runScheduledWorldResearch(args), runScheduledWorldResearch(args)]);
assert.deepEqual(results.map(x => x.state).sort(), ["WORLD_AI_RESEARCH_ALREADY_ATTEMPTED", "WORLD_AI_RESEARCH_RECORDED"]);
for (const result of results) {
  assert.equal(result.liveTradingAllowed, false);
  assert.equal(result.brokerConnectivityAllowed, false);
  assert.equal(Object.hasOwn(result, "explanation"), false);
}
assert.equal(calls, 1);
const privateMemo = await readScheduledWorldResearch(args.archive, now);
assert.equal(privateMemo.explanation, explanation);
assert.equal(privateMemo.reservedCents, 2);
assert.equal(privateMemo.remainingCents, 498);
assert.equal((await runScheduledWorldResearch({ ...args, env: {} })).state, "WORLD_AI_RESEARCH_NOT_CONFIGURED");
assert.equal((await runScheduledWorldResearch({ ...args, now: now - 86400000 })).state, "WORLD_AI_RESEARCH_OUTSIDE_SCHEDULE");
assert.equal((await runScheduledWorldResearch({
  ...args, loadTerminal: async () => ({ ...terminal, generatedAt: "2026-11-29T07:20:00.000Z" }),
})).state, "WORLD_AI_RESEARCH_EVIDENCE_UNAVAILABLE");
const emptyBudget = { ...args, archive: memory(), reserveBudget: async () => ({ allowed: false, reservedCents: 500, warning: true }) };
assert.equal((await runScheduledWorldResearch(emptyBudget)).state, "WORLD_AI_RESEARCH_MODEL_UNAVAILABLE");
assert.equal((await readScheduledWorldResearch(emptyBudget.archive, now)).remainingCents, 0);
assert.equal(calls, 1, "Exhausted budget must stop before provider transport");
console.log("PASS private scheduled world research: concurrent once-per-day claim, grounded GPT-4o mini, budget denial and LIVE lock. Synthetic only.");
