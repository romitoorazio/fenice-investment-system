import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildRegimeAccuracyLedger} from '../lib/intelligence/regime-accuracy.mjs';
import {regimeReport} from './run-regime-accuracy.mjs';
import {shadowReport} from './run-horizon-shadow-evaluation.mjs';
import {buildV7HorizonSplit} from '../lib/intelligence/horizon-split.mjs';
import {updateForwardShadowLedger} from '../lib/intelligence/horizon-shadow-evaluator.mjs';
import {buildShadowPromotionGate} from '../lib/intelligence/shadow-promotion-gate.mjs';
import {classifyWorkflowText} from './audit-github-main-writers.mjs';
const workflow=readFileSync(new URL('../.github/workflows/v7-horizon-split.yml',import.meta.url),'utf8');
assert.equal(classifyWorkflowText(workflow).directMainPush.length,0);
assert.match(workflow,/permissions:\n  contents: read/);
assert.match(workflow,/collect:\n[\s\S]*?permissions:\n      contents: write\n      pull-requests: read/);
assert.match(workflow,/branch="data\/v7-horizon-\$GITHUB_RUN_ID-\$GITHUB_RUN_ATTEMPT"/);
assert.match(workflow,/git push origin "HEAD:refs\/heads\/\$branch"/);
assert.match(workflow,/git diff --cached --name-only/);
assert.match(workflow,/git diff-tree --no-commit-id --name-only -r HEAD/);
assert.match(workflow,/gh pr create --repo "\$GITHUB_REPOSITORY" --base main --head "\$branch"/);
// Allow exactly one push command with the expected destination and no extra flags.
function assertPublicationPolicy(source){
  assert.doesNotMatch(source,/\bgh\s+pr\s+merge\b/);
  const pushes=source.split(/\r?\n/).map(line=>line.trim()).filter(line=>
    !line.startsWith('#')&&/\bgit(?:[ \t]+-[^\r\n]*?)?[ \t]+push\b/.test(line));
  assert.deepEqual(pushes,['git push origin "HEAD:refs/heads/$branch"']);
  const archive=source.indexOf('- name: Retain recovery copy before protected publication');
  const push=source.indexOf('git push origin "HEAD:refs/heads/$branch"');
  assert.ok(archive>=0&&push>archive,'recovery step must exist before push');
}
assertPublicationPolicy(workflow);
for(const replacement of ['git push -f origin "HEAD:refs/heads/$branch"',
  'git push --force-with-lease origin "HEAD:refs/heads/$branch"',
  'git -c advice.detachedHead=false push -f origin "HEAD:refs/heads/$branch"',
  'git push origin "+HEAD:refs/heads/$branch"']){
  assert.throws(()=>assertPublicationPolicy(workflow.replace('git push origin "HEAD:refs/heads/$branch"',replacement)));
}
assert.throws(()=>assertPublicationPolicy(workflow.replace('- name: Retain recovery copy before protected publication','- name: Removed archive')));
assert.match(workflow,/Approve any waiting Actions runs before merging/);
assert.match(workflow,/V7_HORIZON_CI_APPROVAL_REQUIRED/);
assert.match(workflow,/V7_HORIZON_PROTECTED_PUBLICATION_PENDING/);
assert.match(workflow,/gh pr create[\s\S]*gh pr view[\s\S]*\.headRefOid==\$head/);
assert.match(workflow,/pending=true[\s\S]*pending == 'false'[\s\S]*run-regime-accuracy/);
assert.doesNotMatch(workflow,/^  workflow_run:/m);
assert.match(workflow,/test "\$\(git ls-remote origin refs\/heads\/main \| cut -f1\)" = "\$GITHUB_SHA"/);
const mint=workflow.indexOf('- name: Mint scoped Fenice Publisher token');
assert.ok(mint>workflow.indexOf('uses: actions/upload-artifact@v4'));
assert.ok(mint<workflow.indexOf('gh pr create'));
assert.match(workflow,/permission-contents: read\n          permission-pull-requests: write/);
assert.ok(workflow.includes("if: steps.stage.outputs.changed == 'true' && github.ref == 'refs/heads/main' && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || github.event_name == 'push')"));
assert.ok(workflow.slice(mint).includes('GH_TOKEN: ${{ steps.publisher-token.outputs.token }}'));
assert.ok(!workflow.slice(mint).includes('GH_TOKEN: ${{ github.token }}'));
assert.match(workflow,/--stage[\s\S]*upload-artifact@v4[\s\S]*--verify-index[\s\S]*git push/);
console.log('V7 Horizon protected publication policy: PASS');

// The writer runs the same policy with explicit staging/readback modes.
// These are the only six files any run is permitted to change.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const names=['v7-regime-accuracy','v7-regime-accuracy-ledger','v7-horizon-split',
  'v7-horizon-shadow-evaluation','v7-horizon-shadow-evaluation-ledger','v7-shadow-promotion-gate'];
const paths=names.map(n=>'data/'+n+'.json');
const git=(...args)=>execFileSync('git',args,{maxBuffer:24*1024*1024});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const off=(record,keys)=>{for(const key of keys)assert.equal(record?.[key],false,key);};
const noExecution=['executionEligible','paperCertificationEligible','brokerSubmissionAllowed','liveTradingAllowed'];
const noWrites=['queueWritesAllowed','paperCertificationEvidenceMutationAllowed','brokerSubmissionAllowed','liveTradingAllowed'];
// Regime history is derived: a later valid snapshot on the same UTC day
// legitimately revises that day and any checkpoint referring to it.
function committeeHistory(){
  return git('ls-files','-z','--','data/committee-history/*.json').toString().split('\0').filter(Boolean)
    .sort().map(path=>JSON.parse(readFileSync(path)))
    .filter(row=>row?.generatedAt&&Array.isArray(row.allDecisions));
}
function checkRegime(ledger,base,history){
  const derived=buildRegimeAccuracyLedger(history);
  assert.deepEqual(ledger.records,derived.records);
  assert.equal(ledger.recordCount,derived.recordCount);
  assert.deepEqual(ledger.methodology,derived.methodology);
  assert.equal(base.recordCount,base.records.length);
  const versions=new Map(ledger.records.map(row=>[row.observationDate,Date.parse(row.createdAt)]));
  for(const old of base.records)
    assert.ok(versions.get(old.observationDate)>=Date.parse(old.createdAt),'lost or regressed regime day');
}
// Forward observations keep immutable identities and measured checkpoints.
function checkHistory(ledger,base){
  assert.ok(Array.isArray(ledger.records)&&Array.isArray(base.records));
  assert.equal(ledger.recordCount,ledger.records.length);
  assert.equal(base.recordCount,base.records.length);
  const rows=new Map();
  for(const row of ledger.records){
    assert.ok(typeof row.id==='string'&&row.id.length&&!rows.has(row.id));
    assert.equal(row.researchOnly,true);
    off(row,noExecution);
    rows.set(row.id,row);
  }
  for(const prior of base.records){
    const row=rows.get(prior.id);
    assert.ok(row,'previous observation lost');
    for(const field of ['createdAt','observationDate','regime','referenceBenchmarks','symbol','referencePrice','currency'])
      assert.deepEqual(row[field],prior[field]);
    for(const [key,value] of Object.entries(prior.checkpoints))assert.deepEqual(row.checkpoints[key],value);
  }
}
// Compare the complete serialized outputs, including new observations, all
// checkpoints, statistics, scorecards and benchmark pairs. No network calls.
function replay(files,baseline,committee,decisionOutcomes,history){
  const [regime,days,split,report,ledger,gate]=files;
  let previous=0;
  for(const item of [days,regime,split,ledger,report,gate]){
    const ms=Date.parse(item.generatedAt);
    assert.ok(ms>=previous&&ms<=Date.now()&&new Date(ms).toISOString()===item.generatedAt,'invalid generation order');
    previous=ms;
  }
  for(const [i,item] of files.entries())assert.ok(Date.parse(item.generatedAt)>=Date.parse(baseline[i].generatedAt),'generation regressed');
  const equal=(actual,expected)=>assert.deepEqual(actual,JSON.parse(JSON.stringify(expected)));
  const derived=buildRegimeAccuracyLedger(history);
  equal(days,{...derived,generatedAt:days.generatedAt});
  equal(regime,regimeReport(derived,new Date(regime.generatedAt)));
  equal(split,{...buildV7HorizonSplit({committee,decisionOutcomes,regimeAccuracy:regime}),generatedAt:split.generatedAt});
  const now=new Date(ledger.generatedAt);
  const forward=updateForwardShadowLedger(baseline[4],{horizonReport:split,committee},{now});
  equal(ledger,forward);
  equal(report,shadowReport(forward,now));
  equal(gate,buildShadowPromotionGate(report,{now:new Date(gate.generatedAt)}));
}
function checkSet(files,baseline,committee){
  const [regime,days,split,report,ledger,gate]=files;
  for(const item of [regime,days])off(item.isolation,[...noExecution,'modifiesV6DecisionLedger']);
  assert.equal(regime.methodology.feedsV6CalibrationPolicy,false);
  assert.equal(regime.current.validRegimeDays,days.recordCount);
  const history=committeeHistory();
  replay(files,baseline,committee,JSON.parse(readFileSync('data/v7-decision-outcomes.json')),history);
  checkRegime(days,baseline[1],history);
  checkHistory(ledger,baseline[4]);
  for(const item of [split,report,gate]){
    assert.equal(item.safety.diagnosticOnly,true);
    off(item.safety,[...noWrites,'modifiesV6DecisionPolicy','feedsProposalReadiness']);
  }
  assert.ok(Array.isArray(split.rows)&&split.candidateCount===split.rows.length);
  for(const row of split.rows){
    assert.equal(row.safety.diagnosticOnly,true);
    off(row.safety,noWrites);
    if(row.strategic?.researchTranchePlan!=null)assert.equal(row.strategic.researchTranchePlan.orderCreationAllowed,false);
  }
  off(ledger.isolation,[...noWrites,'modifiesV6DecisionPolicy','feedsProposalReadiness']);
  assert.equal(ledger.methodology.forwardOnly,true);
  assert.equal(ledger.methodology.historicalBackfillAllowed,false);
  assert.deepEqual(report.methodology,ledger.methodology);
  assert.deepEqual(report.sourceState,ledger.sourceState);
  assert.equal(report.sourceState.horizonGeneratedAt,split.generatedAt);
  assert.equal(report.sourceState.committeeGeneratedAt,committee.generatedAt);
  assert.equal(report.totalRecords,ledger.recordCount);
  assert.equal(report.forwardBenchmark.isolation.researchOnly,true);
  off(report.forwardBenchmark.isolation,['liveTradingAllowed','brokerSubmissionAllowed','feedsPaperCertification']);
  assert.equal(report.forwardBenchmark.hasRealizedProfit,false);
  for(const block of [report.forwardBenchmark.provisional,report.forwardBenchmark.matured['7d'],report.forwardBenchmark.matured['30d']]){
    off(block.sensitivity,['orderSubmissionAllowed','paperPromotionAllowed','liveTradingAllowed']);
    assert.ok(Array.isArray(block.sensitivity.costScenarios)&&Array.isArray(block.sensitivity.isolatedAssetPriceShocks));
  }
  assert.equal(gate.evidence.sourceGeneratedAt,report.generatedAt);
  off(gate.safety,['canEnablePaper','canEnableLive']);
  assert.equal(gate.promotionPolicy.automaticPromotionAllowed,false);
  assert.equal(gate.promotionPolicy.humanReviewStillRequired,true);
  if(report.sourceState.sourceFresh!==true)assert.equal(gate.eligibleForHumanResearchReview,false);
}
function handoff(stage){
  const env=process.env;
  assert.equal(env.GITHUB_REPOSITORY,'romitoorazio/fenice-investment-system');
  assert.equal(env.GITHUB_REF,'refs/heads/main');
  assert.ok(['schedule','workflow_dispatch','push'].includes(env.GITHUB_EVENT_NAME));
  assert.equal(git('rev-parse','HEAD').toString().trim(),env.GITHUB_SHA);
  for(const id of [env.GITHUB_RUN_ID,env.GITHUB_RUN_ATTEMPT])assert.match(id,/^[1-9]\d*$/);
  const archive=join(env.RUNNER_TEMP,'v7-horizon-handoff');
  if(stage){
    assert.equal(git('diff','--cached','--name-only').length,0);
    mkdirSync(archive);
    git('add','--',...paths);
  }
  const changed=git('diff','--cached','--no-renames','--name-only','-z').toString().split('\0').filter(Boolean);
  assert.ok(changed.every(path=>paths.includes(path)));
  assert.equal(git('diff','--name-only','--','data').length,0);
  assert.equal(git('ls-files','--others','--exclude-standard','--','data').length,0);
  git('diff','--cached','--check');
  const bytes=paths.map(path=>{
    assert.equal(git('ls-files','-s','--',path).toString().split(' ')[0],'100644');
    assert.ok(lstatSync(path).isFile());
    const staged=git('show',':'+path);
    assert.deepEqual(staged,readFileSync(path));
    return staged;
  });
  const bases=paths.map(path=>git('show','HEAD:'+path));
  const inputs=['investment-committee','v7-decision-outcomes'].map(n=>{
    const path='data/'+n+'.json',base=git('show','HEAD:'+path);
    assert.deepEqual(readFileSync(path),base);
    return {path,sha256:hash(base)};
  });
  const parse=buf=>JSON.parse(buf);
  checkSet(bytes.map(parse),bases.map(parse),parse(readFileSync(inputs[0].path)));
  const files=bytes.map((buf,i)=>{
    const name=names[i]+'.json',destination=join(archive,name);
    if(stage)writeFileSync(destination,buf,{flag:'wx'});
    assert.deepEqual(readFileSync(destination),buf);
    return {name,sha256:hash(buf),baseSha256:hash(bases[i]),size:buf.length};
  });
  const manifest={version:2,kind:'V7_HORIZON_PROTECTED_HANDOFF',baseCommit:env.GITHUB_SHA,
    runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT,files,inputs,
    diagnosticOnly:true,publicationConfirmed:false,certificationCredit:0,liveTradingAllowed:false};
  const file=join(archive,'manifest.json');
  if(stage)writeFileSync(file,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  assert.deepEqual(parse(readFileSync(file)),manifest);
  console.log('V7 validated against the base, prior observations and staged bytes',files.length);
}
function isPublication(changed){
  if(!changed.some(path=>paths.includes(path)))return false;
  assert.ok(changed.every(path=>paths.includes(path)),'unexpected file in V7 publication');
  return true;
}
function publicationBase(env){
  if(env.GITHUB_EVENT_NAME!=='push')return 'HEAD^'; // first parent of GitHub's PR test merge
  assert.match(env.PUSH_BEFORE,/^[0-9a-f]{40}$/);
  assert.notEqual(env.PUSH_BEFORE,'0'.repeat(40));
  return env.PUSH_BEFORE;
}
if(process.argv[2]==='--check-publication'){
  const base=publicationBase(process.env);
  if(process.env.GITHUB_EVENT_NAME==='push'){
    assert.equal(git('rev-parse','HEAD').toString().trim(),process.env.GITHUB_SHA);
    git('merge-base','--is-ancestor',base,'HEAD');
  }
  const changed=git('diff','--name-only','--no-renames','-z',base,'HEAD').toString().split('\0').filter(Boolean);
  if(isPublication(changed)){
    for(const path of paths)assert.match(git('ls-tree','HEAD','--',path).toString(),/^100644 blob /);
    const read=ref=>paths.map(path=>JSON.parse(git('show',ref+':'+path)));
    checkSet(read('HEAD'),read(base),JSON.parse(git('show','HEAD:data/investment-committee.json')));
    console.log('Verified V7 research data on',git('rev-parse','HEAD').toString().trim());
  }
}else if(process.argv[2]==='--stage'||process.argv[2]==='--verify-index'){
  handoff(process.argv[2]==='--stage');
}else{
  assert.equal(publicationBase({GITHUB_EVENT_NAME:'pull_request'}),'HEAD^');
  assert.equal(publicationBase({GITHUB_EVENT_NAME:'push',PUSH_BEFORE:'b'.repeat(40)}),'b'.repeat(40));
  for (const before of [undefined,'0'.repeat(40),'HEAD^'])
    assert.throws(()=>publicationBase({GITHUB_EVENT_NAME:'push',PUSH_BEFORE:before}));
  assert.equal(isPublication(paths),true);
  assert.equal(isPublication(['scripts/run-horizon-split.mjs']),false);
  assert.throws(()=>isPublication([paths[0],'data/other.json']));
  assert.throws(()=>isPublication([paths[0],'scripts/run-horizon-split.mjs']));
  const snap=(generatedAt,marketRegime,price)=>({generatedAt,marketRegime,
    allDecisions:['SPY','QQQ'].map(symbol=>({symbol,currentPrice:price}))});
  const first=[snap('2026-12-10T18:00:00Z','ATTENDERE',100),snap('2026-12-11T18:00:00Z','ATTENDERE',101)];
  const revised=[...first,snap('2026-12-11T19:00:00Z','VALUTARE',103)];
  const old=buildRegimeAccuracyLedger(first),updated=buildRegimeAccuracyLedger(revised);
  assert.notDeepEqual(updated.records[0].checkpoints,old.records[0].checkpoints);
  checkRegime(updated,old,revised);
  assert.throws(()=>checkRegime(old,updated,first),/regressed/);
  assert.throws(()=>checkRegime(old,old,revised));
  assert.throws(()=>checkRegime(buildRegimeAccuracyLedger(first.slice(1)),old,first.slice(1)),/lost/);
  const now=new Date(),at=now.toISOString(),committee={generatedAt:at,allDecisions:[]};
  const days={...updated,generatedAt:at},regime=regimeReport(days,now);
  const split={...buildV7HorizonSplit({committee,decisionOutcomes:{},regimeAccuracy:regime}),generatedAt:at};
  const ledger=updateForwardShadowLedger({records:[]},{horizonReport:split,committee},{now});
  const report=shadowReport(ledger,now),gate=buildShadowPromotionGate(report,{now});
  const sample=JSON.parse(JSON.stringify([regime,days,split,report,ledger,gate]));
  const verify=files=>replay(files,sample,committee,{},revised);
  verify(sample);
  for(const change of [f=>f[0].horizons['1session'].sampleSize++,f=>f[4].records.push({id:'fabricated'}),
    f=>f[3].matured7d.sampleSize++,f=>f[2].candidateCount++,f=>f[5].state='UNSUPPORTED']){
    const forged=structuredClone(sample);change(forged);assert.throws(()=>verify(forged));
  }
  const prior={id:'a',researchOnly:true,executionEligible:false,paperCertificationEligible:false,
    brokerSubmissionAllowed:false,liveTradingAllowed:false,referencePrice:5,checkpoints:{'7d':{measuredAt:'one'}}};
  const base={recordCount:1,records:[prior]};
  checkHistory(base,base);
  for(const change of [{referencePrice:0},{checkpoints:{}},{liveTradingAllowed:true},{id:'b'}])
    assert.throws(()=>checkHistory({...base,records:[{...prior,...change}]},base));
  assert.throws(()=>checkHistory({recordCount:0,records:[]},base));
}
