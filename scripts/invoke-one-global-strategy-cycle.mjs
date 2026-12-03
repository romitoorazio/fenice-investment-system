/** Fixed protected-main OIDC workflow, no prices or order parameters. */
import {STRATEGY_CYCLE_AUDIENCE} from '../lib/trading/one-global-cloud-workflow-auth.mjs';
try{
  if(process.env.GITHUB_REPOSITORY!=='romitoorazio/fenice-investment-system'||process.env.GITHUB_REF!=='refs/heads/main')
    throw Error('SCOPE');
  const u=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  if(u.protocol!=='https:'||!u.hostname.endsWith('.actions.githubusercontent.com'))throw Error('OIDC_ORIGIN');
  u.searchParams.set('audience',STRATEGY_CYCLE_AUDIENCE);
  const identity=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
  if(!identity.ok)throw Error('OIDC');
  const {value}=await identity.json();
  if(typeof value!=='string'||value.length<100||value.length>16000)throw Error('OIDC');
  const response=await fetch(STRATEGY_CYCLE_AUDIENCE,{method:'POST',redirect:'error',
    signal:AbortSignal.timeout(200000),headers:{Authorization:'Bearer '+value}});
  const body=await response.text();
  if(body.length>2000)throw Error('REPORT');
  const report=JSON.parse(body);
  const states=['OPERATING_AUTHORITY_MISSING','OPERATING_AUTHORITY_EXPIRED','GENESIS_NOT_INITIALIZED',
    'PRIVATE_REGISTRY_MISSING','PRIVATE_REGISTRY_INVALID','STRATEGY_CYCLE_RECHECK_REQUIRED',
    'NO_NEW_VIRTUAL_FILLS','VIRTUAL_FILLS_COMMITTED_PRIVATE'];
  if(!states.includes(report.state)||report.certificationCredit!==0||report.brokerConnectivityAllowed!==false
    ||report.liveTradingAllowed!==false||!(report.newFills===null||Number.isSafeInteger(report.newFills)&&report.newFills>=0))
    throw Error('REPORT');
  const safe={state:report.state,newFills:report.newFills,
    ...(Number.isSafeInteger(report.buySignals)?{buySignals:report.buySignals}:{}),
    ...(Number.isSafeInteger(report.qualifiedMarketListings)?{qualifiedMarketListings:report.qualifiedMarketListings}:{}),
    certificationCredit:0,liveTradingAllowed:false};
  console.log(JSON.stringify(safe));
  if(!response.ok||!['NO_NEW_VIRTUAL_FILLS','VIRTUAL_FILLS_COMMITTED_PRIVATE'].includes(report.state))process.exitCode=1;
}catch{console.error('STRATEGY_SCHEDULED_CYCLE_NOT_CONFIRMED');process.exitCode=1;}
