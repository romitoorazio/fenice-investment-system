// Terminal research handoff only. Never publish PAPER, broker or order state.
import {replayWorldForwardResearchLedger} from '../lib/trading/one-global-forward-research.mjs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {canonicalFoundationTime,requireCurrentFoundation} from './foundation-protected-handoff.mjs';
const TOP=new Set(['calibration-analysis','dcf-analysis','decision-ledger','investment-committee','one-global-forward-research-ledger','terminal-alerts','terminal-intelligence','terminal-state'].map(x=>'data/'+x+'.json'));
const RAW=/^data\/committee-history\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.json$/;
const HISTORY=/^data\/history\/\d{4}-\d{2}-\d{2}-terminal(?:-validated)?\.json$/;
const MAX=25*1024*1024,TOTAL=128*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const die=code=>{throw Error('TERMINAL_HANDOFF_'+code);};
export const allowedTerminalPath=p=>typeof p==='string'&&(TOP.has(p)||RAW.test(p)||HISTORY.test(p));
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
  if(env.GITHUB_REPOSITORY!=='romitoorazio/fenice-investment-system'||env.GITHUB_REF!=='refs/heads/main'||!['workflow_run','push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)||! /^[1-9]\d*$/.test(env.GITHUB_RUN_ID??'')||! /^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT??'')||! /^[a-f0-9]{40}$/.test(env.GITHUB_SHA??'')||git(root,['rev-parse','HEAD']).toString().trim()!==env.GITHUB_SHA)die('CONTEXT_INVALID');
  return {version:1,kind:'TERMINAL_PROTECTED_RESEARCH_HANDOFF',baseCommit:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT,event:env.GITHUB_EVENT_NAME,researchOnly:true,publicationConfirmed:false,certificationCredit:0,liveTradingAllowed:false};
}
function changed(root){
  const names=[...new Set([...list(git(root,['diff','--no-renames','--name-only','-z','HEAD','--','data'])),...list(git(root,['ls-files','--others','--exclude-standard','-z','--','data']))])].sort();
  const admitted=names;
  if(!admitted.length||admitted.length>128||admitted.some(p=>!allowedTerminalPath(p)))die('PATH_SCOPE_INVALID');
  return admitted;
}
function assertSafety(root,archive=root){
  const read=p=>JSON.parse(readSafe(archive,p));
  const t=read('data/terminal-intelligence.json');
  if(t.mode!=='research'||!Array.isArray(t.guardrails?.violations)||t.guardrails.violations.length!==0||
     t.worldResearch?.brokerOrdersAllowed!==false||t.worldResearch?.paperEligible!==0)die('UNSAFE_TERMINAL');
  const committee=read('data/investment-committee.json');
  const foundation=requireCurrentFoundation(root);
  const times=[foundation.generatedAt,t.generatedAt,committee.generatedAt].map(canonicalFoundationTime);
  if([t,committee].some(value=>Object.hasOwn(value,'foundationInput')||value.researchOnly===true)
    ||committee.foundationCommit!==foundation.commit||committee.foundationGeneratedAt!==foundation.generatedAt
    ||committee.terminalGeneratedAt!==t.generatedAt
    ||!(times[0]<=times[1]&&times[1]<=times[2]&&times[2]<=Date.now())
    ||!Array.isArray(committee.allDecisions))die('COMMITTEE_INPUT_UNVERIFIED');
  const decisionPath='data/decision-ledger.json';
  const d=JSON.parse(readSafe(root,decisionPath));
  const policy=d.retentionPolicy;
  if(d.version!==1||!Array.isArray(d.records)||d.recordCount!==d.records.length||
     d.records.length>12000||policy?.noSyntheticCheckpoints!==true||policy.noPaperMutations!==true||
     policy.liveTradingAllowed!==false||policy.brokerConnectivityAllowed!==false)die('UNSAFE_DECISION_LEDGER');
  // The upstream retention engine validates allowed evictions. Existing measured
  // checkpoints on retained records must remain byte-equivalent as JSON values.
  const prior=JSON.parse(git(root,['show','HEAD:'+decisionPath]));
  if(!Array.isArray(prior.records)||prior.version!==1)die('DECISION_BASELINE_INVALID');
  const ids=new Map(d.records.map(row=>[row.id,row]));
  if(ids.size!==d.records.length||d.records.some(row=>typeof row.id!=='string'||!row.id))die('DECISION_ID_INVALID');
  const beforeIds=new Set(prior.records.map(row=>row.id));
  const retained=prior.records.filter(row=>ids.has(row.id));
  const evicted=prior.records.length-retained.length;
  if(retained.some((row,i)=>row.id!==prior.records[evicted+i]?.id)||
     retained.some((row,i)=>row.id!==d.records[i]?.id)||
     d.records.slice(retained.length).some(row=>beforeIds.has(row.id)))die('DECISION_HISTORY_REORDERED');
  if(evicted){
    const time=Date.parse(d.generatedAt);
    if(!Number.isFinite(time)||d.records.length!==12000||policy.safelyEvictedRecords!==evicted)die('DECISION_EVICTION_UNPROVEN');
    for(const old of prior.records.slice(0,evicted)){
      const created=Date.parse(old.createdAt),proof=old.checkpoints?.['30d'],measured=Date.parse(proof?.measuredAt);
      if(!Number.isFinite(created)||time-created<30*86400000||
         (Number.isFinite(old.entryReferencePrice)&&old.entryReferencePrice>0&&
          (!Number.isFinite(measured)||measured<created+30*86400000||measured>time||
           !Number.isFinite(proof.price)||proof.price<=0||!Number.isFinite(proof.returnPercent))))die('DECISION_EVICTION_UNPROVEN');
    }
  }
  const mutable=new Set(['lastPrice','lastPriceObservedAt','lastPriceCurrency','lastPriceEvidenceKind','lastMarkedAt','markToMarketPercent','checkpoints']);
  for(const old of retained){
    const row=ids.get(old.id);
    for(const key of new Set([...Object.keys(old),...Object.keys(row)])){
      if(!mutable.has(key)&&JSON.stringify(old[key])!==JSON.stringify(row[key]))die('DECISION_IMMUTABLE_FIELD_CHANGED');
    }
    for(const [key,value] of Object.entries(old.checkpoints??{})){
      if(JSON.stringify(row.checkpoints?.[key])!==JSON.stringify(value))die('CHECKPOINT_CHANGED');
    }
  }
  const forwardPath='data/one-global-forward-research-ledger.json';
  const next=JSON.parse(readSafe(root,forwardPath));
  const before=JSON.parse(git(root,['show','HEAD:'+forwardPath]));
  replayWorldForwardResearchLedger(before);replayWorldForwardResearchLedger(next);
  if(before.startedAt!==next.startedAt&&
     !(before.startedAt===null&&before.events.length===0&&next.events.length>0&&next.startedAt===next.events[0].recordedAt))die('FORWARD_CAMPAIGN_START_CHANGED');
  if(next.events.length<before.events.length||before.events.some((event,i)=>JSON.stringify(event)!==JSON.stringify(next.events[i])))die('FORWARD_LEDGER_NOT_APPEND_ONLY');
}
export function stageTerminalHandoff({root,archive,env}){
  root=fs.realpathSync(root);
  const c=context(env,root);
  if(fs.existsSync(archive)||path.resolve(archive).startsWith(root+path.sep))die('ARCHIVE_PATH_INVALID');
  const names=changed(root);
  if(!['data/terminal-intelligence.json','data/investment-committee.json'].every(p=>names.includes(p)))die('SNAPSHOT_REQUIRED');
  assertSafety(root);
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
export function verifyTerminalHandoff({root,archive,env}){
  root=fs.realpathSync(root);archive=fs.realpathSync(archive);
  const c=context(env,root);
  const m=JSON.parse(readSafe(archive,'manifest.json'));
  for(const [k,v] of Object.entries(c))if(m[k]!==v)die('MANIFEST_CONTEXT');
  const names=changed(root);
  if(!['data/terminal-intelligence.json','data/investment-committee.json'].every(p=>names.includes(p)))die('SNAPSHOT_REQUIRED');
  if(!Array.isArray(m.files)||m.files.length!==names.length||m.files.some((x,i)=>x?.path!==names[i]))die('MANIFEST_SCOPE');
  let total=0;
  for(const x of m.files){
    if(!allowedTerminalPath(x.path))die('PATH_SCOPE_INVALID');
    const original=readSafe(archive,x.path),working=readSafe(root,x.path);
    total+=original.length;
    if(total>TOTAL||x.size!==original.length||x.sha256!==hash(original)||!original.equals(working)||x.baseSha256!==baseline(root,x.path))die('INTEGRITY_MISMATCH');
  }
  assertSafety(root,archive);
  return names;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [mode,archive]=process.argv.slice(2);
    if(!archive||!path.isAbsolute(archive))die('ARCHIVE_PATH_INVALID');
    const args={root:process.cwd(),archive,env:process.env};
    if(mode==='stage'){
      const m=stageTerminalHandoff(args);console.log('TERMINAL_HANDOFF_STAGED: '+m.files.length+' files');
    }else if(mode==='verify-and-stage'){
      const names=verifyTerminalHandoff(args);
      if(git(args.root,['diff','--cached','--name-only','-z']).length)die('PREEXISTING_INDEX');
      git(args.root,['add','--',...names]);
      const staged=list(git(args.root,['diff','--cached','--name-only','-z'])).sort();
      if(JSON.stringify(staged)!==JSON.stringify(names))die('INDEX_SCOPE');
      console.log('TERMINAL_HANDOFF_VERIFIED: '+names.length+' files');
    }else die('MODE_INVALID');
  }catch{console.error('TERMINAL_PROTECTED_HANDOFF_FAILED_CLOSED');process.exitCode=1;}
}
