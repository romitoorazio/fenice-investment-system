import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {operatingAuthorityFromOwnerEvent,operatingAuthorityFromWitness,buildOperatingAuthorityRecord,validOperatingAuthorityRecord,OPERATION_COMMAND} from '../lib/trading/one-global-strategy-operating-authority.mjs';
import {authorityFromGenesisWitness} from '../lib/trading/one-global-strategy-genesis.mjs';
import {createR2StrategyOperatingAuthorityStore} from '../lib/trading/one-global-r2-prospective-paper-store.mjs';
import {handleStrategyOperatingAuthority} from '../lib/trading/one-global-strategy-operating-authority-http.mjs';
import {invokeOperatingAuthority} from './authorize-one-global-strategy-operation.mjs';
import {authorizeOneGlobalStrategyOperationWorkflow,authorizeOneGlobalStrategyGenesisWorkflow,authorizeOneGlobalCloudWorkflow,STRATEGY_OPERATION_AUDIENCE,strategyOperatingAudience} from '../lib/trading/one-global-cloud-workflow-auth.mjs';
const sha='a'.repeat(40), nowIso='2026-12-03T19:00:00.000Z',approvedAt='2026-12-03T18:59:00.000Z',nowMs=Date.parse(nowIso);
const env={GITHUB_EVENT_NAME:'issue_comment',GITHUB_REPOSITORY:'romitoorazio/fenice-investment-system',
 GITHUB_REF:'refs/heads/main',GITHUB_RUN_ATTEMPT:'1',GITHUB_ACTOR:'romitoorazio',GITHUB_TRIGGERING_ACTOR:'romitoorazio',GITHUB_SHA:sha};
const user={id:255534957,login:'romitoorazio'};
const event={action:'created',repository:{full_name:env.GITHUB_REPOSITORY,owner:user},
 issue:{number:585},sender:user,comment:{id:123,user,author_association:'OWNER',body:OPERATION_COMMAND+' '+sha,
 created_at:approvedAt,updated_at:approvedAt}};
const args={event,env,checkedOutSha:sha,nowIso};
const authority=operatingAuthorityFromOwnerEvent(args);
assert.equal(authority.initialCapitalEuro,5000);assert.equal(authority.expiresAt,'2027-01-02T18:59:00.000Z');
assert.equal(authority.exitPolicy.stopLossPercent,5);assert.equal(authority.exitPolicy.takeProfitPercent,8);
assert.equal(authority.exitPolicy.maxHoldingDays,10);assert.equal(authority.liveTradingAllowed,false);
for(const invalid of [{...args,checkedOutSha:'b'.repeat(40)},
 {...args,event:{...event,comment:{...event.comment,body:'FENICE_AUTHORIZE_PAPER_GENESIS_V1 '+sha}}},
 {...args,event:{...event,comment:{...event.comment,body:OPERATION_COMMAND+' '+'b'.repeat(40)}}},
 {...args,event:{...event,comment:{...event.comment,updated_at:nowIso}}},
 {...args,env:{...env,GITHUB_RUN_ATTEMPT:'2'}},{...args,env:{...env,GITHUB_ACTOR:'other'}},
 {...args,event:{...event,issue:{number:585,pull_request:{}}}},
 {...args,nowIso:'2026-12-05T00:00:00.000Z'}])assert.throws(()=>operatingAuthorityFromOwnerEvent(invalid));
// Reconfirming a later deployment cannot extend the original campaign.
const laterApproved='2026-12-07T17:14:00.000Z',laterNow='2026-12-07T17:15:00.000Z';
const capped=operatingAuthorityFromWitness({reviewedCommit:sha,issueCommentId:125,approvedAt:laterApproved,nowIso:laterNow});
assert.equal(capped.expiresAt,'2027-01-03T21:22:50.000Z');
const cappedRecord=buildOperatingAuthorityRecord({authority:capped,reviewedCommit:sha,recordedAt:laterNow});
assert.equal(validOperatingAuthorityRecord(cappedRecord,{reviewedCommit:sha,nowIso:'2027-01-03T21:22:49.999Z'}),true);
assert.equal(validOperatingAuthorityRecord(cappedRecord,{reviewedCommit:sha,nowIso:capped.expiresAt}),false);
assert.equal(validOperatingAuthorityRecord({...cappedRecord,authority:{...capped,expiresAt:'2027-01-06T17:14:00.000Z'}},{reviewedCommit:sha,nowIso:laterNow}),false);
assert.throws(()=>operatingAuthorityFromWitness({reviewedCommit:sha,issueCommentId:126,approvedAt:'2027-01-03T21:22:50.000Z',nowIso:'2027-01-03T21:22:51.000Z'}));
const record=buildOperatingAuthorityRecord({authority,reviewedCommit:sha,recordedAt:nowIso});
assert.equal(validOperatingAuthorityRecord(record,{reviewedCommit:sha,nowIso}),true);
assert.equal(validOperatingAuthorityRecord(record,{reviewedCommit:'b'.repeat(40),nowIso}),false);
assert.equal(validOperatingAuthorityRecord({...record,automaticRenewalAllowed:true},{reviewedCommit:sha,nowIso}),false);
assert.equal(validOperatingAuthorityRecord({...record,authority:{...authority,exitPolicy:{...authority.exitPolicy,stopLossPercent:15}}},{reviewedCommit:sha,nowIso}),false);
assert.throws(()=>buildOperatingAuthorityRecord({authority:authorityFromGenesisWitness({reviewedCommit:sha,issueCommentId:123,approvedAt,nowIso}),reviewedCommit:sha,recordedAt:nowIso}));
let clockNow=nowIso,writes=0;
const objects=new Map();
const transport=async({method,key,body,condition})=>{
 assert.match(key,/^strategy-paper-5000\/authority\/[a-f0-9]{40}\.json$/);
 const old=objects.get(key);
 if(method==='GET')return old?{status:200,...old}:{status:404};
 assert.equal(condition['if-none-match'],'*');if(old)return {status:412};
 writes++;objects.set(key,{etag:'"v'+writes+'"',body:Buffer.from(body)});return {status:200};
};
const storage=createR2StrategyOperatingAuthorityStore({transport,reviewedCommit:sha,clock:()=>clockNow});
assert.equal((await storage.read()).state,'OPERATING_AUTHORITY_MISSING');
const results=await Promise.allSettled([storage.create(authority),storage.create(authority)]);
assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(writes,1);
assert.deepEqual((await storage.read()).authority,authority);
const conflicting=operatingAuthorityFromWitness({reviewedCommit:sha,issueCommentId:124,approvedAt,nowIso});
await assert.rejects(storage.create(conflicting),/AUTHORITY_ALREADY_EXISTS/);
assert.equal(writes,1);assert.deepEqual((await storage.read()).authority,authority);
const other=createR2StrategyOperatingAuthorityStore({transport,reviewedCommit:'b'.repeat(40),clock:()=>clockNow});
assert.equal((await other.read()).state,'OPERATING_AUTHORITY_MISSING');
await assert.rejects(other.create(authority));assert.equal(writes,1);
clockNow=authority.expiresAt;
assert.deepEqual(await storage.read(),{state:'OPERATING_AUTHORITY_EXPIRED',authority:null});
await assert.rejects(storage.create(authority));assert.equal(writes,1);
clockNow=nowIso;
const key=[...objects.keys()][0],old=objects.get(key);
objects.set(key,{...old,body:Buffer.from(JSON.stringify({...record,automaticRenewalAllowed:true}))});
await assert.rejects(storage.read(),/AUTHORITY_CORRUPT/);
objects.set(key,old);
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture',use:'sig',alg:'RS256'};
const ts=Math.floor(nowMs/1000);
const eventWitness={issueCommentId:123,approvedAt};
const claims={iss:'https://token.actions.githubusercontent.com',aud:strategyOperatingAudience(eventWitness),
 sub:'repo:romitoorazio/fenice-investment-system:ref:refs/heads/main',repository:env.GITHUB_REPOSITORY,
 repository_id:'1298430952',repository_owner_id:'255534957',repository_owner:'romitoorazio',
 ref:'refs/heads/main',ref_type:'branch',event_name:'issue_comment',actor:'romitoorazio',actor_id:'255534957',
 run_attempt:'1',runner_environment:'github-hosted',sha,workflow_sha:sha,run_id:'12345',
 workflow_ref:env.GITHUB_REPOSITORY+'/.github/workflows/one-global-strategy-paper-operation-authority.yml@refs/heads/main',
 iat:ts,nbf:ts-5,exp:ts+300};
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function jwt(c=claims){const s=enc({alg:'RS256',typ:'JWT',kid:jwk.kid})+'.'+enc(c);return s+'.'+sign('RSA-SHA256',Buffer.from(s),privateKey).toString('base64url');}
let jwksCalls=0;
const fetcher=async url=>{assert.equal(url,'https://token.actions.githubusercontent.com/.well-known/jwks');jwksCalls++;return Response.json({keys:[jwk]});};
const auth=(c=claims,deploymentCommit=sha,witness=eventWitness)=>authorizeOneGlobalStrategyOperationWorkflow({token:jwt(c),nowMs,fetcher,deploymentCommit,eventWitness:witness});
assert.deepEqual(await auth(),{authorized:true,reviewedCommit:sha,issuedAt:ts});
for(const delta of [{actor_id:'0'},{actor:'other'},{run_attempt:'2'},{event_name:'schedule'},
 {workflow_ref:claims.workflow_ref.replace('operation-authority','genesis')},{workflow_sha:'b'.repeat(40)},{aud:'other'}]){
 const before=jwksCalls;await assert.rejects(auth({...claims,...delta}),/AUTH_DENIED/);assert.equal(jwksCalls,before);
}
await assert.rejects(auth(claims,'b'.repeat(40)),/AUTH_DENIED/);
await assert.rejects(auth(claims,sha,{...eventWitness,issueCommentId:124}),/AUTH_DENIED/);
await assert.rejects(auth(claims,sha,{...eventWitness,approvedAt:nowIso}),/AUTH_DENIED/);
await assert.rejects(authorizeOneGlobalStrategyGenesisWorkflow({token:jwt(),nowMs,fetcher,deploymentCommit:sha}),/AUTH_DENIED/);
await assert.rejects(authorizeOneGlobalCloudWorkflow({token:jwt(),nowMs,fetcher}),/AUTH_DENIED/);
const report={created:true,privateReadbackVerified:true,reviewedCommit:sha,approvedAt,expiresAt:authority.expiresAt,
 automaticRenewalAllowed:false,newFills:0,certificationCredit:0,liveTradingAllowed:false};
let ledgerReads=0,grants=0;
const deps={env:{VERCEL_ENV:'production',VERCEL_GIT_COMMIT_SHA:sha},clock:()=>new Date(nowIso),
 authorize:async({token,eventWitness:witness})=>{if(token!=='fixture')throw Error('deny');return auth(claims,sha,witness);},
 createLedger:()=>({read:async()=>{ledgerReads++;return {record:{ledger:{campaignId:authority.campaignId,initialCapitalEuro:5000},liveTradingAllowed:false,brokerConnectivityAllowed:false}};}}),
 createAuthorityStore:()=>({create:async a=>{grants++;assert.deepEqual(a,authority);return report;}})};
function req(body={issueCommentId:123,approvedAt},token='fixture'){
 const raw=JSON.stringify(body);return new Request(STRATEGY_OPERATION_AUDIENCE,{method:'POST',
 headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(raw))},body:raw});
}
assert.equal((await handleStrategyOperatingAuthority(req(undefined,'bad'),deps)).status,401);
assert.equal((await handleStrategyOperatingAuthority(req({issueCommentId:123,approvedAt,capital:9999}),deps)).status,400);
assert.equal((await handleStrategyOperatingAuthority(req(),{...deps,env:{...deps.env,VERCEL_ENV:'preview'}})).status,403);
assert.equal((await handleStrategyOperatingAuthority(req({issueCommentId:124,approvedAt}),deps)).status,401);
assert.equal((await handleStrategyOperatingAuthority(req({issueCommentId:'123',approvedAt}),deps)).status,400);
assert.equal((await handleStrategyOperatingAuthority(req({issueCommentId:123,approvedAt:'2026-12-03'}),deps)).status,400);
assert.equal(ledgerReads,0);assert.equal(grants,0);
assert.equal((await handleStrategyOperatingAuthority(req(),{...deps,createLedger:()=>({read:async()=>null})})).status,409);
assert.equal(grants,0);
const res=await handleStrategyOperatingAuthority(req(),deps);assert.equal(res.status,200);assert.deepEqual(await res.json(),report);
assert.equal(grants,1);
let calls=0;
const clientEnv={ACTIONS_ID_TOKEN_REQUEST_URL:'https://pipelines.actions.githubusercontent.com/oidc',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'synthetic'};
assert.deepEqual(await invokeOperatingAuthority({authority,env:clientEnv,fetcher:async(url,opt)=>{
 if(++calls===1){assert.equal(new URL(url).searchParams.get('audience'),strategyOperatingAudience(eventWitness));return Response.json({value:'x'.repeat(120)});}
 assert.equal(url,STRATEGY_OPERATION_AUDIENCE);assert.deepEqual(JSON.parse(opt.body),{issueCommentId:123,approvedAt});
 return Response.json({...report,privateData:'not returned'});
}}),report);
let failedCalls=0;
await assert.rejects(invokeOperatingAuthority({authority,env:clientEnv,fetcher:async()=>{
 if(++failedCalls===1)return Response.json({value:'x'.repeat(120)});
 throw Error('private transport failure');
}}),/^Error: OPERATING_CLOUD_UNCONFIRMED$/);
console.log('PASS strategy operating authority: separate command/OIDC, exact SHA, immutable R2, expiry, no auto renewal, no fills. Fixtures only.');
