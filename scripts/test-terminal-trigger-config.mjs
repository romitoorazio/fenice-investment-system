import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const workflow = readFileSync(".github/workflows/terminal.yml", "utf8");

assert.match(
  workflow,
  /workflow_run:\n\s+workflows: \["Fenice Foundation"\]\n\s+types: \[completed\]\n\s+branches: \[main\]/,
  "World Terminal must refresh after a successful Foundation workflow",
);
// A successful workflow conclusion alone is not proof of collection.
const preflight=workflow.split("  foundation_execution:\n")[1].split("\n  terminal:\n")[0];
const canonicalConditions=[
  "github.event_name == 'workflow_run'",
  "github.event.workflow_run.name == 'Fenice Foundation'",
  "github.event.workflow_run.workflow_id == 312466084",
  "github.event.workflow.id == 312466084",
  "github.event.workflow.path == '.github/workflows/autonomy.yml'",
  "github.event.workflow_run.conclusion == 'success'",
  "github.event.workflow_run.head_branch == 'main'",
  "github.event.workflow_run.head_repository.full_name == github.repository",
];
const preflightCondition=preflight.match(/\n    if: >-\n([\s\S]*?)\n    permissions:/)?.[1];
assert.ok(preflightCondition);
assert.equal(preflightCondition.trim().replace(/\s+/g," "),canonicalConditions.join(" && "));
assert.match(preflight,/github\.event\.workflow_run\.head_repository\.full_name == github\.repository/);
assert.match(preflight,/permissions:\n\s+contents: read\n\s+actions: read/);
assert.doesNotMatch(preflight,/contents: write|pull-requests: write|secrets\.|create-github-app-token/);
const writerHeader=workflow.split("\n  terminal:\n")[1].split("\n    steps:")[0];
assert.match(writerHeader,/needs: foundation_execution/);
assert.match(writerHeader,/always\(\) && !cancelled\(\)/);
assert.match(writerHeader,/github\.event_name != 'workflow_run' && needs\.foundation_execution\.result == 'skipped'/);
assert.match(writerHeader,/github\.event_name == 'workflow_run' && needs\.foundation_execution\.result == 'success' &&\s+needs\.foundation_execution\.outputs\.eligible == 'true'/);
assert.match(writerHeader,/concurrency:\n\s+group: fenice-world-terminal-writer/);
assert.doesNotMatch(workflow,/^concurrency:/m,"ineligible upstream events must not enter the writer queue");

const gate=preflight.split("        run: |\n")[1].split("\n").map(line=>line.slice(10)).join("\n");
assert.match(gate,/attempts\/\$UPSTREAM_RUN_ATTEMPT\/jobs/);
const dir=mkdtempSync(join(tmpdir(),"fenice-foundation-gate-"));
try {
  const output=join(dir,"output");
  const apiCalled=join(dir,"api-called");
  const collect={name:"collect",run_id:42,status:"completed",conclusion:"success",
    steps:[{name:"Collect and validate sources",status:"completed",conclusion:"success"}]};
  const payload=jobs=>({total_count:jobs.length,jobs});
  const run=(fixture,apiFail=false,attempt="2",runId="42")=>{
    writeFileSync(output,"");
    writeFileSync(apiCalled,"");
    const result=spawnSync("bash",["-c",
      'gh() { printf "called" >> "$API_CALLED"; [[ "$1" == api && "$2" == "repos/test/repo/actions/runs/42/attempts/2/jobs?per_page=100" ]] || return 2; [[ "$API_FAIL" != true ]] || return 1; printf "%s" "$FIXTURE"; }\n'+gate
    ],{encoding:"utf8",env:{...process.env,GITHUB_REPOSITORY:"test/repo",GITHUB_OUTPUT:output,
      UPSTREAM_RUN_ID:runId,UPSTREAM_RUN_ATTEMPT:attempt,FIXTURE:JSON.stringify(fixture),API_FAIL:String(apiFail),API_CALLED:apiCalled}});
    assert.ifError(result.error);
    return {status:result.status,output:readFileSync(output,"utf8"),apiCalled:readFileSync(apiCalled,"utf8")};
  };
  assert.deepEqual(run(payload([collect])),{status:0,output:"eligible=true\nresearch_r2=false\n",apiCalled:"called"});
  const r2Proof={name:"Confirm scheduled Foundation research R2 publication",status:"completed",conclusion:"success"};
  assert.deepEqual(run(payload([{...collect,steps:[...collect.steps,r2Proof]}])),
    {status:0,output:"eligible=true\nresearch_r2=true\n",apiCalled:"called"});
  assert.notEqual(run(payload([{...collect,steps:[...collect.steps,r2Proof,r2Proof]}])).status,0);
  assert.deepEqual(run(payload([{...collect,conclusion:"skipped",steps:[]}])),{status:0,output:"eligible=false\n",apiCalled:"called"});
  for(const fixture of [payload([]),payload([collect,collect]),payload([{...collect,run_id:43}]),
    payload([{...collect,status:"in_progress"}]),payload([{...collect,conclusion:"failure"}]),
    payload([{...collect,steps:[]}]),payload([{...collect,steps:[{...collect.steps[0],conclusion:"skipped"}]}]),
    {total_count:2,jobs:[collect]},{}]) {
    const result=run(fixture);
    assert.notEqual(result.status,0);
    assert.equal(result.output,"");
  }
  const apiFailure=run(payload([collect]),true);
  assert.notEqual(apiFailure.status,0);
  assert.equal(apiFailure.output,"");
  assert.equal(apiFailure.apiCalled,"called");
  // Assert rejection happens before ANY API request, not merely in the mock.
  for(const invalid of ["0","-1","abc","","42/43"]){
    for(const result of [run(payload([collect]),false,invalid),run(payload([collect]),false,"2",invalid)]){
      assert.notEqual(result.status,0);
      assert.equal(result.output,"");
      assert.equal(result.apiCalled,"","invalid upstream identifier must be rejected before gh");
    }
  }
} finally {rmSync(dir,{recursive:true,force:true});}

assert.doesNotMatch(
  workflow,
  /^  schedule:/m,
  "World Terminal must not schedule a second refresh independently of Foundation",
);

const pushPaths = workflow.match(/  push:\n[\s\S]*?    paths:\n([\s\S]*?)\n\npermissions:/)?.[1] ?? "";
assert.ok(pushPaths, "terminal push path configuration must remain present");
assert.doesNotMatch(
  pushPaths,
  /data\/(?:fundamental-research|global-source-health)\.json/,
  "Only the canonical Foundation snapshot, not companion source files, may trigger Terminal",
);
assert.match(pushPaths, /scripts\/run-terminal-engine\.mjs/, "terminal code changes must still trigger validation");
assert.match(pushPaths, /data\/latest-snapshot\.json/, "reviewed Foundation publication on main must wake Terminal");
assert.equal([...pushPaths.matchAll(/data\/latest-snapshot\.json/g)].length,1,"one canonical Foundation publication trigger");
assert.doesNotMatch(pushPaths,/data\/investment-committee\.json|data\/terminal-intelligence\.json/,"Terminal publication cannot recursively wake itself");
assert.doesNotMatch(pushPaths,/data\/one-global-forward-research-ledger\.json/,
  "Appending a research observation must not recursively re-dispatch the Terminal");
assert.match(
  workflow,
  /Verify Foundation-to-Terminal trigger is not duplicated\n\s+run: node scripts\/test-terminal-trigger-config\.mjs/,
  "the trigger regression must run inside World Terminal",
);

// After a confirmed production cancellation of a pending Terminal run,
// prevent unrelated data writers from evicting its queued refresh.
assert.match(workflow,/concurrency:\n\s+group: fenice-world-terminal-writer\n\s+cancel-in-progress: false/,
  "World Terminal must own a dedicated non-cancelling queue");
assert.doesNotMatch(workflow,/\s+group: fenice-data-writer\n/,
  "Shared data-bot concurrency can starve Terminal of fresh snapshots");
// Exact-main and unique protected data branch; no stale overwrite or direct push.
assert.match(workflow,/ref: \$\{\{ github\.sha \}\}/);
assert.match(workflow,/Require exact current main before Terminal generation/);
assert.match(workflow,/branch="data\/terminal-handoff-\$GITHUB_RUN_ID-\$GITHUB_RUN_ATTEMPT"/);
assert.match(workflow,/git push origin "HEAD:refs\/heads\/\$branch"/);
assert.doesNotMatch(workflow,/git push origin ["']?HEAD:(?:refs\/heads\/)?main["']?|git reset --hard|--force/);
const stage=workflow.indexOf('Stage bounded Terminal research handoff');
const retain=workflow.indexOf('Retain verified Terminal handoff before publication');
const publish=workflow.indexOf('Commit terminal intelligence without touching PAPER state');
assert.ok(stage>=0&&retain>stage&&publish>retain);
const writer=workflow.slice(publish,workflow.indexOf('- name: Preserve the research-only publication result',publish));
assert.match(writer,/verify-and-stage/);
assert.match(writer,/TERMINAL_PROTECTED_PUBLICATION_PENDING[\s\S]*exit 1\s*$/);
const guards=[...writer.matchAll(/git ls-remote origin refs\/heads\/main/g)].map(x=>x.index);
assert.equal(guards.length,3);
assert.ok(guards[0]<writer.indexOf('verify-and-stage')&&guards[1]>writer.indexOf('verify-and-stage')&&guards[1]<writer.indexOf('git push origin')&&guards[2]>writer.indexOf('git push origin'));
assert.match(writer,/TERMINAL_HANDOFF_STALE_AFTER_PUSH/);

const publication=workflow.split("- name: Confirm scheduled Foundation Terminal publication for PAPER")[1];
assert.ok(publication,"post-publication scheduled provenance marker must exist");
const requiredConditions=[
  "github.event_name == 'workflow_run'",
  "github.event.workflow_run.name == 'Fenice Foundation'",
  "github.event.workflow_run.event == 'schedule'",
  "github.event.workflow_run.conclusion == 'success'",
  "github.event.workflow_run.head_branch == 'main'",
  "github.event.workflow_run.head_repository.full_name == github.repository",
  "steps.foundation_input.outcome == 'skipped'",
];
const publicationGuard=publication.match(/\n\s+if: >-\n([\s\S]*?)\n\s+run:/)?.[1];
assert.ok(publicationGuard,"publication guard must exist");
assert.equal(publicationGuard.trim().replace(/\s+/g," "),requiredConditions.join(" && "));
const commitIndex=workflow.indexOf("- name: Commit terminal intelligence without touching PAPER state");
assert.ok(commitIndex>=0 && workflow.indexOf("- name: Confirm scheduled Foundation Terminal publication for PAPER")>commitIndex);
console.log("World Terminal trigger deduplication tests: PASS");
