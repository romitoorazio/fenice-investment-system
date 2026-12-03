/** Owner comment -> scoped OIDC -> immutable private operating authority. */
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {STRATEGY_OPERATION_AUDIENCE,strategyOperatingAudience} from '../lib/trading/one-global-cloud-workflow-auth.mjs';
import {operatingAuthorityFromOwnerEvent} from '../lib/trading/one-global-strategy-operating-authority.mjs';
export async function invokeOperatingAuthority({authority,env=process.env,fetcher=fetch}){
  const url=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  if(url.protocol!=='https:'||!url.hostname.endsWith('.actions.githubusercontent.com')
    ||url.username||url.password||url.port||!env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
    throw Error('OPERATING_OIDC_UNAVAILABLE');
  const witness={issueCommentId:authority.approvalEvidence.issueCommentId,approvedAt:authority.approvedAt};
  url.searchParams.set('audience',strategyOperatingAudience(witness));
  const identity=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
  if(!identity.ok)throw Error('OPERATING_OIDC_UNAVAILABLE');
  const raw=await identity.text();
  if(raw.length>20000)throw Error('OPERATING_OIDC_UNAVAILABLE');
  const {value}=JSON.parse(raw);
  if(typeof value!=='string'||value.length<100||value.length>16000)throw Error('OPERATING_OIDC_UNAVAILABLE');
  let response,body;
  try{
    response=await fetcher(STRATEGY_OPERATION_AUDIENCE,{method:'POST',redirect:'error',
    signal:AbortSignal.timeout(75000),headers:{Authorization:'Bearer '+value,'Content-Type':'application/json'},
    body:JSON.stringify(witness)});
    body=await response.text();
  }catch{throw Error('OPERATING_CLOUD_UNCONFIRMED');}
  if(body.length>2000)throw Error('OPERATING_RESPONSE_INVALID');
  const report=JSON.parse(body);
  if(!response.ok){
    if(['OPERATING_AUTHORITY_ALREADY_EXISTS','OPERATING_DEPLOYMENT_OR_AUTH_MISMATCH',
      'OPERATING_GENESIS_REQUIRED','OPERATING_AUTHORITY_RECHECK_REQUIRED'].includes(report?.state))throw Error(report.state);
    throw Error('OPERATING_CLOUD_UNCONFIRMED');
  }
  if(report?.created!==true||report.privateReadbackVerified!==true||report.reviewedCommit!==authority.approvalEvidence.reviewedCommit
    ||report.approvedAt!==authority.approvedAt||report.expiresAt!==authority.expiresAt
    ||report.automaticRenewalAllowed!==false||report.newFills!==0||report.certificationCredit!==0||report.liveTradingAllowed!==false)
    throw Error('OPERATING_RESPONSE_INVALID');
  return {created:true,privateReadbackVerified:true,reviewedCommit:report.reviewedCommit,
    approvedAt:report.approvedAt,expiresAt:report.expiresAt,automaticRenewalAllowed:false,newFills:0,
    certificationCredit:0,liveTradingAllowed:false};
}
async function main(){
  const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
  const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const authority=operatingAuthorityFromOwnerEvent({event,env:process.env,checkedOutSha:sha,nowIso:new Date().toISOString()});
  console.log(JSON.stringify(await invokeOperatingAuthority({authority})));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await main();}
  catch(error){
    const code=error?.message;
    console.error(typeof code==='string'&&/^(?:OPERATING|STRATEGY_OPERATING_AUTHORITY)_[A-Z_]+$/.test(code)?code:'OPERATING_FAILED_CLOSED');
    process.exitCode=1;
  }
}
