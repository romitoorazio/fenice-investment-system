/** Dedicated production-only operating consent. Never produces a fill. */
import {authorizeOneGlobalStrategyOperationWorkflow,strategyOperatingAudience} from './one-global-cloud-workflow-auth.mjs';
import {operatingAuthorityFromWitness} from './one-global-strategy-operating-authority.mjs';
import {createR2StrategyPaperStore,createR2StrategyOperatingAuthorityStore} from './one-global-r2-prospective-paper-store.mjs';
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'};
const fail=(state,status)=>Response.json({state,newFills:0,certificationCredit:0,liveTradingAllowed:false},{status,headers});
export async function handleStrategyOperatingAuthority(request,{env=process.env,clock=()=>new Date(),
  authorize=authorizeOneGlobalStrategyOperationWorkflow,createLedger=createR2StrategyPaperStore,
  createAuthorityStore=createR2StrategyOperatingAuthorityStore}={}){
  const deploymentCommit=env.VERCEL_GIT_COMMIT_SHA;
  if(request.method!=='POST')return fail('OPERATING_METHOD_NOT_ALLOWED',405);
  if(env.VERCEL_ENV!=='production'||! /^[a-f0-9]{40}$/.test(deploymentCommit||''))
    return fail('OPERATING_DEPLOYMENT_OR_AUTH_MISMATCH',403);
  let input;
  try{
    const length=Number(request.headers.get('content-length'));
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json'
      ||!Number.isSafeInteger(length)||length<1||length>256)return fail('OPERATING_REQUEST_INVALID',400);
    const raw=await request.text();
    if(Buffer.byteLength(raw)!==length)return fail('OPERATING_REQUEST_INVALID',400);
    input=JSON.parse(raw);
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==2
      ||!Object.hasOwn(input,'issueCommentId')||!Object.hasOwn(input,'approvedAt'))
      return fail('OPERATING_REQUEST_INVALID',400);
    strategyOperatingAudience(input);
  }catch{return fail('OPERATING_REQUEST_INVALID',400);}
  const authorization=request.headers.get('authorization');
  let identity;
  try{
    identity=await authorize({token:authorization?.startsWith('Bearer ')?authorization.slice(7):null,
      deploymentCommit,nowMs:clock().getTime(),eventWitness:input});
    if(identity?.authorized!==true||identity.reviewedCommit!==deploymentCommit)throw Error('AUTH_MISMATCH');
  }catch{return fail('OPERATING_DEPLOYMENT_OR_AUTH_MISMATCH',401);}
  let authority;
  try{
    authority=operatingAuthorityFromWitness({reviewedCommit:deploymentCommit,issuedAt:identity.issuedAt,
      issueCommentId:input.issueCommentId,approvedAt:input.approvedAt,nowIso:clock().toISOString()});
  }catch{return fail('OPERATING_REQUEST_INVALID',400);}
  try{
    // Do not create a new campaign or modify the existing journal.
    const ledger=await createLedger({env,reviewedCommit:deploymentCommit,requestTimeoutMs:5000}).read();
    if(!ledger?.record?.ledger||ledger.record.ledger.campaignId!==authority.campaignId
      ||ledger.record.ledger.initialCapitalEuro!==5000||ledger.record.liveTradingAllowed!==false
      ||ledger.record.brokerConnectivityAllowed!==false)return fail('OPERATING_GENESIS_REQUIRED',409);
    const report=await createAuthorityStore({env,reviewedCommit:deploymentCommit}).create(authority);
    return Response.json(report,{headers});
  }catch(error){
    return fail(error?.message==='R2_PROSPECTIVE_STRATEGY_OPERATING_AUTHORITY_ALREADY_EXISTS'
      ?'OPERATING_AUTHORITY_ALREADY_EXISTS':'OPERATING_AUTHORITY_RECHECK_REQUIRED',409);
  }
}
