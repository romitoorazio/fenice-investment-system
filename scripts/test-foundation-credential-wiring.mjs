import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

for(const file of ["autonomy.yml","fenice-x.yml"]){
  const workflow=await readFile(new URL("../.github/workflows/"+file,import.meta.url),"utf8");
  assert.match(workflow,/run: npm run foundation/);
  const env=file==="autonomy.yml"
    ? workflow.match(/- name: Collect and validate sources\n([\s\S]*?)run: npm run foundation/)?.[1]
    : workflow.match(/    env:\n([\s\S]*?)    steps:/)?.[1];
  assert(env,"Collector environment must be identifiable: "+file);
  for(const key of ["ALPHA_VANTAGE_API_KEY","FRED_API_KEY","EIA_API_KEY","COINGECKO_API_KEY","SEC_USER_AGENT","FINRA_CLIENT_ID","FINRA_CLIENT_SECRET"]){
    assert(env.includes(key+": ${{ secrets."+key+" }}"),file+" must pass the existing source-check credentials to the shared foundation command");
  }
  assert.match(workflow,/data\/paper-\*\|data\/execution-market-\*/,
    "Credential wiring cannot grant the research collector publication rights over PAPER state");
}
console.log("Foundation and manual fallback: FINRA OAuth wired, PAPER publication exclusion retained PASS");

// Run the deterministic same-run raw provenance regression in existing CI.
await import("./test-world-bank-raw-evidence.mjs");

// Verify deterministic final governance without any source requests.
await import("./test-final-foundation-governance.mjs");

const { selectRecentClinicalResearch } = await import("./clinical-research-discovery.mjs");
const study=(number,date,overallStatus="RECRUITING")=>({protocolSection:{
  identificationModule:{nctId:"NCT"+String(number).padStart(8,"0")},
  statusModule:{overallStatus,lastUpdatePostDateStruct:{date},studyFirstPostDateStruct:{date:"2019-01-01"}},
}});
const now=Date.parse("2026-12-03T00:00:00Z");
assert.deepEqual(selectRecentClinicalResearch([
  study(1,"2026-12-02"),study(1,"2026-11-29"),study(2,"2026-12-02","COMPLETED"),
  study(3,"2026-12-02","TERMINATED"),study(4,"2026-11-02"),study(5,"2026-12-04"),
  study(6,"2026-11-31"),study(7,"2026-11-03","ACTIVE_NOT_RECRUITING"),
  study(8,undefined),study(9,"2026-12-02","UNKNOWN"),
],now).map(x=>[x.id,x.date]),[["NCT00000001","2026-12-02"],["NCT00000007","2026-11-03"]]);
const earlyWriter = await readFile(new URL("./run-foundation.mjs",import.meta.url),"utf8");
const policy = earlyWriter.match(/snapshot\.executionPolicy = \{([\s\S]*?)\};/)?.[1];
for(const flag of ["autonomousTrading","brokerConnectivityAllowed","leverageAutomationAllowed"])
  assert.match(policy??"",new RegExp(flag+": false"));
assert.match(policy??"",/humanConfirmationRequired: true/);
assert.ok(earlyWriter.indexOf("snapshot.executionPolicy =")<earlyWriter.indexOf("const serialized ="));
console.log("Foundation clinical discovery freshness and archive safety locks: PASS");
