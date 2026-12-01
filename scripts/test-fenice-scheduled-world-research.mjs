import assert from "node:assert/strict";
import { generateGroundedExplanation } from "../lib/ai/fenice-generative-research.ts";
import { runScheduledWorldResearch, readScheduledWorldResearch, worldAiResearchSlot } from "../lib/ai/fenice-scheduled-world-research.ts";
import { createR2WorldResearchArchive } from "../lib/trading/one-global-r2-prospective-paper-store.mjs";

const now = Date.parse("2026-11-30T07:20:00.000Z");
const iso = new Date(now).toISOString();
const terminal = {
  generatedAt: iso,
  worldResearch: { brokerOrdersAllowed: false, paperEligible: 0, verifiedExecutableQuotes: 0 },
  assets: [
    ["ENEL", "XMIL", "EUR"], ["BAMI", "XMIL", "EUR"], ["ENI", "XMIL", "EUR"],
    ["AAPL", "XNAS", "USD"], ["MSFT", "XNAS", "USD"], ["ORCL", "XNAS", "USD"],
    ["7203", "XTKS", "JPY"], ["6758", "XTKS", "JPY"], ["9984", "XTKS", "JPY"],
    ["CBA", "XASX", "AUD"], ["BHP", "XASX", "AUD"], ["RIO", "XASX", "AUD"],
  ].map(([symbol, exchangeMic, currency]) => ({
    symbol, name: symbol, assetClass: "Azioni", currency, price: 20, riskScore: 40,
    technical: {
      exchangeMic, market: exchangeMic === "XNAS" ? "USA" : exchangeMic,
      source: "Yahoo Finance chart (synthetic)", observedAt: "2026-11-27T08:00:00.000Z",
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
  return createR2WorldResearchArchive({ transport: async ({ method, key, condition, body }) => {
    assert.match(key, /^research\/world-ai\/[a-f0-9]{64}\.json$/, "Never access or initialize a PAPER journal");
    if (method === "GET") return records.has(key)
      ? { status: 200, etag: '"synthetic"', body: records.get(key) }
      : { status: 404 };
    assert.equal(condition["if-none-match"], "*");
    if (records.has(key)) return { status: 412 };
    records.set(key, Buffer.from(body));
    return { status: 200 };
  } });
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
      for (const {symbol} of terminal.assets) assert(request.messages[1].content.includes(":" + symbol + " "));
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
assert.equal(privateMemo.candidateCount, 12);
const previousMemo = await readScheduledWorldResearch(args.archive, now + 86400000);
assert.equal(previousMemo.fromPreviousDay, true);
assert.equal(previousMemo.date, "2026-11-30");
assert.equal(previousMemo.remainingCents, 498);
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

assert.equal(worldAiResearchSlot(Date.parse("2026-11-30T07:20:00Z")).id,"0820");
assert.equal(worldAiResearchSlot(Date.parse("2026-07-06T06:20:00Z")).id,"0820");
assert.equal(worldAiResearchSlot(Date.parse("2026-11-30T06:20:00Z")),null);
assert.equal(worldAiResearchSlot(Date.parse("2026-11-30T16:45:00Z")).model,"gpt-6.2-sol");
assert.equal(worldAiResearchSlot(Date.parse("2026-07-06T15:45:00Z")).model,"gpt-6.2-sol");
const upgradedArchive=memory();
const upgradedEnv={...env,FENICE_AI_UPGRADED_RESEARCH_ENABLED:"true",FENICE_AI_UPGRADED_RATE_CONFIRMED:"true"};
const models=[];
for (const [time,model] of [["07:20","gpt-6.1-terra"],["11:30","gpt-6.1-terra"],["14:15","gpt-6.1-terra"],["16:45","gpt-6.2-sol"],["21:30","gpt-6.1-terra"]]) {
  const at=Date.parse("2026-11-30T"+time+":00Z");
  const options={...args,archive:upgradedArchive,now:at,env:upgradedEnv,loadTerminal:async()=>({...terminal,generatedAt:new Date(at).toISOString()}),
    generate: async options=>{models.push(options.researchModel);assert.equal(options.researchModel,model);return {state:"GENERATED",explanation,model,budget:{allowed:true,reservedCents:4,warning:false}};}};
  assert.equal((await runScheduledWorldResearch(options)).state,"WORLD_AI_RESEARCH_RECORDED");
  assert.equal((await runScheduledWorldResearch(options)).state,"WORLD_AI_RESEARCH_ALREADY_ATTEMPTED");
}
assert.equal(models.length,5);
assert.equal((await readScheduledWorldResearch(upgradedArchive,Date.parse("2026-11-30T21:30:00Z"))).slot,"2230");
assert.equal((await runScheduledWorldResearch({...args,env:{...upgradedEnv,FENICE_AI_UPGRADED_RATE_CONFIRMED:"false"}})).state,"WORLD_AI_RESEARCH_NOT_CONFIGURED");
console.log("PASS five bounded Rome slots, DST, separate slot idempotency, upgraded model selection and rate gate. Synthetic only.");

// Slot claims remain research-only, immutable, and bound to the permitted slot/model.
const isolated=memory();
const claim={kind:"FENICE_WORLD_AI_RESEARCH_SLOT_CLAIM",date:"2026-11-30",slot:"1745",model:"gpt-6.2-sol",researchOnly:true,liveTradingAllowed:false,brokerConnectivityAllowed:false};
for (const invalid of [{...claim,liveTradingAllowed:true},{...claim,brokerConnectivityAllowed:true},{...claim,researchOnly:false},{...claim,slot:"9999"},{...claim,model:"gpt-6.1-terra"},{...claim,kind:"FILL"}]) {
  await assert.rejects(isolated.createResearchObservation({hash:"a".repeat(64),body:JSON.stringify(invalid)}),/WORLD_AI_RESEARCH_SCOPE_INVALID/);
}
assert.deepEqual(await isolated.createResearchObservation({hash:"a".repeat(64),body:JSON.stringify(claim)}),{created:true,verified:true});
assert.deepEqual(await isolated.createResearchObservation({hash:"a".repeat(64),body:JSON.stringify(claim)}),{created:false,verified:true});
const conflictingBody=JSON.stringify(claim)+" ";
await assert.rejects(isolated.createResearchObservation({hash:"a".repeat(64),body:conflictingBody}),/WORLD_AI_RESEARCH_READBACK_MISMATCH/);
assert.equal((await isolated.readResearchObservation("a".repeat(64))).body.toString(),JSON.stringify(claim));
console.log("PASS R2 slot claim allowlist and research-only isolation. Synthetic only.");
