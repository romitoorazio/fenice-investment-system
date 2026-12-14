/** Independent prospective PAPER storage. Not a historical migration or LIVE adapter. */
import {createHash,createHmac,randomUUID,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {request as httpsRequest} from 'node:https';
import {resolvePrivateR2Config} from './one-global-r2-config.mjs';
import {newOneGlobalEodPaperLedger,replayOneGlobalEodPaperLedger} from './one-global-eod-paper.mjs';
import {auditOneGlobalStrategyLedger} from './one-global-strategy-ledger-audit.mjs';
import {verifyStrategyExecutionReceipt,MAX_STRATEGY_EXECUTION_RECEIPT_BYTES,validStrategyMarketRegistry} from './one-global-strategy-execution-receipts.mjs';
import {assessOneGlobalStrategyAuthority} from './one-global-strategy-exits.mjs';
import {buildOperatingAuthorityRecord,validOperatingAuthorityRecord} from './one-global-strategy-operating-authority.mjs';
import {ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID,runWorldPaperV7} from './world-paper-v7.mjs';
import {STRATEGY_EOD_MODE} from './one-global-strategy-eod-mark.mjs';
import {STRATEGY_EOD_RECEIPT,replayStrategyEodMarks,strategyMilanPostCloseDate,
  validStrategyEodPlan,verifyStrategyEodReceipt} from './one-global-strategy-eod-evidence.mjs';

const PREFIX='fenice/one-global/prospective-paper/';
const CURRENT='ledger.json';
const MAX=1_600_000;
const CONTEXT='evidence/settlement-inputs.json', CONTEXT_MAX=500_000, RAW_MAX=8_000_000;
const AI_RESEARCH='research/world-ai/';
const AI_BUDGET='research/ai-budget/monthly.json';
const STRATEGY_PREFIX='strategy-paper-5000/';
const STRATEGY_CURRENT=STRATEGY_PREFIX+'ledger.json';
const STRATEGY_SNAPSHOTS=STRATEGY_PREFIX+'snapshots/';
const STRATEGY_AUTHORITY=STRATEGY_PREFIX+'authority/';
const STRATEGY_RECEIPTS=STRATEGY_PREFIX+'receipts/';
const STRATEGY_REGISTRIES=STRATEGY_PREFIX+'registries/';
const STRATEGY_DECISIONS=STRATEGY_PREFIX+'decisions/';
const strategyKey=/^strategy-paper-5000\/(?:ledger\.json|snapshots\/[a-f0-9]{64}\.json|authority\/[a-f0-9]{40}\.json|receipts\/[a-f0-9]{64}\.json|registries\/[a-f0-9]{40}\.json|decisions\/[1-9][0-9]{0,19}\.json)$/;
const hashOk=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const keyLimit=key=>key.startsWith(STRATEGY_DECISIONS)?2048:key.startsWith(STRATEGY_REGISTRIES)?500_000:key.startsWith(STRATEGY_RECEIPTS)?MAX_STRATEGY_EXECUTION_RECEIPT_BYTES:key.startsWith(STRATEGY_AUTHORITY)?8192:key===AI_BUDGET?1024:key===CONTEXT?CONTEXT_MAX:key.startsWith('evidence/raw/')?RAW_MAX:key.startsWith(AI_RESEARCH)?16000:MAX;
const sha=b=>createHash('sha256').update(b).digest('hex');
const hmac=(k,b)=>createHmac('sha256',k).update(b).digest();
const fail=code=>{throw Error('R2_PROSPECTIVE_'+code);};
const iso=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
/** Runtime ordering for this uncertified R2 campaign only; not provider upload chronology. */
export function assertR2ProspectiveClockAfterReadback({proof,recordedAt}={}){
  if(proof?.provenance!=='R2_PRIVATE_READBACK_ONLY'||proof.historicalChronologyProven!==false
    ||!iso(proof.readbackObservedAt)||!iso(recordedAt)||recordedAt<proof.readbackObservedAt)
    fail('PRECOMMIT_READBACK_CLOCK_INVALID');
}
const tag=s=>typeof s==='string'&&/^"[A-Za-z0-9._:+/=~-]{1,254}"$/.test(s);
const encode=o=>JSON.stringify(o)+'\n';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// Direct HTTPS avoids framework removal of the provider's opaque version tag.
// No redirects, arbitrary paths, public access, DELETE or unconditional PUT.
function signedTransport(env,{config=resolvePrivateR2Config(env),backup=false,timeoutMs=8000}={}){
  if(![5000,8000].includes(timeoutMs))fail('TRANSPORT_TIMEOUT_INVALID');
  const c=config;
  return async ({method,key,body='',condition={}})=>{
    const permitted=backup?/^encrypted\/[a-f0-9]{64}\.bin$/.test(key)
      :strategyKey.test(key)||/^(ledger\.json|snapshots\/[a-f0-9]{64}\.json|evidence\/settlement-inputs\.json|evidence\/observations\/[a-f0-9]{64}\.json|evidence\/raw\/[a-f0-9]{64}|research\/world-ai\/[a-f0-9]{64}\.json|research\/ai-budget\/monthly\.json)$/.test(key);
    if(!permitted)fail('KEY_INVALID');
    if(key.startsWith(STRATEGY_REGISTRIES)&&method!=='GET')fail('STRATEGY_REGISTRY_READ_ONLY');
    if((backup||key.startsWith('evidence/raw/')||key.startsWith('evidence/observations/')
      ||key.startsWith(AI_RESEARCH)||key.startsWith(STRATEGY_SNAPSHOTS)||key.startsWith(STRATEGY_AUTHORITY)||key.startsWith(STRATEGY_RECEIPTS)||key.startsWith(STRATEGY_DECISIONS))
      &&method==='PUT'&&condition['if-none-match']!=='*')fail('IMMUTABLE_CREATE_ONLY');
    if(method==='PUT'&&Buffer.byteLength(body)>keyLimit(key)+(backup?29:0))fail('BODY_LIMIT');
    if(!['GET','PUT'].includes(method)||(method==='PUT'&&!('if-match' in condition||'if-none-match' in condition)))fail('METHOD_INVALID');
    const url=new URL('/'+c.bucket+'/'+PREFIX+key,c.endpoint);
    const stamp=new Date().toISOString().replace(/[:-]|\.\d{3}/g,'');
    const day=stamp.slice(0,8),scope=day+'/auto/s3/aws4_request';
    const headers={host:url.host,'x-amz-date':stamp,'x-amz-content-sha256':sha(body),...condition};
    const names=Object.keys(headers).sort(),signed=names.join(';');
    const canonical=[method,url.pathname,'',names.map(k=>k+':'+headers[k]+'\n').join(''),signed,sha(body)].join('\n');
    const signingKey=hmac(hmac(hmac(hmac('AWS4'+c.secretAccessKey,day),'auto'),'s3'),'aws4_request');
    const signature=hmac(signingKey,['AWS4-HMAC-SHA256',stamp,scope,sha(canonical)].join('\n')).toString('hex');
    return new Promise((resolve,reject)=>{
      const req=httpsRequest(url,{method,signal:AbortSignal.timeout(timeoutMs),headers:{...headers,
        authorization:'AWS4-HMAC-SHA256 Credential='+c.accessKeyId+'/'+scope+', SignedHeaders='+signed+', Signature='+signature,
        'accept-encoding':'identity',...(method==='PUT'?{'content-type':backup||key.startsWith('evidence/raw/')?'application/octet-stream':'application/json','content-length':Buffer.byteLength(body)}:{})}},res=>{
        let size=0;const chunks=[];
        res.on('error',()=>reject(Error('R2_PROSPECTIVE_TRANSPORT_FAILED')));
        res.on('aborted',()=>reject(Error('R2_PROSPECTIVE_TRANSPORT_FAILED')));
        res.on('data',chunk=>{size+=chunk.length;if(size>keyLimit(key)+(backup?29:0)){res.destroy(Error('R2_PROSPECTIVE_BODY_LIMIT'));return;}chunks.push(chunk);});
        res.on('end',()=>{const tags=res.headersDistinct.etag??[];
          resolve({status:res.statusCode,etag:tags.length===1?tags[0]:null,body:Buffer.concat(chunks)});});
      });
      req.on('error',()=>reject(Error('R2_PROSPECTIVE_TRANSPORT_FAILED')));
      req.end(method==='PUT'?body:undefined);
    });
  };
}
function backupConfig(env){
  const primary=resolvePrivateR2Config(env);
  const endpoint=env.R2_BACKUP_ENDPOINT??primary.endpoint;
  const bucket=env.R2_BACKUP_BUCKET_NAME;
  const accessKeyId=env.R2_BACKUP_ACCESS_KEY_ID;
  const secretAccessKey=env.R2_BACKUP_SECRET_ACCESS_KEY;
  const encryptionKey=env.R2_BACKUP_ENCRYPTION_KEY_HEX;
  let url;
  try{url=new URL(endpoint);}catch{fail('INDEPENDENT_BACKUP_CONFIG_REQUIRED_ENDPOINT');}
  if(url.protocol!=='https:'||! /^[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/.test(url.hostname)
    ||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash)
    fail('INDEPENDENT_BACKUP_CONFIG_REQUIRED_ENDPOINT');
  if(bucket===primary.bucket||!/^fenice-paper-backup(?:-[a-z0-9-]{1,32})?$/.test(bucket||''))
    fail('INDEPENDENT_BACKUP_CONFIG_REQUIRED_BUCKET');
  if(typeof accessKeyId!=='string'||!accessKeyId.trim()||accessKeyId===primary.accessKeyId
    ||typeof secretAccessKey!=='string'||!secretAccessKey.trim()||secretAccessKey===primary.secretAccessKey)
    fail('INDEPENDENT_BACKUP_CONFIG_REQUIRED_CREDENTIALS');
  if(typeof encryptionKey!=='string'||! /^[a-f0-9]{64}$/.test(encryptionKey))
    fail('INDEPENDENT_BACKUP_CONFIG_REQUIRED_ENCRYPTION_KEY');
  return {config:{endpoint:url.origin,bucket,accessKeyId,secretAccessKey},key:Buffer.from(encryptionKey,'hex'),backupAccountSeparated:url.hostname.split('.')[0]!==new URL(primary.endpoint).hostname.split('.')[0]};
}
function encryptBackup(bytes,key,digest){
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from('FENICE_R2_BACKUP_V1:'+digest));
  const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);
  return Buffer.concat([Buffer.from([1]),iv,cipher.getAuthTag(),encrypted]);
}
function decryptBackup(bytes,key,digest){
  if(!Buffer.isBuffer(bytes)||bytes.length<30||bytes.length>MAX+29||bytes[0]!==1)fail('INDEPENDENT_BACKUP_FORMAT_INVALID');
  let clear;
  try{
    const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(1,13));
    decipher.setAAD(Buffer.from('FENICE_R2_BACKUP_V1:'+digest));
    decipher.setAuthTag(bytes.subarray(13,29));
    clear=Buffer.concat([decipher.update(bytes.subarray(29)),decipher.final()]);
  }catch{fail('INDEPENDENT_BACKUP_AUTHENTICATION_FAILED');}
  if(sha(clear)!==digest)fail('INDEPENDENT_BACKUP_HASH_MISMATCH');
  return {clear,record:validate(clear)};
}
function validate(body){
  if(!Buffer.isBuffer(body)||body.length>MAX)fail('BODY_INVALID');
  let record;
  try{record=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));}catch{fail('JSON_INVALID');}
  if(record?.kind!=='ONE_GLOBAL_INDEPENDENT_PROSPECTIVE_PAPER'
    ||record.schema!==1||!iso(record.startedAt)||!/^[a-f0-9-]{36}$/.test(record.originId||'')
    ||record.historicalCredit!==0||record.liveTradingAllowed!==false
    ||record.brokerConnectivityAllowed!==false||record.ledgerSha256!==sha(encode(record.ledger)))fail('ENVELOPE_INVALID');
  const ledger=record.ledger;
  if(replayOneGlobalEodPaperLedger(ledger).valid!==true)fail('REPLAY_INVALID');
  if(ledger.events.some(e=>!iso(e.recordedAt)||e.recordedAt<record.startedAt
    ||(e.kind==='SIGNAL'&&(!iso(e.decisionAt)||e.decisionAt<record.startedAt))))fail('PRE_GENESIS_EVENT');
  return record;
}
function pack(record,ledger){return encode({...record,ledger,ledgerSha256:sha(encode(ledger))});}

function privateObjects(request){
  async function readObject(key,condition={}){
    const out=await request({method:'GET',key,condition});
    if(out.status===404&&!Object.keys(condition).length)return null;
    if(out.status!==200||!tag(out.etag)||!Buffer.isBuffer(out.body)||out.body.length>keyLimit(key))fail('READ_REJECTED');
    if(condition['if-match']&&out.etag!==condition['if-match'])fail('VERSION_MISMATCH');
    return out;
  }
  async function put(key,body,condition){
    if(Buffer.byteLength(body)>keyLimit(key))fail('BODY_LIMIT');
    const out=await request({method:'PUT',key,body,condition});
    if(![200,412].includes(out.status))fail('WRITE_AMBIGUOUS_RELOAD_REQUIRED');
    return out;
  }
  return {readObject,put};
}

// Read only: a separate owner-controlled private registry, not a document
// supplied by a quote, receipt, browser or execution caller. No application
// writer is permitted for this namespace. Each release has its own snapshot.
export function createR2StrategyMarketRegistryReader({env=process.env,transport}={}){
  const {readObject}=privateObjects(transport??signedTransport(env));
  return {
    async read(reviewedCommit){
      if(typeof reviewedCommit!=='string'||!/^[a-f0-9]{40}$/.test(reviewedCommit))
        fail('STRATEGY_REGISTRY_RELEASE_INVALID');
      const found=await readObject(STRATEGY_REGISTRIES+reviewedCommit+'.json');
      if(!found)fail('STRATEGY_REGISTRY_MISSING');
      let record;
      try{record=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(found.body));}
      catch{fail('STRATEGY_REGISTRY_INVALID');}
      if(record?.kind!=='ONE_GLOBAL_STRATEGY_MARKET_REGISTRY'||record.version!==1
        ||record.reviewedCommit!==reviewedCommit||!validStrategyMarketRegistry(record.entitlements))
        fail('STRATEGY_REGISTRY_INVALID');
      return structuredClone(record.entitlements);
    }
  };
}

// The runtime must independently establish the reviewed commit and authenticate
// the original vendor receipts. Storage verifies durability, replay and linkage.
export function createR2StrategyPaperStore({env=process.env,transport,clock=()=>new Date().toISOString(),
  reviewedCommit=null,requestTimeoutMs=8000}={}){
  const {readObject,put}=privateObjects(transport??signedTransport(env,{timeoutMs:requestTimeoutMs}));
  const paperCampaignId=ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID;
  const snapshotKey=bytes=>STRATEGY_SNAPSHOTS+sha(bytes)+'.json';
  const requireAuthority=(authority,nowIso)=>{
    if(!assessOneGlobalStrategyAuthority(authority,nowIso,reviewedCommit))
      fail('STRATEGY_OWNER_AUTHORITY_REQUIRED');
  };
  function verify(bytes){
    let record;
    try{record=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
    catch{fail('STRATEGY_RECORD_JSON_INVALID');}
    const nowIso=clock();
    const {ledger,receiptDigests,startedAt}=record??{};
    if(record?.kind!=='ONE_GLOBAL_STRATEGY_PAPER' ||record.version!==1
      ||!iso(nowIso)||!iso(startedAt)||startedAt>nowIso
      ||record.liveTradingAllowed!==false||record.brokerConnectivityAllowed!==false
      ||!auditOneGlobalStrategyLedger({ledger,nowIso,paperCampaignId}).valid
      ||!Array.isArray(receiptDigests)||receiptDigests.length!==ledger.events.length
      ||!receiptDigests.every(hashOk)||new Set(receiptDigests).size!==receiptDigests.length
      ||(record.eodPlan!==undefined&&(!validStrategyEodPlan(record.eodPlan)
        ||record.eodPlan.committedAt<startedAt||record.eodPlan.committedAt>nowIso
        ||![ledger.events[0]?.prevHash??ledger.lastHash,...ledger.events.map(event=>event.hash)]
          .includes(record.eodPlan.ledgerTip)))
      ||ledger.events.some(event=>event.executedAt<startedAt))
      fail('STRATEGY_RECORD_REPLAY_INVALID');
    return record;
  }
  async function current(condition={}){
    const found=await readObject(STRATEGY_CURRENT,condition);
    if(!found)return null;
    const record=verify(found.body);
    const snapshot=await readObject(snapshotKey(found.body));
    if(!snapshot?.body.equals(found.body))fail('STRATEGY_SNAPSHOT_NOT_VERIFIED');
    return {etag:found.etag,record};
  }
  async function save(record,condition,beforeCommit=()=>{}){
    const body=Buffer.from(encode(record));
    verify(body);
    const key=snapshotKey(body);
    await put(key,body,{'if-none-match':'*'});
    const snapshot=await readObject(key);
    if(!snapshot?.body.equals(body))fail('STRATEGY_SNAPSHOT_NOT_VERIFIED');
    beforeCommit();
    return put(STRATEGY_CURRENT,body,condition);
  }
  const nativeOnly=env.VERCEL_ENV==='production';
  const registryReader=nativeOnly?createR2StrategyMarketRegistryReader({env,transport}):null;
  const delayedEvidence=createProspectiveR2PaperStore({env,transport,clock});
  // One bounded operation-local cache: do not retain authorization snapshots
  // between independent archive/append operations or cache failed reads.
  async function receiptVerificationOptions(commit,registryCache){
    if(!registryReader)return {nativeOnly};
    if(!registryCache.has(commit))registryCache.set(commit,await registryReader.read(commit));
    return {nativeOnly,trustedRegistry:registryCache.get(commit)};
  }
  async function verifyReceipt(receipt,event,expectedCommit,cache){
    if(event?.marketEvidenceMode!==STRATEGY_EOD_MODE&&receipt?.kind!==STRATEGY_EOD_RECEIPT){
      verifyStrategyExecutionReceipt(receipt,{event,reviewedCommit:expectedCommit,
        ...await receiptVerificationOptions(expectedCommit??receipt.reviewedCommit,cache.registries)});
      return;
    }
    if(!hashOk(receipt?.planSnapshot)||!hashOk(receipt.closeArchive))fail('STRATEGY_EOD_RECEIPT_INVALID');
    let plan=cache.plans.get(receipt.planSnapshot);
    if(!plan){
      const snapshot=await readObject(STRATEGY_SNAPSHOTS+receipt.planSnapshot+'.json');
      if(!snapshot||sha(snapshot.body)!==receipt.planSnapshot)fail('STRATEGY_EOD_PLAN_SNAPSHOT_MISSING');
      plan=verify(snapshot.body).eodPlan;
      if(!validStrategyEodPlan(plan))fail('STRATEGY_EOD_PLAN_SNAPSHOT_INVALID');
      cache.plans.set(receipt.planSnapshot,plan);
    }
    if(!cache.marks.has(receipt.closeArchive))
      cache.marks.set(receipt.closeArchive,await replayStrategyEodMarks(delayedEvidence,receipt.closeArchive));
    verifyStrategyEodReceipt({receipt,event,plan,marks:cache.marks.get(receipt.closeArchive),reviewedCommit:expectedCommit});
  }
  const receiptCache=()=>({registries:new Map(),plans:new Map(),marks:new Map()});
  async function readReceipt(digest,event,expectedCommit,cache){
    if(!hashOk(digest))fail('STRATEGY_RECEIPT_DIGEST_INVALID');
    const found=await readObject(STRATEGY_RECEIPTS+digest+'.json');
    if(!found||sha(found.body)!==digest)fail('STRATEGY_EXECUTION_RECEIPT_MISSING_OR_CORRUPT');
    let receipt;
    try{receipt=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(found.body));}
    catch{fail('STRATEGY_EXECUTION_RECEIPT_INVALID');}
    await verifyReceipt(receipt,event,expectedCommit,cache);
    return receipt;
  }
  return {
    read:()=>current(),
    async archiveEodWait({expectedEtag,authority,runId,sourceCommit,foundationCommit,committeeSha256,asOf,sessionDate}){
      requireAuthority(authority,clock());
      const grant=await createR2StrategyOperatingAuthorityStore({env,transport,clock,reviewedCommit}).read();
      if(grant.state!=='OPERATING_AUTHORITY_VERIFIED'||!same(grant.authority,authority))
        fail('STRATEGY_PERSISTED_OPERATING_AUTHORITY_REQUIRED');
      if(!tag(expectedEtag)||typeof runId!=='string'||!/^[1-9][0-9]{0,19}$/.test(runId)
        ||![sourceCommit,foundationCommit].every(commit=>typeof commit==='string'&&/^[a-f0-9]{40}$/.test(commit))
        ||!hashOk(committeeSha256)||!iso(asOf)||asOf<grant.recordedAt||asOf>clock()
        ||strategyMilanPostCloseDate(asOf)!==sessionDate)fail('STRATEGY_WAIT_DECISION_INVALID');
      const previous=await current({'if-match':expectedEtag});
      if(!previous||Object.values(previous.record.ledger.positions).some(position=>position.quantity>0)
        ||previous.record.eodPlan?.targetDate===sessionDate)fail('STRATEGY_WAIT_LEDGER_CHANGED');
      const record={kind:'ONE_GLOBAL_STRATEGY_PAPER_DECISION',version:1,decision:'ATTENDERE',newFills:0,
        runId,reviewedCommit,sourceCommit,foundationCommit,committeeSha256,sessionDate,
        ledgerTip:previous.record.ledger.lastHash,certificationCredit:0,liveTradingAllowed:false};
      const key=STRATEGY_DECISIONS+runId+'.json';
      const beforeWrite=clock();
      requireAuthority(authority,beforeWrite);
      if(strategyMilanPostCloseDate(beforeWrite)!==sessionDate)
        fail('STRATEGY_WAIT_DECISION_WINDOW_ELAPSED');
      const body=Buffer.from(encode({...record,recordedAt:asOf}));
      await put(key,body,{'if-none-match':'*'});
      const found=await readObject(key);
      if(!found)fail('STRATEGY_WAIT_READBACK_UNCONFIRMED');
      const {recordedAt,...confirmed}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(found.body));
      if(!same(confirmed,record)||!iso(recordedAt)||recordedAt<grant.recordedAt||recordedAt>clock()
        ||strategyMilanPostCloseDate(recordedAt)!==sessionDate)fail('STRATEGY_WAIT_READBACK_UNCONFIRMED');
      return sha(found.body);
    },
    async recordEodPlan({expectedEtag,plan,authority}){
      const now=clock();
      requireAuthority(authority,now);
      const grant=await createR2StrategyOperatingAuthorityStore({env,transport,clock,reviewedCommit}).read();
      if(grant.state!=='OPERATING_AUTHORITY_VERIFIED'||!same(grant.authority,authority))
        fail('STRATEGY_PERSISTED_OPERATING_AUTHORITY_REQUIRED');
      if(!tag(expectedEtag)||!validStrategyEodPlan(plan)||plan.reviewedCommit!==reviewedCommit
        ||plan.committedAt<grant.recordedAt||plan.committedAt>now
        ||strategyMilanPostCloseDate(now)!==plan.referenceDate)fail('STRATEGY_EOD_PLAN_INVALID');
      const condition={'if-match':expectedEtag};
      const previous=await current(condition);
      if(!previous||plan.ledgerTip!==previous.record.ledger.lastHash
        ||(previous.record.eodPlan&&previous.record.eodPlan.targetDate>=plan.targetDate))fail('STRATEGY_EOD_PLAN_ALREADY_RECORDED_OR_STALE');
      const record={...previous.record,eodPlan:plan};
      const outcome=await save(record,condition,()=>{
        const beforeCommit=clock();
        requireAuthority(authority,beforeCommit);
        if(strategyMilanPostCloseDate(beforeCommit)!==plan.referenceDate)fail('STRATEGY_EOD_PLAN_WINDOW_ELAPSED');
      });
      if(outcome.status!==200)fail('STRATEGY_CAS_CONFLICT_RELOAD_REQUIRED');
      const confirmed=await current();
      if(!confirmed||!same(confirmed.record,record))fail('STRATEGY_READBACK_UNCONFIRMED');
      return confirmed;
    },
    async archiveExecutionReceipt(receipt,authority){
      const cache=receiptCache();
      requireAuthority(authority,clock());
      const grant=await createR2StrategyOperatingAuthorityStore({env,transport,clock,reviewedCommit}).read();
      if(grant.state!=='OPERATING_AUTHORITY_VERIFIED'||!same(grant.authority,authority))
        fail('STRATEGY_PERSISTED_OPERATING_AUTHORITY_REQUIRED');
      await verifyReceipt(receipt,receipt?.event,reviewedCommit,cache);
      if(receipt.event.executedAt<grant.recordedAt||receipt.event.executedAt>clock()
        ||receipt.event.executedAt>=authority.expiresAt)fail('STRATEGY_EVENT_OUTSIDE_OWNER_WINDOW');
      const body=Buffer.from(encode(receipt)),digest=sha(body);
      await put(STRATEGY_RECEIPTS+digest+'.json',body,{'if-none-match':'*'});
      await readReceipt(digest,receipt.event,reviewedCommit,cache);
      return {digest,privateReadbackVerified:true};
    },
    async initialize(authority){
      requireAuthority(authority,clock());
      const previous=await current();
      if(previous)return {created:false,...previous};
      const startedAt=clock();
      requireAuthority(authority,startedAt);
      const {paperLedger:ledger}=runWorldPaperV7({nowIso:startedAt,paperCampaignId});
      const record={kind:'ONE_GLOBAL_STRATEGY_PAPER',version:1,startedAt,ledger,
        receiptDigests:[],liveTradingAllowed:false,brokerConnectivityAllowed:false};
      const outcome=await save(record,{'if-none-match':'*'});
      const confirmed=await current();
      if(!confirmed)fail('STRATEGY_GENESIS_NOT_VERIFIED');
      return {created:outcome.status===200,...confirmed};
    },
    async append({expectedEtag,ledger,receiptDigests,authority}){
      const cache=receiptCache();
      requireAuthority(authority,clock());
      const grant=await createR2StrategyOperatingAuthorityStore({env,transport,clock,reviewedCommit}).read();
      if(grant.state!=='OPERATING_AUTHORITY_VERIFIED'||!same(grant.authority,authority))
        fail('STRATEGY_PERSISTED_OPERATING_AUTHORITY_REQUIRED');
      if(!tag(expectedEtag)||!Array.isArray(receiptDigests)||!receiptDigests.length)
        fail('STRATEGY_APPEND_INVALID');
      const condition={'if-match':expectedEtag};
      const {record:previous}=await current(condition);
      const prior=previous.ledger.events;
      if(!Array.isArray(ledger?.events)||ledger.events.length!==prior.length+receiptDigests.length
        ||!prior.every((event,index)=>event.hash===ledger.events[index]?.hash))
        fail('STRATEGY_APPEND_PREFIX_CHANGED');
      if(ledger.events.slice(prior.length).some(event=>!iso(event?.executedAt)
        ||event.executedAt<grant.recordedAt||event.executedAt<authority.approvedAt||event.executedAt>=authority.expiresAt))
        fail('STRATEGY_EVENT_OUTSIDE_OWNER_WINDOW');
      if(!receiptDigests.every(hashOk)||new Set([...previous.receiptDigests,...receiptDigests]).size!==ledger.events.length)
        fail('STRATEGY_RECORD_REPLAY_INVALID');
      // Historical receipts belong to their original reviewed releases, not
      // necessarily today's release. Verify every previous event before mutation.
      for(let index=0;index<prior.length;index++)
        await readReceipt(previous.receiptDigests[index],prior[index],undefined,cache);
      const planSnapshot=previous.eodPlan?sha(encode(previous)):null;
      for(let index=0;index<receiptDigests.length;index++){
        const event=ledger.events[prior.length+index];
        const receipt=await readReceipt(receiptDigests[index],event,reviewedCommit,cache);
        if(event.marketEvidenceMode===STRATEGY_EOD_MODE&&(receipt.planSnapshot!==planSnapshot
          ||previous.eodPlan?.ledgerTip!==previous.ledger.lastHash))fail('STRATEGY_EOD_PLAN_CHANGED_RELOAD_REQUIRED');
      }
      const record={...previous,ledger,receiptDigests:[...previous.receiptDigests,...receiptDigests]};
      requireAuthority(authority,clock());
      const outcome=await save(record,condition,()=>requireAuthority(authority,clock()));
      if(outcome.status!==200)fail('STRATEGY_CAS_CONFLICT_RELOAD_REQUIRED');
      const confirmed=await current();
      if(!confirmed||!same(confirmed.record,record))
        fail('STRATEGY_READBACK_UNCONFIRMED');
      return confirmed;
    },
  };
}

// One immutable operating approval per reviewed release. Read is strict and
// expired grants never renew themselves. No generic paths, ledger writes or broker.
export function createR2StrategyOperatingAuthorityStore({env=process.env,transport,
  clock=()=>new Date().toISOString(),reviewedCommit=null}={}){
  if(typeof reviewedCommit!=='string'||!/^[a-f0-9]{40}$/.test(reviewedCommit))
    fail('STRATEGY_OPERATING_REVIEWED_COMMIT_REQUIRED');
  const {readObject,put}=privateObjects(transport??signedTransport(env,{timeoutMs:5000}));
  const key=STRATEGY_AUTHORITY+reviewedCommit+'.json';
  async function current(){
    const found=await readObject(key);
    if(!found)return null;
    let record;
    try{record=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(found.body));}
    catch{fail('STRATEGY_OPERATING_AUTHORITY_CORRUPT');}
    if(!validOperatingAuthorityRecord(record,{reviewedCommit,nowIso:clock(),requireActive:false}))
      fail('STRATEGY_OPERATING_AUTHORITY_CORRUPT');
    return {record,body:found.body};
  }
  return {
    async read(){
      const found=await current();
      if(!found)return {state:'OPERATING_AUTHORITY_MISSING',authority:null};
      if(!validOperatingAuthorityRecord(found.record,{reviewedCommit,nowIso:clock()}))
        return {state:'OPERATING_AUTHORITY_EXPIRED',authority:null};
      return {state:'OPERATING_AUTHORITY_VERIFIED',authority:found.record.authority,recordedAt:found.record.recordedAt};
    },
    async create(authority){
      const recordedAt=clock();
      const record=buildOperatingAuthorityRecord({authority,reviewedCommit,recordedAt});
      const body=Buffer.from(encode(record));
      const outcome=await put(key,body,{'if-none-match':'*'});
      if(outcome.status!==200)fail('STRATEGY_OPERATING_AUTHORITY_ALREADY_EXISTS');
      const confirmed=await current();
      if(!confirmed?.body.equals(body))fail('STRATEGY_OPERATING_AUTHORITY_READBACK_FAILED');
      return {created:true,privateReadbackVerified:true,reviewedCommit,
        approvedAt:record.authority.approvedAt,expiresAt:record.authority.expiresAt,
        automaticRenewalAllowed:false,newFills:0,certificationCredit:0,liveTradingAllowed:false};
    },
  };
}

// One fixed private mutable AI budget object; no journal, broker or generic path access.
export function createR2AiBudgetStore({env=process.env,transport}={}){
  const {readObject,put}=privateObjects(transport??signedTransport(env));
  const parse=body=>{
    const value=JSON.parse(body);
    if(!value||Object.keys(value).length!==2||typeof value.month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(value.month)
      ||!Number.isSafeInteger(value.reservedCents)||value.reservedCents<0||value.reservedCents>500)fail('AI_BUDGET_RECORD_INVALID');
    return value;
  };
  return {
    async read(){
      const found=await readObject(AI_BUDGET);
      if(!found)return null;
      const body=new TextDecoder('utf-8',{fatal:true}).decode(found.body);
      parse(body);
      return {body,etag:found.etag};
    },
    async write(body,etag){
      if(typeof body!=='string'||Buffer.byteLength(body)>1024||!(etag===null||tag(etag)))fail('AI_BUDGET_WRITE_INVALID');
      const next=parse(body);
      // Never create an empty or reset counter: explicit conservative cutover only.
      if(etag===null&&!(next.month==='2026-11'&&next.reservedCents===500))fail('AI_BUDGET_SEED_INVALID');
      if(etag!==null){
        const previous=await readObject(AI_BUDGET,{'if-match':etag});
        const old=parse(previous.body.toString('utf8'));
        if(next.month<old.month||(next.month===old.month&&next.reservedCents<=old.reservedCents)
          ||(next.month>old.month&&![2,4].includes(next.reservedCents)))fail('AI_BUDGET_NON_MONOTONIC');
      }
      const result=await put(AI_BUDGET,body,etag===null?{'if-none-match':'*'}:{'if-match':etag});
      if(result.status!==200)return false;
      const confirmed=await readObject(AI_BUDGET);
      return Boolean(confirmed?.body.equals(Buffer.from(body)));
    }
  };
}
// Research uses a distinct immutable keyspace and has no journal operations.
export function createR2WorldResearchArchive({env=process.env,transport}={}){
  const {readObject,put}=privateObjects(transport??signedTransport(env));
  const keyFor=hash=>{
    if(!hashOk(hash))fail('WORLD_AI_RESEARCH_HASH_INVALID');
    return AI_RESEARCH+hash+'.json';
  };
  return {
    readResearchObservation:hash=>readObject(keyFor(hash)),
    async createResearchObservation({hash,body}){
      const key=keyFor(hash);
      const value=JSON.parse(body);
      if(!['FENICE_WORLD_AI_RESEARCH_DAILY_CLAIM','FENICE_WORLD_AI_RESEARCH_SLOT_CLAIM','FENICE_WORLD_AI_RESEARCH_REPORT'].includes(value?.kind)
        ||(value.kind==='FENICE_WORLD_AI_RESEARCH_SLOT_CLAIM'&&(!['0820','1230','1515','1745','2230'].includes(value.slot)
          ||value.model!==(value.slot==='1745'?'gpt-6.2-sol':'gpt-6.1-terra')))
        ||value.researchOnly!==true||value.liveTradingAllowed!==false||value.brokerConnectivityAllowed!==false)
        fail('WORLD_AI_RESEARCH_SCOPE_INVALID');
      const bytes=Buffer.from(body);
      const result=await put(key,bytes,{'if-none-match':'*'});
      const found=await readObject(key);
      if(!found?.body.equals(bytes))fail('WORLD_AI_RESEARCH_READBACK_MISMATCH');
      return {created:result.status===200,verified:true};
    },
  };
}
// The start timestamp is runtime genesis metadata, not provider chronology proof.
export function createProspectiveR2PaperStore({env=process.env,transport,backupTransport,clock=()=>new Date().toISOString()}={}){
  const {readObject,put}=privateObjects(transport??signedTransport(env));
  async function readCurrent(condition={}){
    const out=await readObject(CURRENT,condition);
    return out?{...out,record:validate(out.body)}:null;
  }
  async function snapshot(body){
    const digest=sha(body),key='snapshots/'+digest+'.json';
    await put(key,body.toString('utf8'),{'if-none-match':'*'});
    const found=await readObject(key);
    if(!found||!found.body.equals(body)||sha(found.body)!==digest)fail('BACKUP_NOT_VERIFIED');
    validate(found.body);
    return digest;
  }
  function independent(){
    const {config,key,backupAccountSeparated}=backupConfig(env);
    return {request:backupTransport??signedTransport(env,{config,backup:true}),key,backupAccountSeparated};
  }
  async function readEvidenceObject(key){
    const found=await readObject(key);
    if(!found)return null;
    // Readback is not a provider upload timestamp; never attest historical proof.
    const readbackObservedAt=clock();if(!iso(readbackObservedAt))fail('CLOCK_INVALID');
    return {body:found.body,uploadedAt:null,uploadedAtSource:'R2_PRIVATE_READBACK_ONLY',readbackObservedAt};
  }
  async function createEvidenceObject(key,bytes){
    const result=await put(key,bytes,{'if-none-match':'*'});
    const found=await readEvidenceObject(key);
    if(!found||!found.body.equals(bytes))fail('EVIDENCE_READBACK_MISMATCH');
    return {created:result.status===200,verified:true,readbackObservedAt:found.readbackObservedAt};
  }
  return {
    privateAccess:true,durable:true,atomicCompareAndSwap:true,
    campaignKind:'R2_PROSPECTIVE_UNCERTIFIED',
    async readSettlementContext(){
      const found=await readObject(CONTEXT);
      if(!found)return null;
      const body=new TextDecoder('utf-8',{fatal:true}).decode(found.body);
      if(!Buffer.from(body,'utf8').equals(found.body))fail('CONTEXT_UTF8_INVALID');
      return {etag:found.etag,body};
    },
    async writeSettlementContext({expectedEtag,body}){
      if(!await readCurrent())fail('GENESIS_REQUIRED');
      if(!(expectedEtag===null||tag(expectedEtag))||typeof body!=='string'||Buffer.byteLength(body)<30||Buffer.byteLength(body)>CONTEXT_MAX)fail('CONTEXT_WRITE_INVALID');
      let parsed;try{parsed=JSON.parse(body);}catch{fail('CONTEXT_JSON_INVALID');}
      if(parsed?.kind!=='ONE_GLOBAL_PRIVATE_SETTLEMENT_CONTEXT'||parsed.authority?.liveTradingAllowed!==false||parsed.authority?.brokerConnectivityAllowed!==false)fail('CONTEXT_SCOPE_INVALID');
      const out=await put(CONTEXT,body,expectedEtag===null?{'if-none-match':'*'}:{'if-match':expectedEtag});
      if(out.status!==200)fail('CONTEXT_CAS_CONFLICT_RELOAD_REQUIRED');
      const confirmed=await readObject(CONTEXT);
      // R2 content-derived ETags may stay unchanged on identical conditional PUTs.
      if(!confirmed||!confirmed.body.equals(Buffer.from(body)))fail('CONTEXT_READBACK_UNCONFIRMED');
      return {committed:true,etag:confirmed.etag};
    },
    async createResearchObservation({hash,body}){
      if(!await readCurrent())fail('GENESIS_REQUIRED');
      if(!hashOk(hash)||typeof body!=='string'||Buffer.byteLength(body)<20||Buffer.byteLength(body)>1_500_000)fail('OBSERVATION_INVALID');
      let parsed;try{parsed=JSON.parse(body);}catch{fail('OBSERVATION_JSON_INVALID');}
      if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||parsed.liveTradingAllowed!==false)fail('OBSERVATION_SCOPE_INVALID');
      return createEvidenceObject('evidence/observations/'+hash+'.json',Buffer.from(body));
    },
    // Explicit prospective-only proof; never supply it to the legacy forensic path.
    async verifyProspectivePrecommitObservation({hash,body}={}){
      if(!hashOk(hash)||typeof body!=='string'||Buffer.byteLength(body)<20||Buffer.byteLength(body)>1_500_000)fail('OBSERVATION_INVALID');
      const current=await readCurrent();
      if(!current)fail('GENESIS_REQUIRED');
      const found=await readEvidenceObject('evidence/observations/'+hash+'.json');
      if(!found||!found.body.equals(Buffer.from(body)))fail('EVIDENCE_READBACK_MISMATCH');
      if(found.readbackObservedAt<current.record.startedAt)fail('PRECOMMIT_READBACK_BEFORE_GENESIS');
      const proof={provenance:'R2_PRIVATE_READBACK_ONLY',readbackObservedAt:found.readbackObservedAt,
        historicalChronologyProven:false,originId:current.record.originId,observationSha256:sha(found.body)};
      assertR2ProspectiveClockAfterReadback({proof,recordedAt:clock()});
      return proof;
    },
    async readResearchObservation(hash){
      if(!hashOk(hash))fail('EVIDENCE_HASH_INVALID');
      return readEvidenceObject('evidence/observations/'+hash+'.json');
    },
    async createSourceArtifact({hash,body,contentType}){
      if(!await readCurrent())fail('GENESIS_REQUIRED');
      if(!hashOk(hash)||!Buffer.isBuffer(body)||body.length<20||body.length>RAW_MAX||sha(body)!==hash||!['application/zip','text/csv','text/html','application/pdf','application/json'].includes(contentType))fail('RAW_ARTIFACT_INVALID');
      return createEvidenceObject('evidence/raw/'+hash,body);
    },
    async readSourceArtifact(hash){
      if(!hashOk(hash))fail('EVIDENCE_HASH_INVALID');
      const found=await readEvidenceObject('evidence/raw/'+hash);
      if(found&&sha(found.body)!==hash)fail('RAW_ARTIFACT_HASH_MISMATCH');
      return found;
    },
    // Explicit operation; does not initialize, append or modify the primary.
    async backupCurrent(){
      const {request:external,key,backupAccountSeparated}=independent();
      const current=await readCurrent();
      if(!current)fail('GENESIS_REQUIRED');
      const digest=sha(current.body),objectKey='encrypted/'+digest+'.bin';
      const local=await readObject('snapshots/'+digest+'.json');
      if(!local||!local.body.equals(current.body))fail('CURRENT_SNAPSHOT_NOT_VERIFIED');
      // Avoid repeated Class A PUT attempts for an unchanged journal.
      let found=await external({method:'GET',key:objectKey,condition:{}});
      if(found.status===404){
        const putResult=await external({method:'PUT',key:objectKey,body:encryptBackup(current.body,key,digest),condition:{'if-none-match':'*'}});
        if(![200,412].includes(putResult.status))fail(putResult.status===401||putResult.status===403?'INDEPENDENT_BACKUP_WRITE_AUTH_DENIED':putResult.status===404?'INDEPENDENT_BACKUP_BUCKET_NOT_FOUND':'INDEPENDENT_BACKUP_WRITE_UNCONFIRMED');
        found=await external({method:'GET',key:objectKey,condition:{}});
      }
      if(found.status!==200)fail(found.status===401||found.status===403?'INDEPENDENT_BACKUP_READ_AUTH_DENIED':'INDEPENDENT_BACKUP_READ_FAILED');
      const restored=decryptBackup(found.body,key,digest);
      if(!restored.clear.equals(current.body))fail('INDEPENDENT_BACKUP_CONTENT_MISMATCH');
      const latest=await readCurrent();
      if(!latest||!latest.body.equals(current.body))fail('INDEPENDENT_BACKUP_STALE_RETRY');
      return {verified:true,backupAccountSeparated,digest,eventCount:restored.record.ledger.events.length,
        startedAt:restored.record.startedAt,historicalCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false};
    },
    // Isolated recovery rehearsal, no writes to either storage backend.
    async verifyIndependentBackup(digest){
      if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))fail('BACKUP_DIGEST_INVALID');
      const {request:external,key,backupAccountSeparated}=independent();
      const found=await external({method:'GET',key:'encrypted/'+digest+'.bin',condition:{}});
      if(found.status!==200)fail(found.status===401||found.status===403?'INDEPENDENT_BACKUP_READ_AUTH_DENIED':'INDEPENDENT_BACKUP_READ_FAILED');
      const {record}=decryptBackup(found.body,key,digest);
      return {verified:true,backupAccountSeparated,eventCount:record.ledger.events.length,startedAt:record.startedAt,
        historicalCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false};
    },
    async initialize(){
      const current=await readCurrent();
      if(current){await snapshot(current.body);return {created:false,originId:current.record.originId,startedAt:current.record.startedAt};}
      const startedAt=clock();if(!iso(startedAt))fail('CLOCK_INVALID');
      const initial=newOneGlobalEodPaperLedger();
      const body=pack({kind:'ONE_GLOBAL_INDEPENDENT_PROSPECTIVE_PAPER',schema:1,originId:randomUUID(),startedAt,
        historicalCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false},initial);
      const out=await put(CURRENT,body,{'if-none-match':'*'});
      const found=await readCurrent();
      if(!found||(out.status===200&&!found.body.equals(Buffer.from(body))))fail('GENESIS_READBACK_FAILED');
      await snapshot(found.body);
      return {created:out.status===200,originId:found.record.originId,startedAt:found.record.startedAt};
    },
    async read(){
      const found=await readCurrent();
      return found?{etag:found.etag,body:encode(found.record.ledger),originId:found.record.originId,startedAt:found.record.startedAt}:null;
    },
    async compareAndSwap({expectedEtag,body,contentType}){
      if(!tag(expectedEtag)||typeof body!=='string'||Buffer.byteLength(body)>MAX||contentType!=='application/json')fail('CAS_ARGUMENTS_INVALID');
      const previous=await readCurrent({'if-match':expectedEtag});
      if(!previous)fail('GENESIS_REQUIRED');
      let ledger;try{ledger=JSON.parse(body);}catch{fail('NEXT_JSON_INVALID');}
      const before=previous.record.ledger;
      if(!Array.isArray(ledger?.events)||ledger.events.length!==before.events.length+1
        ||!same(ledger.events.slice(0,-1),before.events)||ledger.events.at(-1)?.prevHash!==before.lastHash)fail('NOT_SINGLE_APPEND');
      const next=pack(previous.record,ledger);
      validate(Buffer.from(next));
      await snapshot(previous.body);
      const out=await put(CURRENT,next,{'if-match':expectedEtag});
      if(out.status!==200)fail('CAS_CONFLICT_RELOAD_REQUIRED');
      const confirmed=await readCurrent();
      if(!confirmed||!confirmed.body.equals(Buffer.from(next))||confirmed.etag===expectedEtag)fail('CAS_READBACK_UNCONFIRMED');
      await snapshot(confirmed.body);
      return {committed:true,etag:confirmed.etag};
    },
    // Non-mutating recovery rehearsal: compare the current ledger against its
    // exact immutable snapshot, then independently replay the recovered bytes.
    // This proves same-bucket recoverability, not disaster recovery.
    async verifyCurrentSnapshot(){
      const current=await readCurrent();
      if(!current)return null;
      const digest=sha(current.body);
      const backup=await readObject('snapshots/'+digest+'.json');
      if(!backup||sha(backup.body)!==digest||!backup.body.equals(current.body))
        fail('CURRENT_SNAPSHOT_NOT_VERIFIED');
      const restored=validate(backup.body);
      return {verified:true,eventCount:restored.ledger.events.length,
        startedAt:restored.startedAt,historicalCredit:0,
        brokerConnectivityAllowed:false,liveTradingAllowed:false};
    },
    async verifySnapshot(digest){
      if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))fail('BACKUP_DIGEST_INVALID');
      const found=await readObject('snapshots/'+digest+'.json');
      if(!found||sha(found.body)!==digest)fail('BACKUP_HASH_MISMATCH');
      const record=validate(found.body);
      return {originId:record.originId,startedAt:record.startedAt,eventCount:record.ledger.events.length,verified:true};
    }
  };
}
