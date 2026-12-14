import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {assessOneGlobalHourlyCiRecovery as gate,describePaperTrigger}
  from '../lib/trading/one-global-hourly-ci-recovery-window.mjs';

const date='2026-11-20T18:51:00.000Z';
const scheduledFrom=(upstreamName,time,upstreamEvent='schedule')=>gate({
  nowIso:time,workflowEvent:'workflow_run',upstreamName,upstreamEvent,
});
const scheduled=(time)=>scheduledFrom('Fenice Production CI',time);
const should=(time,expected,reason)=>{
  const x=scheduled(time);
  assert.equal(x.shouldInvoke,expected,time);
  assert.equal(x.reason,reason,time);
  assert.equal(x.isExchangeProof,false,'A clock window is never source evidence');
};
should('2026-11-20T18:51:00.000Z',true,'EU_POSTCLOSE_RECOVERY_WINDOW');
should('2026-11-20T19:52:00.000Z',true,'EU_POSTCLOSE_RECOVERY_WINDOW');
should('2026-11-20T20:52:00.000Z',false,'OUTSIDE_EXISTING_POSTCLOSE_WINDOWS');
should('2026-11-20T21:50:00.000Z',true,'US_POSTCLOSE_RECOVERY_WINDOW');
should('2026-11-20T23:55:00.000Z',true,'US_POSTCLOSE_RECOVERY_WINDOW');
should('2026-11-20T23:56:00.000Z',false,'OUTSIDE_EXISTING_POSTCLOSE_WINDOWS');
should('2026-07-20T16:52:00.000Z',true,'EU_POSTCLOSE_RECOVERY_WINDOW');
should('2026-07-20T18:52:00.000Z',true,'EU_POSTCLOSE_RECOVERY_WINDOW');
should('2026-07-20T19:52:00.000Z',false,'OUTSIDE_EXISTING_POSTCLOSE_WINDOWS');
should('2026-07-20T20:52:00.000Z',true,'US_POSTCLOSE_RECOVERY_WINDOW');
should('2026-11-21T18:51:00.000Z',false,'OUTSIDE_EXISTING_POSTCLOSE_WINDOWS');
should('2026-11-21T21:50:00.000Z',false,'OUTSIDE_EXISTING_POSTCLOSE_WINDOWS');
for(const [upstreamName,upstreamEvent] of [
  ['Fenice Production CI','push'],
  ['Fenice Production CI','pull_request'],
  ['Fake CI','schedule'],
  ['Fenice Production Ci','schedule'],
  ['Fenice Foundation','push'],
  ['Fenice Foundation','workflow_dispatch'],
  ['Fenice Foundation','pull_request'],
  ['Fenice ONE GLOBAL — Unified PAPER Evidence','push'],
  ['Fenice ONE GLOBAL — Unified PAPER Evidence','workflow_dispatch'],
  ['Fenice ONE GLOBAL — Unified PAPER Evidence','pull_request'],
  ['Fenice World Market Collection','push'],
  ['Fenice World Market Collection','workflow_run'],
  ['Fenice World Market Collection','workflow_dispatch'],
  ['Fenice World Market Collection','pull_request'],
  ['Fenice World Market Collectio','schedule'],
]){
  const result=gate({nowIso:date,workflowEvent:'workflow_run',upstreamName,upstreamEvent});
  assert.equal(result.shouldInvoke,false,'Untrusted hourly fallback must never invoke private PAPER');
}
for(const upstreamName of ['Fenice Foundation','Fenice ONE GLOBAL — Unified PAPER Evidence','Fenice World Market Collection']){
  for(const instant of [
    '2026-11-20T18:51:00.000Z','2026-11-20T21:50:00.000Z',
    '2026-07-20T16:52:00.000Z','2026-07-20T20:52:00.000Z',
  ])assert.equal(scheduledFrom(upstreamName,instant).shouldInvoke,true,upstreamName+' '+instant);
  for(const instant of [
    '2026-11-20T20:52:00.000Z','2026-11-20T23:56:00.000Z',
    '2026-11-21T21:50:00.000Z',
  ])assert.equal(scheduledFrom(upstreamName,instant).shouldInvoke,false,upstreamName+' '+instant);
}
for(const upstreamName of ['Fenice Production Deploy','Fenice World V7 EOD Research']){
  assert.equal(gate({nowIso:date,workflowEvent:'workflow_run',upstreamName}).shouldInvoke,true,
    'Original protected fallback must not regress');
}
for(const workflowEvent of ['schedule','workflow_dispatch']){
  assert.equal(gate({nowIso:date,workflowEvent}).shouldInvoke,true,
    'Original production triggers must not be altered');
}
assert.equal(gate({nowIso:date,workflowEvent:'pull_request'}).shouldInvoke,false);
for(const nowIso of ['2026-11-20','garbage','2026-11-20T18:51:00Z','2026-11-20T25:51:00.000Z'])
  assert.throws(()=>scheduled(nowIso),/CLOCK_INVALID/);

// A post-Terminal recovery is R2-only and cannot accept an unverified origin.
const terminal=(nowIso,upstreamEvent='workflow_run',terminalPublicationVerified=true)=>gate({
  nowIso,workflowEvent:'workflow_run',upstreamName:'Fenice World Terminal',upstreamEvent,terminalPublicationVerified,
});
for(const instant of ['2026-11-30T18:01:00.000Z','2026-07-20T16:52:00.000Z']){
  assert.deepEqual(terminal(instant),{shouldInvoke:true,reason:'EU_TERMINAL_PUBLICATION_RECOVERY',isExchangeProof:false});
}
for(const instant of ['2026-11-30T20:01:00.000Z','2026-11-30T21:50:00.000Z','2026-11-29T18:01:00.000Z']){
  assert.equal(terminal(instant).shouldInvoke,false);
}
for(const event of ['push','schedule','workflow_dispatch','pull_request'])
  assert.equal(terminal(date,event).shouldInvoke,false);
assert.equal(terminal(date,'workflow_run',false).shouldInvoke,false);

const yaml=readFileSync('.github/workflows/one-global-eod-private-paper.yml','utf8');
const header=yaml.split('\njobs:\n')[0];
const writer=yaml.split('\n  cloud-original-private-signal-cycle:\n')[1]
  ?.split(/\n  (?:cloud-|safe-)[a-z-]+:\n/)[0];
assert(writer,'Historical original journal read-only job must exist');
const r2Job=yaml.split('\n  cloud-r2-prospective-paper:\n')[1]?.split('\n  cloud-original-private-signal-cycle:\n')[0];
assert(r2Job,'R2 must report a distinct job result');
assert.match(r2Job,/FENICE_R2_PROSPECTIVE_ENABLED: "true"/);
assert.match(r2Job,/steps\.ci_recovery\.outputs\.should_invoke == 'true'/);
assert.match(r2Job,/scripts\/check-one-global-hourly-ci-recovery\.mjs/);
assert.match(r2Job,/id-token: write/);
assert.match(r2Job,/actions: read/);
assert(r2Job.includes("github.event.workflow_run.name == 'Fenice World Terminal' && github.event.workflow_run.event == 'workflow_run'"));
assert(r2Job.includes("if: github.event_name == 'workflow_run' && github.event.workflow_run.name == 'Fenice World Terminal'"));
assert(r2Job.includes('actions/runs/$TERMINAL_RUN_ID/attempts/1/jobs?per_page=100'));
assert(r2Job.includes('select(.name == "terminal" and .conclusion == "success")'));
assert(r2Job.includes('select(.conclusion == "success" and .status == "completed") | .name'));
assert(r2Job.includes('($steps | index("Commit terminal intelligence without touching PAPER state") != null) and'));
assert(r2Job.includes('($steps | index("Confirm scheduled Foundation Terminal publication for PAPER") != null)'));
for(const proof of ['.workflow.id == 320401895','.workflow_run | .workflow_id == 320401895',
  '.run_attempt == 1','/attempts/1/jobs?per_page=100','if $title == "Terminal Research R2" then',
  'Require R2 input for an R2-only Foundation run','Preserve the research-only publication result'])
  assert(r2Job.includes(proof),proof);
// Execute the actual workflow predicates against authentic-shaped and malformed fixtures.
const identityFilter=r2Job.match(/if ! jq -e --arg repo "\$GITHUB_REPOSITORY" '([\s\S]*?)' "\$GITHUB_EVENT_PATH"/)?.[1];
const jobsFilter=r2Job.match(/jq -r --arg title "\$title" --argjson run "\$TERMINAL_RUN_ID" '([\s\S]*?)' <<< "\$jobs_json"/)?.[1];
assert.ok(identityFilter&&jobsFilter,'Terminal provenance predicates must be executable');
const trustedRepo='romitoorazio/fenice-investment-system';
const terminalEvent={action:'completed',repository:{full_name:trustedRepo},
  workflow:{id:320401895,path:'.github/workflows/terminal.yml'},
  workflow_run:{workflow_id:320401895,name:'Fenice World Terminal',event:'workflow_run',
    run_attempt:1,status:'completed',conclusion:'success',head_branch:'main',
    head_repository:{full_name:trustedRepo},display_title:'Terminal Research R2'}};
const identityStatus=event=>spawnSync('jq',['-e','--arg','repo',trustedRepo,identityFilter],{
  input:JSON.stringify(event),encoding:'utf8'}).status;
assert.equal(identityStatus(terminalEvent),0);
for(const event of [{...terminalEvent,action:'requested'},{...terminalEvent,repository:{}},
  {...terminalEvent,workflow:{}},{...terminalEvent,workflow:{...terminalEvent.workflow,id:1}},
  {...terminalEvent,workflow:{...terminalEvent.workflow,path:'.github/workflows/other.yml'}},
  {...terminalEvent,workflow_run:{}},
  ...[{workflow_id:1},{run_attempt:2},{conclusion:'failure'},{head_branch:'other'},
    {event:'push'},{head_repository:{full_name:'other/repo'}}].map(delta=>({
      ...terminalEvent,workflow_run:{...terminalEvent.workflow_run,...delta}}))])
  assert.notEqual(identityStatus(event),0,JSON.stringify(event));
const r2Steps=['Require R2 input for an R2-only Foundation run','Preserve the research-only publication result'];
const legacySteps=['Commit terminal intelligence without touching PAPER state','Confirm scheduled Foundation Terminal publication for PAPER'];
const makeJobs=names=>({total_count:2,jobs:[{name:'foundation_execution'},{
  name:'terminal',run_id:42,status:'completed',conclusion:'success',
  steps:names.map(name=>({name,status:'completed',conclusion:'success'}))}]});
const verifiesJobs=(fixture,title='Terminal Research R2')=>{
  const result=spawnSync('jq',['-r','--arg','title',title,'--argjson','run','42',jobsFilter],{
    input:JSON.stringify(fixture),encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  return result.stdout.trim()==='true';
};
assert.equal(verifiesJobs(makeJobs(r2Steps)),true);
assert.equal(verifiesJobs(makeJobs(legacySteps),'Fenice World Terminal'),true);
assert.equal(verifiesJobs(makeJobs(legacySteps)),false);
assert.equal(verifiesJobs(makeJobs(r2Steps),'Fenice World Terminal'),false);
assert.equal(verifiesJobs(makeJobs([r2Steps[0]])),false);
assert.equal(verifiesJobs(makeJobs([...r2Steps,r2Steps[1]])),false);
const wrongRun=makeJobs(r2Steps);wrongRun.jobs[1].run_id=43;
assert.equal(verifiesJobs(wrongRun),false);
const skipped=makeJobs(r2Steps);skipped.jobs[1].steps[1].conclusion='skipped';
assert.equal(verifiesJobs(skipped),false);
// Exercise status independently of conclusion: incomplete steps must never authorize recovery.
for(const status of ['in_progress','queued']){
  const incomplete=makeJobs(r2Steps);
  incomplete.jobs[1].steps[1].status=status;
  assert.equal(incomplete.jobs[1].steps[1].conclusion,'success');
  assert.equal(verifiesJobs(incomplete),false,status);
}
assert(r2Job.includes('echo "verified=$verified" >> "$GITHUB_OUTPUT"'));
assert(r2Job.includes('[[ "$verified" == true || "$verified" == false ]]'));
assert(r2Job.includes("FENICE_TERMINAL_PUBLICATION_VERIFIED: ${{ steps.terminal_provenance.outputs.verified }}"));
assert.doesNotMatch(writer,/Fenice World Terminal/);
assert.match(r2Job,/github\.ref == 'refs\/heads\/main'/);
for(const trustedGate of [
  "github.event_name == 'schedule'",
  "github.event_name == 'workflow_dispatch'",
  "github.event_name == 'workflow_run' && github.event.workflow_run.conclusion == 'success'",
  "github.event.workflow_run.head_branch == 'main'",
  "github.event.workflow_run.head_repository.full_name == github.repository",
  "github.event.workflow_run.name == 'Fenice Production Deploy'",
  "github.event.workflow_run.name == 'Fenice World V7 EOD Research'",
  "github.event.workflow_run.name == 'Fenice Production CI'",
  "github.event.workflow_run.name == 'Fenice Foundation'",
  "github.event.workflow_run.name == 'Fenice ONE GLOBAL — Unified PAPER Evidence'",
  "github.event.workflow_run.name == 'Fenice World Market Collection'",
  "github.event.workflow_run.event == 'schedule'"
])assert(r2Job.includes(trustedGate),'Missing R2 trust gate: '+trustedGate);
assert.doesNotMatch(r2Job,/secrets\.|DIRECTA|continue-on-error/);
assert.match(writer,/^    if: github\.ref == 'refs\/heads\/main' && github\.event_name == 'workflow_dispatch' && inputs\.journal_status_read_only == true$/m);
assert.deepEqual([...writer.matchAll(/^[ \t]+run:[ \t]*(.*)$/gm)].map(([,command])=>command.trim()),['node scripts/invoke-one-global-private-status.mjs']);
assert.doesNotMatch(writer,/invoke-one-global-cloud-signal-cycle|FENICE_R2_PROSPECTIVE_ENABLED|continue-on-error|github\.event\.workflow_run|needs:/);

assert.match(header,/workflows: \["Fenice Production Deploy", "Fenice World V7 EOD Research", "Fenice Production CI", "Fenice Foundation", "Fenice ONE GLOBAL — Unified PAPER Evidence", "Fenice World Market Collection", "Fenice World Terminal"\]/);
const foundation=readFileSync('.github/workflows/autonomy.yml','utf8');
const unified=readFileSync('.github/workflows/fenice-unica-paper-cycle.yml','utf8');
const worldCollection=readFileSync('.github/workflows/world-market-collection.yml','utf8');
assert.match(foundation,/name: Fenice Foundation/);
assert.match(foundation,/- cron: "17 \*\/3 \* \* \*"/);
assert.match(unified,/name: Fenice ONE GLOBAL — Unified PAPER Evidence/);
assert.match(unified,/- cron: "25 22 \* \* \*"/);
assert.match(worldCollection,/name: Fenice World Market Collection/);
assert.match(worldCollection,/- cron: "23 \* \* \* \*"/);
assert.match(r2Job,/scripts\/check-one-global-hourly-ci-recovery\.mjs/);
assert.match(writer,/id-token: write/);
assert.doesNotMatch(writer,/secrets\.|ALPHA_VANTAGE_API_KEY|EODHD_API_TOKEN|DIRECTA/);
console.log('PASS active R2 recovery: trusted scheduled origins and exchange-local windows; historical Blob explicit read-only, no expanded windows.');

// Origin labels distinguish a first cron attempt from a rerun, without claiming upstream attempt or autonomy proof.
for(const [input,origin,kind] of [
  [{"workflowEvent":"schedule","runAttempt":"1"},"DIRECT_CRON","FIRST_ATTEMPT"],
  [{"workflowEvent":"schedule","runAttempt":"2"},"DIRECT_CRON","RERUN"],
  [{"workflowEvent":"workflow_dispatch","runAttempt":"1"},"MANUAL_DISPATCH","FIRST_ATTEMPT"],
  [{"workflowEvent":"workflow_run","upstreamName":"Fenice Production Deploy","runAttempt":"1"},"DEPLOYMENT_FALLBACK","FIRST_ATTEMPT"],
  [{"workflowEvent":"workflow_run","upstreamName":"Fenice Foundation","upstreamEvent":"schedule","runAttempt":"1"},"SCHEDULED_UPSTREAM_RECOVERY","FIRST_ATTEMPT"],
  [{"workflowEvent":"workflow_run","upstreamName":"Fenice Foundation","upstreamEvent":"push","runAttempt":"1"},"NON_SCHEDULED_UPSTREAM_FALLBACK","FIRST_ATTEMPT"],
  [{"workflowEvent":"workflow_run","upstreamName":"Fenice World Terminal","upstreamEvent":"workflow_run","terminalPublicationVerified":true,"runAttempt":"1"},"VERIFIED_TERMINAL_RECOVERY","FIRST_ATTEMPT"],
  [{"workflowEvent":"workflow_run","upstreamName":"Fenice World Terminal","upstreamEvent":"workflow_run","terminalPublicationVerified":false,"runAttempt":"1"},"UNVERIFIED_TERMINAL_RECOVERY","FIRST_ATTEMPT"],
  [{"workflowEvent":"schedule","runAttempt":"0"},"DIRECT_CRON","UNKNOWN"],
  [{"workflowEvent":"schedule","runAttempt":"9007199254740992"},"DIRECT_CRON","UNKNOWN"],
  [{"workflowEvent":"other"},"UNRECOGNIZED","UNKNOWN"],
]){
  const result=describePaperTrigger(input);
  assert.equal(result.triggerOrigin,origin);
  assert.equal(result.attemptKind,kind);
  assert.equal(result.upstreamAttemptVerified,false);
  assert.equal(result.provesAutonomy,false);
}
const preflight=readFileSync('scripts/check-one-global-hourly-ci-recovery.mjs','utf8');
assert.match(preflight,/runAttempt:process\.env\.GITHUB_RUN_ATTEMPT/);
assert.match(preflight,/\.\.\.origin,outcome:assessment\.reason/);
