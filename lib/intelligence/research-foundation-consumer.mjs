// Verified, explicitly selected research input only. Never accesses PAPER.
import {readFile,stat} from 'node:fs/promises';
import {verifyResearchSnapshot} from './research-snapshot-contract.mjs';

const fail=code=>{throw Error('RESEARCH_FOUNDATION_INPUT_'+code);};
const MAX_BUNDLE_BYTES=24_000_000;
const validDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const TERMINAL_FOUNDATION_FILES=Object.freeze(['latest-snapshot.json','fundamental-research.json']);
export const DCF_FOUNDATION_FILES=Object.freeze(['fundamental-research.json']);

export function verifyFoundationInput(bundle,expectedDigest,{upstream,now}={}){
  if(!validDigest(expectedDigest)||bundle?.digest!==expectedDigest)fail('DIGEST_MISMATCH');
  const manifest=verifyResearchSnapshot(bundle), origin=manifest.origin;
  if(origin.producer!=='foundation'||origin.event!=='schedule')fail('ORIGIN_INVALID');
  if(upstream&&(origin.runId!==upstream.runId||origin.runAttempt!==upstream.runAttempt||
    origin.commit!==upstream.commit||Date.parse(origin.generatedAt)>Date.parse(upstream.completedAt)))fail('UPSTREAM_MISMATCH');
  if(now!==undefined){
    const age=now-Date.parse(origin.generatedAt);
    if(!Number.isFinite(age)||age<0||age>45*60*1000)fail('STALE_OR_FUTURE');
  }
  const data=Object.fromEntries(Object.entries(bundle.files).map(([name,value])=>[name,JSON.parse(value)]));
  if(!Array.isArray(data['fundamental-research.json']?.companies)||
    !Number.isFinite(data['latest-snapshot.json']?.dataQuality)||
    !Array.isArray(data['source-health.json']?.sources))fail('SHAPE_INVALID');
  return {digest:expectedDigest,manifest,data};
}

export function foundationInputProof(input,names){
  if(!input||!Array.isArray(names)||!names.length||new Set(names).size!==names.length)fail('PROOF_INVALID');
  const entries=names.map(name=>{
    const entry=input.manifest.entries.find(x=>x.name===name);
    if(!entry)fail('PROOF_FILE_INVALID');
    return {name,digest:entry.digest};
  });
  const {runId,runAttempt,commit,generatedAt}=input.manifest.origin;
  return {schema:1,kind:'FENICE_FOUNDATION_CONSUMPTION',researchOnly:true,marketProof:false,
    digest:input.digest,runId,runAttempt,commit,generatedAt,entries};
}

export function requireFoundationInputProof(proof,input,names){
  if(JSON.stringify(proof)!==JSON.stringify(foundationInputProof(input,names)))fail('CONSUMPTION_UNCONFIRMED');
}

export async function loadFoundationInput(env=process.env){
  const path=env.FENICE_RESEARCH_FOUNDATION_INPUT,digest=env.FENICE_RESEARCH_FOUNDATION_DIGEST;
  const required=env.FENICE_RESEARCH_FOUNDATION_INPUT_REQUIRED==='true';
  if(!required&&!path&&!digest)return null;
  if(!path||!validDigest(digest))fail('CONFIG_INCOMPLETE');
  const info=await stat(path);
  if(!info.isFile()||info.size>MAX_BUNDLE_BYTES)fail('BUNDLE_SIZE');
  const bytes=await readFile(path);
  if(bytes.length>MAX_BUNDLE_BYTES)fail('BUNDLE_SIZE');
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  return verifyFoundationInput(JSON.parse(text),digest);
}
