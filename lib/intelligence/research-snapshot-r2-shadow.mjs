// Research-only shadow store. Never imports or writes the PAPER journal.
import {createHash,createHmac} from 'node:crypto';
import {request as httpsRequest} from 'node:https';
import {buildResearchSnapshot,verifyResearchSnapshot,planResearchShadowAdvance,
  RESEARCH_SNAPSHOT_OBJECT_MAX_BYTES,researchSnapshotFileMaxBytes,researchSnapshotFileNames} from './research-snapshot-contract.mjs';

const PREFIX='research-snapshots/v1/';
const NAMES=Object.freeze({
  foundation:Object.freeze(['latest-snapshot.json','source-health.json','fundamental-research.json']),
  terminal:Object.freeze(['terminal-intelligence.json','terminal-alerts.json','terminal-state.json','investment-committee.json','calibration-analysis.json'])
});
const fail=code=>{throw Error('RESEARCH_R2_'+code);};
const hash=b=>createHash('sha256').update(b).digest('hex');
const hmac=(k,b)=>createHmac('sha256',k).update(b).digest();
const digestOk=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const tag=x=>typeof x==='string'&&/^"[A-Za-z0-9._:+/=~-]{1,254}"$/.test(x);
const producerOk=p=>Object.hasOwn(NAMES,p);
const pointerKey=p=>{if(!producerOk(p))fail('PRODUCER_INVALID');return PREFIX+'shadow/'+p+'/latest.json';};
const objectKey=d=>{if(!digestOk(d))fail('DIGEST_INVALID');return PREFIX+'objects/'+d+'.json';};
const manifestKey=d=>{if(!digestOk(d))fail('DIGEST_INVALID');return PREFIX+'manifests/'+d+'.json';};
const pointerBody=d=>JSON.stringify({schema:1,digest:d})+'\n';
const diagnosticKey=key=>typeof key==='string'&&/^research-snapshots\/v1\/diagnostics\/[a-f0-9]{32}\.json$/.test(key);
function limit(key,allowDiagnosticProbe=false){
  if(allowDiagnosticProbe===true){
    if(diagnosticKey(key))return 1024;
    fail('DIAGNOSTIC_KEY_REQUIRED');
  }
  if(/^research-snapshots\/v1\/objects\/[a-f0-9]{64}\.json$/.test(key))return RESEARCH_SNAPSHOT_OBJECT_MAX_BYTES;
  if(/^research-snapshots\/v1\/manifests\/[a-f0-9]{64}\.json$/.test(key))return 32768;
  if(/^research-snapshots\/v1\/shadow\/(foundation|terminal)\/latest\.json$/.test(key))return 1024;
  fail('KEY_INVALID');
}
function decode(bytes){try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{fail('UTF8_INVALID');}}
function parse(body){try{return JSON.parse(body);}catch{fail('JSON_INVALID');}}

// Separate research bucket and credentials, no fallback to PAPER credentials.
export function createResearchR2Transport(env=process.env,{allowDiagnosticProbe=false,economicLabOnly=false,v7HandoffOnly=false,freeIntelligenceOnly=false,readOnly=false,snapshotReadOnly=false,signal}={}){
  if(readOnly&&freeIntelligenceOnly!==true&&snapshotReadOnly!==true)fail('READ_ONLY_SCOPE_REQUIRED');
  if(snapshotReadOnly===true&&readOnly!==true)fail('READ_ONLY_METHOD_REQUIRED');
  if([allowDiagnosticProbe,economicLabOnly,v7HandoffOnly,freeIntelligenceOnly,snapshotReadOnly].filter(x=>x===true).length>1)fail('SCOPE_CONFLICT');
  const endpoint=env.R2_RESEARCH_ENDPOINT,bucket=env.R2_RESEARCH_BUCKET_NAME;
  const access=env.R2_RESEARCH_ACCESS_KEY_ID,secret=env.R2_RESEARCH_SECRET_ACCESS_KEY;
  let url;try{url=new URL(endpoint);}catch{fail('CONFIG_REQUIRED');}
  if(url.protocol!=='https:')fail('CONFIG_ISOLATION_REQUIRED_ENDPOINT_PROTOCOL');
  if(! /^[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/.test(url.hostname))
    fail('CONFIG_ISOLATION_REQUIRED_ENDPOINT_HOST');
  if(url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash)
    fail('CONFIG_ISOLATION_REQUIRED_ENDPOINT_COMPONENTS');
  if(!/^fenice-research(?:-[a-z0-9-]{1,32})?$/.test(bucket??''))
    fail('CONFIG_ISOLATION_REQUIRED_BUCKET');
  if(typeof access!=='string'||!access.trim())fail('CONFIG_ISOLATION_REQUIRED_ACCESS_KEY');
  if(typeof secret!=='string'||!secret.trim())fail('CONFIG_ISOLATION_REQUIRED_SECRET_KEY');
  if(access===env.R2_ACCESS_KEY_ID||secret===env.R2_SECRET_ACCESS_KEY
    ||access===env.R2_BACKUP_ACCESS_KEY_ID||secret===env.R2_BACKUP_SECRET_ACCESS_KEY)
    fail('CONFIG_ISOLATION_REQUIRED_SHARED_CREDENTIAL');
  return async ({method,key,body='',condition={}})=>{
    if(readOnly&&method!=='GET')fail('READ_ONLY_METHOD_REQUIRED');
    // Exclusive opt-in scope; the default snapshot and diagnostic allowlists are unchanged.
    if(economicLabOnly===true&&key!=='economic-lab/v1/ledger.json')fail('ECONOMIC_LAB_KEY_REQUIRED');
    if(v7HandoffOnly===true&&key!=='v7-outcomes/v1/pending.json')fail('V7_HANDOFF_KEY_REQUIRED');
    if(freeIntelligenceOnly===true&&!/^free-intelligence\/v1\/[a-f0-9]{64}\.json$/.test(key))fail('FREE_INTELLIGENCE_KEY_REQUIRED');
    const max=v7HandoffOnly===true?64*1024*1024:freeIntelligenceOnly===true?32_768:economicLabOnly===true?1_000_000:limit(key,allowDiagnosticProbe),bytes=Buffer.from(body);
    const initial=condition['if-none-match']==='*',match=tag(condition['if-match']);
    const pointer=v7HandoffOnly===true||economicLabOnly===true||key.includes('/shadow/')||(allowDiagnosticProbe===true&&diagnosticKey(key));
    if(!['GET','PUT'].includes(method)||bytes.length>max||
       (method==='GET'&&(Object.keys(condition).length||bytes.length))||
       (method==='PUT'&&(Object.keys(condition).length!==1||(!initial&&!(pointer&&match)))))
      fail('REQUEST_INVALID');
    const target=new URL('/'+bucket+'/'+key,url.origin);
    const stamp=new Date().toISOString().replace(/[:-]|\.\d{3}/g,''),day=stamp.slice(0,8),scope=day+'/auto/s3/aws4_request';
    const headers={host:target.host,'x-amz-date':stamp,'x-amz-content-sha256':hash(bytes),...condition};
    const names=Object.keys(headers).sort(),signed=names.join(';');
    const canonical=[method,target.pathname,'',names.map(k=>k+':'+headers[k]+'\n').join(''),signed,hash(bytes)].join('\n');
    const signingKey=hmac(hmac(hmac(hmac('AWS4'+secret,day),'auto'),'s3'),'aws4_request');
    const signature=hmac(signingKey,['AWS4-HMAC-SHA256',stamp,scope,hash(canonical)].join('\n')).toString('hex');
    return new Promise((resolve,reject)=>{
      const rejectSafe=()=>reject(Error('RESEARCH_R2_TRANSPORT_FAILED'));
      const req=httpsRequest(target,{method,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(8000)]):AbortSignal.timeout(8000),headers:{...headers,
        authorization:'AWS4-HMAC-SHA256 Credential='+access+'/'+scope+', SignedHeaders='+signed+', Signature='+signature,
        'accept-encoding':'identity',...(method==='PUT'?{'content-type':'application/json','content-length':bytes.length}:{})}},res=>{
        let size=0;const chunks=[];
        res.on('error',rejectSafe);res.on('aborted',rejectSafe);
        res.on('data',chunk=>{size+=chunk.length;if(size>max){res.destroy();rejectSafe();return;}chunks.push(chunk);});
        res.on('end',()=>{const tags=res.headersDistinct.etag??[];resolve({status:res.statusCode,etag:tags.length===1?tags[0]:null,body:Buffer.concat(chunks)});});
      });
      req.on('error',rejectSafe);req.end(method==='PUT'?bytes:undefined);
    });
  };
}

// Bind claims to the current trusted runner, the checked-out SHA and the
// authenticated GitHub Actions attempt API. The caller supplies the original
// GITHUB_EVENT_PATH payload for Terminal and a read-only Actions token.
// No network call, publishing or credential access occurs on module import.
const RESEARCH_REPO='romitoorazio/fenice-investment-system';
const WORKFLOW_PATH={foundation:'.github/workflows/autonomy.yml',terminal:'.github/workflows/terminal.yml'};
const pathMatches=(actual,expected)=>actual===expected||actual===expected+'@refs/heads/main';
const millis=value=>typeof value==='string'?Date.parse(value):NaN;
export function createResearchRunAuthenticator({env=process.env,checkoutSha,eventPayload,token,fetchImpl=globalThis.fetch,clock=()=>Date.now(),onDenied=()=>{}}={}){
  // Emit only fixed local classification codes, never raw API responses or tokens.
  const deny=code=>{try{onDenied('RESEARCH_AUTH_'+code);}catch{/* diagnostic cannot authorize */}return false;};
  const validAttempt=(run,claim,producer)=>run?.id===claim.runId&&run.run_attempt===claim.runAttempt
    &&run.head_sha===claim.commit&&run.head_branch==='main'
    &&run.repository?.full_name===RESEARCH_REPO&&run.head_repository?.full_name===RESEARCH_REPO
    &&run.event===claim.event&&pathMatches(run.path,producer==='terminal'&&legacyRecovery?'.github/workflows/research-terminal-legacy-recovery.yml':WORKFLOW_PATH[producer]);
  async function attempt(claim){
    const res=await fetchImpl('https://api.github.com/repos/'+RESEARCH_REPO+'/actions/runs/'+claim.runId+'/attempts/'+claim.runAttempt,{
      headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'},
      redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!res.ok)return null;
    return res.json();
  }
  // Research-only recovery: a completed failed run is eligible only when its
  // exact attempt proves that the legacy publication alone failed.
  const legacyRecovery=env.FENICE_RESEARCH_FAILED_LEGACY_SHADOW==='true'&&
    env.FENICE_RESEARCH_SHADOW_ENABLED==='true'&&env.FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED==='true';
  async function legacyOnlyFailure(claim){
    const res=await fetchImpl('https://api.github.com/repos/'+RESEARCH_REPO+'/actions/runs/'+claim.runId+'/attempts/'+claim.runAttempt+'/jobs?per_page=100',{
      headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'},
      redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!res.ok)return deny('UPSTREAM_JOBS_UNAVAILABLE');
    const body=await res.json(),jobs=body?.jobs;
    if(body?.total_count!==1||!Array.isArray(jobs)||jobs.length!==1)return deny('UPSTREAM_JOBS_SCOPE');
    const job=jobs[0],steps=job?.steps;
    if(job.name!=='collect'||job.run_id!==claim.runId||job.status!=='completed'||job.conclusion!=='failure'||!Array.isArray(steps))return deny('UPSTREAM_JOB_STATE');
    // The warning step runs on shadow.outcome === 'failure', including when
    // continue-on-error masks that failure in the Actions step conclusion.
    const names=['Validate generated files','Publish foundation research snapshot to isolated R2 shadow','Report unsuccessful research shadow publication','Commit data history without touching PAPER state'];
    const matched=names.map(name=>steps.filter(s=>s.name===name));
    if(matched.some(items=>items.length!==1))return deny('UPSTREAM_REQUIRED_STEPS');
    const [validation,shadow,warning,legacy]=matched.map(items=>items[0]);
    const valid=[validation,shadow,warning,legacy].every(s=>s.status==='completed'&&Number.isSafeInteger(s.number)&&s.number>0)&&
      validation.number<shadow.number&&shadow.number<warning.number&&warning.number<legacy.number&&
      validation.conclusion==='success'&&shadow.conclusion==='success'&&
      (shadow.outcome===undefined||shadow.outcome==='success')&&warning.conclusion==='skipped'&&legacy.conclusion==='failure'&&
      steps.every(s=>s===legacy||['success','skipped'].includes(s.conclusion));
    return valid||deny('UPSTREAM_STEP_OUTCOME');
  }
  return async o=>{
    try{
      if(!producerOk(o?.producer)||typeof token!=='string'||!token.trim()
        ||env.GITHUB_REPOSITORY!==RESEARCH_REPO||env.GITHUB_REF!=='refs/heads/main'
        ||env.GITHUB_EVENT_NAME!==o.event||env.GITHUB_RUN_ID!==String(o.runId)
        ||env.GITHUB_RUN_ATTEMPT!==String(o.runAttempt)||env.GITHUB_SHA!==o.commit
        ||checkoutSha!==o.commit||!Number.isSafeInteger(o.runId)||o.runId<=0
        ||!Number.isSafeInteger(o.runAttempt)||o.runAttempt<=0)return deny('RUNNER_CONTEXT');
      const now=clock(),generated=millis(o.generatedAt);
      if(!Number.isFinite(now)||!Number.isFinite(generated)||generated>now)return deny('GENERATED_AT');
      const run=await attempt(o);
      const started=millis(run?.run_started_at);
      if(!run)return deny('CURRENT_ATTEMPT_UNAVAILABLE');
      if(!validAttempt(run,o,o.producer))return deny('CURRENT_ATTEMPT_IDENTITY');
      if(run.status!=='in_progress')return deny('CURRENT_ATTEMPT_STATE');
      if(!Number.isFinite(started)||generated<started)return deny('CURRENT_ATTEMPT_CLOCK');
      if(o.producer==='foundation')return (o.event==='schedule'&&!o.upstream)||deny('FOUNDATION_EVENT');
      if(o.event!=='workflow_run'||!o.upstream||eventPayload?.action!=='completed')return deny('TERMINAL_EVENT');
      const u=o.upstream,p=eventPayload.workflow_run;
      if(!Number.isSafeInteger(u.runId)||u.runId<=0||!Number.isSafeInteger(u.runAttempt)||u.runAttempt<=0
        ||u.event!=='schedule'||!validAttempt(p,u,'foundation'))return deny('UPSTREAM_EVENT_IDENTITY');
      if(p.status!=='completed'||p.conclusion!==(legacyRecovery?'failure':'success'))return deny('UPSTREAM_EVENT_STATE');
      if(millis(p.updated_at)!==millis(u.completedAt))return deny('UPSTREAM_EVENT_CLOCK');
      const verified=await attempt(u),completed=millis(verified?.updated_at);
      if(!verified)return deny('UPSTREAM_ATTEMPT_UNAVAILABLE');
      if(!validAttempt(verified,u,'foundation'))return deny('UPSTREAM_ATTEMPT_IDENTITY');
      if(verified.status!=='completed'||verified.conclusion!==p.conclusion)return deny('UPSTREAM_ATTEMPT_STATE');
      // GitHub's completed workflow event and exact attempt endpoint can
      // differ by one second (run 48898456486, attempt 1). Allow only that
      // observed reporting skew for legacy-only recovery, after exact
      // identity/state checks; both timestamps must precede downstream start.
      const eventCompleted=millis(u.completedAt);
      const clockMatches=completed===eventCompleted||
        (legacyRecovery&&Math.abs(completed-eventCompleted)<=1000);
      if(!Number.isFinite(completed)||!Number.isFinite(eventCompleted)||
        !clockMatches||completed>started||eventCompleted>started)return deny('UPSTREAM_ATTEMPT_CLOCK');
      return !legacyRecovery||await legacyOnlyFailure(u);
    }catch{return deny('REQUEST_OR_RESPONSE_INVALID');}
  };
}

// The verifier must independently authenticate the producer and exact scheduled run.
// No default or permissive fallback. This module is not a production cutover.
export function createResearchShadowStore({transport,env=process.env,authenticateOrigin}={}){
  if(typeof authenticateOrigin!=='function')fail('AUTHENTICATOR_REQUIRED');
  const request=transport??createResearchR2Transport(env);
  async function get(key){
    const max=limit(key),r=await request({method:'GET',key});
    if(r?.status===404)return null;
    if(r?.status!==200||!tag(r.etag)||!Buffer.isBuffer(r.body)||r.body.length>max)fail('READ_REJECTED');
    return {body:decode(r.body),version:r.etag};
  }
  async function put(key,body,condition){
    if(Buffer.byteLength(body)>limit(key))fail('BODY_LIMIT');
    const r=await request({method:'PUT',key,body,condition});
    if(![200,412].includes(r?.status))fail('WRITE_AMBIGUOUS_RELOAD_REQUIRED');
    return r.status;
  }
  async function immutable(key,body){
    await put(key,body,{'if-none-match':'*'});
    const found=await get(key);
    if(!found||found.body!==body)fail('IMMUTABLE_READBACK_MISMATCH');
  }
  async function read(producer){
    const key=pointerKey(producer),pointer=await get(key);
    if(!pointer)return null;
    const value=parse(pointer.body);
    if(!digestOk(value?.digest)||pointer.body!==pointerBody(value.digest))fail('POINTER_INVALID');
    const m=await get(manifestKey(value.digest));
    if(!m||hash(m.body)!==value.digest)fail('MANIFEST_MISSING_OR_CORRUPT');
    const manifest=parse(m.body);
    const names=researchSnapshotFileNames(producer,manifest?.entries?.length);
    if(manifest?.origin?.producer!==producer||!Array.isArray(manifest.entries)||!names)
      fail('MANIFEST_SCOPE_INVALID');
    const files=Object.create(null);
    for(let i=0;i<names.length;i++){
      const e=manifest.entries[i];
      if(e?.name!==names[i]||!digestOk(e.digest)||e.key!==objectKey(e.digest)
        ||!Number.isSafeInteger(e.size)||e.size<2||e.size>researchSnapshotFileMaxBytes(names[i]))fail('ENTRY_INVALID');
      const o=await get(objectKey(e.digest));
      if(!o||hash(o.body)!==e.digest||Buffer.byteLength(o.body)!==e.size)fail('OBJECT_MISSING_OR_CORRUPT');
      files[e.name]=o.body;
    }
    const snapshot={body:m.body,digest:value.digest,files};
    verifyResearchSnapshot(snapshot);
    return {snapshot,version:pointer.version};
  }
  return {
    read,
    async publish({origin,files,now,maxAgeMs}={}){
      if(!files||typeof files!=='object'||Array.isArray(files))fail('FILE_SET_INVALID');
      const capturedFiles=Object.freeze({...files});
      const built=buildResearchSnapshot({origin,files:capturedFiles}),candidate={...built,files:capturedFiles};
      const o=built.manifest.origin;
      const eligible=(o.producer==='foundation'&&o.event==='schedule')||
        (o.producer==='terminal'&&o.event==='workflow_run'&&o.upstream?.event==='schedule');
      const claim=Object.freeze({...o,...(o.upstream?{upstream:Object.freeze({...o.upstream})}:{})});
      if(!eligible||await authenticateOrigin(claim)!==true)fail('ORIGIN_NOT_AUTHENTICATED');
      const current=await read(built.manifest.origin.producer);
      const plan=planResearchShadowAdvance({candidate,current,now,maxAgeMs});
      if(plan.action==='NOOP')return {status:'NOOP',digest:plan.digest};
      for(const entry of built.manifest.entries)await immutable(entry.key,capturedFiles[entry.name]);
      await immutable(built.key,built.body);
      const condition=plan.expectedVersion===null?{'if-none-match':'*'}:{'if-match':plan.expectedVersion};
      if(await put(plan.key,pointerBody(plan.digest),condition)===412)return {status:'CAS_CONFLICT_RELOAD_REQUIRED'};
      const confirmed=await read(built.manifest.origin.producer);
      if(confirmed?.snapshot.digest!==plan.digest)fail('POINTER_READBACK_UNCONFIRMED');
      return {status:'SHADOW_PUBLISHED_VERIFIED',digest:plan.digest,version:confirmed.version,marketProof:false,certificationCredit:0,liveTradingAllowed:false};
    }
  };
}
