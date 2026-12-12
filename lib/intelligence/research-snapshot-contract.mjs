// Staging contract for Foundation/Terminal research only. No broker, journal,
 // provider transport, production cutover or certification authority.
import {createHash} from 'node:crypto';
// The full Foundation snapshot reached 3,605,296 bytes in a real run.
export const RESEARCH_SNAPSHOT_OBJECT_MAX_BYTES=5_000_000;
export const researchSnapshotFileMaxBytes=name=>
  name==='latest-snapshot.json'?RESEARCH_SNAPSHOT_OBJECT_MAX_BYTES:3_000_000;
const ALLOWED=Object.freeze({
  foundation:Object.freeze(['latest-snapshot.json','source-health.json','fundamental-research.json']),
  terminal:Object.freeze(['terminal-intelligence.json','terminal-alerts.json','terminal-state.json','investment-committee.json','calibration-analysis.json'])
});
// The existing three-file Foundation format remains readable during rollout.
// The expanded format is an exact five-file set, never arbitrary extra files.
export const FOUNDATION_DIAGNOSTIC_FILES=Object.freeze(['global-source-health.json','intelligence-quality.json']);
export function researchSnapshotFileNames(producer,count){
  if(!Object.hasOwn(ALLOWED,producer))return null;
  const base=ALLOWED[producer];
  if(count===base.length)return base;
  if(producer==='foundation'&&count===base.length+FOUNDATION_DIAGNOSTIC_FILES.length)
    return [...base,...FOUNDATION_DIAGNOSTIC_FILES];
  return null;
}
const sha=b=>createHash('sha256').update(b).digest('hex');
const fail=code=>{throw Error('RESEARCH_SNAPSHOT_'+code);};
const iso=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
const digestOk=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function validateOrigin(origin){
  if(!origin||typeof origin!=='object'||!own(ALLOWED,origin.producer)
    ||typeof origin.commit!=='string'||!/^[a-f0-9]{40}$/.test(origin.commit)
    ||!Number.isSafeInteger(origin.runId)||origin.runId<=0
    ||!Number.isSafeInteger(origin.runAttempt)||origin.runAttempt<=0
    ||!iso(origin.generatedAt)||!['schedule','workflow_run','workflow_dispatch','push'].includes(origin.event))
    fail('ORIGIN_INVALID');
  const normalized={producer:origin.producer,commit:origin.commit,runId:origin.runId,
    runAttempt:origin.runAttempt,generatedAt:origin.generatedAt,event:origin.event};
  // Terminal is triggered by successful Foundation workflow_run, not its own cron.
  // Persist the upstream identity; independent authentication remains mandatory.
  if(origin.event==='workflow_run'){
    const u=origin.upstream;
    if(origin.producer!=='terminal'||!u||u.event!=='schedule'
      ||!Number.isSafeInteger(u.runId)||u.runId<=0||u.runId===origin.runId
      ||!Number.isSafeInteger(u.runAttempt)||u.runAttempt<=0
      ||typeof u.commit!=='string'||!/^[a-f0-9]{40}$/.test(u.commit)
      ||!iso(u.completedAt)||Date.parse(u.completedAt)>Date.parse(origin.generatedAt))
      fail('UPSTREAM_INVALID');
    normalized.upstream={runId:u.runId,runAttempt:u.runAttempt,commit:u.commit,
      event:u.event,completedAt:u.completedAt};
  }else if(origin.upstream!==undefined)fail('UPSTREAM_INVALID');
  return normalized;
}
function bytesFor(name,value){
  if(typeof value!=='string'||Buffer.byteLength(value)<2||Buffer.byteLength(value)>researchSnapshotFileMaxBytes(name))fail('BODY_LIMIT');
  let parsed;try{parsed=JSON.parse(value);}catch{fail('JSON_INVALID');}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))fail('JSON_SHAPE');
  return Buffer.from(value,'utf8');
}
export function buildResearchSnapshot({origin,files}={}){
  const metadata=validateOrigin(origin);
  if(!files||typeof files!=='object'||Array.isArray(files))fail('FILE_SET_INVALID');
  const names=researchSnapshotFileNames(metadata.producer,Object.keys(files).length);
  if(!names||!names.every(name=>own(files,name)))fail('FILE_SET_INVALID');
  const entries=names.map(name=>{
    const body=bytesFor(name,files[name]),digest=sha(body);
    return {name,digest,size:body.length,key:'research-snapshots/v1/objects/'+digest+'.json'};
  });
  const manifest={schema:1,kind:'FENICE_RESEARCH_SNAPSHOT',origin:metadata,
    researchOnly:true,marketProof:false,liveTradingAllowed:false,certificationCredit:0,entries};
  const body=JSON.stringify(manifest)+'\n';
  const digest=sha(body);
  return {manifest,body,digest,key:'research-snapshots/v1/manifests/'+digest+'.json'};
}
// The caller must independently authenticate run provenance and freshness.
// A manifest is a content integrity claim, not proof of a scheduled exchange event.
export function verifyResearchSnapshot({body,digest,files}={}){
  if(typeof body!=='string'||Buffer.byteLength(body)>32768||!digestOk(digest)||sha(body)!==digest)fail('MANIFEST_HASH');
  let parsed;try{parsed=JSON.parse(body);}catch{fail('MANIFEST_JSON');}
  const expected=buildResearchSnapshot({origin:parsed?.origin,files});
  if(expected.body!==body||expected.digest!==digest)fail('MANIFEST_MISMATCH');
  return expected.manifest;
}

// Pure shadow-pointer transition. The caller must authenticate provenance
// independently and use the exact storage ETag/version in an atomic CAS.
// No transport or publication is performed here.
export function planResearchShadowAdvance({candidate,current=null,now,maxAgeMs}={}){
  if(!iso(now)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<=0)fail('CLOCK_INVALID');
  const next=verifyResearchSnapshot(candidate);
  const age=Date.parse(now)-Date.parse(next.origin.generatedAt);
  if(age<0||age>maxAgeMs)fail('CANDIDATE_STALE_OR_FUTURE');
  const key='research-snapshots/v1/shadow/'+next.origin.producer+'/latest.json';
  let expectedVersion=null;
  if(current!==null){
    if(typeof current.version!=='string'||current.version.length===0||current.version.length>512)fail('VERSION_INVALID');
    const previous=verifyResearchSnapshot(current.snapshot);
    if(previous.origin.producer!==next.origin.producer)fail('PRODUCER_MISMATCH');
    expectedVersion=current.version;
    if(current.snapshot.digest===candidate.digest)return {action:'NOOP',key,expectedVersion,digest:candidate.digest};
    const old=previous.origin,n=next.origin;
    if(n.runId===old.runId&&n.runAttempt===old.runAttempt)fail('RUN_CONFLICT');
    if(n.runId<old.runId||(n.runId===old.runId&&n.runAttempt<=old.runAttempt)||Date.parse(n.generatedAt)<=Date.parse(old.generatedAt))fail('NON_MONOTONIC');
  }
  return {action:'ADVANCE',key,expectedVersion,digest:candidate.digest,
    manifestKey:'research-snapshots/v1/manifests/'+candidate.digest+'.json'};
}
