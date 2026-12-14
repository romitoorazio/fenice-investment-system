import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {allowedTerminalPath,stageTerminalHandoff,verifyTerminalHandoff} from './terminal-protected-handoff.mjs';
import {foundationIntelligenceInputHash,requireCurrentFoundation} from './foundation-protected-handoff.mjs';
import {compactFoundationHealth} from '../lib/intelligence/source-health-summary.mjs';
import {newWorldForwardResearchLedger,advanceWorldForwardResearchLedger} from '../lib/trading/one-global-forward-research.mjs';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fenice-terminal-'));
try{
  const root=path.join(dir,'repo'),archive=path.join(dir,'archive');
  fs.mkdirSync(root);fs.mkdirSync(path.join(root,'data'));
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']});
  git('init','-q');git('config','user.name','fixture');git('config','user.email','fixture@example.invalid');
  const terminal='data/terminal-intelligence.json',decision='data/decision-ledger.json',forward='data/one-global-forward-research-ledger.json';
  const committeePath='data/investment-committee.json';
  const now=Date.now(),stamp=ms=>new Date(now+ms).toISOString();
  const snap={generatedAt:stamp(-1000),mode:'research',worldResearch:{brokerOrdersAllowed:false,paperEligible:0},guardrails:{violations:[]},version:1};
  const row={id:'fixture',createdAt:'2026-12-01T00:00:00Z',entryReferencePrice:10,checkpoints:{'1d':{price:11}}};
  const ledger={version:1,recordCount:1,records:[row],retentionPolicy:{noSyntheticCheckpoints:true,noPaperMutations:true,liveTradingAllowed:false,brokerConnectivityAllowed:false}};
  const actualForward=JSON.parse(fs.readFileSync(new URL('../data/one-global-forward-research-ledger.json',import.meta.url),'utf8'));
  const write=(p,v)=>{fs.mkdirSync(path.dirname(path.join(root,p)),{recursive:true});fs.writeFileSync(path.join(root,p),JSON.stringify(v)+'\n');};
  const registry=JSON.parse(fs.readFileSync(new URL('../data/global-source-registry.json',import.meta.url),'utf8'));
  const health=compactFoundationHealth(registry,registry.sources.map(s=>({id:s.id,critical:!!s.critical,
    status:'healthy',checkedAt:stamp(-10000),lastSuccessfulAt:stamp(-10000),stale:false})),stamp(-10000));
  const foundation={generatedAt:stamp(-9000),reliability:{marketEnrichmentAt:stamp(-8000)},
    research:{generatedAt:stamp(-7000)},executionPolicy:{autonomousTrading:false,brokerConnectivityAllowed:false,
      humanConfirmationRequired:true,leverageAutomationAllowed:false}};
  foundation.intelligence={generatedAt:stamp(-6000),foundationInputSha256:foundationIntelligenceInputHash(foundation,health)};
  write('data/latest-snapshot.json',foundation);write('data/intelligence-quality.json',foundation.intelligence);
  write('data/global-source-health.json',health);write('data/fundamental-research.json',{generatedAt:stamp(-7000),companies:[]});
  write(committeePath,{generatedAt:stamp(-5000),allDecisions:[]});
  write(terminal,snap);write(decision,ledger);write(forward,actualForward);write('data/paper-state.json',{locked:true});
  git('add','.');git('commit','-qm','base');
  const foundationCommit=git('rev-parse','HEAD').toString().trim();
  write('data/latest-snapshot.json',{generatedAt:stamp(-3000),diagnostic:true});
  git('add','data/latest-snapshot.json');git('commit','-qm','independent analysis');
  assert.deepEqual(requireCurrentFoundation(root,now),{commit:foundationCommit,generatedAt:foundation.generatedAt});
  assert.throws(()=>requireCurrentFoundation(root,now+5*3600000),/BUNDLE_STALE_OR_FUTURE/);
  const committee={generatedAt:stamp(0),terminalGeneratedAt:snap.generatedAt,foundationCommit,
    foundationGeneratedAt:foundation.generatedAt,allDecisions:[]};
  write(committeePath,committee);
  const env={GITHUB_REPOSITORY:'romitoorazio/fenice-investment-system',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ID:'1',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:git('rev-parse','HEAD').toString().trim()};
  const args={root,archive,env};
  for(const p of ['data/paper-state.json','data/execution-market-prices.json','data/latest-snapshot.json','data/history/../../secret.json','data/committee-history/secret.json'])assert.equal(allowedTerminalPath(p),false);
  write(terminal,{...snap,version:2});
  write(committeePath,{...committee,foundationInput:{researchOnly:true}});
  assert.throws(()=>stageTerminalHandoff(args),/COMMITTEE_INPUT_UNVERIFIED/);
  write(committeePath,{...committee,terminalGeneratedAt:stamp(-3000)});
  assert.throws(()=>stageTerminalHandoff(args),/COMMITTEE_INPUT_UNVERIFIED/);
  write(committeePath,committee);
  write('data/paper-state.json',{locked:false});assert.throws(()=>stageTerminalHandoff(args),/PATH_SCOPE_INVALID/);write('data/paper-state.json',{locked:true});
  write(terminal,{...snap,worldResearch:{brokerOrdersAllowed:true,paperEligible:0}});assert.throws(()=>stageTerminalHandoff(args),/UNSAFE_TERMINAL/);write(terminal,{...snap,version:2});
  write(decision,{...ledger,records:[{...row,checkpoints:{'1d':{price:12}}}]});assert.throws(()=>stageTerminalHandoff(args),/CHECKPOINT_CHANGED/);write(decision,ledger);
  write(decision,{...ledger,records:[],recordCount:0});assert.throws(()=>stageTerminalHandoff(args),/DECISION_EVICTION_UNPROVEN/);write(decision,ledger);
  write(decision,{...ledger,records:[{...row,entryReferencePrice:12}]});assert.throws(()=>stageTerminalHandoff(args),/DECISION_IMMUTABLE_FIELD_CHANGED/);write(decision,ledger);
  write(forward,{...actualForward,startedAt:'2020-01-01T00:00:00.000Z'});assert.throws(()=>stageTerminalHandoff(args),/FORWARD_CAMPAIGN_START_CHANGED/);write(forward,actualForward);
  write(forward,{...newWorldForwardResearchLedger(),startedAt:actualForward.startedAt});assert.throws(()=>stageTerminalHandoff(args),/FORWARD_LEDGER_NOT_APPEND_ONLY/);write(forward,actualForward);
  assert.throws(()=>stageTerminalHandoff({...args,env:{...env,GITHUB_SHA:'a'.repeat(40)}}),/CONTEXT_INVALID/);
  write('data/history/2026-12-03-terminal.json',snap);
  // Synthetic future vintage on the existing research-only chain; not live evidence.
  const source=JSON.parse(fs.readFileSync(new URL('../data/terminal-intelligence.json',import.meta.url),'utf8'));
  const anchor=Math.max(Date.parse(source.generatedAt),Date.parse(actualForward.events.at(-1).recordedAt))+86400000;
  source.generatedAt=new Date(anchor).toISOString();
  for(const asset of source.assets){
    if(!asset.technical)continue;
    asset.technical.observedAt=source.generatedAt;
    asset.technical.dailyBarCompletion={status:'RESEARCH_SESSION_COMPLETED',eligibilityRule:'EXCHANGE_LOCAL_DAY_ELAPSED_OR_PROVIDER_REGULAR_SESSION_END_PLUS_20M',independentExchangeCloseCertified:false};
  }
  const grown=advanceWorldForwardResearchLedger({previousLedger:actualForward,terminal:source,nowIso:new Date(anchor+60000).toISOString()});
  assert.ok(grown.newObservations>0);
  write(forward,grown.ledger);
  write(decision,{...ledger,records:[{...row,lastPrice:11}, {...row,id:'fixture-new',checkpoints:{}}],recordCount:2});
  const m=stageTerminalHandoff(args);
  assert.equal(m.files.length,5);
  const digest=b=>createHash('sha256').update(b).digest('hex');
  for(const p of [terminal,committeePath,decision,forward]){
    const f=m.files.find(x=>x.path===p);
    assert.equal(f.baseSha256,digest(git('show','HEAD:'+p)));
    assert.equal(f.sha256,digest(fs.readFileSync(path.join(root,p))));
    assert.deepEqual(fs.readFileSync(path.join(archive,p)),fs.readFileSync(path.join(root,p)));
  }
  assert.equal(m.files.find(x=>x.path==='data/history/2026-12-03-terminal.json').baseSha256,null);assert.equal(m.publicationConfirmed,false);assert.equal(m.certificationCredit,0);assert.equal(m.liveTradingAllowed,false);
  assert.deepEqual(verifyTerminalHandoff(args),m.files.map(x=>x.path));
  write(terminal,{...snap,version:3});assert.throws(()=>verifyTerminalHandoff(args),/INTEGRITY_MISMATCH/);write(terminal,{...snap,version:2});
  fs.writeFileSync(path.join(archive,terminal),'tampered');assert.throws(()=>verifyTerminalHandoff(args),/INTEGRITY_MISMATCH/);
  assert.equal(git('diff','--cached','--name-only').toString(),'');
  console.log('Terminal protected handoff scope, ledger preservation, exact archive and PAPER isolation: PASS');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
