import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {collectRadarLeads,makeRadarCatalog,projectRadarReports,radarReportHash,radarScope,readRadarReports} from '../lib/ai/fenice-free-intelligence-radar.mjs';
import {createFreeIntelligenceRadarReader,createProductionFreeIntelligenceRadarReader} from '../lib/ai/fenice-free-intelligence-r2.mjs';
import {createResearchR2Transport} from '../lib/intelligence/research-snapshot-r2-shadow.mjs';
import {handlePrivateRadarLeads} from '../lib/ai/fenice-free-intelligence-radar-http.mjs';

const now=Date.parse('2026-12-04T00:21:00Z');
const day='2026-12-03',hour=23;
const instrument=(name,ticker,exchangeMic,status='active')=>({name,ticker,exchangeMic,status,assetClass:'equity'});
const catalog=makeRadarCatalog([
  instrument('North Star Corporation','NSTR','XNAS'),instrument('Nova Group','NOVA','XMIL'),
  instrument('Common Name AG','CMN','XETR'),instrument('Common Name AG','CMN','XNAS','inactive'),
]);
const evidence=[
  {id:'S1',title:'North Star Corporation reports growth',publishedAt:'2026-12-03T20:00:00Z'},
  {id:'S2',title:'XMIL:NOVA delays release',publishedAt:'2026-12-03T22:00:00Z'},
  {id:'S3',title:'Common Name AG reports results',publishedAt:'2026-12-03T22:05:00Z'},
  {id:'S4',title:'XNAS:NSTR and XMIL:NOVA',publishedAt:'2026-11-15T00:00:00Z'},
  {id:'S5',title:'XNAS:XXXX',publishedAt:'2026-12-04T00:00:00Z'},
];
const sample={kind:'FREE_INTEL_REPORT',day,hour,...radarScope,generatedAt:'2026-12-03T23:19:00.000Z',
  analysisState:'UNVERIFIED_ANALYSIS',analysis:'DO NOT SEND THIS',radarLeadVersion:1,
  radarLeads:collectRadarLeads(evidence,catalog,now),
  sources:evidence.map(({id,publishedAt})=>({id,publishedAt,verified:false,url:'https://example.test/PRIVATE'}))};
test('transfer only dated, unambiguous listings; no model prose or bare ticker guesses',()=>{
  assert.deepEqual(sample.radarLeads,[{listing:'XMIL:NOVA',sourceIds:['S2']},{listing:'XNAS:NSTR',sourceIds:['S1']}]);
  const view=projectRadarReports([{report:sample,day,hour}],catalog,now);
  assert.equal(view.leads.length,2);
  assert.equal(view.linkedReports,1);
  assert.equal(view.executionEvidence,false);
  assert.doesNotMatch(JSON.stringify(view),/DO NOT|PRIVATE|example\.test/);
  const old=projectRadarReports([{report:{...sample,radarLeadVersion:undefined},day,hour}],catalog,now);
  assert.equal(old.archivedReports,1);
  assert.equal(old.linkedReports,0);
  assert.deepEqual(old.leads,[]);
  for(const changed of [{liveTradingAllowed:true},{analysisState:'INVALID_MODEL_OUTPUT'},{generatedAt:'2026-12-04T00:22:00Z'}]){
    assert.deepEqual(projectRadarReports([{report:{...sample,...changed},day,hour}],catalog,now).leads,[]);
  }
  assert.deepEqual(projectRadarReports([{report:{...sample,radarLeads:[{listing:'XMIL:NOVA',sourceIds:['S5']}]},day,hour}],catalog,now).leads,[]);
});
test('private radar reads the full freshness window across midnight and protects private projection',async()=>{
  const keys=[];
  const expected='free-intelligence/v1/'+radarReportHash(day,hour)+'.json';
  const reader=createFreeIntelligenceRadarReader({transport:async req=>{
    assert.equal(req.method,'GET');keys.push(req.key);
    return req.key===expected?{status:200,body:Buffer.from(JSON.stringify(sample))}:
      {status:404,body:Buffer.from('<Error><Code>NoSuchKey</Code></Error>')};
  }});
  const options={authorize:()=>false,reader:()=>reader,catalog,clock:()=>now,env:{VERCEL_ENV:'production'},log:()=>{}};
  const get=()=>new Request('https://fenice.test/api/research/private-radar-leads');
  assert.equal((await handlePrivateRadarLeads(get(),options)).status,401);
  const preview=await handlePrivateRadarLeads(get(),{...options,authorize:()=>true,env:{VERCEL_ENV:'preview'}});
  assert.equal(preview.status,403);
  assert.deepEqual(keys,[]);
  const res=await handlePrivateRadarLeads(get(),{...options,authorize:()=>true});
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/no-store/);
  const body=await res.text();
  assert.doesNotMatch(body,/DO NOT|PRIVATE|example\.test/);
  assert.equal(JSON.parse(body).state,'RADAR_LEADS_READ');
  assert.equal(keys.length,7);
  assert.equal(new Set(keys).size,7);
  const bad=createFreeIntelligenceRadarReader({transport:async()=>({status:200,body:Buffer.from(JSON.stringify({...sample,hour:15}))})});
  const denied=await handlePrivateRadarLeads(get(),{...options,authorize:()=>true,reader:()=>bad});
  assert.equal(denied.status,503);
  assert.equal((await denied.json()).state,'RADAR_ARCHIVE_UNAVAILABLE');
  const emptyResponse=await handlePrivateRadarLeads(get(),{...options,authorize:()=>true,reader:()=>async()=>null});
  assert.equal(emptyResponse.status,200);
  assert.equal((await emptyResponse.json()).state,'NO_LINKED_REPORT_YET');
  const empty=await readRadarReports(async()=>null,now);
  assert.equal(empty.length,7);
  assert.deepEqual(empty[1],{day,hour,report:null});
});


test('distinguish missing object from missing bucket and isolate Vercel from writer credentials',async()=>{
  for(const body of ['','<Error><Code>NoSuchBucket</Code></Error>']){
    const read=createFreeIntelligenceRadarReader({transport:async()=>({status:404,body:Buffer.from(body)})});
    await assert.rejects(read(day,hour),/FREE_RADAR_READ_FAILED/);
  }
  const archive={R2_RESEARCH_ENDPOINT:'https://'+('a'.repeat(32))+'.r2.cloudflarestorage.com',
    R2_RESEARCH_BUCKET_NAME:'fenice-research',R2_RESEARCH_ACCESS_KEY_ID:'writer',R2_RESEARCH_SECRET_ACCESS_KEY:'writer-secret'};
  assert.throws(()=>createProductionFreeIntelligenceRadarReader(archive),/FREE_RADAR_CONFIG_MISSING/);
  assert.throws(()=>createProductionFreeIntelligenceRadarReader({...archive,R2_FREE_RADAR_ENDPOINT:archive.R2_RESEARCH_ENDPOINT,
    R2_FREE_RADAR_BUCKET_NAME:archive.R2_RESEARCH_BUCKET_NAME,R2_FREE_RADAR_ACCESS_KEY_ID:'writer',
    R2_FREE_RADAR_SECRET_ACCESS_KEY:'different'}),/FREE_RADAR_CONFIG_NOT_ISOLATED/);
  const readonly=createResearchR2Transport(archive,{freeIntelligenceOnly:true,readOnly:true});
  await assert.rejects(readonly({method:'PUT',key:'free-intelligence/v1/'+radarReportHash(day,hour)+'.json',
    body:'{}',condition:{'if-none-match':'*'}}),/READ_ONLY_METHOD_REQUIRED/);
});

test('both current catalogs support safe full issuer names and reject a common unqualified word',()=>{
  const load=(path)=>JSON.parse(readFileSync(new URL('../data/'+path+'.json',import.meta.url),'utf8')).instruments;
  const full=makeRadarCatalog([...load('instrument-master'),...load('world-paper-v7-research-seeds')]);
  const publishedAt='2026-12-03T22:00:00Z';
  assert.ok(full.listings.has('XNAS:AAPL'));
  assert.ok(full.listings.has('XASX:CBA'));
  assert.ok(collectRadarLeads([{id:'S1',title:'Apple Inc. update',publishedAt}],full,now)
    .some(x=>x.listing==='XNAS:AAPL'));
  assert.ok(!collectRadarLeads([{id:'S1',title:'Apple harvest tally',publishedAt}],full,now)
    .some(x=>x.listing==='XNAS:AAPL'));
});

test('recent rollover reports remain discoverable for the full six hours',async()=>{
  const rolled=Date.parse('2026-12-04T06:02:50Z');
  const reports=await readRadarReports(async (d,h)=>d===day&&h===hour?
    {...sample,generatedAt:'2026-12-04T00:03:00.000Z'}:null,rolled);
  assert.equal(reports.length,8);
  assert.equal(projectRadarReports(reports,catalog,rolled).leads.length,2);
});
