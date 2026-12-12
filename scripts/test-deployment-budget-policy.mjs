import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const read = name => readFile(new URL("../.github/workflows/" + name, import.meta.url), "utf8");
const [foundation, ci, paper, engineering, redundantFoundation, dataLab, release] = await Promise.all([
  read("autonomy.yml"), read("ci.yml"), read("paper-validation.yml"),
  read("engineering-validation-evidence.yml"), read("fenice-x.yml"),
  read("market-data-validation-lab.yml"), read("vercel-deploy.yml"),
]);
const header = source => source.split(/\npermissions:\s*\n/)[0];

// Only *non-fingerprinted* workflows can change during the live PAPER V6 window.
assert.ok(header(foundation).includes('cron: "17 */3 * * *"'));
assert.ok(header(foundation).includes('cron: "37 5 * * *"'));
assert.ok(!header(foundation).includes('cron: "17 * * * *"'));
const backupCron = "47 1,4,7,10,13,16,19,22 * * *";
assert.equal((header(foundation).match(/- cron:/g)||[]).length,3,"only one bounded backup schedule");
assert.ok(header(foundation).includes('cron: "'+backupCron+'"'));
assert.ok(foundation.includes("github.event.schedule == '"+backupCron+"'"));
const publisherGate=foundation.split("- name: Mint scoped Fenice Publisher token")[1].split("id: publisher-token")[0];
assert.ok(publisherGate.includes("!(github.event_name == 'schedule' && (vars.FENICE_FOUNDATION_RESEARCH_R2_ONLY_ENABLED == 'true' || github.event.schedule == '47 1,4,7,10,13,16,19,22 * * *'))"));
const collectHeader=foundation.split("jobs:\n  collect:\n")[1].split("    permissions:")[0];
assert.ok(collectHeader.includes("if: github.event_name != 'schedule' || github.event.schedule != '47 1,4,7,10,13,16,19,22 * * *' || (vars.FENICE_RESEARCH_SHADOW_ENABLED == 'true' && vars.FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED == 'true')"));
assert.ok(foundation.includes("FOUNDATION_R2_ONLY: ${{ vars.FENICE_FOUNDATION_RESEARCH_R2_ONLY_ENABLED == 'true' || (github.event_name == 'schedule' && github.event.schedule == '"+backupCron+"') }}"));
const publication=foundation.split("- name: Commit data history without touching PAPER state")[1];
assert.ok(publication.indexOf("FOUNDATION_LEGACY_PUBLICATION_NOT_ATTEMPTED")>=0);
assert.ok(publication.indexOf("FOUNDATION_LEGACY_PUBLICATION_NOT_ATTEMPTED")<publication.indexOf("verify-and-stage"));
assert.ok(publication.indexOf("FOUNDATION_R2_ONLY_UNCONFIRMED")<publication.indexOf("verify-and-stage"));
assert.ok(foundation.includes("FOUNDATION_R2_ONLY_UNCONFIRMED"));
assert.ok(foundation.includes("vars.FENICE_RESEARCH_SHADOW_ENABLED == 'true' && github.event_name == 'schedule'"));
assert.ok(header(ci).includes('cron: "47 * * * *"'), "Frozen CI schedule must be unchanged");
assert.ok(header(ci).includes('"data/history/**"'));
assert.ok(!header(ci).includes('"data/**"'));
assert.ok(header(ci).includes("pull_request:"));
assert.ok(header(ci).includes("push:"));
assert.ok(header(paper).includes('cron: "35 16 * * 0,6"'));

// Fenice X invokes the same npm foundation job; repeated scheduled runs
// double provider requests, compete for writer locks, and add data commits.
// Keep manual disaster-recovery entrypoint, not another automatic collector.
assert.match(header(redundantFoundation), /workflow_dispatch:/);
assert.doesNotMatch(header(redundantFoundation), /(?:^|\n)  schedule:/);
assert.doesNotMatch(header(redundantFoundation), /(?:^|\n)  push:/);
assert.match(redundantFoundation, /run: npm run foundation/);
assert.match(foundation, /run: npm run foundation/);

// Audit observation remains available after scheduled Intelligence Quality,
// by operator dispatch and as a regression on lab-code changes.
assert.match(header(dataLab), /workflows: \[Fenice Intelligence Quality\]/);
assert.doesNotMatch(header(dataLab), /workflows:.*Fenice Foundation/);
assert.match(header(dataLab), /workflow_dispatch:/);
assert.match(header(dataLab), /pull_request:/);
assert.match(dataLab, /run: node scripts\/run-market-data-validation-lab\.mjs/);

assert.match(engineering, /Skip repeated evidence commits for unchanged tested code/);
assert.match(engineering, /node scripts\/decide-engineering-evidence-publication\.mjs/);
const evidencePublicationGate = "if: steps.applicability.outputs.eligible == 'true' && steps.publication.outputs.publish == 'true'";
const evidencePublicationSteps = [
  "Write fail-closed engineering evidence",
  "Archive generated engineering evidence for protected handoff",
  "Stage evidence-only branch for protected review",
];
for (const name of evidencePublicationSteps) {
  assert.ok(engineering.includes("- name: " + name + "\n        " + evidencePublicationGate),
    name + " must require both eligibility and publication authorization");
}
assert.equal((engineering.match(/steps\.publication\.outputs\.publish == 'true'/g) || []).length,
  evidencePublicationSteps.length, "Every publication-gated step must be explicitly audited");
assert.match(engineering, /Confirm tested code still matches main/);
assert.match(engineering, /git merge-base --is-ancestor "\$TESTED_SHA" HEAD/);
assert.ok(!/ignoreCommand|commandForIgnoringBuildStep/.test(foundation + ci + engineering),
  "Ignored Vercel builds still consume deployment quota");

const releaseContinuationLines = release.split("\n").filter(line => /\\+$/.test(line));
assert(releaseContinuationLines.length > 0, "guarded release retains multiline shell commands");
assert(releaseContinuationLines.every(line => (line.match(/\\+$/) || [""])[0].length === 1),
  "double-escaped shell line continuation corrupts curl headers and Vercel URL");
const shellBlocks=[...release.matchAll(/^        run: \|\n((?:          [^\n]*(?:\n|$)|\n)*)/gm)];
assert(shellBlocks.length>0,"Release must expose reviewable shell steps");
for(const [,block] of shellBlocks){
  const parsed=spawnSync("bash",["-n"],{input:block.split("\n").map(line=>line.startsWith("          ")?line.slice(10):line).join("\n"),encoding:"utf8"});
  assert.equal(parsed.status,0,parsed.stderr);
}
assert.match(release, /gitSource:[\s\S]*?sha: \$sha/,
  "production deployment must remain bound to an exact Git commit SHA");
assert.match(release, /This exact main SHA already has a READY production deployment/,
  "duplicate deployments must still be prevented");
assert.match(release, /Manual dispatch is dry-run only/,
  "manual bypass of the guarded deployment request must remain disabled");
assert.match(release, /Verify production alias points to the new Fenice deployment/,
  "deployment must verify that production alias reaches the exact created deployment");
assert.match(release, /liveTradingReleased == false/,
  "public read-only broker safety contract must remain enforced");

assert.match(release, /^  checks: read$/m,
  "production job must read GitHub checks using a least-privilege Actions token");
assert.match(release, /Require green GitHub Actions checks for this exact release SHA/);
assert.match(release, /git rev-parse HEAD/);
assert.match(release, /gh api -H "Accept: application\/vnd\.github\+json"/);
assert.match(release, /node scripts\/verify-production-ci-before-deploy\.mjs/);
const guardedNames=[
  "Require Vercel token",
  "Skip duplicate production deployment for an already READY commit",
  "Create exact Fenice production deployment through Vercel API",
  "Wait for Fenice deployment to become READY",
  "Verify production alias points to the new Fenice deployment",
  "Verify current broker read-only production endpoint",
];
for(const name of guardedNames){
  const required = "- name: " + name + "\n        if: steps.request.outputs.execute == 'true' && steps.ci_guard.outputs.authorized == 'true'";
  assert.ok(release.includes(required),
    name + " must not run unless the exact main SHA passed CI");
}

const checkFailureHelper = await readFile(new URL("./release-checks-failed.mjs", import.meta.url), "utf8");
assert.match(checkFailureHelper, /REQUIRED_FENICE_CHECKS/, "Only tracked checks may stop the release");
assert.match(release, /for attempt in \$\(seq 1 24\)/, "bounded same-SHA polling required");
assert.match(release, /node scripts\/release-checks-failed\.mjs/, "failed exact SHA CI must stop polling");
const realSha="a".repeat(40);
const checkNames=[
  "quality","protect-paper-core","paper-evidence-state",
  "terminal-research-safety","continuity-safety",
  "global-market-session-safety","no-auto-renewal","offline-contract",
  "one-global-eod-regression",
];
const checkedAt=new Date(Date.now()-60_000).toISOString();
const sampleChecks=(sha=realSha)=>({
  total_count:checkNames.length,
  check_runs:checkNames.map((name,id)=>({
    name, id:id+1, head_sha:sha, app:{slug:"github-actions"},
    completed_at:checkedAt,status:"completed",conclusion:"success",
  })),
});
const verify=(payload,sha=realSha)=>{
  const test=spawnSync("node",["scripts/verify-production-ci-before-deploy.mjs"],{
    encoding:"utf8",input:JSON.stringify(payload),env:{...process.env,GITHUB_SHA:sha},
  });
  assert.equal(test.status,0,test.stderr);
  return test.stdout.trim();
};
assert.equal(verify(sampleChecks()),"authorized=true","fully checked exact SHA is release eligible");
assert.equal(verify(sampleChecks("b".repeat(40))),"authorized=false","checks from other commit cannot qualify");
assert.equal(verify({...sampleChecks(),check_runs:sampleChecks().check_runs.slice(0,-1)}),"authorized=false",
  "partially checked SHA cannot qualify");
const failed=sampleChecks();
failed.check_runs[0].conclusion="failure";
assert.equal(verify(failed),"authorized=false","failed quality check blocks release");
const forged=sampleChecks();
forged.check_runs[0].app.slug="untrusted-app";
assert.equal(verify(forged),"authorized=false","third party cannot forge workflow checks");
const stale=sampleChecks();
stale.check_runs[0].completed_at=new Date(Date.now()+86400000).toISOString();
assert.equal(verify(stale),"authorized=false","future check timestamp cannot qualify");
const rerun=sampleChecks();
rerun.total_count=checkNames.length+1;
rerun.check_runs.push({...rerun.check_runs[0],id:999,conclusion:"failure",
  completed_at:new Date(Date.now()-20000).toISOString()});
assert.equal(verify(rerun),"authorized=false","new failed CI rerun invalidates old success");
const skipDuplicate=sampleChecks();
skipDuplicate.total_count=checkNames.length+1;
skipDuplicate.check_runs.push({...skipDuplicate.check_runs.at(-1),id:1001,conclusion:"skipped",
  completed_at:new Date(Date.now()-20_000).toISOString()});
assert.equal(verify(skipDuplicate),"authorized=true",
  "new workflow_run skipped duplicate cannot hide a green exact-SHA push regression");
const onlySkipped=sampleChecks();
onlySkipped.check_runs.at(-1).conclusion="skipped";
assert.equal(verify(onlySkipped),"authorized=false",
  "a required job that never ran cannot authorize production");
const failedThenSkipped=sampleChecks();
failedThenSkipped.total_count=checkNames.length+2;
failedThenSkipped.check_runs.push({...failedThenSkipped.check_runs.at(-1),id:1002,conclusion:"failure",
  completed_at:new Date(Date.now()-30_000).toISOString()});
failedThenSkipped.check_runs.push({...failedThenSkipped.check_runs.at(-1),id:1003,conclusion:"skipped",
  completed_at:new Date(Date.now()-20_000).toISOString()});
assert.equal(verify(failedThenSkipped),"authorized=false",
  "skipped duplicates cannot conceal a newer failed exact-SHA regression");
assert.equal(verify({check_runs:[],total_count:0}),"authorized=false","data-only commit has no checks");
assert.equal(verify(sampleChecks(),"INVALID_SHA"),"authorized=false","invalid SHA blocks release");
const invalidPayload=spawnSync("node",["scripts/verify-production-ci-before-deploy.mjs"],{
  input:"{bad-json",encoding:"utf8",env:{...process.env,GITHUB_SHA:realSha}});
assert.equal(invalidPayload.status,0);
assert.equal(invalidPayload.stdout.trim(),"authorized=false","malformed response never deploys");

// Execute the exact production triage filter, not a duplicated implementation.
const triage=engineering.split("\n  triage_failed_ci:")[1];
assert.ok(triage,"CI failure triage must exist");
assert.match(triage,/actions: read/);
assert.match(triage,/contents: read/);
assert.doesNotMatch(triage,/uses: actions\/checkout|contents: write|actions: write|VERCEL_TOKEN|OPENAI_API_KEY/);
assert.match(triage,/head_repository\.full_name == github\.repository/);
assert.match(triage,/head_branch == 'main'/);
assert.match(triage,/attempts\/\$RUN_ATTEMPT\/jobs/);
const triageShell=triage.match(/run: \|\n([\s\S]+)$/)?.[1];
assert.ok(triageShell);
const syntax=spawnSync("bash",["-n"],{input:triageShell,encoding:"utf8"});
assert.equal(syntax.status,0,syntax.stderr);
const filter=triage.match(/jq -e '([\s\S]+?)' > "\$RUNNER_TEMP\/fenice-ci-failure\.json"/)?.[1];
assert.ok(filter,"exact jq filter must be executable");
const runFilter=payload=>spawnSync("jq",["-e",filter],{input:JSON.stringify(payload),encoding:"utf8"});
const failJob={id:21,conclusion:"failure",name:"UNTRUSTED_NAME",steps:[{number:1,conclusion:"success"},{number:2,conclusion:"failure",name:"UNTRUSTED_STEP"}]};
const timeoutJob={id:22,conclusion:"timed_out",steps:[]};
const valid=runFilter([{jobs:[{id:20,conclusion:"success"},failJob]},{jobs:[timeoutJob]}]);
assert.equal(valid.status,0,valid.stderr);
assert.deepEqual(JSON.parse(valid.stdout),[{jobId:21,conclusion:"failure",failedSteps:[{number:2,conclusion:"failure"}]},{jobId:22,conclusion:"timed_out",failedSteps:[]}]);
for(const payload of [[],[{}],[{jobs:[]}],[{jobs:[{id:1,conclusion:"success"}]}],
  [{jobs:[{...failJob,id:null}]}],[{jobs:[{...failJob,id:1.5}]}],
  [{jobs:[{...failJob,steps:{}}]}],[{jobs:[{...failJob,steps:[{number:0,conclusion:"failure"}]}]}],
  [{jobs:[{...failJob,steps:[{number:"2",conclusion:"failure"}]}]}]]) {
  assert.notEqual(runFilter(payload).status,0,"invalid incident evidence must fail closed");
}
console.log("Fenice exact CI incident filter: PASS (10 cases; no untrusted names or write authority)");
console.log("Fenice Vercel deployment throttling and exact-CI gate: PASS");
