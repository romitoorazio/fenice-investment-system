import assert from "node:assert/strict";
import { readFile, copyFile, mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { applyGovernance, computeRegime, assertSameFoundationRun } from "./run-governance.mjs";
import { compactFoundationHealth } from "../lib/intelligence/source-health-summary.mjs";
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
// Exercise the real finalization CLI in a temporary workspace. A sentinel
// child proves invalid health is rejected BEFORE any Intelligence invocation.
const fixture = await mkdtemp(path.join(tmpdir(),"fenice-finalize-health-"));
try {
  const scripts=path.join(fixture,"scripts"), data=path.join(fixture,"data");
  await mkdir(scripts);
  await mkdir(path.join(data,"history"),{recursive:true});
  await mkdir(path.join(fixture,"lib","intelligence"),{recursive:true});
  await copyFile(new URL("../lib/intelligence/source-health-summary.mjs",import.meta.url),path.join(fixture,"lib","intelligence","source-health-summary.mjs"));
  await copyFile(new URL("../data/global-source-registry.json",import.meta.url),path.join(data,"global-source-registry.json"));
  for(const name of ["run-governance.mjs","foundation-protected-handoff.mjs"]){
    await copyFile(new URL("./"+name,import.meta.url),path.join(scripts,name));
  }
  const sentinel=path.join(fixture,"intelligence-invoked");
  await writeFile(path.join(scripts,"run-intelligence.mjs"),
    'import {writeFileSync} from "node:fs";writeFileSync("intelligence-invoked",process.argv.slice(2).join(" "));process.exit(42);');
  const at=Date.now();
  const iso=ms=>new Date(ms).toISOString();
  const current={...snapshot,generatedAt:iso(at-120000),research:{generatedAt:iso(at-60000)}};
  const json=async(file,value)=>writeFile(path.join(data,file),JSON.stringify(value));
  await json("latest-snapshot.json",current);
  await json("history/"+current.research.generatedAt.slice(0,10)+".json",current);
  const registry=JSON.parse(await readFile(path.join(data,"global-source-registry.json"),"utf8"));
  const checkedAt=iso(at-180000);
  const sources=registry.sources.map(s=>({id:s.id,critical:Boolean(s.critical),status:"healthy",checkedAt,lastSuccessfulAt:checkedAt,stale:false}));
  const validHealth=compactFoundationHealth(registry,sources,checkedAt);
  const invoke=()=>spawnSync(process.execPath,[path.join(scripts,"run-governance.mjs"),"--finalize-only"],{cwd:fixture,encoding:"utf8",timeout:10000});
  for(const [invalid,code] of [
    [{...validHealth,generatedAt:iso(at-86400000)},/BUNDLE_TIMESTAMP_MISMATCH/],
    [{...validHealth,generatedAt:iso(at+60000)},/BUNDLE_TIMESTAMP_MISMATCH/],
    [{...validHealth,sources:[{id:"fred",status:"unknown"}]},/SOURCE_HEALTH_INVALID/],
  ]){
    await json("global-source-health.json",invalid);
    const rejected=invoke();
    assert.equal(rejected.status,1,rejected.stderr);
    assert.match(rejected.stderr,code);
    assert.equal(existsSync(sentinel),false);
    assert.equal(existsSync(path.join(data,"decision-governance.json")),false);
  }
  await json("global-source-health.json",validHealth);
  const reached=invoke();
  assert.equal(reached.status,1,reached.stderr);
  assert.match(reached.stderr,/Intelligence exited with 42/);
  assert.equal(await readFile(sentinel,"utf8"),"--snapshot-only");
} finally {
  await rm(fixture,{recursive:true,force:true});
}
console.log("Final Foundation governance: reproduced 72 -> 45, same-run validation, CLI source-health guard, locks and conservative verdict preserved PASS");
