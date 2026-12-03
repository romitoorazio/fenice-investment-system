/** Fixed protected-main OIDC workflow; testable, bounded, sanitized output. */
import {STRATEGY_CYCLE_AUDIENCE} from '../lib/trading/one-global-cloud-workflow-auth.mjs';
import {pathToFileURL} from 'node:url';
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
    const safe={state:report.state,newFills:report.newFills,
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
