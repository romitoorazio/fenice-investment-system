/** Fixed protected-main OIDC workflow; testable, bounded, sanitized output. */
import {STRATEGY_CYCLE_AUDIENCE} from '../lib/trading/one-global-cloud-workflow-auth.mjs';
import {pathToFileURL} from 'node:url';
/** Orchestration only: no market evidence, authority or execution decision.
 * Accept a fresh first-attempt market schedule or a verified Terminal R2
 * completion as a wake-up signal. Neither can supply execution inputs.
 * Never use artifacts or executable code from upstream; the current workflow
 * checkout and OIDC source SHA remain independently bound.
 */
export function assessStrategyScheduleRecovery({event,nowIso,sourceCommit,runAttempt,directRuns,terminalJobs}={}){
  const reject=reason=>({allowed:false,reason});
  const u=event?.workflow_run;
  const repo='romitoorazio/fenice-investment-system', id=1298430952;
  const market=u?.name==='Fenice World Market Collection'&&u.workflow_id===406966348&&
    event.workflow?.id===406966348&&event.workflow?.path==='.github/workflows/world-market-collection.yml'&&
    u.event==='schedule';
  const terminal=u?.name==='Fenice World Terminal'&&u.workflow_id===320401895&&
    event.workflow?.id===320401895&&event.workflow?.path==='.github/workflows/terminal.yml'&&
    u.event==='workflow_run'&&u.display_title==='Terminal Research R2';
  if(runAttempt!=='1'||!u||event.action!=='completed'||
    event.repository?.id!==id||event.repository?.full_name!==repo||
    u.head_repository?.id!==id||u.head_repository?.full_name!==repo||
    (!market&&!terminal)||u.status!=='completed'||u.conclusion!=='success'||
    u.head_branch!=='main'||u.run_attempt!==1||
    typeof sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(sourceCommit)||
    typeof u.head_sha!=='string'||!/^[a-f0-9]{40}$/.test(u.head_sha))
    return reject('STRATEGY_RECOVERY_UNTRUSTED_ORIGIN');
  if(terminal){
    const jobs=terminalJobs?.jobs;
    const job=Array.isArray(jobs)&&jobs.find(row=>row?.name==='terminal');
    const proved=name=>Array.isArray(job?.steps)&&job.steps.filter(step=>step?.name===name).length===1&&
      job.steps.some(step=>step?.name===name&&step.status==='completed'&&step.conclusion==='success');
    if(!Number.isSafeInteger(u.id)||!Array.isArray(jobs)||jobs.length!==2||terminalJobs.total_count!==2||
      jobs.filter(row=>row?.name==='terminal').length!==1||job.run_id!==u.id||job.status!=='completed'||
      job.conclusion!=='success'||!proved('Require R2 input for an R2-only Foundation run')||
      !proved('Preserve the research-only publication result'))
      return reject('STRATEGY_RECOVERY_TERMINAL_R2_UNCONFIRMED');
  }
  const now=Date.parse(nowIso),created=Date.parse(u.created_at);
  if(!Number.isFinite(now)||!Number.isFinite(created)||new Date(now).toISOString()!==nowIso||
    now<created||now-created>45*60*1000)
    return reject('STRATEGY_RECOVERY_STALE_OR_INVALID_CLOCK');
  const d=new Date(now),minutes=d.getUTCHours()*60+d.getUTCMinutes();
  if(d.getUTCDay()<1||d.getUTCDay()>5||minutes<13*60+17||minutes>21*60+47)
    return reject('STRATEGY_RECOVERY_OUTSIDE_EXISTING_UTC_WINDOW');
  if(!Array.isArray(directRuns)||directRuns.length>20||directRuns.some(run=>
    !run||run.event!=='schedule'||run.head_branch!=='main'||
    !Number.isFinite(Date.parse(run.created_at))))
    return reject('STRATEGY_RECOVERY_DIRECT_HISTORY_UNAVAILABLE');
  // A delivered cron is not a missing cron, even if its job fails a market or
  // registry gate. Do not retry those failures through this delivery fallback.
  if(directRuns.some(run=>run.head_sha===sourceCommit&&
    Date.parse(run.created_at)<=now&&now-Date.parse(run.created_at)<=35*60*1000))
    return reject('STRATEGY_RECOVERY_DIRECT_CRON_ALREADY_DELIVERED');
  return {allowed:true,reason:'STRATEGY_RECOVERY_TRUSTED_SCHEDULED_UPSTREAM'};
}
async function boundedJson(response,limit){
  if(!response?.body||response.redirected)throw Error('BODY');
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>limit)throw Error('LIMIT');
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)));
  }catch{void reader.cancel().catch(()=>{});throw Error('BODY');}
  finally{reader.releaseLock();}
}
export async function invokeStrategyCycle({env=process.env,fetcher=fetch,log=console.log,error=console.error}={}){
  let phase='SCOPE',status=0;
  try{
    if(env.GITHUB_REPOSITORY!=='romitoorazio/fenice-investment-system'||env.GITHUB_REF!=='refs/heads/main')throw Error('SCOPE');
    phase='OIDC_REQUEST';
    const u=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
    if(u.protocol!=='https:'||!u.hostname.endsWith('.actions.githubusercontent.com'))throw Error('OIDC_ORIGIN');
    u.searchParams.set('audience',STRATEGY_CYCLE_AUDIENCE);
    const identity=await fetcher(u,{redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
    phase='OIDC_RESPONSE';status=identity.status;
    if(!identity.ok)throw Error('OIDC');
    const {value}=await boundedJson(identity,20000);
    if(typeof value!=='string'||value.length<100||value.length>16000)throw Error('OIDC');
    phase='CYCLE_REQUEST';status=0;
    const response=await fetcher(STRATEGY_CYCLE_AUDIENCE,{method:'POST',redirect:'error',
      signal:AbortSignal.timeout(200000),headers:{Authorization:'Bearer '+value}});
    phase='CYCLE_REPORT';status=response.status;
    const report=await boundedJson(response,2000);
    const states=['OPERATING_AUTHORITY_MISSING','OPERATING_AUTHORITY_EXPIRED','GENESIS_NOT_INITIALIZED',
      'PRIVATE_REGISTRY_MISSING','PRIVATE_REGISTRY_INVALID','STRATEGY_CYCLE_RECHECK_REQUIRED',
      'NO_NEW_VIRTUAL_FILLS','VIRTUAL_FILLS_COMMITTED_PRIVATE'];
    if(!states.includes(report.state)||report.certificationCredit!==0||report.brokerConnectivityAllowed!==false
      ||report.liveTradingAllowed!==false||!(report.newFills===null||Number.isSafeInteger(report.newFills)&&report.newFills>=0)
      ||(report.state==='NO_NEW_VIRTUAL_FILLS'&&report.newFills!==0)
      ||(report.state==='VIRTUAL_FILLS_COMMITTED_PRIVATE'&&!(Number.isSafeInteger(report.newFills)&&report.newFills>0)))
      throw Error('REPORT');
    const recordedWait=report.decision==='ATTENDERE'&&report.state==='NO_NEW_VIRTUAL_FILLS'&&
      report.eodState==='NO_QUALIFIED_PLAN'&&typeof report.decisionReceipt==='string'&&
      /^[a-f0-9]{64}$/.test(report.decisionReceipt);
    if((report.decision!==undefined||report.decisionReceipt!==undefined)&&!recordedWait)throw Error('REPORT');
    const safe={state:report.state,newFills:report.newFills,
      ...(recordedWait?{decision:report.decision,decisionReceipt:report.decisionReceipt}:{}),
      ...(['OUTSIDE_POST_CLOSE_WINDOW','NO_QUALIFIED_PLAN','CLOSE_EVIDENCE_UNAVAILABLE','PLAN_RECORDED','FILL_COMMITTED'].includes(report.eodState)
        ?{eodState:report.eodState}:{}),
      ...(['VERIFIED','MISSING'].includes(report.marketRegistryState)?{marketRegistryState:report.marketRegistryState}:{}),
      ...(typeof report.committeeFresh==='boolean'?{committeeFresh:report.committeeFresh}:{}),
      ...(typeof report.committeeReady==='boolean'?{committeeReady:report.committeeReady}:{}),
      ...(Number.isSafeInteger(report.buySignals)?{buySignals:report.buySignals}:{}),
      ...(Number.isSafeInteger(report.qualifiedMarketListings)?{qualifiedMarketListings:report.qualifiedMarketListings}:{}),
      certificationCredit:0,liveTradingAllowed:false};
    log(JSON.stringify(safe));
    return response.ok&&['NO_NEW_VIRTUAL_FILLS','VIRTUAL_FILLS_COMMITTED_PRIVATE'].includes(report.state)?0:1;
  }catch{
    const category=[400,401,403,404,409,429,500,502,503,504].includes(status)?'HTTP_'+status:status?'HTTP_OTHER':'NO_HTTP_RESPONSE';
    error('STRATEGY_SCHEDULED_CYCLE_NOT_CONFIRMED '+phase+'_'+category);
    return 1;
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  process.exitCode=await invokeStrategyCycle();
