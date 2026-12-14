// Foundation research handoff only. Never publish PAPER, broker or order state.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {compactFoundationHealth} from '../lib/intelligence/source-health-summary.mjs';
const TOP=new Set(['decision-governance','fundamental-research','intelligence-quality','internet-ingestion-report','knowledge-graph','latest-snapshot','osint-intelligence','source-health','global-source-health'].map(x=>'data/'+x+'.json'));
const RAW=/^data\/raw\/\d{4}-\d{2}-\d{2}\/(?:cisa-kev\.json|nvd-cve\.json|hacker-news\.json|arxiv-ai\.xml|clinical-trials\.json|world-bank\.json|world-bank\/(?:FP\.CPI\.TOTL\.ZG|NY\.GDP\.MKTP\.KD\.ZG)-[a-f0-9]{64}\.json)$/;
// Keep the full trending response out of public handoffs pending redistribution evidence.
const PRIVATE_TRENDING=/^data\/raw\/\d{4}-\d{2}-\d{2}\/coingecko-trending\.json$/;
const HISTORY=/^data\/history\/\d{4}-\d{2}-\d{2}(?:T\d{2}-\d{2}-\d{2}\.\d{3}Z)?\.json$/;
const MAX=25*1024*1024,TOTAL=128*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const die=code=>{throw Error('FOUNDATION_HANDOFF_'+code);};
export const allowedFoundationPath=p=>typeof p==='string'&&(TOP.has(p)||RAW.test(p)||HISTORY.test(p));
const protectedPath=p=>/^data\/(?:paper-|execution-market-)/.test(p)||PRIVATE_TRENDING.test(p);
const git=(root,args)=>execFileSync('git',args,{cwd:root,maxBuffer:32*1024*1024});
const list=b=>b.toString('utf8').split('\0').filter(Boolean);
const readSafe=(root,p)=>{
  const resolved=path.join(root,p);
  if(!fs.existsSync(resolved)||fs.realpathSync(resolved)!==resolved||!fs.lstatSync(resolved).isFile())die('FILE_INVALID');
  const st=fs.statSync(resolved);
  if(st.size<1||st.size>MAX)die('FILE_SIZE_INVALID');
  return fs.readFileSync(resolved);
};
function baseline(root,p){
  const tree=git(root,['ls-tree','-z','HEAD','--',p]).toString('utf8');
  if(!tree)return null;
  if(!/^100(?:644|755) blob [a-f0-9]{40}\t/.test(tree)||tree.split('\0').filter(Boolean).length!==1)die('BASELINE_MODE_INVALID');
  return hash(git(root,['show','HEAD:'+p]));
}
function context(env,root){
  if(env.GITHUB_REPOSITORY!=='romitoorazio/fenice-investment-system'||env.GITHUB_REF!=='refs/heads/main'||!['schedule','push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)||! /^[1-9]\d*$/.test(env.GITHUB_RUN_ID??'')||! /^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT??'')||! /^[a-f0-9]{40}$/.test(env.GITHUB_SHA??'')||git(root,['rev-parse','HEAD']).toString().trim()!==env.GITHUB_SHA)die('CONTEXT_INVALID');
  return {version:1,kind:'FOUNDATION_PROTECTED_RESEARCH_HANDOFF',baseCommit:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT,event:env.GITHUB_EVENT_NAME,researchOnly:true,publicationConfirmed:false,certificationCredit:0,liveTradingAllowed:false};
}
function changed(root){
  const names=[...new Set([...list(git(root,['diff','--no-renames','--name-only','-z','HEAD','--','data'])),...list(git(root,['ls-files','--others','--exclude-standard','-z','--','data']))])].sort();
  const admitted=names.filter(p=>!protectedPath(p));
  if(!admitted.length||admitted.length>128||admitted.some(p=>!allowedFoundationPath(p)))die('PATH_SCOPE_INVALID');
  return admitted;
}
function assertSafety(snapshot){
  const e=snapshot.executionPolicy;
  if(e?.autonomousTrading!==false||e?.brokerConnectivityAllowed!==false||e?.humanConfirmationRequired!==true||e?.leverageAutomationAllowed!==false)die('UNSAFE_SNAPSHOT');
}
// Bind the report to the exact final market/provider/research inputs and
// source-health document, not only timestamps or an embedded report copy.
export function foundationIntelligenceInputHash(snapshot,health){
  return hash(JSON.stringify([snapshot.generatedAt,snapshot.markets,snapshot.marketObservations,snapshot.providers,snapshot.research,snapshot.reliability,health]));
}
export function canonicalFoundationTime(value){
  if(typeof value!=='string')return NaN;
  const time=Date.parse(value);
  return Number.isFinite(time)&&new Date(time).toISOString()===value?time:NaN;
}
export function assertFoundationSourceHealth(snapshot,health,now=Date.now()){
  const snapshotAt=canonicalFoundationTime(snapshot?.generatedAt);
  const healthAt=canonicalFoundationTime(health?.generatedAt);
  if(![snapshotAt,healthAt,now].every(Number.isFinite)
    ||healthAt>snapshotAt||snapshotAt>now
    ||snapshotAt-healthAt>30*60*1000||now-healthAt>45*60*1000)die('BUNDLE_TIMESTAMP_MISMATCH');
  const registry=JSON.parse(fs.readFileSync(new URL('../data/global-source-registry.json',import.meta.url),'utf8'));
  let expected;
  try { expected=compactFoundationHealth(registry,health?.sources,health?.generatedAt); }
  catch { die('SOURCE_HEALTH_INVALID'); }
  if(!isDeepStrictEqual(health,expected))die('SOURCE_HEALTH_INVALID');
}
export function validateFoundationBundle(snapshot,intelligence,health){
  assertSafety(snapshot);
  if(!isDeepStrictEqual(snapshot.intelligence,intelligence))die('INTELLIGENCE_SNAPSHOT_MISMATCH');
  if(intelligence.foundationInputSha256!==foundationIntelligenceInputHash(snapshot,health))die('INTELLIGENCE_INPUT_MISMATCH');
  const times=[snapshot.generatedAt,health.generatedAt,intelligence.generatedAt,snapshot.reliability?.marketEnrichmentAt,snapshot.research?.generatedAt].map(canonicalFoundationTime);
  const [snapshotAt,healthAt,intelligenceAt,enrichmentAt,researchAt]=times;
  const now=Date.now();
  if(!times.every(value=>Number.isFinite(value)&&value<=now)
    ||intelligenceAt<Math.max(snapshotAt,enrichmentAt,researchAt))die('BUNDLE_TIMESTAMP_MISMATCH');
  assertFoundationSourceHealth(snapshot,health,intelligenceAt);
}
export function requireCurrentFoundation(root,now=Date.now()){
  // Only Foundation commits its full fundamental report with the input proof.
  // Other diagnostic writers update two overlapping paths independently.
  const commit=git(root,['log','-1','--first-parent','--format=%H','HEAD','--','data/fundamental-research.json']).toString().trim();
  if(!/^[a-f0-9]{40}$/.test(commit))die('CANONICAL_COMMIT_MISSING');
  const [snapshot,intelligence,health,fundamental]=['latest-snapshot','intelligence-quality',
    'global-source-health','fundamental-research'].map(name=>JSON.parse(git(root,['show',commit+':data/'+name+'.json'])));
  validateFoundationBundle(snapshot,intelligence,health);
  const age=now-canonicalFoundationTime(health.generatedAt);
  if(!(age>=0&&age<=4*60*60*1000)||canonicalFoundationTime(intelligence.generatedAt)>now)
    die('BUNDLE_STALE_OR_FUTURE');
  if(fundamental.generatedAt!==snapshot.research?.generatedAt||!Array.isArray(fundamental.companies))
    die('FUNDAMENTALS_MISMATCH');
  return {commit,generatedAt:snapshot.generatedAt};
}
function assertCoherentBundle(root,names){
  const files=['data/latest-snapshot.json','data/intelligence-quality.json','data/global-source-health.json'];
  if(files.some(p=>!names.includes(p)))die('COHERENT_BUNDLE_REQUIRED');
  validateFoundationBundle(...files.map(p=>JSON.parse(readSafe(root,p))));
}
export function stageFoundationHandoff({root,archive,env}){
  root=fs.realpathSync(root);
  const c=context(env,root);
  if(fs.existsSync(archive)||path.resolve(archive).startsWith(root+path.sep))die('ARCHIVE_PATH_INVALID');
  const names=changed(root);
  if(!names.includes('data/latest-snapshot.json'))die('SNAPSHOT_REQUIRED');
  assertCoherentBundle(root,names);
  const records=[];let total=0;
  for(const p of names){
    const body=readSafe(root,p);
    total+=body.length;if(total>TOTAL)die('TOTAL_LIMIT');
    records.push({path:p,body,sha256:hash(body),baseSha256:baseline(root,p),size:body.length});
  }
  fs.mkdirSync(archive,{recursive:false});
  for(const x of records){
    const dest=path.join(archive,x.path);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,x.body,{flag:'wx'});
  }
  const manifest={...c,files:records.map(({body,...x})=>x)};
  fs.writeFileSync(path.join(archive,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}
export function verifyFoundationHandoff({root,archive,env}){
  root=fs.realpathSync(root);archive=fs.realpathSync(archive);
  const c=context(env,root);
  const m=JSON.parse(readSafe(archive,'manifest.json'));
  for(const [k,v] of Object.entries(c))if(m[k]!==v)die('MANIFEST_CONTEXT');
  const names=changed(root);
  if(!names.includes('data/latest-snapshot.json'))die('SNAPSHOT_REQUIRED');
  if(!Array.isArray(m.files)||m.files.length!==names.length||m.files.some((x,i)=>x?.path!==names[i]))die('MANIFEST_SCOPE');
  let total=0;
  for(const x of m.files){
    if(!allowedFoundationPath(x.path))die('PATH_SCOPE_INVALID');
    const original=readSafe(archive,x.path),working=readSafe(root,x.path);
    total+=original.length;
    if(total>TOTAL||x.size!==original.length||x.sha256!==hash(original)||!original.equals(working)||x.baseSha256!==baseline(root,x.path))die('INTEGRITY_MISMATCH');
  }
  assertCoherentBundle(archive,names);
  return names;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [mode,archive]=process.argv.slice(2);
    if(!archive||!path.isAbsolute(archive))die('ARCHIVE_PATH_INVALID');
    const args={root:process.cwd(),archive,env:process.env};
    if(mode==='stage'){
      const m=stageFoundationHandoff(args);console.log('FOUNDATION_HANDOFF_STAGED: '+m.files.length+' files');
    }else if(mode==='verify-and-stage'){
      const names=verifyFoundationHandoff(args);
      if(git(args.root,['diff','--cached','--name-only','-z']).length)die('PREEXISTING_INDEX');
      git(args.root,['add','--',...names]);
      const staged=list(git(args.root,['diff','--cached','--name-only','-z'])).sort();
      if(JSON.stringify(staged)!==JSON.stringify(names))die('INDEX_SCOPE');
      console.log('FOUNDATION_HANDOFF_VERIFIED: '+names.length+' files');
    }else die('MODE_INVALID');
  }catch{console.error('FOUNDATION_PROTECTED_HANDOFF_FAILED_CLOSED');process.exitCode=1;}
}
