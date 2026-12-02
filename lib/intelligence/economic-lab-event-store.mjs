// Research-only prospective event ledger. No broker or certified PAPER journal imports.
import {createHash} from 'node:crypto';
import {createResearchR2Transport} from './research-snapshot-r2-shadow.mjs';
import {runAdaptiveCapitalLab} from '../../scripts/lab-one-global-paper-economics.mjs';
const KEY='economic-lab/v1/ledger.json', MAX=1_000_000, MAX_EVENTS=256;
const fail=code=>{throw Error('ECONOMIC_LAB_'+code);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const timestamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const positive=x=>Number.isFinite(x)&&x>0;
const etag=x=>typeof x==='string'&&/^"[A-Za-z0-9._:+/=~-]{1,254}"$/.test(x);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys.split(',').sort().join(',');
const hash=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
function validEvent(e){
  if(!id(e?.id)||!timestamp(e.at)||!digest(e.evidenceDigest))fail('EVENT_IDENTITY');
  if(e.kind==='decision'){
    if(!exact(e,'kind,id,at,evidenceDigest,assets')||!Array.isArray(e.assets)||e.assets.length<1||e.assets.length>20)fail('DECISION_SHAPE');
    const seen=new Set();
    for(const a of e.assets){
      if(!exact(a,'instrument,stopProxy,foreign')||!id(a.instrument)||seen.has(a.instrument)||!positive(a.stopProxy)||a.stopProxy>1||typeof a.foreign!=='boolean')fail('ASSET_INVALID');
      seen.add(a.instrument);
    }
  }else if(e.kind==='outcome'){
    if(!exact(e,'kind,id,at,evidenceDigest,decisionId,observations')||!id(e.decisionId)||!Array.isArray(e.observations)||e.observations.length<1||e.observations.length>20)fail('OUTCOME_SHAPE');
    const seen=new Set();
    for(const o of e.observations){
      if(!exact(o,'instrument,entryAt,exitAt,entryPrice,exitPrice,entryFx,exitFx,entryDigest,exitDigest')||!id(o.instrument)||seen.has(o.instrument)||!timestamp(o.entryAt)||!timestamp(o.exitAt)||o.exitAt<=o.entryAt||o.exitAt>e.at||!positive(o.entryPrice)||!Number.isFinite(o.exitPrice)||o.exitPrice<0||!positive(o.entryFx)||!positive(o.exitFx)||!digest(o.entryDigest)||!digest(o.exitDigest))fail('OBSERVATION_INVALID');
      seen.add(o.instrument);
      const ret=o.exitPrice*o.exitFx/(o.entryPrice*o.entryFx)-1;
      if(!Number.isFinite(ret)||ret< -1)fail('RETURN_INVALID');
    }
  }else fail('EVENT_KIND');
}
export function replayEconomicLab(events){
  if(!Array.isArray(events)||events.length>MAX_EVENTS)fail('EVENT_LIMIT');
  const ids=new Map(),sample=[];let pending=null,last=null,lastRecorded=null;
  for(const stored of events){
    if(!stored||typeof stored!=='object')fail('STORED_EVENT_INVALID');
    const {recordedAt,...e}=stored;
    validEvent(e);
    if(!timestamp(recordedAt)||recordedAt<e.at||lastRecorded!==null&&recordedAt<lastRecorded||ids.has(e.id)||last!==null&&e.at<=last)fail('SEQUENCE_INVALID');
    if(e.kind==='decision'){
      if(pending)fail('DECISION_ALREADY_PENDING');
      pending=stored;
    }else{
      if(!pending||e.decisionId!==pending.id||e.observations.length!==pending.assets.length)fail('OUTCOME_WITHOUT_DECISION');
      const observed=new Map(e.observations.map(o=>[o.instrument,o]));
      sample.push(pending.assets.map(a=>{
        const o=observed.get(a.instrument);
        if(!o||o.entryAt<=pending.recordedAt||(!a.foreign&&(o.entryFx!==1||o.exitFx!==1)))fail('PROSPECTIVE_OR_FX_INVALID');
        return {instrument:a.instrument,stopProxy:a.stopProxy,foreign:a.foreign,ret:o.exitPrice*o.exitFx/(o.entryPrice*o.entryFx)-1};
      }));
      pending=null;
    }
    ids.set(e.id,e);last=e.at;lastRecorded=recordedAt;
  }
  return {sample,pendingDecision:pending,completedRounds:sample.length,certificationCredit:0,liveTradingAllowed:false};
}
function encode(events){
  replayEconomicLab(events);
  const body=canonical({schema:1,events,digest:hash(canonical(events))});
  if(Buffer.byteLength(body)>MAX)fail('BODY_LIMIT');
  return body;
}
function decode(body){
  if(!Buffer.isBuffer(body)||body.length>MAX)fail('READ_INVALID');
  let s,parsed;
  try{s=new TextDecoder('utf-8',{fatal:true}).decode(body);parsed=JSON.parse(s);}catch{fail('CORRUPT');}
  if(!exact(parsed,'schema,events,digest')||parsed.schema!==1||!digest(parsed.digest)||encode(parsed.events)!==s)fail('CORRUPT');
  return parsed.events;
}
// The authenticator must independently check the referenced market records,
// identity, FX semantics and actual collection timestamps; no permissive default.
export function createEconomicLabStore({transport,authenticateEvent,clock=()=>Date.now()}={}){
  if(typeof transport!=='function'||typeof authenticateEvent!=='function'||typeof clock!=='function')fail('CONFIG_REQUIRED');
  async function read(){
    const r=await transport({method:'GET',key:KEY});
    if(r?.status===404)return {events:[],version:null};
    if(r?.status!==200||!etag(r.etag))fail('READ_REJECTED');
    const events=decode(r.body);
    // A valid envelope digest is integrity checking, not evidence authentication.
    // Reauthenticate persisted events on every recovery, before replay or append.
    for(const stored of events){
      const {recordedAt,...event}=stored;
      if(await authenticateEvent(JSON.parse(canonical(event)))!==true)fail('UNAUTHENTICATED');
    }
    return {events,version:r.etag};
  }
  async function append(event){
    // Snapshot input before any await. Validate before serializing to avoid NaN coercion.
    validEvent(event);
    const e=JSON.parse(canonical(event));
    const current=await read(),previous=current.events.find(x=>x.id===e.id);
    if(previous){
      const {recordedAt:previousRecordedAt,...original}=previous;
      if(!timestamp(previousRecordedAt)||canonical(original)!==canonical(e))fail('CONFLICTING_REPLAY');
      return {status:'NOOP',certificationCredit:0,liveTradingAllowed:false};
    }
    // Keep the candidate immutable across the authentication call.
    if(await authenticateEvent(JSON.parse(canonical(e)))!==true)fail('UNAUTHENTICATED');
    const now=clock();
    if(!Number.isFinite(now)||Date.parse(e.at)>now)fail('FUTURE_EVENT');
    // Local write-start timestamp is not an independently proven R2 commit time.
    // The prospective guard is research-only, never certification evidence.
    const events=[...current.events,{...e,recordedAt:new Date(now).toISOString()}],body=encode(events);
    const result=await transport({method:'PUT',key:KEY,body,condition:current.version===null?{'if-none-match':'*'}:{'if-match':current.version}});
    if(result?.status===412)return {status:'CAS_CONFLICT_RELOAD_REQUIRED',certificationCredit:0,liveTradingAllowed:false};
    if(result?.status!==200)fail('WRITE_AMBIGUOUS_RELOAD_REQUIRED');
    const confirmed=await read();
    if(canonical(confirmed.events.slice(0,events.length))!==canonical(events))fail('READBACK_UNCONFIRMED');
    return {status:'RESEARCH_EVENT_COMMITTED',certificationCredit:0,liveTradingAllowed:false};
  }
  return {read,append};
}

// Explicitly opt-in: no workflow scheduling or provider authentication is implied.
export function createPrivateEconomicLabStore({env=process.env,authenticateEvent,clock}={}){
  if(env.FENICE_ECONOMIC_LAB_ENABLED!=='true')fail('DISABLED');
  return createEconomicLabStore({transport:createResearchR2Transport(env,{economicLabOnly:true}),authenticateEvent,clock});
}
export function evaluateEconomicLabLedger(events){
  const replay=replayEconomicLab(events);
  return {completedRounds:replay.completedRounds,pendingDecisionId:replay.pendingDecision?.id??null,
    researchOnly:true,marketProof:false,certificationCredit:0,liveTradingAllowed:false,
    // Observed EUR price returns (if the external evidence has been independently authenticated);
    // simulated execution costs and trade taxes remain assumptions, not realized P&L.
    valuation:replay.sample.length?runAdaptiveCapitalLab(replay.sample):null};
}
