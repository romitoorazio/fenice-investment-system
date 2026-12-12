import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {buildOneGlobalPublicTacticalView}
 from "../lib/ui/one-global-world-radar.mjs";

const read=name=>JSON.parse(readFileSync(new URL("../data/"+name,import.meta.url),"utf8"));
const terminal=read("terminal-intelligence.json");
const ledger=read("one-global-forward-research-ledger.json");
const nowIso=new Date(Date.parse(terminal.generatedAt)+60000).toISOString();
const run=(t=terminal,l=ledger,at=nowIso)=>
 buildOneGlobalPublicTacticalView({terminal:t,ledger:l,nowIso:at});
const result=run();
assert.equal(result.mode,"ONE_GLOBAL_PUBLIC_TACTICAL_RESEARCH_ONLY");
assert.equal(result.stale,false,"Fresh real terminal must provide visible global research");
assert(result.watchlist.length>=8&&result.watchlist.length<=12);
assert(result.researchEligible>=15);
assert(result.screenSize>=30);
assert(result.watchlist.some(x=>x.region==="Europa"));
assert(result.watchlist.some(x=>x.region==="Asia"));
assert(result.watchlist.some(x=>x.region==="Nord America"));
assert.equal(result.forwardObservations,ledger.events.filter(e=>e.kind==="BAR_OBSERVATION").length);
assert.equal(result.forwardSignals,ledger.events.filter(e=>e.kind==="TACTICAL_RESEARCH_SETUP").length);
assert.equal(result.measuredPositive+result.measuredNegative+result.measuredUnchanged,
 result.measuredAfterTwoNewDailySnapshots);
assert(result.watchlist.every(x=>x.isBuySignal===false&&x.expectedProfitEuro===null
 &&x.forecastReturnPercent===null&&x.lastTradedPrice===null
 &&x.paperEligible===false&&x.brokerOrderAllowed===false));
assert(result.watchlist.every(x=>Number.isInteger(x.shortScore)&&x.shortScore>=0&&x.shortScore<=100
 &&Number.isInteger(x.mediumScore)&&x.mediumScore>=0&&x.mediumScore<=100));
assert(result.watchlist.every(x=>x.dataType==="HISTORICAL_DAILY_CANDLE_RESEARCH_ONLY"));
assert.equal(result.policy.phase9Credit,0);
assert.equal(result.policy.paperExecutionAllowed,false);
assert.equal(result.policy.liveTradingAllowed,false);
assert.equal(result.policy.noLiveMarketPricePublished,true);
assert.equal(result.policy.noWinProbabilityOrFutureReturnForecast,true);
assert(!JSON.stringify(result).includes("targetAmountEuro"));
assert(!JSON.stringify(result).includes("targetWeightPercent"));
assert(!JSON.stringify(result).includes("bidPrice"));
assert(!JSON.stringify(result).includes("Yahoo Finance"));
const later=run(terminal,ledger,new Date(Date.parse(nowIso)+6*86400000).toISOString());
assert.equal(later.stale,true,"An old daily-bar radar cannot keep showing actionable-looking candidates");
assert.equal(later.watchlist.length,0);
const broken=structuredClone(ledger);
broken.events[0].close*=1.02;
assert.throws(()=>run(terminal,broken),/FORWARD_RESEARCH_EVENT_CHAIN_INVALID/);
const rights=structuredClone(terminal);
rights.worldResearch.paperEligible=1;
assert.throws(()=>run(rights),/ONE_GLOBAL_UI_SOURCE_RIGHTS_OR_CLOCK_INVALID/);
const fakeQuote=structuredClone(terminal);
fakeQuote.worldResearch.verifiedExecutableQuotes=1;
assert.throws(()=>run(fakeQuote),/ONE_GLOBAL_UI_SOURCE_RIGHTS_OR_CLOCK_INVALID/);
const fakeAllocation=structuredClone(terminal);
const research=fakeAllocation.assets.find(x=>x.globalVenueResearchOnly);
assert(research);
research.targetAmountEuro=100;
assert.throws(()=>run(fakeAllocation),/ONE_GLOBAL_UI_SOURCE_RIGHTS_OR_CLOCK_INVALID/);
assert.deepEqual(run(),result,"Radar should be deterministic for unchanged evidence");
const page=readFileSync(new URL("../app/opportunita-mondo/page.tsx",import.meta.url),"utf8");
const runtime=readFileSync(new URL("../lib/ui/one-global-world-radar-runtime.mjs",import.meta.url),"utf8");
assert(runtime.includes("buildOneGlobalPublicTacticalView"));
assert(page.includes("readLatestWorldTacticalEvidence"));
assert(page.includes("radar.watchlist.map"));
assert(page.includes("radar.stale"));
assert(page.includes("radar.measuredPositive"));
assert(page.includes("radar.measuredNegative"));
assert(page.includes("Momentum: approfondire")||page.includes("item.shortAttention"));
assert(!/submitOrder|sendOrder|executeTrade|brokerWritesAuthorized:\s*true/.test(page));
console.log("PASS ONE GLOBAL public dashboard: 12 balanced research candidates, genuine forward outcomes, source age, no market prices or PAPER/LIVE trading");

const intraday=structuredClone(terminal);
const enel=intraday.assets.find(a=>a.symbol==="ENEL");
assert(enel);
enel.technical.worldIntradayResearchQuote={
  price:enel.price*1.03,currency:enel.currency,exchangeMic:enel.technical.exchangeMic,
  observedAt:new Date(Date.parse(intraday.generatedAt)-60000).toISOString(),
  evidenceType:"YAHOO_WORLD_REGULAR_TRADE_RESEARCH_ONLY",feedCount:1,
  exactMicExecutionVerified:false,executionEligible:false,paperCertificationEligible:false,
  brokerSubmissionAllowed:false,liveTradingAllowed:false,
};
const displayed=run(intraday).intradayAttention.find(a=>a.symbol==="ENEL");
assert(displayed);
assert(displayed.evidence.some(x=>x.includes("2% sopra")));
assert.deepEqual(Object.keys(displayed).sort(),["symbol","venueMic","observedAt","evidence","paperEligible","brokerOrderAllowed","liveTradingAllowed"].sort());
assert.equal(displayed.paperEligible,false);
assert.equal(displayed.liveTradingAllowed,false);
assert.equal(displayed.brokerOrderAllowed,false);
assert.equal(run(intraday,ledger,new Date(Date.parse(intraday.generatedAt)+31*60000).toISOString()).intradayAttention.length,0);
assert(page.includes("radar.intradayAttention.map"));
assert(page.includes("Volumi e breakout non confermati"));
console.log("PASS public intraday research alerts, no prices or execution permissions");

const emergingTerminal=structuredClone(terminal);
const emergingAsset=emergingTerminal.assets.find(a=>a.symbol==="ENEL");
emergingAsset.technical.completedBarResearch={stage:"VOLUME_BACKED_ACCELERATION",accelerating:true,
  unusualVolume:true,upVolumeDominant:true,barBucketAt:emergingAsset.technical.observedAt};
const emergingView=run(emergingTerminal);
const emerging=emergingView.emergingResearch.find(row=>row.symbol==="ENEL");
assert.equal(emerging?.stage,"VOLUME_BACKED_ACCELERATION");
assert(emerging.evidence.some(label=>label.includes("sotto i massimi recenti")));
assert.deepEqual(emergingView.watchlist.map(row=>row.symbol),result.watchlist.map(row=>row.symbol));
assert.equal(emergingView.policy.liveTradingAllowed,false);

for(const h of [2,10,40]){
  const c=result.pointInTime.horizons[h].selectionComparison;
  assert.equal(c.researchOnly,true);
  assert.equal(c.strategyPromotionAllowed,false);
  assert.equal(c.independentSamplesProven,false);
  assert.equal(c.costsAndFxIncluded,false);
  if(c.pairedCompleteCohorts===0){
    assert.equal(c.meanCohortPositiveRateGapPp,null);
    assert.equal(c.meanCohortGrossChangeGapPp,null);
  }
}
assert(page.includes("selectionComparison"));
assert(page.includes("Dati comparabili non ancora disponibili"));

// Deterministic synthetic peers: the actual snapshot may lack precision or leaders.
const strengthTerminal=structuredClone(terminal);
const strengthBase=strengthTerminal.assets.find(a=>a.symbol==="ENEL");
assert(strengthBase);
const strengthBucket=new Date(Date.parse(strengthTerminal.generatedAt)-86400000).toISOString();
strengthTerminal.assets=[12,2,0,-4].map((ret,i)=>{
  const a=structuredClone(strengthBase);
  a.symbol="PEER"+i;a.currency="EUR";
  a.technical.exchangeMic="XMIL";a.technical.observedAt=strengthBucket;
  a.technical.dailyBarCompletion.status="RESEARCH_SESSION_COMPLETED";
  a.technical.returns.oneMonthPercent=ret;
  a.technical.returns.oneMonthResearchPercent=ret;
  a.technical.completedBarResearch={stage:"NO_SETUP",accelerating:i===0,barBucketAt:strengthBucket};
  return a;
});
const strengthView=run(strengthTerminal);
assert(Array.isArray(strengthView.relativeStrengthResearch));
assert.equal(strengthView.relativeStrengthResearch.length,2);
assert(strengthView.relativeStrengthResearch.every(r=>["LEADER_ACCELERATING","LEADER"].includes(r.relativeStrength)
  &&Object.keys(r).sort().join(",")==="relativeStrength,symbol,venueMic"));
assert(strengthView.relativeStrengthResearch.some(r=>r.symbol==="PEER0"&&r.relativeStrength==="LEADER_ACCELERATING"));
assert.equal(later.relativeStrengthResearch.length,0);
assert(page.includes("Forza relativa e accelerazione"));
assert(page.includes("horizons[h].byRelativeStrength"));

// More opportunities than regional display slots, plus one unusable equity.
const crowded=structuredClone(strengthTerminal);
crowded.assets=Array.from({length:15},(_,i)=>{
 const a=structuredClone(strengthBase);
 a.symbol="SCREEN"+i;a.price=120;a.riskScore=40;
 a.technical.indicators={rsi14:55,sma20:110,sma50:100};
 a.technical.scores={trend:85,dataCompleteness:95};
 a.technical.returns={oneMonthPercent:6,threeMonthPercent:9};
 return a;
});
crowded.assets[0].technical.exchangeMic="XTKS";
crowded.assets[0].riskScore=91;
crowded.assets[1].technical.exchangeMic="XASX";
crowded.assets[1].technical.indicators.rsi14=80;
crowded.assets[2].symbol="  CHECK2 ";
crowded.assets.push({...crowded.assets[0],symbol:"MISSING",technical:null});
const active=run(crowded);
assert.equal(active.screening.coverage,"PARTIAL");
assert.equal(active.screening.excluded,1);
assert.equal(active.screening.status,"WATCH");
assert.equal(active.momentumCount,13);
assert.equal(active.trendCount,14);
assert.ok(active.watchlist.length<active.momentumCount);
assert.equal(later.screening.status,"INSUFFICIENT_DATA");
assert.equal(later.screening.coverage,"STALE");
const empty=run({...crowded,assets:crowded.assets.slice(-1)});
assert.equal(empty.screening.coverage,"INSUFFICIENT");
assert.equal(empty.screening.status,"INSUFFICIENT_DATA");
const quiet=run({...crowded,assets:[{...crowded.assets[0],riskScore:90}]});
assert.equal(quiet.screening.status,"NO_SETUP_IN_SCREENED_EQUITIES");
assert.equal(quiet.screening.coverage,"COMPLETE");
const priority=r=>r.shortAttentionCode==="MOMENTUM_WATCH"?2:r.mediumAttentionCode==="TREND_WATCH"?1:0;
assert.deepEqual([...new Set(active.watchlist.map(priority))],[2,1,0]);
assert.deepEqual(active.watchlist.map(priority),active.watchlist.map(priority).sort((a,b)=>b-a));
assert.ok(active.watchlist.some(x=>x.symbol==="CHECK2"));
const duplicate=run({...crowded,assets:[crowded.assets[2],{...crowded.assets[2],symbol:"CHECK2"}]});
assert.equal(duplicate.researchEligible,0);
assert.equal(duplicate.screening.status,"INSUFFICIENT_DATA");
console.log("PASS full-screen counts, partial, missing, stale and no-setup distinctions");
