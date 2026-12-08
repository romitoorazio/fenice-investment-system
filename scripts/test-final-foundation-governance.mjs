import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { applyGovernance, computeRegime, assertSameFoundationRun } from "./run-governance.mjs";
const now = new Date("2026-12-02T23:24:00.000Z");
const snapshot = {
  generatedAt: "2026-12-02T23:21:00.000Z",
  research: { generatedAt: "2026-12-02T23:23:50.000Z" },
  markets: Array.from({length: 100}, (_,i) => ({changePercent: i < 26 ? 1 : -0.6, risk: i < 3 ? 80 : 40})),
  macro: [{id:"VIXCLS", value:19.26}, {id:"T10Y2Y", value:0.21}],
  providers: Array.from({length:4}, (_,i) => ({state:i<3?"operativo":"parziale"})),
  intelligence: {intelligenceConfidence:74},
  pulse: {verdict:"VALUTARE"},
  warnings: ["preserve unrelated warning"],
  executionPolicy: {otherFlag:true}
};
const old = applyGovernance(snapshot, now);
assert.equal(old.stressScore,72);
assert.equal(old.regime,"CAUTO");
assert.equal(snapshot.pulse.verdict,"ATTENDERE");
const daily = structuredClone(snapshot);
snapshot.markets = Array.from({length:99}, (_,i) => ({changePercent:i<62?1.33:-0.6,risk:i<22?80:40}));
assertSameFoundationRun(snapshot,daily,now);
const final = applyGovernance(snapshot,now);
assert.equal(final.stressScore,45);
assert.equal(final.regime,"NEUTRALE");
assert.deepEqual(final,computeRegime(snapshot,now));
assert.equal(snapshot.generatedAt,"2026-12-02T23:21:00.000Z");
assert.equal(snapshot.research.generatedAt,"2026-12-02T23:23:50.000Z");
assert.equal(snapshot.pulse.verdict,"ATTENDERE");
assert.equal(snapshot.executionPolicy.autonomousTrading,false);
assert.equal(snapshot.executionPolicy.brokerConnectivityAllowed,false);
assert.equal(snapshot.executionPolicy.humanConfirmationRequired,true);
assert.equal(snapshot.executionPolicy.otherFlag,true);
assert.equal(snapshot.warnings.filter(x=>x.startsWith("Regime Fenice: ")).length,1);
assert.ok(snapshot.warnings.includes("preserve unrelated warning"));
assert.ok(snapshot.warnings[0].includes("45/100"));
assert.throws(()=>assertSameFoundationRun(snapshot,{...daily,generatedAt:"2026-12-01T23:21:00.000Z"},now),/RUN_MISMATCH/);
assert.throws(()=>assertSameFoundationRun(snapshot,{...daily,research:{generatedAt:"2026-12-02T23:23:49.000Z"}},now),/RUN_MISMATCH/);
assert.throws(()=>assertSameFoundationRun(snapshot,daily,new Date("2026-12-03T02:00:00Z")),/RUN_MISMATCH/);
const pkg=JSON.parse(await readFile(new URL("../package.json",import.meta.url),"utf8"));
assert.ok(pkg.scripts.foundation.startsWith("node scripts/check-global-sources.mjs --snapshot-only && node scripts/run-reliability-layer.mjs --defer-intelligence && "));
assert.ok(pkg.scripts.foundation.endsWith("postprocess-fundamental-research.mjs && node scripts/run-governance.mjs --finalize-only"));
console.log("Final Foundation governance: reproduced 72 -> 45, same-run validation, locks and conservative verdict preserved PASS");
