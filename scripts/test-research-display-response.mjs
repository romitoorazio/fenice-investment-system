import assert from 'node:assert/strict';
import {selectDcfDisplayPair,selectTerminalDisplayPair,buildSelectedResearchDisplay,researchDisplayResponse,DISPLAY_FALLBACK_WARNING} from '../lib/ui/research-display-response.mjs';
const oldAt='2026-12-11T19:00:00.000Z',newAt='2026-12-11T23:45:00.000Z';
const oldTerminal={generatedAt:oldAt,assets:[],portfolio:[],dataQuality:50};
const oldAlerts={version:1,generatedAt:oldAt,alerts:[]};
const freshTerminal={...oldTerminal,generatedAt:newAt,dataQuality:90};
const freshAlerts={version:2,generatedAt:newAt,alerts:[{id:'one',title:'Alert',detail:'Example',generatedAt:newAt,severity:'informazione',type:'segnale'}]};
const good={source:'R2_RESEARCH',reason:'VERIFIED',data:{'terminal-intelligence.json':freshTerminal,'terminal-alerts.json':freshAlerts}};
const failed={source:'BUNDLED',reason:'UNAVAILABLE'};
assert.deepEqual(selectTerminalDisplayPair(good,oldTerminal,oldAlerts),{terminal:freshTerminal,alerts:freshAlerts,source:'R2_RESEARCH'});
for(const value of [undefined,{...freshAlerts,generatedAt:'2026-12-10T00:00:00.000Z'},{...freshAlerts,alerts:[{}]},{...freshAlerts,alerts:[{...freshAlerts.alerts[0],severity:'invalid'}]},{...freshAlerts,alerts:[{...freshAlerts.alerts[0],generatedAt:'2026-12-13T00:00:00.000Z'}]},{...freshAlerts,version:undefined},{...freshAlerts,alerts:[{...freshAlerts.alerts[0],detail:undefined}]},{...freshAlerts,alerts:[{...freshAlerts.alerts[0],type:'unknown'}]},{...freshAlerts,alerts:[{...freshAlerts.alerts[0],previous:Infinity}]},{...freshAlerts,alerts:[{...freshAlerts.alerts[0],symbol:123}]},{...freshAlerts,alerts:[{...freshAlerts.alerts[0],id:''}]}]){
  assert.deepEqual(selectTerminalDisplayPair({...good,data:{...good.data,'terminal-alerts.json':value}},oldTerminal,oldAlerts),{terminal:oldTerminal,alerts:oldAlerts,source:'BUNDLED'});
}
for(const value of [undefined,{...freshTerminal,generatedAt:oldAt.replace('11T','10T')},{...freshTerminal,assets:[{technical:{},valuation:null}]},{...freshTerminal,dataQuality:NaN}]){
  assert.deepEqual(selectTerminalDisplayPair({...good,data:{...good.data,'terminal-intelligence.json':value}},oldTerminal,oldAlerts),{terminal:oldTerminal,alerts:oldAlerts,source:'BUNDLED'});
}
const build=fresh=>({mode:'live',warnings:[],alertsCount:fresh?1:0});
let result=buildSelectedResearchDisplay({bundle:good,source:'R2_RESEARCH',build});
let response=researchDisplayResponse(result.report,result.source);
assert.equal(response.headers.get('x-fenice-research-source'),'R2_RESEARCH');
assert.equal((await response.json()).alertsCount,1);
let logged=0;
result=buildSelectedResearchDisplay({bundle:good,source:'R2_RESEARCH',build:fresh=>{if(fresh)throw Error('fixture');return build(false)},log:()=>logged++});
assert.equal(logged,1);assert.equal(result.source,'BUNDLED');assert.equal(result.report.alertsCount,0);
assert.deepEqual(result.report.warnings,[DISPLAY_FALLBACK_WARNING]);
result=buildSelectedResearchDisplay({bundle:failed,source:'BUNDLED',build,degradeLive:true});
response=researchDisplayResponse(result.report,result.source);
assert.equal(response.headers.get('x-fenice-research-source'),'BUNDLED');
assert.equal(response.headers.get('cache-control'),'no-store, max-age=0');
const payload=await response.json();assert.equal(payload.mode,'partial');assert.deepEqual(payload.warnings,[DISPLAY_FALLBACK_WARNING]);
result=buildSelectedResearchDisplay({bundle:{...failed,reason:'DISABLED'},source:'BUNDLED',build,degradeLive:true});
assert.equal(result.report.mode,'live');assert.deepEqual(result.report.warnings,[]);
assert.throws(()=>buildSelectedResearchDisplay({bundle:failed,source:'BUNDLED',build:()=>{throw Error('broken baseline')}}),/broken baseline/);
console.log('PASS actual response construction: shared Terminal/alerts selection, atomic fallback, stable diagnostic, source header and research downgrade');

const oldFund={generatedAt:oldAt,companies:[]},newFund={generatedAt:newAt,companies:[{ticker:'TEST',financials:{},scores:{}}]};
const d='a'.repeat(64),f={source:'R2_RESEARCH',digest:d,data:{'fundamental-research.json':newFund}},t={...good,foundationDigest:d};
assert.deepEqual(selectDcfDisplayPair(f,t,oldFund,oldTerminal),{fundamental:newFund,terminal:freshTerminal,source:'R2_RESEARCH'});
for(const bad of [{...t,foundationDigest:'b'.repeat(64)},{...t,foundationDigest:undefined},{...t,source:'BUNDLED'}])assert.deepEqual(selectDcfDisplayPair(f,bad,oldFund,oldTerminal),{fundamental:oldFund,terminal:oldTerminal,source:'BUNDLED'});
console.log('PASS DCF exact upstream binding and atomic fallback');
