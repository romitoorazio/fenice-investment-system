import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { checkDcfCashFlowBasis, AUDITED_SINGLE_YEAR_FCF_TO_OCF_MIN }
 from "../lib/intelligence/dcf-cashflow-basis.mjs";

const fundamental = JSON.parse(await readFile(new URL("../data/fundamental-research.json",import.meta.url),"utf8"));
const terminal = JSON.parse(await readFile(new URL("../data/terminal-intelligence.json",import.meta.url),"utf8"));
const company = ticker => fundamental.companies.find(x=>x.ticker===ticker);
const asset = ticker => terminal.assets.find(x=>x.symbol===ticker);
const amzn=checkDcfCashFlowBasis({financials:company("AMZN").financials,asset:asset("AMZN")});
const nvda=checkDcfCashFlowBasis({financials:company("NVDA").financials,asset:asset("NVDA")});
assert.equal(AUDITED_SINGLE_YEAR_FCF_TO_OCF_MIN,0.10);
assert.equal(amzn.state,"SINGLE_YEAR_FCF_NOT_NORMALIZED");
assert.equal(amzn.eligible,false);
assert.equal(amzn.requiresMultiYearValidation,true);
assert.ok(amzn.singleYearFcfToOperatingCashFlowPercent>8 && amzn.singleYearFcfToOperatingCashFlowPercent<9);
assert.equal(nvda.state,"BASIC_INPUTS_VERIFIED");
assert.equal(nvda.eligible,true);
assert.ok(nvda.singleYearFcfToOperatingCashFlowPercent>90);
assert.equal(checkDcfCashFlowBasis({financials:{...company("NVDA").financials,cash:undefined},asset:asset("NVDA")}).state,
  "MISSING_VERIFIED_CASH_OR_DEBT");
assert.equal(checkDcfCashFlowBasis({financials:{...company("NVDA").financials,debt:null},asset:asset("NVDA")}).state,
  "MISSING_VERIFIED_CASH_OR_DEBT");
assert.equal(checkDcfCashFlowBasis({financials:{...company("NVDA").financials,cash:0,debt:0},asset:asset("NVDA")}).state,
  "BASIC_INPUTS_VERIFIED","Real documented zero balances must remain valid");
assert.equal(checkDcfCashFlowBasis({financials:{...company("NVDA").financials,currency:undefined},asset:asset("NVDA")}).state,
  "CURRENCY_NOT_COMPARABLE");
assert.equal(checkDcfCashFlowBasis({financials:company("NVDA").financials,asset:{...asset("NVDA"),currency:null}}).state,
  "CURRENCY_NOT_COMPARABLE");
assert.equal(checkDcfCashFlowBasis({financials:company("NVDA").financials,asset:{...asset("NVDA"),currency:"EUR"}}).state,
  "CURRENCY_NOT_COMPARABLE");
const notAudited=checkDcfCashFlowBasis({financials:{...company("AMZN").financials,cashInvestmentAudit:undefined},asset:asset("AMZN")});
assert.equal(notAudited.state,"BASIC_INPUTS_VERIFIED","Do not silently invent a different accounting proof for unaudited companies");

const paper=JSON.parse(await readFile(new URL("../data/paper-validation-campaign.json",import.meta.url),"utf8"));
assert.equal(paper.liveTradingAllowed,false);
for(const path of ["scripts/run-dcf-engine.mjs","lib/intelligence/dcf-cashflow-basis.mjs","scripts/test-dcf-cashflow-basis.mjs"]){
 assert.equal(paper.baselineFingerprint.files.includes(path),false,"PAPER fingerprint must remain frozen: "+path);
}
// End-to-end deterministic dry-run: no network, no broker, only local research JSON.
const root = new URL("../",import.meta.url);
const originalFundamentals=await readFile(new URL("../data/fundamental-research.json",import.meta.url),"utf8");
const result=spawnSync(process.execPath,["scripts/run-dcf-engine.mjs"],{
  cwd:root,encoding:"utf8",timeout:30000,
});
assert.equal(result.status,0,result.stderr+"\n"+result.stdout);
const dcf=JSON.parse(await readFile(new URL("../data/dcf-analysis.json",import.meta.url),"utf8"));
const amazonDcf=dcf.companies.find(x=>x.symbol==="AMZN");
const nvdaDcf=dcf.companies.find(x=>x.symbol==="NVDA");
assert.equal(amazonDcf.status,"dati insufficienti");
assert.equal(amazonDcf.cashFlowBasis.state,"SINGLE_YEAR_FCF_NOT_NORMALIZED");
assert.deepEqual(amazonDcf.scenarios,[]);
assert.equal(amazonDcf.fairValueBase,undefined);
assert.equal(amazonDcf.upsideBasePercent,undefined);
assert.equal(nvdaDcf.status,"disponibile");
assert.equal(nvdaDcf.observedAt,asset("NVDA").technical.observedAt);
assert.equal(nvdaDcf.calculatedAt,dcf.generatedAt);
assert.notEqual(nvdaDcf.observedAt,nvdaDcf.calculatedAt,"recomputation must not refresh source time");
assert.ok(dcf.companies.some(x=>x.status==="disponibile"));
for(const row of dcf.companies.filter(x=>x.status==="disponibile")){
  assert.equal(row.observedAt,asset(row.symbol).technical.observedAt);
  assert.equal(row.currentPrice,asset(row.symbol).technical.price);
  assert.ok(Date.parse(row.observedAt)<=Date.parse(row.calculatedAt));
}
const runtime=await readFile(new URL("../lib/dcf-runtime.ts",import.meta.url),"utf8");
assert.match(runtime,/observedAt: priceObservedAt\(asset, generatedAt\)/);
assert.equal(nvdaDcf.cashFlowBasis.state,"BASIC_INPUTS_VERIFIED");
assert.equal(dcf.companies.some(x=>x.cashFlowBasis?.state==="CURRENCY_NOT_COMPARABLE"),true,
  "Unconverted listings must remain incomparable");
const sameFundamentals=await readFile(new URL("../data/fundamental-research.json",import.meta.url),"utf8");
assert.equal(sameFundamentals,originalFundamentals,"Do not rewrite SEC filed fundamentals or frozen state");
console.log("Fenice DCF cash/debt, currency and audited single-year FCF normalization: PASS");

// Actual producer negative cases with original files restored even on failure.
const terminalUrl=new URL("../data/terminal-intelligence.json",import.meta.url);
const reportUrl=new URL("../data/dcf-analysis.json",import.meta.url);
const originalTerminal=await readFile(terminalUrl,"utf8");
const originalReport=await readFile(reportUrl,"utf8");
try {
  for(const stamp of [undefined,"invalid","2026-12-01 10:00:00Z","2099-01-01T00:00:00.000Z"]){
    const fixture=JSON.parse(originalTerminal);
    fixture.assets.find(x=>x.symbol==="NVDA").technical.observedAt=stamp;
    await writeFile(terminalUrl,JSON.stringify(fixture));
    const child=spawnSync(process.execPath,["scripts/run-dcf-engine.mjs"],{cwd:root,encoding:"utf8",timeout:30000});
    assert.equal(child.status,0,child.stderr);
    const row=JSON.parse(await readFile(reportUrl,"utf8")).companies.find(x=>x.symbol==="NVDA");
    assert.equal(row.observedAt,null);
    assert.equal(row.status,"dati insufficienti");
    assert.equal(row.fairValueBase,undefined);
  }
} finally {
  await writeFile(terminalUrl,originalTerminal);
  await writeFile(reportUrl,originalReport);
}
assert.match(runtime,/freshTerminal \? terminal\.assets : \[\]/);
console.log("PASS missing, malformed, noncanonical and future DCF price timestamps");

// Exercise the actual TypeScript runtime (type-only imports are stripped by Node).
const runtimeCheck=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",`
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildRuntimeDcf } from "./lib/dcf-runtime.ts";
const fundamental=JSON.parse(readFileSync("data/fundamental-research.json","utf8"));
const source=JSON.parse(readFileSync("data/terminal-intelligence.json","utf8"));
const now=Date.now();
const fresh={...source,generatedAt:new Date(now-60000).toISOString()};
const good=buildRuntimeDcf(fundamental,fresh);
assert.ok(good.companies.length>0);
assert.ok(good.companies.some(c=>c.status==="disponibile"&&c.observedAt&&c.currentPrice>0));
for(const stamp of [new Date(now-25*3600000).toISOString(),new Date(now+3600000).toISOString(),"2026-12-03 12:00:00Z",undefined,"invalid"]){
  const report=buildRuntimeDcf(fundamental,{...source,generatedAt:stamp});
  assert.equal(report.companyCount,good.companyCount);
  assert.equal(report.availableCount,0);
  assert.ok(report.warnings.some(w=>w.includes("Snapshot Terminal scaduto")));
  for(const c of report.companies){
    assert.equal(c.observedAt,null);
    assert.equal(c.currentPrice,undefined);
    assert.equal(c.fairValueBase,undefined);
    assert.equal(c.calculatedAt,report.generatedAt);
  }
}
console.log("PASS runtime DCF rejects stale, future, malformed and absent snapshots");
`],{cwd:root,encoding:"utf8",timeout:30000});
assert.equal(runtimeCheck.status,0,runtimeCheck.stderr+"\n"+runtimeCheck.stdout);
console.log(runtimeCheck.stdout.trim());
