import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createHandoffStore,KEY,FILES,assertCurrentMain,safeHandoffDiagnostic} from './v7-outcome-handoff-r2.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const isolation={modifiesV6DecisionLedger:false,executionEligible:false,paperCertificationEligible:false,brokerSubmissionAllowed:false,liveTradingAllowed:false};
const edgeFlags=['feedsV6CalibrationPolicy','modifiesPaperEvidence','changesCommitteeDecisions','executionEligible','paperCertificationEligible','brokerSubmissionAllowed','liveTradingAllowed'];
const edgeIsolation={researchOnly:true,...Object.fromEntries(edgeFlags.map(flag=>[flag,false]))};
const base=Object.fromEntries(FILES.map(n=>[n,hash('baseline '+n)]));
const bundle=(baseline,n)=>{const files={
  [FILES[0]]:JSON.stringify({isolation,ledgerRecordCount:n,methodology:{feedsV6CalibrationPolicy:false},researchEdge:{hasVerifiedProfit:false,isolation:edgeIsolation}}),
  [FILES[1]]:JSON.stringify({isolation,recordCount:n,records:Array.from({length:n},(_,i)=>({id:i}))})
};return {version:1,files,manifest:{version:1,kind:'V7_RESEARCH_PROTECTED_HANDOFF',baseCommit:'a'.repeat(40),
  runId:String(n),runAttempt:'1',event:'schedule',researchOnly:true,publicationConfirmed:false,certificationCredit:0,liveTradingAllowed:false,
  files:FILES.map(name=>({name,sha256:hash(files[name]),baseSha256:baseline[name],size:Buffer.byteLength(files[name])}))}}};
let data=null,rev=0,conflict=false;
const transport=async({method,key,body,condition})=>{
  assert.equal(key,KEY);
  if(method==='GET')return data?{status:200,etag:'"v'+rev+'"',body:Buffer.from(data)}:{status:404};
  if(conflict)return {status:412};
  assert.deepEqual(condition,data?{'if-match':'"v'+rev+'"'}:{'if-none-match':'*'});
  data=Buffer.from(body);rev++;return {status:200};
};
const store=createHandoffStore(transport),first=bundle(base,1);
assert.equal(await store.pending(base),null);
assert.equal(await store.persist(first),'PENDING_DURABLY_STORED');
assert.equal(await store.persist(first),'NOOP');
assert.deepEqual(await store.pending(base),first);
await assert.rejects(store.persist(bundle(base,2)),/PENDING_PUBLICATION/);
assert.deepEqual(await store.pending(base),first);
const published=Object.fromEntries(first.manifest.files.map(e=>[e.name,e.sha256]));
assert.equal(await store.pending(published),null);
const second=bundle(published,2);
conflict=true;await assert.rejects(store.persist(second),/CAS_OR_WRITE/);conflict=false;
assert.deepEqual(await store.pending(base),first);
assert.equal(await store.persist(second),'PENDING_DURABLY_STORED');
assert.deepEqual(await store.pending(published),second);
const bad=structuredClone(second);bad.files[FILES[1]]+=' ';
await assert.rejects(store.persist(bad),/INTEGRITY_INVALID/);
console.log('V7 durable handoff tests PASS: pending re-export, no overwrite, published advance, CAS conflict, integrity');

const checkout='a'.repeat(40), token='synthetic-token';
const current=async(url,options)=>{assert.equal(url,'https://api.github.com/repos/romitoorazio/fenice-investment-system/git/ref/heads/main');assert.equal(options.redirect,'error');return {ok:true,json:async()=>({ref:'refs/heads/main',object:{type:'commit',sha:checkout}})};};
await assertCurrentMain({checkout,token,fetchImpl:current});
await assert.rejects(assertCurrentMain({checkout:'b'.repeat(40),token,fetchImpl:current}),/MAIN_STALE/);
await assert.rejects(assertCurrentMain({checkout,token:'',fetchImpl:current}),/MAIN_AUTH_REQUIRED/);
await assert.rejects(assertCurrentMain({checkout,token,fetchImpl:async()=>({ok:false})}),/MAIN_READ_FAILED/);
await assert.rejects(assertCurrentMain({checkout,token,fetchImpl:async()=>{throw Error('network');}}),/MAIN_READ_FAILED/);
console.log('V7 protected main freshness tests PASS');

function withEdgeIsolation(source,edge){
  const modified=structuredClone(source),name=FILES[0];
  const report=JSON.parse(modified.files[name]);
  report.researchEdge.isolation=edge;
  modified.files[name]=JSON.stringify(report);
  const entry=modified.manifest.files.find(e=>e.name===name);
  entry.sha256=hash(modified.files[name]);entry.size=Buffer.byteLength(modified.files[name]);
  return modified;
}
for(const edge of [undefined,{}, {...edgeIsolation,researchOnly:false},
  ...edgeFlags.map(flag=>({...edgeIsolation,[flag]:true})),
  ...edgeFlags.map(flag=>Object.fromEntries(Object.entries(edgeIsolation).filter(([key])=>key!==flag)))]){
  const unsafe=withEdgeIsolation(second,edge);
  const before=Buffer.from(data);
  await assert.rejects(store.persist(unsafe),/EDGE_ISOLATION_INVALID/);
  assert.deepEqual(data,before);
  data=Buffer.from(JSON.stringify(unsafe));
  await assert.rejects(store.pending(published),/EDGE_ISOLATION_INVALID/);
  data=before;
}
assert.deepEqual(await store.pending(published),second);
console.log('V7 nested edge isolation regression: PASS');

for(const code of ["V7_DURABLE_HANDOFF_MANIFEST_INVALID","V7_DURABLE_HANDOFF_INTEGRITY_INVALID","V7_DURABLE_HANDOFF_JSON_INVALID","V7_DURABLE_HANDOFF_ISOLATION_INVALID","V7_DURABLE_HANDOFF_EDGE_ISOLATION_INVALID","V7_DURABLE_HANDOFF_COUNT_OR_POLICY_INVALID","V7_DURABLE_HANDOFF_READ_REJECTED","V7_DURABLE_HANDOFF_BASELINE_INVALID","V7_DURABLE_HANDOFF_BODY_LIMIT","V7_DURABLE_HANDOFF_PENDING_PUBLICATION","V7_DURABLE_HANDOFF_CAS_OR_WRITE_RELOAD_REQUIRED","V7_DURABLE_HANDOFF_READBACK_UNCONFIRMED","V7_DURABLE_HANDOFF_MAIN_AUTH_REQUIRED","V7_DURABLE_HANDOFF_MAIN_READ_FAILED","V7_DURABLE_HANDOFF_MAIN_STALE","V7_DURABLE_HANDOFF_CONTEXT_INVALID","V7_DURABLE_HANDOFF_ORIGIN_INVALID","RESEARCH_R2_CONFIG_REQUIRED","RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_ENDPOINT_PROTOCOL","RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_ENDPOINT_HOST","RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_ENDPOINT_COMPONENTS","RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_BUCKET","RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_ACCESS_KEY","RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_SECRET_KEY","RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_SHARED_CREDENTIAL","RESEARCH_R2_SCOPE_CONFLICT","RESEARCH_R2_V7_HANDOFF_KEY_REQUIRED","RESEARCH_R2_REQUEST_INVALID","RESEARCH_R2_TRANSPORT_FAILED"])assert.equal(safeHandoffDiagnostic(Error(code)),code);
for(const message of ['https://private.example/path?secret=synthetic','V7_DURABLE_HANDOFF_MAIN_STALE synthetic-token','RESEARCH_R2_TRANSPORT_FAILED: secret','unexpected error'])assert.equal(safeHandoffDiagnostic(Error(message)),'V7_DURABLE_HANDOFF_UNCLASSIFIED');
assert.equal(safeHandoffDiagnostic(Object.assign(Error('secret path'),{code:'ENOENT'})),'V7_DURABLE_HANDOFF_FILE_MISSING');
assert.equal(safeHandoffDiagnostic(Object.assign(Error('secret path'),{code:'EACCES'})),'V7_DURABLE_HANDOFF_FILE_PERMISSION');
assert.equal(safeHandoffDiagnostic(Object.assign(Error('secret path'),{code:'EPERM'})),'V7_DURABLE_HANDOFF_FILE_PERMISSION');
assert.equal(safeHandoffDiagnostic({message:'V7_DURABLE_HANDOFF_MAIN_STALE'}),'V7_DURABLE_HANDOFF_UNCLASSIFIED');
console.log('V7 sanitized failure diagnostics regression: PASS');
