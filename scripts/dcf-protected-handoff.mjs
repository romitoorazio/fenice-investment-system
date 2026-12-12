// Research-only single-file handoff. No market proof, PAPER or broker changes.
import fs from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const file='data/dcf-analysis.json';
const sha=b=>createHash('sha256').update(b).digest('hex');
const die=code=>{throw Error('DCF_HANDOFF_'+code);};
const git=(root,...args)=>execFileSync('git',args,{cwd:root,maxBuffer:8*1024*1024});
const read=(root,p)=>{
  const f=path.join(root,p);
  if(!fs.existsSync(f)||fs.realpathSync(f)!==f||!fs.lstatSync(f).isFile())die('FILE_INVALID');
  const st=fs.statSync(f);if(st.size<1||st.size>4*1024*1024)die('FILE_SIZE_INVALID');
  return fs.readFileSync(f);
};
function context(root,env){
  if(env.GITHUB_REPOSITORY!=='romitoorazio/fenice-investment-system'||env.GITHUB_REF!=='refs/heads/main'||
     !['schedule','push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)||
     !/^[1-9]\d*$/.test(env.GITHUB_RUN_ID??'')||!/^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT??'')||
     !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??'')||git(root,'rev-parse','HEAD').toString().trim()!==env.GITHUB_SHA)die('CONTEXT_INVALID');
  return {version:1,kind:'DCF_PROTECTED_RESEARCH_HANDOFF',baseCommit:env.GITHUB_SHA,event:env.GITHUB_EVENT_NAME,runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT,researchOnly:true,publicationConfirmed:false,certificationCredit:0,liveTradingAllowed:false};
}
function evidence(root){
  const paths=[...new Set([...git(root,'diff','--no-renames','--name-only','-z','HEAD','--','data').toString().split('\0'),...git(root,'ls-files','--others','--exclude-standard','-z','--','data').toString().split('\0')].filter(Boolean))];
  if(paths.length!==1||paths[0]!==file)die('PATH_SCOPE_INVALID');
  const bytes=read(root,file), report=JSON.parse(bytes);
  if(!Array.isArray(report.companies)||!Number.isFinite(report.coveragePercent)||
     report.companyCount!==report.companies.length||report.companyCount<8||report.availableCount<4||
     report.availableCount!==report.companies.filter(c=>c.status==='disponibile').length||
     report.coveragePercent!==Math.round(100*report.availableCount/report.companyCount)||
     !report.source||!Number.isFinite(Date.parse(report.generatedAt)))die('REPORT_INVALID');
  const tree=git(root,'ls-tree','-z','HEAD','--',file).toString();
  if(!/^100(?:644|755) blob [a-f0-9]{40}\t/.test(tree))die('BASELINE_INVALID');
  return {bytes,entry:{path:file,size:bytes.length,sha256:sha(bytes),baseSha256:sha(git(root,'show','HEAD:'+file))}};
}
// A daily verification must never make an identical valuation look newer.
// Keep observation dates, price timestamps, provenance and every model field.
export function dcfChanged(base,next){
  if(!Number.isSafeInteger(base.version)||next.version!==base.version+1)die('VERSION_INVALID');
  for(const report of [base,next]){
    const ms=Date.parse(report.generatedAt);
    if(!Number.isFinite(ms)||new Date(ms).toISOString()!==report.generatedAt||
       !Array.isArray(report.companies)||report.companies.some(c=>c.calculatedAt!==report.generatedAt))die('CLOCK_INVALID');
  }
  if(next.generatedAt<base.generatedAt||Date.parse(next.generatedAt)>Date.now())die('CLOCK_INVALID');
  const content=({version,generatedAt,companies,...other})=>({...other,companies:companies.map(({calculatedAt,...row})=>row)});
  return !isDeepStrictEqual(content(base),content(next));
}
export function stageDcfHandoff({root,archive,env}){
  root=fs.realpathSync(root);
  const c=context(root,env);
  if(fs.existsSync(archive)||path.resolve(archive)===root||path.resolve(archive).startsWith(root+path.sep))die('ARCHIVE_PATH_INVALID');
  const {bytes,entry}=evidence(root);
  fs.mkdirSync(archive);fs.mkdirSync(path.join(archive,'data'));
  fs.writeFileSync(path.join(archive,file),bytes,{flag:'wx'});
  const manifest={...c,files:[entry]};
  fs.writeFileSync(path.join(archive,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}
export function verifyDcfHandoff({root,archive,env}){
  root=fs.realpathSync(root);archive=fs.realpathSync(archive);
  const c=context(root,env),m=JSON.parse(read(archive,'manifest.json'));
  for(const [k,v] of Object.entries(c))if(m[k]!==v)die('CONTEXT_MISMATCH');
  const {bytes,entry}=evidence(root);
  if(!Array.isArray(m.files)||m.files.length!==1||JSON.stringify(m.files[0])!==JSON.stringify(entry)||!read(archive,file).equals(bytes))die('INTEGRITY_MISMATCH');
  return file;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [mode,archive]=process.argv.slice(2);
    if(!archive||!path.isAbsolute(archive))die('ARCHIVE_PATH_INVALID');
    const args={root:process.cwd(),archive,env:process.env};
    if(mode==='stage'){
      stageDcfHandoff(args);
      const changed=dcfChanged(JSON.parse(git(args.root,'show','HEAD:'+file)),JSON.parse(read(archive,file)));
      if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'changed='+changed+'\n');
      console.log(changed?'DCF_HANDOFF_STAGED: 1 file':'DCF_VERIFIED_UNCHANGED: no publication or freshness reset');
    }
    else if(mode==='verify-and-stage'){
      const archiveRoot=fs.realpathSync(archive);
      verifyDcfHandoff({...args,archive:archiveRoot});
      if(git(args.root,'diff','--cached','--name-only','-z').length)die('PREEXISTING_INDEX');
      git(args.root,'add','--',file);
      if(git(args.root,'diff','--cached','--name-only','-z').toString()!==file+'\0')die('INDEX_SCOPE');
      if(!git(args.root,'cat-file','blob',':'+file).equals(read(archiveRoot,file)))die('INDEX_BYTES_MISMATCH');
      console.log('DCF_HANDOFF_VERIFIED: 1 file');
    }else die('MODE_INVALID');
  }catch{console.error('DCF_PROTECTED_HANDOFF_FAILED_CLOSED');process.exitCode=1;}
}
