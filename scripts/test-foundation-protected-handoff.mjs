import assert from 'node:assert/strict';
import './test-foundation-source-admission.mjs';
import {compactFoundationHealth} from '../lib/intelligence/source-health-summary.mjs';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {allowedFoundationPath,stageFoundationHandoff,verifyFoundationHandoff,foundationIntelligenceInputHash,assertFoundationSourceHealth} from './foundation-protected-handoff.mjs';
// Protect the real producer call chain, not just a synthetic fixture.
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const workflow=read('.github/workflows/autonomy.yml');
assert.match(workflow,/run: npm run foundation[\s\S]*?validateFoundationBundle\(\.\.\.\['latest-snapshot','intelligence-quality','global-source-health'\]\.map\(name=>JSON\.parse\(fs\.readFileSync\('data\/'\+name\+'\.json'\)\)\)\);[\s\S]*?foundation-protected-handoff\.mjs stage/);
assert.match(read('.github/workflows/fenice-x.yml'),/run: npm run foundation/);
assert.doesNotMatch(workflow,/run: npm run sources:check -- --snapshot-only/);
const foundationCommand=JSON.parse(read('package.json')).scripts.foundation;
assert.match(foundationCommand,/^node scripts\/check-global-sources\.mjs --snapshot-only && node scripts\/run-reliability-layer\.mjs --defer-intelligence && /);
assert.equal((foundationCommand.match(/check-global-sources\.mjs/g)||[]).length,1);
const chain=[
  ['run-reliability-layer','run-knowledge-engine',/await run\('run-knowledge-engine\.mjs'\)/],
  ['run-knowledge-engine','run-internet-orchestrator',/await runPreviousPipeline\(\)/],
  ['run-internet-orchestrator','run-osint',/await runPreviousPipeline\(\)/],
  ['run-osint','run-governance',/await runGovernance\(\)/],
  ['run-governance','run-intelligence',/if \(!finalizeOnly\) await runIntelligence\(\)/],
];
for(const [from,to,call] of chain){
  const script=read('scripts/'+from+'.mjs');
  assert.ok(script.includes(to+'.mjs'),from+' must invoke '+to);
  assert.match(script,call);
}
const producer=read('scripts/run-intelligence.mjs');
assert.match(producer,/snapshot\.intelligence = report;/);
assert.match(producer,/writeFile\(qualityPath,/);
assert.match(producer,/FENICE_FOUNDATION_DEFER_INTELLIGENCE === "1"/);
assert.match(producer,/foundationIntelligenceInputHash\(snapshot, globalSourceHealth\)/);
assert.match(producer,/if \(snapshotOnly\) assertFoundationSourceHealth\(snapshot, globalSourceHealth, now\);[\s\S]*?collectIndependentMarketEvidence\(validationInputs,/);
assert.match(producer,/if \(snapshotOnly\) assertFoundationSourceHealth\(snapshot, globalSourceHealth, reportAt\);/);
assert.match(read('scripts/run-governance.mjs'),/assertSameFoundationRun\(snapshot, daily, now\);[\s\S]*?await runIntelligence\(\["--snapshot-only"\]\);[\s\S]*?const governance = applyGovernance/);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fenice-foundation-'));
try{
  const root=path.join(dir,'repo'),archive=path.join(dir,'archive');
  fs.mkdirSync(root);fs.mkdirSync(path.join(root,'data'));
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']});
  git('init','-q');git('config','user.name','fixture');git('config','user.email','fixture@example.invalid');
  const quality={generatedAt:'2026-12-03T10:03:00.000Z',intelligenceConfidence:74};
  const registry=JSON.parse(read('data/global-source-registry.json'));
  const healthAt='2026-12-03T10:00:00.000Z';
  const sources=registry.sources.map(s=>({id:s.id,critical:Boolean(s.critical),status:'healthy',checkedAt:healthAt,lastSuccessfulAt:healthAt,stale:false}));
  const health=compactFoundationHealth(registry,sources,healthAt);
  const snap={generatedAt:'2026-12-03T10:02:00.000Z',reliability:{marketEnrichmentAt:'2026-12-03T10:02:15.000Z'},research:{generatedAt:'2026-12-03T10:02:30.000Z'},markets:[],providers:[],intelligence:quality,executionPolicy:{autonomousTrading:false,brokerConnectivityAllowed:false,humanConfirmationRequired:true,leverageAutomationAllowed:false},value:1};
  const fixtureNow=Date.parse(quality.generatedAt);
  assert.doesNotThrow(()=>assertFoundationSourceHealth(snap,health,fixtureNow));
  assert.throws(()=>assertFoundationSourceHealth(snap,{...health,generatedAt:'2026-12-02T10:00:00.000Z'},fixtureNow),/BUNDLE_TIMESTAMP_MISMATCH/);
  assert.throws(()=>assertFoundationSourceHealth(snap,health,Date.parse('2026-12-03T10:46:00.000Z')),/BUNDLE_TIMESTAMP_MISMATCH/);
  assert.throws(()=>assertFoundationSourceHealth(snap,{...health,sources:[]},fixtureNow),/SOURCE_HEALTH_INVALID/);
  const malformedSources=[
    [null], [42], [{}], [{id:"",status:"healthy"}], [{id:" fred",status:"healthy"}],
    [{id:"fred",status:"unknown"}], [{id:"fred"}],
    [{id:"fred",status:"healthy"},{id:"fred",status:"degraded"}],
  ];
  for(const sources of malformedSources)
    assert.throws(()=>assertFoundationSourceHealth(snap,{...health,sources},fixtureNow),/SOURCE_HEALTH_INVALID/);
  for(const status of ["healthy","degraded","failed","unconfigured"]){
    const changed=sources.map(s=>s.id==="fred"?{...s,status,lastSuccessfulAt:["healthy","degraded"].includes(status)?healthAt:undefined}:s);
    assert.doesNotThrow(()=>assertFoundationSourceHealth(snap,compactFoundationHealth(registry,changed,healthAt),fixtureNow));
  }
  for(const bad of [
    {...health,sources:sources.map((s,i)=>i===0?{...s,id:'unknown-source'}:s)},
    {...health,sources:sources.map((s,i)=>i===0?{...s,critical:!s.critical}:s)},
    {...health,critical:{...health.critical,total:1}},
    {...health,gate:'RED'},
  ])assert.throws(()=>assertFoundationSourceHealth(snap,bad,fixtureNow),/SOURCE_HEALTH_INVALID/);
  for(const badRow of [
    {...health.sources[0],endpointUsed:"https://example.invalid/?api_key=SECRET"},
    {...health.sources[0],detail:"untrusted secret"},
    {...health.sources[0],checkedAt:"2026-12-02T10:00:00.000Z"},
    {...health.sources[0],lastSuccessfulAt:"2026-12-04T10:00:00.000Z"},
    {...health.sources[0],stale:true},
    {...health.sources[0],staleAgeMinutes:5}
  ])assert.throws(()=>assertFoundationSourceHealth(snap,{...health,sources:[badRow,...health.sources.slice(1)]},fixtureNow),/SOURCE_HEALTH_INVALID/);
  const compact=compactFoundationHealth(registry,sources.map(s=>({...s,endpointUsed:"https://example.invalid/?api_key=SECRET",detail:"SECRET"})),healthAt);
  assert.deepEqual(compact,health);
  assert.ok(!JSON.stringify(compact).includes("SECRET"));
  for(const badTime of [123,[],[health.generatedAt],health.generatedAt.replace('.000Z','Z')])
    assert.throws(()=>assertFoundationSourceHealth(snap,{...health,generatedAt:badTime},fixtureNow),/BUNDLE_TIMESTAMP_MISMATCH/);
  assert.throws(()=>assertFoundationSourceHealth(snap,{...health,generatedAt:'2026-12-03T10:04:00.000Z'},fixtureNow),/BUNDLE_TIMESTAMP_MISMATCH/);
  // Degraded fallback retains the original observation time, never claims
  // a fresh result, and expires at the existing critical/optional boundaries.
  const degradedRows=(id,ageMs)=>sources.map(s=>s.id===id?{
    ...s,status:'degraded',stale:true,lastSuccessfulAt:new Date(Date.parse(healthAt)-ageMs).toISOString()
  }:s);
  const staleLimits=[['fred',24],['gdelt',72]];
  for(const [id,hours] of staleLimits){
    const limit=hours*3600000;
    const valid=compactFoundationHealth(registry,degradedRows(id,limit),healthAt);
    const row=valid.sources.find(s=>s.id===id);
    assert.equal(row.status,'degraded');
    assert.equal(row.stale,true);
    assert.equal(row.staleAgeMinutes,hours*60);
    assert.equal(row.lastSuccessfulAt,new Date(Date.parse(healthAt)-limit).toISOString());
    assert.doesNotThrow(()=>assertFoundationSourceHealth(snap,valid,fixtureNow));
    assert.throws(()=>compactFoundationHealth(registry,degradedRows(id,limit+1),healthAt),/SOURCE_HEALTH_INVALID/);
    const expired={...valid,sources:valid.sources.map(s=>s.id===id?{
      ...s,lastSuccessfulAt:new Date(Date.parse(healthAt)-limit-1).toISOString()
    }:s)};
    assert.throws(()=>assertFoundationSourceHealth(snap,expired,fixtureNow),/SOURCE_HEALTH_INVALID/);
  }
  quality.foundationInputSha256=foundationIntelligenceInputHash(snap,health);
  const file='data/latest-snapshot.json',write=(p,v)=>{fs.mkdirSync(path.dirname(path.join(root,p)),{recursive:true});fs.writeFileSync(path.join(root,p),JSON.stringify(v)+'\n');};
  write(file,snap);write('data/paper-state.json',{protected:true});git('add','.');git('commit','-qm','base');
  const env={GITHUB_REPOSITORY:'romitoorazio/fenice-investment-system',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'schedule',GITHUB_RUN_ID:'1',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:git('rev-parse','HEAD').toString().trim()};
  const args={root,archive,env};
  write(file,{...snap,value:2});write('data/paper-state.json',{protected:false});
  assert.throws(()=>stageFoundationHandoff(args),/COHERENT_BUNDLE_REQUIRED/);
  write('data/intelligence-quality.json',{...quality,intelligenceConfidence:90});
  write('data/global-source-health.json',health);
  assert.throws(()=>stageFoundationHandoff(args),/INTELLIGENCE_SNAPSHOT_MISMATCH/);
  write('data/intelligence-quality.json',quality);
  // Change real health content while preserving its timestamp and report hash.
  write('data/global-source-health.json',{...health,gate:'RED'});
  assert.throws(()=>stageFoundationHandoff(args),/INTELLIGENCE_INPUT_MISMATCH/);
  write('data/global-source-health.json',{...health,sources:[{id:'fred',status:'failed'}]});
  assert.throws(()=>stageFoundationHandoff(args),/INTELLIGENCE_INPUT_MISMATCH/);
  write('data/global-source-health.json',health);
  // Even a freshly recomputed hash cannot legitimize malformed source records.
  for(const sources of malformedSources){
    const malformedHealth={...health,sources};
    const malformedQuality={...quality,foundationInputSha256:foundationIntelligenceInputHash(snap,malformedHealth)};
    write(file,{...snap,value:2,intelligence:malformedQuality});
    write('data/intelligence-quality.json',malformedQuality);
    write('data/global-source-health.json',malformedHealth);
    assert.throws(()=>stageFoundationHandoff(args),/SOURCE_HEALTH_INVALID/);
  }
  write(file,{...snap,value:2});
  write('data/intelligence-quality.json',quality);
  write('data/global-source-health.json',health);
  const staleHealth={...health,generatedAt:'2026-12-02T10:00:00.000Z'};
  const staleQuality={...quality,foundationInputSha256:foundationIntelligenceInputHash(snap,staleHealth)};
  write(file,{...snap,value:2,intelligence:staleQuality});
  write('data/intelligence-quality.json',staleQuality);
  write('data/global-source-health.json',staleHealth);
  assert.throws(()=>stageFoundationHandoff(args),/BUNDLE_TIMESTAMP_MISMATCH/);
  write(file,{...snap,value:2});
  write('data/intelligence-quality.json',quality);
  write('data/global-source-health.json',health);
  const future=new Date(Date.now()+60*60*1000).toISOString();
  const futureQuality={...quality,generatedAt:future};
  const futureSnapshot={...snap,value:2,generatedAt:future,intelligence:futureQuality};
  futureQuality.foundationInputSha256=foundationIntelligenceInputHash(futureSnapshot,{...health,generatedAt:future});
  write(file,futureSnapshot);
  write('data/intelligence-quality.json',futureQuality);
  write('data/global-source-health.json',{...health,generatedAt:future});
  assert.throws(()=>stageFoundationHandoff(args),/BUNDLE_TIMESTAMP_MISMATCH/);
  write(file,{...snap,value:2});
  write('data/intelligence-quality.json',quality);
  write('data/global-source-health.json',health);
  write(file,{...snap,value:2,markets:[{symbol:'NEW',price:1}]});
  assert.throws(()=>stageFoundationHandoff(args),/INTELLIGENCE_INPUT_MISMATCH/);
  write(file,{...snap,value:2});
  const earlyQuality={...quality,generatedAt:'2026-12-03T10:02:20.000Z'};
  write(file,{...snap,value:2,intelligence:earlyQuality});
  write('data/intelligence-quality.json',earlyQuality);
  assert.throws(()=>stageFoundationHandoff(args),/BUNDLE_TIMESTAMP_MISMATCH/);
  write(file,{...snap,value:2});
  write('data/intelligence-quality.json',quality);
  write('data/history/2026-12-03.json',snap);
  write('data/raw/2026-12-03/world-bank/FP.CPI.TOTL.ZG-'+'a'.repeat(64)+'.json',{raw:true});
  const trending='data/raw/2026-12-03/coingecko-trending.json';
  write(trending,{retainedForResearch:true});
  assert.equal(allowedFoundationPath(trending),false);
  for(const p of ['data/paper-state.json','data/execution-market-prices.json','data/../secret.json','data/raw/2026-12-03/token.json','data/terminal-intelligence.json','data/history/../../secret.json'])assert.equal(allowedFoundationPath(p),false);
  write('data/unexpected.json',{bad:true});assert.throws(()=>stageFoundationHandoff(args),/PATH_SCOPE_INVALID/);fs.unlinkSync(path.join(root,'data/unexpected.json'));
  assert.throws(()=>stageFoundationHandoff({...args,env:{...env,GITHUB_SHA:'a'.repeat(40)}}),/CONTEXT_INVALID/);
  // Exercise an actual protected handoff with both legitimate stale rows,
  // then restore the fresh fixture for the existing immutable-byte tests.
  const degraded=compactFoundationHealth(registry,sources.map(s=>{
    const limit=staleLimits.find(([id])=>id===s.id)?.[1];
    return limit?{...s,status:'degraded',stale:true,lastSuccessfulAt:new Date(Date.parse(healthAt)-limit*3600000).toISOString()}:s;
  }),healthAt);
  const degradedQuality={...quality,foundationInputSha256:foundationIntelligenceInputHash(snap,degraded)};
  write(file,{...snap,value:2,intelligence:degradedQuality});
  write('data/intelligence-quality.json',degradedQuality);
  write('data/global-source-health.json',degraded);
  const degradedArgs={...args,archive:path.join(dir,'degraded-archive')};
  const degradedManifest=stageFoundationHandoff(degradedArgs);
  assert.equal(degradedManifest.certificationCredit,0);
  assert.equal(degradedManifest.liveTradingAllowed,false);
  assert.deepEqual(verifyFoundationHandoff(degradedArgs),degradedManifest.files.map(x=>x.path));
  write(file,{...snap,value:2});
  write('data/intelligence-quality.json',quality);
  write('data/global-source-health.json',health);
  const m=stageFoundationHandoff(args);assert.equal(m.files.length,5);assert.equal(m.publicationConfirmed,false);assert.equal(m.certificationCredit,0);assert.equal(m.liveTradingAllowed,false);assert.ok(m.files.every(x=>allowedFoundationPath(x.path)));
  const committedHash=createHash('sha256').update(git('show','HEAD:'+file)).digest('hex');
  assert.equal(m.files.find(x=>x.path===file).baseSha256,committedHash);
  assert.notEqual(m.files.find(x=>x.path===file).sha256,committedHash);
  assert.equal(m.files.find(x=>x.path.startsWith('data/history/')).baseSha256,null);
  assert.ok(!m.files.some(x=>x.path===trending));
  assert.deepEqual(verifyFoundationHandoff(args),m.files.map(x=>x.path));
  write(file,{...snap,value:3});assert.throws(()=>verifyFoundationHandoff(args),/INTEGRITY_MISMATCH/);write(file,{...snap,value:2});
  // A safe extra archive snapshot cannot satisfy the gate if it is absent from the changed set.
  write(file,snap);
  fs.writeFileSync(path.join(archive,'manifest.json'),JSON.stringify({...m,files:m.files.filter(x=>x.path!==file)}));
  assert.throws(()=>verifyFoundationHandoff(args),/SNAPSHOT_REQUIRED/);
  write(file,{...snap,value:2});
  fs.writeFileSync(path.join(archive,'manifest.json'),JSON.stringify(m));
  fs.writeFileSync(path.join(archive,file),'tampered');assert.throws(()=>verifyFoundationHandoff(args),/INTEGRITY_MISMATCH/);
  assert.equal(git('diff','--cached','--name-only').toString(),'');
  console.log('Foundation protected handoff scope, current SHA, baseline, immutable bytes and PAPER isolation: PASS');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
