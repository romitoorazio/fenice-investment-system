/** Dedicated scheduled strategy PAPER runtime. No request-supplied prices,
 * registry, decisions, orders, capital, release, or broker credentials.
 */
import {authorizeOneGlobalStrategyCycleWorkflow} from './one-global-cloud-workflow-auth.mjs';
import {createR2StrategyMarketRegistryReader} from './one-global-r2-prospective-paper-store.mjs';
import {createNativeStrategyCollector} from '../market/one-global-strategy-native-collector.mjs';
import {runPrivateStrategyCycle} from './one-global-strategy-private-cycle.mjs';
const ROOT='https://raw.githubusercontent.com/romitoorazio/fenice-investment-system/';
const HEADERS={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const flags={certificationCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false};
const reply=(state,status,newFills=0)=>Response.json({state,newFills,...flags},{status,headers:HEADERS});
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
async function readData(commit,file,fetcher){
  if(!sha(commit)||!['investment-committee.json','instrument-master.json','world-paper-v7-research-seeds.json'].includes(file))
    throw Error('STRATEGY_INPUT_INVALID');
  const res=await fetcher(ROOT+commit+'/data/'+file,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)});
  if(!res?.ok||res.redirected||!res.body)throw Error('STRATEGY_INPUT_UNAVAILABLE');
  const reader=res.body.getReader(),chunks=[];let size=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>2000000){await reader.cancel();throw Error('STRATEGY_INPUT_TOO_LARGE');}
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
export async function handlePrivateStrategyCycle(request,{env=process.env,clock=()=>new Date().toISOString(),
  authorize=authorizeOneGlobalStrategyCycleWorkflow,loadInputs=readStrategyCycleInputs,
  registryReader=createR2StrategyMarketRegistryReader,collector=createNativeStrategyCollector,
  runCycle=runPrivateStrategyCycle}={}){
  const reviewedCommit=env.VERCEL_GIT_COMMIT_SHA;
  if(request.method!=='POST')return reply('METHOD_NOT_ALLOWED',405);
  if(env.VERCEL_ENV!=='production'||!sha(reviewedCommit))return reply('PRODUCTION_ONLY',403);
  const authorization=request.headers.get('authorization');
  let identity;
  try{
    identity=await authorize({token:authorization?.startsWith('Bearer ')?authorization.slice(7):null,
      deploymentCommit:reviewedCommit,nowMs:Date.parse(clock())});
    if(identity?.authorized!==true||identity.reviewedCommit!==reviewedCommit||!sha(identity.sourceCommit))
      throw Error('AUTH_DENIED');
  }catch{return reply('TRUSTED_WORKFLOW_AUTH_REQUIRED',401);}
  if(request.body!==null||request.headers.get('content-length')&&!/^0$/.test(request.headers.get('content-length')))
    return reply('NO_REQUEST_BODY_ALLOWED',400);
  try{
    const {committee,instruments}=await loadInputs(identity.sourceCommit);
    const report=await runCycle({env,reviewedCommit,committee,instruments,clock,collectMarketEvidence:async({targets})=>{
      const entitlements=await registryReader({env}).read(reviewedCommit);
      return collector({entitlements,env,clock})({targets});
    }});
    const states=['OPERATING_AUTHORITY_MISSING','OPERATING_AUTHORITY_EXPIRED','GENESIS_NOT_INITIALIZED',
      'NO_NEW_VIRTUAL_FILLS','VIRTUAL_FILLS_COMMITTED_PRIVATE'];
    if(!states.includes(report.state)||!Number.isSafeInteger(report.newFills)||report.newFills<0
      ||report.certificationCredit!==0||report.brokerConnectivityAllowed!==false||report.liveTradingAllowed!==false
      ||(report.state==='VIRTUAL_FILLS_COMMITTED_PRIVATE'?
        report.newFills<1||report.privateLedgerReadbackVerified!==true||report.privateReceiptReadbackVerified!==true:
        report.newFills!==0))throw Error('STRATEGY_REPORT_INVALID');
    // No original price, registry, candidate symbol, receipt digest or ledger.
    return Response.json({state:report.state,newFills:report.newFills,
      ...(Number.isSafeInteger(report.buySignals)?{buySignals:report.buySignals}:{}),
      ...(Number.isSafeInteger(report.qualifiedMarketListings)?{qualifiedMarketListings:report.qualifiedMarketListings}:{}),
      ...flags},{headers:HEADERS});
  }catch(e){
    if(e?.message==='R2_PROSPECTIVE_STRATEGY_REGISTRY_MISSING')return reply('PRIVATE_REGISTRY_MISSING',409);
    if(e?.message==='R2_PROSPECTIVE_STRATEGY_REGISTRY_INVALID')return reply('PRIVATE_REGISTRY_INVALID',409);
    return reply('STRATEGY_CYCLE_RECHECK_REQUIRED',409,null);
  }
}
