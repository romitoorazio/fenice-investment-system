/** Dedicated scheduled strategy PAPER runtime. No request-supplied prices,
 * registry, decisions, orders, capital, release, or broker credentials.
 */
import {isDeepStrictEqual} from 'node:util';
import {researchSnapshotFileMaxBytes} from '../intelligence/research-snapshot-contract.mjs';
import {authorizeOneGlobalStrategyCycleWorkflow} from './one-global-cloud-workflow-auth.mjs';
import {createR2StrategyMarketRegistryReader} from './one-global-r2-prospective-paper-store.mjs';
import {createNativeStrategyCollector} from '../market/one-global-strategy-native-collector.mjs';
import {runPrivateStrategyCycle} from './one-global-strategy-private-cycle.mjs';
import {runPrivateStrategyEodCycle} from './one-global-strategy-eod-cycle.mjs';
const ROOT='https://raw.githubusercontent.com/romitoorazio/fenice-investment-system/';
const HEADERS={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const flags={certificationCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false};
const reply=(state,status,newFills=0)=>Response.json({state,newFills,...flags},{status,headers:HEADERS});
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const missingRegistry='R2_PROSPECTIVE_STRATEGY_REGISTRY_MISSING';
const eodStates=['OUTSIDE_POST_CLOSE_WINDOW','NO_QUALIFIED_PLAN','CLOSE_EVIDENCE_UNAVAILABLE','PLAN_RECORDED','FILL_COMMITTED'];
async function readData(commit,file,fetcher){
  if(!sha(commit)||!['investment-committee.json','instrument-master.json','world-paper-v7-research-seeds.json',
    'latest-snapshot.json','terminal-intelligence.json'].includes(file))
    throw Error('STRATEGY_INPUT_INVALID');
  const res=await fetcher(ROOT+commit+'/data/'+file,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)});
  if(!res?.ok||res.redirected||!res.body)throw Error('STRATEGY_INPUT_UNAVAILABLE');
  const limit=['latest-snapshot.json','terminal-intelligence.json','investment-committee.json'].includes(file)
    ?researchSnapshotFileMaxBytes(file):2_000_000;
  const reader=res.body.getReader(),chunks=[];let size=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('STRATEGY_INPUT_TOO_LARGE');}
      chunks.push(Buffer.from(value));}
  }finally{reader.releaseLock();}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)));
}
export async function readStrategyCycleInputs(sourceCommit,fetcher=fetch){
  const [committee,master,seeds]=await Promise.all(['investment-committee.json','instrument-master.json',
    'world-paper-v7-research-seeds.json'].map(file=>readData(sourceCommit,file,fetcher)));
  if(!Array.isArray(committee?.allDecisions)||!Array.isArray(master?.instruments)||!Array.isArray(seeds?.instruments)
    ||master.instruments.length+seeds.instruments.length>10000)throw Error('STRATEGY_INPUT_INVALID');
  // Do not merge ambiguous listing identities into a new executable listing.
  const instruments=[...master.instruments,...seeds.instruments];
  return {committee,instruments};
}
/** Verify the protected canonical handoff from the OIDC-pinned repository
 * revision. The isolated R2 research snapshot never supplies execution inputs.
 * If a newer Foundation publication has displaced the snapshot, omit the
 * receipt until a matching canonical Terminal/Committee publication exists.
 */
export async function verifyStrategyWaitProvenance(sourceCommit,committee,fetcher=fetch){
  const canonicalTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&
    new Date(value).toISOString()===value;
  if(!sha(sourceCommit)||!sha(committee?.foundationCommit)||committee.researchOnly===true||
    Object.hasOwn(committee,'foundationInput')||
    ![committee.foundationGeneratedAt,committee.terminalGeneratedAt,committee.generatedAt].every(canonicalTime)||
    !(committee.foundationGeneratedAt<=committee.terminalGeneratedAt&&committee.terminalGeneratedAt<=committee.generatedAt))
    return false;
  try{
    const [canonical,terminal,foundation,claimed]=await Promise.all([
      readData(sourceCommit,'investment-committee.json',fetcher),
      readData(sourceCommit,'terminal-intelligence.json',fetcher),
      readData(sourceCommit,'latest-snapshot.json',fetcher),
      readData(committee.foundationCommit,'latest-snapshot.json',fetcher),
    ]);
    return isDeepStrictEqual(canonical,committee)&&terminal?.mode==='research'&&
      terminal.researchOnly!==true&&!Object.hasOwn(terminal,'foundationInput')&&
      terminal.generatedAt===committee.terminalGeneratedAt&&
      terminal.worldResearch?.brokerOrdersAllowed===false&&terminal.worldResearch?.paperEligible===0&&
      Array.isArray(terminal.guardrails?.violations)&&terminal.guardrails.violations.length===0&&
      foundation?.generatedAt===committee.foundationGeneratedAt&&
      isDeepStrictEqual(foundation,claimed);
  }catch{return false;}
}
// A Node-adapted zero-byte POST can still expose a non-null stream.
async function emptyRequest(request){
  const length=request.headers.get('content-length');
  if(length!==null&&length!=='0')return false;
  if(request.body===null)return true;
  const reader=request.body.getReader();
  let timer;
  try{
    const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),2000);});
    // Bound both elapsed time and iterations even for empty chunks.
    for(let i=0;i<32;i++){
      const part=await Promise.race([reader.read(),timeout]);
      if(part===null||part.value?.byteLength)return false;
      if(part.done)return true;
    }
    return false;
  }catch{return false;}
  finally{
    clearTimeout(timer);
    // Cancellation must not extend the request deadline.
    void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
export async function handlePrivateStrategyCycle(request,{env=process.env,clock=()=>new Date().toISOString(),
  authorize=authorizeOneGlobalStrategyCycleWorkflow,loadInputs=readStrategyCycleInputs,
  registryReader=createR2StrategyMarketRegistryReader,collector=createNativeStrategyCollector,
  runCycle=runPrivateStrategyCycle,runEodCycle=runPrivateStrategyEodCycle}={}){
  const reviewedCommit=env.VERCEL_GIT_COMMIT_SHA;
  if(request.method!=='POST')return reply('METHOD_NOT_ALLOWED',405);
  if(env.VERCEL_ENV!=='production'||!sha(reviewedCommit))return reply('PRODUCTION_ONLY',403);
  const authorization=request.headers.get('authorization');
  let identity;
  try{
    identity=await authorize({token:authorization?.startsWith('Bearer ')?authorization.slice(7):null,
      deploymentCommit:reviewedCommit,nowMs:Date.parse(clock())});
    if(identity?.authorized!==true||identity.deploymentCommitFromRuntime!==reviewedCommit||!sha(identity.sourceCommit))
      throw Error('AUTH_DENIED');
  }catch{return reply('TRUSTED_WORKFLOW_AUTH_REQUIRED',401);}
  if(!await emptyRequest(request))return reply('NO_REQUEST_BODY_ALLOWED',400);
  try{
    const {committee,instruments}=await loadInputs(identity.sourceCommit);
    const inputs={env,reviewedCommit,committee,instruments,clock};
    let report,marketRegistryState;
    try{
      report=await runCycle({...inputs,collectMarketEvidence:async({targets})=>{
        let entitlements;
        try{entitlements=await registryReader({env}).read(reviewedCommit);}
        catch(error){
          if(error?.message===missingRegistry)marketRegistryState='MISSING';
          throw error;
        }
        marketRegistryState='VERIFIED';
        return collector({entitlements,env,clock})({targets});
      }});
    }catch(error){
      if(marketRegistryState!=='MISSING'||error?.message!==missingRegistry)throw error;
      report=await runEodCycle({...inputs,workflow:identity,
        verifyWaitProvenance:()=>verifyStrategyWaitProvenance(identity.sourceCommit,committee)});
    }
    const states=['OPERATING_AUTHORITY_MISSING','OPERATING_AUTHORITY_EXPIRED','GENESIS_NOT_INITIALIZED',
      'NO_NEW_VIRTUAL_FILLS','VIRTUAL_FILLS_COMMITTED_PRIVATE'];
    if(!states.includes(report.state)||!Number.isSafeInteger(report.newFills)||report.newFills<0
      ||report.certificationCredit!==0||report.brokerConnectivityAllowed!==false||report.liveTradingAllowed!==false
      ||(report.eodState!==undefined&&!eodStates.includes(report.eodState))
      ||(report.state==='VIRTUAL_FILLS_COMMITTED_PRIVATE'?
        report.newFills<1||report.privateLedgerReadbackVerified!==true||report.privateReceiptReadbackVerified!==true:
        report.newFills!==0))throw Error('STRATEGY_REPORT_INVALID');
    const decisionReceipt=report.decisionReceipt;
    if(decisionReceipt!==undefined&&(report.state!=='NO_NEW_VIRTUAL_FILLS'||
      report.eodState!=='NO_QUALIFIED_PLAN'||typeof decisionReceipt!=='string'||!/^[a-f0-9]{64}$/.test(decisionReceipt)))
      throw Error('STRATEGY_DECISION_RECEIPT_INVALID');
    // No original price, registry, candidate symbol, execution receipt digest or ledger.
    return Response.json({state:report.state,newFills:report.newFills,
      ...(report.eodState?{eodState:report.eodState}:{}),
      ...(decisionReceipt?{decision:'ATTENDERE',decisionReceipt}:{}),
      ...(marketRegistryState?{marketRegistryState}:{}),
      ...(Array.isArray(report.blockers)?{
        committeeFresh:!report.blockers.includes('COMMITTEE_MISSING_FUTURE_OR_STALE'),
        committeeReady:!report.blockers.some(blocker=>blocker.startsWith('COMMITTEE_')),
      }:{}),
      ...(Number.isSafeInteger(report.buySignals)?{buySignals:report.buySignals}:{}),
      ...(Number.isSafeInteger(report.qualifiedMarketListings)?{qualifiedMarketListings:report.qualifiedMarketListings}:{}),
      ...flags},{headers:HEADERS});
  }catch(e){
    if(e?.message===missingRegistry)return reply('PRIVATE_REGISTRY_MISSING',409);
    if(e?.message==='R2_PROSPECTIVE_STRATEGY_REGISTRY_INVALID')return reply('PRIVATE_REGISTRY_INVALID',409);
    return reply('STRATEGY_CYCLE_RECHECK_REQUIRED',409,null);
  }
}
