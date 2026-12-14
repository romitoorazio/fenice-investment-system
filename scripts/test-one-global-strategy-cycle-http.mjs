import assert from 'node:assert/strict';
import {handlePrivateStrategyCycle,readStrategyCycleInputs,verifyStrategyWaitProvenance} from '../lib/trading/one-global-strategy-cycle-http.mjs';
const release='a'.repeat(40),source='b'.repeat(40);
const env={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_SHA:release};
const flags={certificationCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false};
const req=(body)=>new Request('https://example.invalid/',{method:'POST',headers:{Authorization:'Bearer fixture'},...(body===undefined?{}:{body})});
let reads=0,cycles=0,registries=0;
const entitlements={sources:[],sessions:[],fx:[]};
const args={env,authorize:async({deploymentCommit})=>({authorized:true,deploymentCommitFromRuntime:deploymentCommit,sourceCommit:source}),
  loadInputs:async commit=>{reads++;assert.equal(commit,source);return {committee:{allDecisions:[]},instruments:[]};},
  registryReader:()=>({read:async commit=>{registries++;assert.equal(commit,release);return entitlements;}}),
  collector:({entitlements:e})=>async()=>({captures:[],entitlements:e}),
  runCycle:async opts=>{cycles++;assert.equal(opts.reviewedCommit,release);
    assert.deepEqual(await opts.collectMarketEvidence({targets:[]}),{captures:[],entitlements});
    return {state:'NO_NEW_VIRTUAL_FILLS',newFills:0,buySignals:0,qualifiedMarketListings:0,
      blockers:['COMMITTEE_MISSING_FUTURE_OR_STALE','COMMITTEE_NOT_READY_WITH_CONFIRMATION','private detail'],...flags};}};
assert.equal((await handlePrivateStrategyCycle(req(),{...args,env:{}})).status,403);
assert.equal((await handlePrivateStrategyCycle(req(),{...args,authorize:async()=>({authorized:false})})).status,401);
assert.equal((await handlePrivateStrategyCycle(new Request('https://example.invalid/'),args)).status,405);
for(const identity of [{authorized:true,deploymentCommitFromRuntime:source,sourceCommit:source},
  {authorized:true,deploymentCommitFromRuntime:release,sourceCommit:'main'}])
  assert.equal((await handlePrivateStrategyCycle(req(),{...args,authorize:async()=>identity})).status,401);
assert.equal((await handlePrivateStrategyCycle(req('{}'),args)).status,400);
const streamed=bytes=>new Request('https://example.invalid/',{method:'POST',duplex:'half',
  headers:{Authorization:'Bearer fixture','Content-Length':String(bytes.length)},
  body:new ReadableStream({start(controller){if(bytes.length)controller.enqueue(Uint8Array.from(bytes));controller.close();}})});
assert.equal((await handlePrivateStrategyCycle(streamed([1]),args)).status,400);
assert.equal(reads,0);assert.equal(cycles,0);assert.equal(registries,0);
const response=await handlePrivateStrategyCycle(req(),args);
assert.equal(response.status,200);assert.deepEqual(await response.json(),{state:'NO_NEW_VIRTUAL_FILLS',newFills:0,buySignals:0,
  qualifiedMarketListings:0,marketRegistryState:'VERIFIED',committeeFresh:false,committeeReady:false,...flags});
assert.equal(cycles,1);assert.equal(registries,1);
const emptyStream=streamed([]);
assert.notEqual(emptyStream.body,null);
assert.equal((await handlePrivateStrategyCycle(emptyStream,args)).status,200);
assert.equal(cycles,2);assert.equal(registries,2);
const invalidReport=await handlePrivateStrategyCycle(req(),{...args,runCycle:async()=>({
  ...flags,state:'NO_NEW_VIRTUAL_FILLS',newFills:0,certificationCredit:1})});
assert.equal(invalidReport.status,409);
assert.equal((await invalidReport.json()).newFills,null);
let delayedCycles=0;
const runEodCycle=async input=>{
  delayedCycles++;assert.equal(input.reviewedCommit,release);
  return {state:'NO_NEW_VIRTUAL_FILLS',newFills:0,eodState:'PLAN_RECORDED',...flags};
};
const missing=await handlePrivateStrategyCycle(req(),{...args,runEodCycle,
  registryReader:()=>({read:async()=>{throw Error('R2_PROSPECTIVE_STRATEGY_REGISTRY_MISSING');}})});
assert.equal(missing.status,200);
assert.deepEqual(await missing.json(),{state:'NO_NEW_VIRTUAL_FILLS',newFills:0,eodState:'PLAN_RECORDED',marketRegistryState:'MISSING',...flags});
const decisionReceipt='c'.repeat(64);
const recorded=await handlePrivateStrategyCycle(req(),{...args,
  runEodCycle:async()=>({state:'NO_NEW_VIRTUAL_FILLS',newFills:0,eodState:'NO_QUALIFIED_PLAN',decisionReceipt,...flags}),
  registryReader:()=>({read:async()=>{throw Error('R2_PROSPECTIVE_STRATEGY_REGISTRY_MISSING');}})});
assert.equal(recorded.status,200);
assert.deepEqual(await recorded.json(),{state:'NO_NEW_VIRTUAL_FILLS',newFills:0,eodState:'NO_QUALIFIED_PLAN',
  decision:'ATTENDERE',decisionReceipt,marketRegistryState:'MISSING',...flags});
const invalidReceipt=await handlePrivateStrategyCycle(req(),{...args,
  runEodCycle:async()=>({state:'NO_NEW_VIRTUAL_FILLS',newFills:0,eodState:'NO_QUALIFIED_PLAN',
    decisionReceipt:[decisionReceipt],...flags}),
  registryReader:()=>({read:async()=>{throw Error('R2_PROSPECTIVE_STRATEGY_REGISTRY_MISSING');}})});
assert.equal(invalidReceipt.status,409);
const invalid=await handlePrivateStrategyCycle(req(),{...args,runEodCycle,
  registryReader:()=>({read:async()=>{throw Error('R2_PROSPECTIVE_STRATEGY_REGISTRY_INVALID');}})});
assert.equal(invalid.status,409);assert.equal((await invalid.json()).state,'PRIVATE_REGISTRY_INVALID');
assert.equal(delayedCycles,1);
const unclear=await handlePrivateStrategyCycle(req(),{...args,runCycle:async()=>{throw Error('private upstream');}});
assert.equal((await unclear.json()).newFills,null);
const seen=[];
const inputs=await readStrategyCycleInputs(source,async url=>{
  seen.push(url);assert(url.includes('/'+source+'/data/'));
  return Response.json(url.endsWith('investment-committee.json')?{allDecisions:[]}:{instruments:[]});
});
assert.equal(seen.length,3);assert.deepEqual(inputs,{committee:{allDecisions:[]},instruments:[]});
await assert.rejects(readStrategyCycleInputs('main',async()=>{throw Error('unexpected network');}),/STRATEGY_INPUT_INVALID/);
const foundationCommit='d'.repeat(40);
const foundation={generatedAt:'2026-12-14T15:00:00.000Z',version:39};
const terminal={generatedAt:'2026-12-14T15:10:00.000Z',mode:'research',
  worldResearch:{brokerOrdersAllowed:false,paperEligible:0},guardrails:{violations:[]}};
const canonical={foundationCommit,foundationGeneratedAt:foundation.generatedAt,
  terminalGeneratedAt:terminal.generatedAt,generatedAt:'2026-12-14T15:11:00.000Z',allDecisions:[]};
const proofRoot='https://raw.githubusercontent.com/romitoorazio/fenice-investment-system/';
const proofUrls={
  committee:proofRoot+source+'/data/investment-committee.json',
  terminal:proofRoot+source+'/data/terminal-intelligence.json',
  foundation:proofRoot+source+'/data/latest-snapshot.json',
  claimed:proofRoot+foundationCommit+'/data/latest-snapshot.json'
};
const proofRequests=[];
const proofFetch=async url=>{
  proofRequests.push(url);
  if(url===proofUrls.committee)return Response.json(canonical);
  if(url===proofUrls.terminal)return Response.json(terminal);
  if(url===proofUrls.foundation||url===proofUrls.claimed)return Response.json(foundation);
  throw Error('unexpected revision or path');
};
assert.equal(await verifyStrategyWaitProvenance(source,canonical,proofFetch),true);
assert.deepEqual([...proofRequests].sort(),Object.values(proofUrls).sort());
const largeSnapshotFetch=bytes=>async url=>
  url===proofUrls.foundation||url===proofUrls.claimed
    ?Response.json({...foundation,padding:'x'.repeat(bytes)}):proofFetch(url);
assert.equal(await verifyStrategyWaitProvenance(source,canonical,largeSnapshotFetch(3_605_296)),true);
assert.equal(await verifyStrategyWaitProvenance(source,canonical,largeSnapshotFetch(5_000_001)),false);
assert.equal(await verifyStrategyWaitProvenance(source,{...canonical,foundationCommit:'e'.repeat(40)},proofFetch),false);
assert.equal(await verifyStrategyWaitProvenance(source,{...canonical,foundationGeneratedAt:terminal.generatedAt},proofFetch),false);
assert.equal(await verifyStrategyWaitProvenance(source,{...canonical,researchOnly:true},proofFetch),false);
assert.equal(await verifyStrategyWaitProvenance(source,canonical,async url=>url.includes('/'+foundationCommit+'/')?
  Response.json({...foundation,version:38}):proofFetch(url)),false);
assert.equal(await verifyStrategyWaitProvenance(source,canonical,async()=>{throw Error('unavailable');}),false);
console.log('PASS scheduled private strategy boundary: authenticated bodyless call, pinned data, private registry, sanitized no-fill report.');
