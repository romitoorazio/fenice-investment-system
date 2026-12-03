import assert from 'node:assert/strict';
import {handleStrategyGenesis} from '../lib/trading/one-global-strategy-genesis-http.mjs';
import {invokeGenesis} from './initialize-one-global-strategy-paper.mjs';
import {authorityFromGenesisWitness} from '../lib/trading/one-global-strategy-genesis.mjs';
import {STRATEGY_GENESIS_AUDIENCE} from '../lib/trading/one-global-cloud-workflow-auth.mjs';
const sha='a'.repeat(40), nowIso='2026-12-03T17:01:00.000Z', approvedAt='2026-12-03T17:00:00.000Z';
const clock=()=>new Date(nowIso);
const env={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_SHA:sha};
const witness={reviewedCommit:sha,issueCommentId:123,approvedAt,nowIso};
const authority=authorityFromGenesisWitness(witness);
let stores=0,initializations=0,auths=0;
const record={liveTradingAllowed:false,brokerConnectivityAllowed:false,ledger:{
  campaignId:authority.campaignId,initialCapitalEuro:5000,cashEuro:5000,events:[],positions:{}}};
const deps={env,clock,authorize:async({token,deploymentCommit,nowMs})=>{
  auths++;assert.equal(deploymentCommit,sha);assert.equal(nowMs,clock().getTime());
  if(token!=='fixture-identity')throw Error('deny');
  return {authorized:true,reviewedCommit:sha,issuedAt:clock().getTime()/1000};
},createStore:({env:actualEnv,reviewedCommit,requestTimeoutMs})=>{
  stores++;assert.equal(actualEnv,env);assert.equal(reviewedCommit,sha);assert.equal(requestTimeoutMs,5000);
  return {initialize:async a=>{
    assert.deepEqual(a,authority);return {created:++initializations===1};
  },read:async()=>({record})};
}};
function req(input={issueCommentId:123,approvedAt},opts={}){
  const body=typeof input==='string'?input:JSON.stringify(input);
  return new Request(STRATEGY_GENESIS_AUDIENCE,{method:'POST',headers:{
    Authorization:'Bearer fixture-identity','Content-Type':'application/json',
    'Content-Length':String(Buffer.byteLength(body)),...opts},body});
}
const check=async(input,opts,override,expected)=>{
  const response=await handleStrategyGenesis(req(input,opts),{...deps,...override});
  assert.equal(response.status,expected);return response.json();
};
await check(undefined,{}, {env:{...env,VERCEL_ENV:'preview'}},403);
assert.equal(auths,0);
await check(undefined,{Authorization:'Bearer wrong'}, {},401);
await check(undefined,{}, {authorize:async()=>({authorized:true,reviewedCommit:'b'.repeat(40)})},401);
for(const invalid of [{issueCommentId:123,approvedAt,capital:1000},{issueCommentId:0,approvedAt},
  {issueCommentId:123,approvedAt:'2026-12-01T00:00:00.000Z'},
  {issueCommentId:123,approvedAt:'2026-12-03T18:00:00.000Z'},'{',null,[]])
  await check(invalid,{}, {},400);
await check(undefined,{'Content-Length':'1'}, {},400);
await check(undefined,{'Content-Type':'text/plain'}, {},400);
assert.equal(stores,0);assert.equal(initializations,0);
const success=await check(undefined,{}, {},200);
assert.equal(success.initialCapitalEuro,5000);assert.equal(success.privateReadbackVerified,true);
assert.equal(success.existingEvents,0);assert.equal(success.newFills,0);assert.equal(success.certificationCredit,0);
assert.equal(success.liveTradingAllowed,false);
assert.equal((await check(undefined,{}, {},409)).state,'PAPER_GENESIS_ALREADY_EXISTS');
const clientEnv={ACTIONS_ID_TOKEN_REQUEST_URL:'https://pipelines.actions.githubusercontent.com/oidc?x=1',
 ACTIONS_ID_TOKEN_REQUEST_TOKEN:'synthetic-request-token'};
let calls=0;
const fetcher=async(url,options)=>{
  calls++;
  if(calls===1){
    assert.equal(new URL(url).searchParams.get('audience'),STRATEGY_GENESIS_AUDIENCE);
    assert.equal(options.headers.Authorization,'Bearer synthetic-request-token');
    return Response.json({value:'x'.repeat(120)});
  }
  assert.equal(url,STRATEGY_GENESIS_AUDIENCE);assert.equal(options.redirect,'error');
  assert.equal(options.headers.Authorization,'Bearer '+'x'.repeat(120));
  assert.deepEqual(JSON.parse(options.body),{issueCommentId:123,approvedAt});
  return Response.json({...success,privateSecret:'fixture-not-returned'});
};
assert.deepEqual(await invokeGenesis({authority,env:clientEnv,fetcher}),success);
assert.equal(calls,2);
await assert.rejects(invokeGenesis({authority,env:{...clientEnv,ACTIONS_ID_TOKEN_REQUEST_URL:'https://invalid.example/'},fetcher:async()=>{throw Error('must not fetch');}}),/OIDC_UNAVAILABLE/);
for(const response of [Response.json({...success,created:false}),Response.json({...success,newFills:1}),
  Response.json({state:'PAPER_GENESIS_RECHECK_REQUIRED'},{status:409})]){
  let count=0;
  await assert.rejects(invokeGenesis({authority,env:clientEnv,fetcher:async()=>++count===1?Response.json({value:'x'.repeat(120)}):response}),/PAPER_GENESIS_/);
}
console.log('PASS production genesis HTTP and OIDC client: synthetic identity/storage only, denied requests perform no writes.');
