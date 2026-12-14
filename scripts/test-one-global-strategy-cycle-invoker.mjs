import assert from 'node:assert/strict';
import {invokeStrategyCycle,assessStrategyScheduleRecovery} from './invoke-one-global-strategy-cycle.mjs';
import {STRATEGY_CYCLE_AUDIENCE} from '../lib/trading/one-global-cloud-workflow-auth.mjs';
const env={GITHUB_REPOSITORY:'romitoorazio/fenice-investment-system',GITHUB_REF:'refs/heads/main',
  ACTIONS_ID_TOKEN_REQUEST_URL:'https://fixture.actions.githubusercontent.com/token',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'synthetic'};
const flags={certificationCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false};
let calls=0,logs=[],errors=[];
const args={env,log:x=>logs.push(x),error:x=>errors.push(x)};
function fetchFor(report,status=200){
  return async(url,opt)=>{
    calls++;
    if(url instanceof URL){
      assert.equal(url.searchParams.get('audience'),STRATEGY_CYCLE_AUDIENCE);
      return Response.json({value:'x'.repeat(100)});
    }
    assert.equal(url,STRATEGY_CYCLE_AUDIENCE);assert.equal(opt.method,'POST');
    assert.equal(opt.body,undefined);
    return Response.json(report,{status});
  };
}
assert.equal(await invokeStrategyCycle({...args,env:{},fetcher:fetchFor({})}),1);
assert.equal(calls,0);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'NO_NEW_VIRTUAL_FILLS',newFills:0,...flags})}),0);
assert.equal(calls,2);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'NO_NEW_VIRTUAL_FILLS',newFills:0,
  marketRegistryState:'MISSING',committeeFresh:false,committeeReady:'private detail',...flags})}),0);
assert.deepEqual(JSON.parse(logs.at(-1)),{state:'NO_NEW_VIRTUAL_FILLS',newFills:0,
  marketRegistryState:'MISSING',committeeFresh:false,certificationCredit:0,liveTradingAllowed:false});
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'PRIVATE_REGISTRY_MISSING',newFills:0,...flags},409)}),1);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'FORGED',newFills:0,...flags})}),1);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'NO_NEW_VIRTUAL_FILLS',newFills:1,...flags})}),1);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'NO_NEW_VIRTUAL_FILLS',newFills:0,...flags,padding:'z'.repeat(3000)})}),1);
const waitReport={state:'NO_NEW_VIRTUAL_FILLS',newFills:0,eodState:'NO_QUALIFIED_PLAN',
  decision:'ATTENDERE',decisionReceipt:'c'.repeat(64),...flags};
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor(waitReport)}),0);
assert.equal(JSON.parse(logs.at(-1)).decisionReceipt,waitReport.decisionReceipt);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({...waitReport,decisionReceipt:'invalid'})}),1);
assert(errors.some(x=>x.includes('CYCLE_REPORT_HTTP_OTHER')));
assert(!JSON.stringify({logs,errors}).includes('z'.repeat(100)));
console.log('PASS fixed scheduled invoker scope, allowlist, bounded report and exit codes.');

// Synthetic event fixtures only. No live dispatch or market evidence.
const repo={id:1298430952,full_name:'romitoorazio/fenice-investment-system'};
const sourceCommit='a'.repeat(40);
const event={action:'completed',repository:repo,
  workflow:{id:406966348,path:'.github/workflows/world-market-collection.yml'},workflow_run:{
  name:'Fenice World Market Collection',workflow_id:406966348,
  event:'schedule',status:'completed',conclusion:'success',head_branch:'main',
  head_repository:repo,head_sha:sourceCommit,run_attempt:1,created_at:'2026-12-04T17:23:00Z'}};
const preflight={event,sourceCommit,runAttempt:'1',nowIso:'2026-12-04T17:30:00.000Z',directRuns:[]};
assert.equal(assessStrategyScheduleRecovery(preflight).allowed,true);
for(const delta of [{event:'push'},{event:'workflow_dispatch'},{event:'workflow_run'},{run_attempt:2},
  {conclusion:'failure'},{head_branch:'feature'},{head_sha:'not-a-sha'},
  {name:'other'},{workflow_id:1},{head_repository:{...repo,id:1}},
  {created_at:'2026-12-04T16:00:00Z'},{created_at:'2026-12-04T17:31:00Z'}]){
  assert.equal(assessStrategyScheduleRecovery({...preflight,event:{...event,workflow_run:{...event.workflow_run,...delta}}}).allowed,false);
}
for(const delta of [{runAttempt:'2'},{sourceCommit:'bad'},{nowIso:'invalid'},
  {event:{...event,action:'requested'}},{event:{...event,repository:{...repo,id:2}}},
  {event:{...event,workflow:undefined}},{event:{...event,workflow:{...event.workflow,id:1}}},
  {event:{...event,workflow:{...event.workflow,path:'.github/workflows/ci.yml'}}}]){
  assert.equal(assessStrategyScheduleRecovery({...preflight,...delta}).allowed,false);
}
for(const nowIso of ['2026-12-05T17:30:00.000Z','2026-12-04T13:16:00.000Z','2026-12-04T21:48:00.000Z']){
  assert.equal(assessStrategyScheduleRecovery({...preflight,nowIso,event:{...event,workflow_run:{...event.workflow_run,created_at:nowIso}}}).allowed,false);
}
// Main can advance while collection runs: keep current checkout, not upstream code.
assert.equal(assessStrategyScheduleRecovery({...preflight,sourceCommit:'b'.repeat(40)}).allowed,true);
const recentDirect={event:'schedule',head_branch:'main',head_sha:sourceCommit,created_at:'2026-12-04T17:17:00Z',conclusion:'failure'};
assert.equal(assessStrategyScheduleRecovery({...preflight,directRuns:[recentDirect]}).reason,
  'STRATEGY_RECOVERY_DIRECT_CRON_ALREADY_DELIVERED');
assert.equal(assessStrategyScheduleRecovery({...preflight,directRuns:[{...recentDirect,created_at:'2026-12-04T16:47:00Z'}]}).allowed,true);
assert.equal(assessStrategyScheduleRecovery({...preflight,directRuns:undefined}).allowed,false);
assert.equal(assessStrategyScheduleRecovery({...preflight,directRuns:[{...recentDirect,event:'push'}]}).allowed,false);
console.log('PASS bounded scheduled recovery: exact repo, workflow, SHA, event, first attempt, UTC window and direct delivery guard.');


const terminalEvent={...event,workflow:{id:320401895,path:'.github/workflows/terminal.yml'},
  workflow_run:{...event.workflow_run,id:42,name:'Fenice World Terminal',workflow_id:320401895,
    event:'workflow_run',display_title:'Terminal Research R2'}};
const terminalJob={name:'terminal',run_id:42,status:'completed',conclusion:'success',steps:[
  'Require R2 input for an R2-only Foundation run','Preserve the research-only publication result'
].map(name=>({name,status:'completed',conclusion:'success'}))};
const terminalJobs={total_count:2,jobs:[{name:'foundation_execution'},terminalJob]};
const terminalPreflight={...preflight,event:terminalEvent,terminalJobs};
assert.equal(assessStrategyScheduleRecovery(terminalPreflight).allowed,true);
for(const workflow of [{...terminalEvent.workflow,id:1},{...terminalEvent.workflow,path:'.github/workflows/other.yml'}])
  assert.equal(assessStrategyScheduleRecovery({...terminalPreflight,event:{...terminalEvent,workflow}}).allowed,false);
assert.equal(assessStrategyScheduleRecovery({...terminalPreflight,event:{...terminalEvent,
  workflow_run:{...terminalEvent.workflow_run,workflow_id:1}}}).allowed,false);
assert.equal(assessStrategyScheduleRecovery({...terminalPreflight,sourceCommit:'b'.repeat(40),
  directRuns:[recentDirect]}).reason,'STRATEGY_RECOVERY_DIRECT_CRON_ALREADY_DELIVERED');
for(const badJob of [{...terminalJob,run_id:43},{...terminalJob,steps:[]},
  {...terminalJob,steps:terminalJob.steps.map(step=>({...step,conclusion:'skipped'}))}]){
  assert.equal(assessStrategyScheduleRecovery({...terminalPreflight,
    terminalJobs:{...terminalJobs,jobs:[terminalJobs.jobs[0],badJob]}}).allowed,false);
}
assert.equal(assessStrategyScheduleRecovery({...terminalPreflight,directRuns:[recentDirect]}).allowed,false);
assert.equal(assessStrategyScheduleRecovery({...terminalPreflight,terminalJobs:null}).allowed,false);
