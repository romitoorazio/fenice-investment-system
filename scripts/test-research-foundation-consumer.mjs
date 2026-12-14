import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildResearchSnapshot} from '../lib/intelligence/research-snapshot-contract.mjs';
import {verifyFoundationInput,loadFoundationInput,foundationInputProof,requireFoundationInputProof,TERMINAL_FOUNDATION_FILES,DCF_FOUNDATION_FILES} from '../lib/intelligence/research-foundation-consumer.mjs';

const origin={producer:'foundation',commit:'a'.repeat(40),runId:123,runAttempt:1,event:'schedule',generatedAt:'2026-12-01T18:00:00.000Z'};
const files={'latest-snapshot.json':'{"dataQuality":87}','source-health.json':'{"sources":[]}','fundamental-research.json':'{"companies":[{"ticker":"TEST"}]}'};
const built=buildResearchSnapshot({origin,files});
const bundle={body:built.body,digest:built.digest,files};
const upstream={runId:123,runAttempt:1,commit:origin.commit,completedAt:'2026-12-01T18:03:00.000Z'};
const now=Date.parse('2026-12-01T18:05:00Z');
const input=verifyFoundationInput(bundle,built.digest,{upstream,now});
assert.equal(input.data['latest-snapshot.json'].dataQuality,87);
assert.equal(input.data['fundamental-research.json'].companies[0].ticker,'TEST');
assert.throws(()=>verifyFoundationInput(bundle,'b'.repeat(64)),/DIGEST_MISMATCH/);
assert.throws(()=>verifyFoundationInput({...bundle,files:{...files,'latest-snapshot.json':'{"dataQuality":99}'}},built.digest),/MANIFEST_MISMATCH/);
assert.throws(()=>verifyFoundationInput(bundle,built.digest,{upstream:{...upstream,runAttempt:2},now}),/UPSTREAM_MISMATCH/);
assert.throws(()=>verifyFoundationInput(bundle,built.digest,{upstream,now:now+60*60*1000}),/STALE_OR_FUTURE/);
assert.throws(()=>verifyFoundationInput(bundle,built.digest,{upstream,now:now-10*60*1000}),/STALE_OR_FUTURE/);
const proof=foundationInputProof(input,TERMINAL_FOUNDATION_FILES);
assert.equal(proof.entries.length,2);
assert.equal(proof.researchOnly,true);
assert.equal(proof.marketProof,false);
assert.ok(!proof.entries.some(x=>x.name==='source-health.json'));
requireFoundationInputProof(proof,input,TERMINAL_FOUNDATION_FILES);
assert.throws(()=>requireFoundationInputProof(undefined,input,TERMINAL_FOUNDATION_FILES),/CONSUMPTION_UNCONFIRMED/);
assert.throws(()=>requireFoundationInputProof({...proof,digest:'b'.repeat(64)},input,TERMINAL_FOUNDATION_FILES),/CONSUMPTION_UNCONFIRMED/);
assert.throws(()=>requireFoundationInputProof(proof,input,DCF_FOUNDATION_FILES),/CONSUMPTION_UNCONFIRMED/);
assert.equal(await loadFoundationInput({}),null);
await assert.rejects(()=>loadFoundationInput({FENICE_RESEARCH_FOUNDATION_INPUT_REQUIRED:'true'}),/CONFIG_INCOMPLETE/);
const dir=await mkdtemp(join(tmpdir(),'fenice-foundation-test-'));
try{
  const path=join(dir,'bundle.json'),env={FENICE_RESEARCH_FOUNDATION_INPUT:path,FENICE_RESEARCH_FOUNDATION_DIGEST:built.digest,FENICE_RESEARCH_FOUNDATION_INPUT_REQUIRED:'true'};
  await writeFile(path,JSON.stringify(bundle));
  assert.equal((await loadFoundationInput(env)).data['latest-snapshot.json'].dataQuality,87);
  await writeFile(path,JSON.stringify({...bundle,files:{...files,'latest-snapshot.json':'{"dataQuality":99}'}}));
  await assert.rejects(()=>loadFoundationInput(env),/MANIFEST_MISMATCH/);
}finally{await rm(dir,{recursive:true,force:true});}
const root=new URL('../',import.meta.url);
const workflow=await readFile(new URL('.github/workflows/terminal.yml',root),'utf8');
assert.ok(workflow.includes("vars.FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED == 'true'"));
function assertStagingOrder(source){
  const stagingIndex=source.indexOf('Stage verified Foundation research input outside repository');
  const terminalIndex=source.indexOf('npm run terminal');
  assert.ok(stagingIndex>=0 && terminalIndex>=0 && stagingIndex<terminalIndex,'Foundation staging must exist before Terminal build');
}
assertStagingOrder(workflow);
assert.throws(()=>assertStagingOrder('run: npm run terminal'),/Foundation staging must exist/);
assert.throws(()=>assertStagingOrder('Stage verified Foundation research input outside repository'),/Foundation staging must exist/);
assert.throws(()=>assertStagingOrder('run: npm run terminal\nStage verified Foundation research input outside repository'),/Foundation staging must exist/);
assert.ok(workflow.includes('steps.foundation_input.outputs.digest'));
assert.match(workflow,/Require current canonical Foundation for protected Committee publication/);
assert.match(workflow,/git restore --source="\$FENICE_CANONICAL_FOUNDATION_COMMIT"/);
for(const path of ['scripts/run-terminal-engine.mjs','scripts/run-dcf-engine.mjs','scripts/run-investment-committee.mjs']){
  const code=await readFile(new URL(path,root),'utf8');
  assert.ok(code.includes('foundationInput = await loadFoundationInput()'));
  assert.ok(code.includes("foundationInput.data['fundamental-research.json']"));
  assert.ok(code.includes('foundationInput:foundationInputProof'));
}
console.log('Verified Foundation consumer inputs, exact digests, proof chaining and fail-closed fixture: PASS (research only)');
