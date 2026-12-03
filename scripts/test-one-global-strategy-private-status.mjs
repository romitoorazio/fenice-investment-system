import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createFeniceOwnerSession,FENICE_AI_SESSION_COOKIE} from '../lib/ai/fenice-owner-session.ts';
import {handleOwnerStrategyStatus} from '../lib/trading/one-global-strategy-owner-status.mjs';
import {readPrivateStrategyAccounting,handlePrivateStrategyStatus} from '../lib/trading/one-global-strategy-private-status.mjs';
import {ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID as campaignId} from '../lib/trading/world-paper-v7.mjs';
const ledger=JSON.parse(readFileSync(new URL('../data/one-global-strategy-paper-5000-genesis.json',import.meta.url),'utf8'));
const now='2026-12-03T19:00:00.000Z',clock=()=>now;
const record={kind:'ONE_GLOBAL_STRATEGY_PAPER',version:1,startedAt:'2026-12-03T18:30:20.000Z',ledger,
 receiptDigests:[],liveTradingAllowed:false,brokerConnectivityAllowed:false};
const store={read:async()=>({record,etag:'private-etag-fixture'}),initialize:async()=>{throw Error('NO_WRITE');},append:async()=>{throw Error('NO_WRITE');}};
const report=await readPrivateStrategyAccounting({store,clock});
assert.equal(report.state,'R2_ACCOUNTING_VERIFIED');
assert.equal(report.campaignId,campaignId);
assert.equal(report.initialCapitalEuro,5000);
assert.equal(report.cashAvailableEuro,5000);
assert.equal(report.capitalRemainingEuro,5000);
assert.equal(report.realizedNetEuro,0);
assert.equal(report.eventCount,0);
assert.equal(report.certificationCredit,0);
assert.equal(report.executionReadinessVerified,false);
assert.equal(report.brokerConnectivityAllowed,false);
assert.equal(report.liveTradingAllowed,false);
for(const field of ['etag','ledger','receiptDigests','lastLedgerHash','positions','accounting'])assert(!Object.hasOwn(report,field));
assert(!JSON.stringify(report).includes('private-etag-fixture'));
const missing=await readPrivateStrategyAccounting({store:{read:async()=>null},clock});
assert.equal(missing.state,'GENESIS_NOT_INITIALIZED');
assert(!Object.hasOwn(missing,'cashAvailableEuro'));
for(const mutated of [
 {...record,ledger:{...ledger,cashEuro:4999}},
 {...record,ledger:{...ledger,campaignId:'other'}},
 {...record,liveTradingAllowed:true},
 {...record,receiptDigests:['a'.repeat(64)]},
 {...record,startedAt:'2026-12-04T00:00:00.000Z'}
])await assert.rejects(readPrivateStrategyAccounting({store:{read:async()=>({record:mutated})},clock}),/STRATEGY_PRIVATE_STATUS_UNVERIFIED/);
const url='https://fenice-investment-system.vercel.app/api/paper/one-global-strategy-status';
let opened=0;
const deps={env:{VERCEL_ENV:'production'},authorize:()=>true,createStore:()=>{opened++;return store;},clock};
assert.equal((await handlePrivateStrategyStatus(new Request(url,{method:'POST'}),deps)).status,405);
assert.equal((await handlePrivateStrategyStatus(new Request(url),{...deps,env:{VERCEL_ENV:'preview'}})).status,403);
assert.equal((await handlePrivateStrategyStatus(new Request(url),{...deps,authorize:()=>false})).status,401);
assert.equal(opened,0);
const response=await handlePrivateStrategyStatus(new Request(url),deps);
assert.equal(response.status,200);assert.equal(opened,1);
assert.deepEqual(await response.json(),report);
assert.match(response.headers.get('cache-control'),/no-store/);
const failed=await handlePrivateStrategyStatus(new Request(url),{...deps,createStore:()=>{throw Error('private-fixture-key');}});
assert.equal(failed.status,503);assert(!(await failed.text()).includes('private-fixture-key'));
const page=readFileSync('app/paper-mondo/page.tsx','utf8');
const route=readFileSync('app/api/paper/one-global-strategy-status/route.js','utf8');
const panel=readFileSync('components/OneGlobalStrategyAccounting.tsx','utf8');
assert(page.includes('<OneGlobalStrategyAccounting />'));assert(!page.includes('strategyGenesis'));
assert(route.includes('return handleOwnerStrategyStatus(request);'));assert(!/export (?:const|async function) POST/.test(route));
const secret=['synthetic','owner','fixture','not-production','123456789'].join('-');
const signed=createFeniceOwnerSession(secret,Date.parse(now)-1000);
const ownerDeps={...deps,env:{VERCEL_ENV:'production',FENICE_AI_OWNER_TOKEN:secret}};
opened=0;
for(const cookie of ['',FENICE_AI_SESSION_COOKIE+'=invalid',
  FENICE_AI_SESSION_COOKIE+'='+createFeniceOwnerSession(secret+'wrong',Date.parse(now)-1000),
  FENICE_AI_SESSION_COOKIE+'='+createFeniceOwnerSession(secret,Date.parse(now)-401*86400000),
  FENICE_AI_SESSION_COOKIE+'='+createFeniceOwnerSession(secret,Date.parse(now)+60000)]){
  assert.equal((await handleOwnerStrategyStatus(new Request(url,{headers:{cookie}}),ownerDeps)).status,401);
}
assert.equal(opened,0);
const actual=await handleOwnerStrategyStatus(new Request(url,{headers:{cookie:FENICE_AI_SESSION_COOKIE+'='+signed}}),ownerDeps);
assert.equal(actual.status,200);assert.equal(opened,1);
assert.deepEqual(await actual.json(),report);
assert.equal((panel.match(/Saldo effettivo: N\/D/g)||[]).length,2);
assert(panel.includes('cache:"no-store"'));assert(panel.includes('N/D'));assert(panel.includes('setReport(null)'));
console.log('PASS private strategy dashboard: authenticated immutable replay, no fabricated fallback balances, read-only accounting, no secrets or certification.');
