import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const root = new URL("../.github/workflows/", import.meta.url);
const load = async path => readFile(new URL(path,root),"utf8");
const [shadow,split,promotion,terminal,paper,campaignText] = await Promise.all([
  load("v7-horizon-shadow-evaluation.yml"),
  load("v7-horizon-split.yml"),
  load("v7-shadow-promotion-gate.yml"),
  load("terminal.yml"),
  load("paper-validation.yml"),
  readFile(new URL("../data/paper-validation-campaign.json",import.meta.url),"utf8"),
]);
const yamlHeader = text => text.split(/\npermissions:\s*\n/)[0];
const b=yamlHeader(split);
const regime=await load("v7-regime-accuracy.yml");
for(const workflow of [shadow,promotion,regime]){
  const triggers=yamlHeader(workflow);
  assert.doesNotMatch(triggers,/^  (schedule|workflow_run):/m);
  for(const name of ["workflow_dispatch","pull_request","push"])assert.ok(triggers.includes("  "+name+":"));
  assert.match(workflow,/permissions:\n  contents: read/);
  assert.doesNotMatch(workflow,/contents: write|git push|git reset|secrets\./);
}
assert.equal((b.match(/- cron:/g)||[]).length,1);
assert.ok(b.includes('cron: "7 23 * * 1-5"'));
assert.doesNotMatch(b,/workflow_run:|Fenice World Terminal/);
const writer=split.split("\n  collect:\n")[1];
const engines=[...writer.matchAll(/^          node scripts\/run-([\w-]+)\.mjs$/gm)].map(m=>m[1]);
assert.deepEqual(engines,["regime-accuracy","horizon-split","horizon-shadow-evaluation","shadow-promotion-gate"]);
assert.match(yamlHeader(terminal), /Fenice Foundation/, "Terminal still reacts to Foundation");
assert.match(yamlHeader(paper), /cron: "35 16 \* \* 0,6"/, "PAPER audit schedule remains unchanged");
const campaign = JSON.parse(campaignText);
assert.equal(campaign?.liveTradingAllowed,false);
assert.equal(campaign?.baselineFingerprint?.complete,true);
assert.equal(campaign.baselineFingerprint.files.includes(".github/workflows/v7-horizon-shadow-evaluation.yml"),false,
  "This scheduling edit must stay outside the 92-file V6 fingerprint");
assert.match(shadow, /forwardOnly !== true/);
assert.match(shadow, /paperCertificationEvidenceMutationAllowed !== false/);
assert.match(shadow, /brokerSubmissionAllowed !== false/);
assert.match(shadow, /liveTradingAllowed !== false/);
console.log("Fenice V7 daily shadow schedule + PAPER isolation: PASS");
