// Explicit opt-in; stage verified Foundation bytes outside the repository.
// No market evidence, PAPER writes, GitHub data writes or production cutover.
import {readFile,writeFile,appendFile,stat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createResearchRunAuthenticator,createResearchShadowStore} from '../lib/intelligence/research-snapshot-r2-shadow.mjs';
import {buildScheduledResearchOrigin} from './run-research-shadow-publication.mjs';
import {verifyFoundationInput} from '../lib/intelligence/research-foundation-consumer.mjs';

export async function prepareFoundationInput({env=process.env,checkoutSha,eventPayload,clock=()=>Date.now(),transport,fetchImpl}={}){
  if(env.FENICE_RESEARCH_SHADOW_ENABLED!=='true'||env.FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED!=='true')
    throw Error('RESEARCH_FOUNDATION_CONSUMPTION_NOT_ENABLED');
  const origin=buildScheduledResearchOrigin({producer:'terminal',env,checkoutSha,eventPayload,generatedAt:new Date(clock()).toISOString()});
  const authenticate=createResearchRunAuthenticator({env,checkoutSha,eventPayload,token:env.GITHUB_TOKEN,fetchImpl,clock});
  if(await authenticate(origin)!==true)throw Error('RESEARCH_FOUNDATION_CONSUMPTION_ORIGIN_UNVERIFIED');
  const store=createResearchShadowStore({env,transport,authenticateOrigin:authenticate});
  const found=await store.read('foundation');
  if(!found)throw Error('RESEARCH_FOUNDATION_CONSUMPTION_SNAPSHOT_MISSING');
  verifyFoundationInput(found.snapshot,found.snapshot.digest,{upstream:origin.upstream,now:clock()});
  return found.snapshot;
}

async function main(){
  const env=process.env;
  if(!env.RUNNER_TEMP||!env.GITHUB_OUTPUT||!env.GITHUB_EVENT_PATH)throw Error('RUNNER_CONTEXT_REQUIRED');
  const eventStat=await stat(env.GITHUB_EVENT_PATH);
  if(!eventStat.isFile()||eventStat.size>1_000_000)throw Error('RUNNER_EVENT_INVALID');
  const eventPayload=JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8'));
  const checkoutSha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',cwd:new URL('../',import.meta.url),stdio:['ignore','pipe','ignore']}).trim();
  const bundle=await prepareFoundationInput({env,checkoutSha,eventPayload});
  const path=join(env.RUNNER_TEMP,'fenice-research-foundation-input.json');
  if(/[\r\n]/.test(path))throw Error('RUNNER_PATH_INVALID');
  const body=JSON.stringify(bundle);
  if(Buffer.byteLength(body)>24_000_000)throw Error('RUNNER_BUNDLE_TOO_LARGE');
  await writeFile(path,body,{mode:0o600,flag:'wx'});
  await appendFile(env.GITHUB_OUTPUT,'path='+path+'\ndigest='+bundle.digest+'\n');
  console.log(JSON.stringify({status:'FOUNDATION_INPUT_STAGED',digest:bundle.digest,researchOnly:true,marketProof:false,certificationCredit:0}));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(()=>{console.error('RESEARCH_FOUNDATION_CONSUMPTION_FAILED');process.exitCode=1;});
}
