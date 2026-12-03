/** Dedicated production-only virtual genesis. No broker, market data, append or historical credit. */
import {authorizeOneGlobalStrategyGenesisWorkflow} from './one-global-cloud-workflow-auth.mjs';
import {authorityFromGenesisWitness,initializeOnly} from './one-global-strategy-genesis.mjs';
import {createR2StrategyPaperStore} from './one-global-r2-prospective-paper-store.mjs';

const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'};
const fail=(state,status)=>Response.json({state,newFills:0,certificationCredit:0,liveTradingAllowed:false},{status,headers});
export async function handleStrategyGenesis(request,{env=process.env,clock=()=>new Date(),authorize=authorizeOneGlobalStrategyGenesisWorkflow,createStore=createR2StrategyPaperStore}={}){
  const deploymentCommit=env.VERCEL_GIT_COMMIT_SHA;
  if(env.VERCEL_ENV!=='production'||! /^[a-f0-9]{40}$/.test(deploymentCommit||''))
    return fail('PAPER_GENESIS_DEPLOYMENT_OR_AUTH_MISMATCH',403);
  const authorization=request.headers.get('authorization');
  let identity;
  try{
    identity=await authorize({
      token:authorization?.startsWith('Bearer ')?authorization.slice(7):null,deploymentCommit,nowMs:clock().getTime()});
    if(identity?.authorized!==true||identity.reviewedCommit!==deploymentCommit)throw Error('AUTH_MISMATCH');
  }catch{return fail('PAPER_GENESIS_DEPLOYMENT_OR_AUTH_MISMATCH',401);}
  let authority;
  try{
    const length=Number(request.headers.get('content-length'));
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json'
      ||!Number.isSafeInteger(length)||length<1||length>256)
      return fail('PAPER_GENESIS_REQUEST_INVALID',400);
    const raw=await request.text();
    if(Buffer.byteLength(raw)!==length)return fail('PAPER_GENESIS_REQUEST_INVALID',400);
    const input=JSON.parse(raw);
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==2
      ||!Object.hasOwn(input,'issueCommentId')||!Object.hasOwn(input,'approvedAt'))
      return fail('PAPER_GENESIS_REQUEST_INVALID',400);
    authority=authorityFromGenesisWitness({reviewedCommit:identity.reviewedCommit,
      issuedAt:identity.issuedAt,issueCommentId:input.issueCommentId,approvedAt:input.approvedAt,
      nowIso:clock().toISOString()});
  }catch{return fail('PAPER_GENESIS_REQUEST_INVALID',400);}
  // Eight bounded R2 round trips at 5s each + 5s JWKS leave 15s
  // margin inside the 60s production function; client allows 75s.
  try{
    const report=await initializeOnly({authority,store:createStore({env,reviewedCommit:deploymentCommit,requestTimeoutMs:5000})});
    return Response.json(report,{headers});
  }catch(error){
    // No private keys, provider payload, ledger bytes or raw errors leave production.
    return fail(error?.message==='PAPER_GENESIS_ALREADY_EXISTS'?'PAPER_GENESIS_ALREADY_EXISTS':'PAPER_GENESIS_RECHECK_REQUIRED',409);
  }
}
