// Research-only shadow store. Never imports or writes the PAPER journal.
import {createHash,createHmac} from 'node:crypto';
import {request as httpsRequest} from 'node:https';
import {buildResearchSnapshot,verifyResearchSnapshot,planResearchShadowAdvance} from './research-snapshot-contract.mjs';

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
function limit(key){
  if(/^research-snapshots\/v1\/objects\/[a-f0-9]{64}\.json$/.test(key))return 3_000_000;
  if(/^research-snapshots\/v1\/manifests\/[a-f0-9]{64}\.json$/.test(key))return 32768;
  if(/^research-snapshots\/v1\/shadow\/(foundation|terminal)\/latest\.json$/.test(key))return 1024;
  fail('KEY_INVALID');
}
function decode(bytes){try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{fail('UTF8_INVALID');}}
function parse(body){try{return JSON.parse(body);}catch{fail('JSON_INVALID');}}

// Separate research bucket and credentials, no fallback to PAPER credentials.
export function createResearchR2Transport(env=process.env){
  const endpoint=env.R2_RESEARCH_ENDPOINT,bucket=env.R2_RESEARCH_BUCKET_NAME;
  const access=env.R2_RESEARCH_ACCESS_KEY_ID,secret=env.R2_RESEARCH_SECRET_ACCESS_KEY;
  let url;try{url=new URL(endpoint);}catch{fail('CONFIG_REQUIRED');}
  if(url.protocol!=='https:'||! /^[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/.test(url.hostname)
    ||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash
    ||!/^fenice-research(?:-[a-z0-9-]{1,32})?$/.test(bucket??'')
    ||typeof access!=='string'||!access.trim()||typeof secret!=='string'||!secret.trim()
    ||access===env.R2_ACCESS_KEY_ID||secret===env.R2_SECRET_ACCESS_KEY
    ||access===env.R2_BACKUP_ACCESS_KEY_ID||secret===env.R2_BACKUP_SECRET_ACCESS_KEY)
    fail('CONFIG_ISOLATION_REQUIRED');
  return async ({method,key,body='',condition={}})=>{
    const max=limit(key),bytes=Buffer.from(body);
    const initial=condition['if-none-match']==='*',match=tag(condition['if-match']);
    const pointer=key.includes('/shadow/');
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
      const req=httpsRequest(target,{method,signal:AbortSignal.timeout(8000),headers:{...headers,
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
    const manifest=parse(m.body),names=NAMES[producer];
    if(manifest?.origin?.producer!==producer||!Array.isArray(manifest.entries)||manifest.entries.length!==names.length)
      fail('MANIFEST_SCOPE_INVALID');
    const files=Object.create(null);
    for(let i=0;i<names.length;i++){
      const e=manifest.entries[i];
      if(e?.name!==names[i]||!digestOk(e.digest)||e.key!==objectKey(e.digest))fail('ENTRY_INVALID');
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
      const built=buildResearchSnapshot({origin,files}),candidate={...built,files};
      if(built.manifest.origin.event!=='schedule'||await authenticateOrigin(Object.freeze({...built.manifest.origin}))!==true)
        fail('ORIGIN_NOT_AUTHENTICATED');
      const current=await read(built.manifest.origin.producer);
      const plan=planResearchShadowAdvance({candidate,current,now,maxAgeMs});
      if(plan.action==='NOOP')return {status:'NOOP',digest:plan.digest};
      for(const entry of built.manifest.entries)await immutable(entry.key,files[entry.name]);
      await immutable(built.key,built.body);
      const condition=plan.expectedVersion===null?{'if-none-match':'*'}:{'if-match':plan.expectedVersion};
      if(await put(plan.key,pointerBody(plan.digest),condition)===412)return {status:'CAS_CONFLICT_RELOAD_REQUIRED'};
      const confirmed=await read(built.manifest.origin.producer);
      if(confirmed?.snapshot.digest!==plan.digest)fail('POINTER_READBACK_UNCONFIRMED');
      return {status:'SHADOW_PUBLISHED_VERIFIED',digest:plan.digest,version:confirmed.version,marketProof:false,certificationCredit:0,liveTradingAllowed:false};
    }
  };
}
