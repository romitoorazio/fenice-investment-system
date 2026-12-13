import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {withoutStoredFunds,validateResearchFund,currentQuote,admissibleQuote,historicalYahooClose,retainHistoricalClose,templateTitle,recentNvdUrl,recentNvdRecords,safeStatus,quoteFreshness,nvdResponseComplete,internetSignalKey} from "./foundation-source-admission.mjs";
function verify(){
 const now=Date.parse("2026-12-07T18:35:00Z");
 const cv=(id,published,vulnStatus="Analyzed")=>({cve:{id,published,vulnStatus}});
 const url=recentNvdUrl("https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=40",now);
 return [
   admissibleQuote(100,0,"2026-12-07",now),
   !admissibleQuote(100,undefined,"2026-12-07",now),
   !admissibleQuote(100,1,"2026-12-04",now),
   !admissibleQuote(100,1,"2026-12-08",now),
   !admissibleQuote(0,1,"2026-12-07",now),
   currentQuote(new Date(now-36*3600000).toISOString(),now),
   !currentQuote(new Date(now-36*3600000-1).toISOString(),now),
   !currentQuote(undefined,now),
   templateTitle("Formatting Instructions For Workshop on Neural Network Artifacts as a New Data Modality"),
   !templateTitle("Neural network artifacts as a new data modality"),
   new URL(url).searchParams.get("pubStartDate")==="2026-11-30T18:35:00.000Z",
   new URL(url).searchParams.get("pubEndDate")==="2026-12-07T18:35:00.000Z",
   new URL(url).searchParams.get("resultsPerPage")==="2000",
   currentQuote("2026-12-07",Date.parse("2026-12-08T12:00:00Z")),
   !currentQuote("2026-12-07",Date.parse("2026-12-08T12:00:00.001Z")),
   safeStatus({ok:false,error:"HTTP 503"}).error==="HTTP 503",
   safeStatus({ok:false,error:"Invalid JSON: raw response"}).error==="SOURCE_FETCH_FAILED",
   JSON.stringify(recentNvdRecords([cv("CVE-1999-0001","1992-01-01T00:00:00"),cv("CVE-2026-1111","2026-12-01T00:00:00"),cv("CVE-2026-2222","2026-12-07T00:00:00"),cv("CVE-2026-3333","2026-12-08T00:00:00"),cv("CVE-2026-4444","2026-12-07T00:00:00","Rejected")],now).map(x=>x.cve.id))===JSON.stringify(["CVE-2026-2222","CVE-2026-1111"]),
   nvdResponseComplete({totalResults:1,vulnerabilities:[{}]}),
   nvdResponseComplete({totalResults:0,vulnerabilities:[]}),
   !nvdResponseComplete({totalResults:2,vulnerabilities:[{}]}),
   !nvdResponseComplete({totalResults:1.5,vulnerabilities:[{}]}),
   !nvdResponseComplete({totalResults:-1,vulnerabilities:[]}),
   !nvdResponseComplete(null),
   JSON.stringify(quoteFreshness([
     {symbol:"ABC",price:10,changePercent:0,observedAt:"2026-12-07"},
     {symbol:"abc",price:10,changePercent:0,observedAt:"2026-12-01"},
     {symbol:"BAD",price:0,changePercent:1,observedAt:"2026-12-07"},
     {symbol:"OLD",price:10,changePercent:1,observedAt:"2026-12-01"},
     {symbol:"ABC",price:11,changePercent:1,observedAt:"2026-12-07"}
   ],now))===JSON.stringify({fresh:1,total:3,rejected:2}),
   !("text" in safeStatus({ok:true,status:200,text:"raw restricted response"}))
 ];
}
verify().forEach((value,i)=>assert.equal(value,true,"Foundation source-admission case "+(i+1)));
console.log("Foundation source admission regressions passed");

const catalogPaper = {
  id: "arxiv-ai-0-2026-12-10T18:59:59Z",
  url: "https://arxiv.org/abs/2612.17347v1",
};
const osintPaper = {
  id: "arxiv-0-2026-12-10T18:59:59Z",
  url: "http://arxiv.org/abs/2612.17347v1",
};
assert.equal(internetSignalKey(catalogPaper), internetSignalKey(osintPaper));
assert.equal(internetSignalKey({ ...osintPaper, url: "https://arxiv.org/abs/2612.17347v2" }), internetSignalKey(catalogPaper));
assert.notEqual(internetSignalKey({ ...osintPaper, url: "https://arxiv.org/abs/2612.17341v1" }), internetSignalKey(catalogPaper));
assert.equal(internetSignalKey({ ...osintPaper, url: "https://export.arxiv.org/abs/hep-th/9901001v2" }), "arxiv-paper:hep-th/9901001");
assert.equal(internetSignalKey({ ...catalogPaper, id: "hn-123" }), "hn-123");
assert.equal(internetSignalKey({ ...catalogPaper, url: "https://arxiv.org.example/abs/2612.17347v1" }), catalogPaper.id.toLowerCase());
assert.equal(internetSignalKey({ category: "NEWS", title: "Headline" }), "news:headline");

const universe=JSON.parse(readFileSync(new URL('../data/global-universe.json',import.meta.url),'utf8'));
const asOf=Date.parse('2026-12-12T13:00:00Z');
for(const [symbol,sector] of Object.entries({GLD:'gold',SLV:'silver',CPER:'copper',URA:'uranium'})){
  assert.equal(universe.instruments.filter(f=>f.symbol===symbol&&f.sector===sector).length,1);
  const meta={symbol,currency:'USD',exchangeName:'PCX',regularMarketTime:asOf/1000-16*3600,regularMarketPrice:50};
  validateResearchFund(symbol,meta,asOf);
  for(const now of [NaN,Infinity,-Infinity,null])assert.throws(()=>validateResearchFund(symbol,meta,now));
  assert.throws(()=>validateResearchFund(symbol,null,asOf));
  validateResearchFund(symbol,{...meta,regularMarketTime:asOf/1000-36*3600},asOf);
  const old={symbol:' '+symbol.toLowerCase()+' ',price:50,observedAt:new Date(asOf).toISOString()};
  assert.deepEqual(withoutStoredFunds([old,{...old,symbol},{symbol:'SPY'}]),[{symbol:'SPY'}]);
  for(const patch of [{regularMarketPrice:0},{regularMarketPrice:-1},{regularMarketTime:asOf/1000-0.1},
    {regularMarketTime:asOf},{regularMarketTime:0},{symbol:'OTHER'},{exchangeName:'NMS'},{currency:'EUR'},{regularMarketPrice:null},
    {regularMarketTime:asOf/1000+1},{regularMarketTime:asOf/1000-36*3600-1},{regularMarketTime:undefined}])
    assert.throws(()=>validateResearchFund(symbol,{...meta,...patch},asOf),/RESEARCH_FUND_QUOTE_UNVERIFIED/);
}
console.log('Research fund identity, venue, currency and timestamp checks passed');

const fridayClose="2026-12-11T21:00:00.000Z";
const friday={start:Date.parse("2026-12-11T14:30:00Z")/1000,end:Date.parse(fridayClose)/1000};
const weekend=Date.parse("2026-12-13T17:00:00Z");
const fridayMeta={symbol:"GLD",currency:"USD",exchangeName:"PCX",dataGranularity:"15m",
  regularMarketPrice:50,regularMarketTime:friday.end,currentTradingPeriod:{regular:friday}};
const historical=historicalYahooClose("GLD",{meta:fridayMeta},weekend);
assert.deepEqual(historical,{symbol:"GLD",currency:"USD",source:"Yahoo Finance chart fallback",
  sessionClosedAt:fridayClose,researchOnly:true,paperEligible:false,price:50,
  priceSemantics:"REGULAR_MARKET_PRICE_AT_SESSION_END",observedAt:fridayClose});
assert.equal(admissibleQuote(historical.price,0,historical.observedAt,weekend),false);
assert.equal(quoteFreshness([{...historical,changePercent:0}],weekend).fresh,0);
assert.throws(()=>validateResearchFund("GLD",fridayMeta,weekend),/RESEARCH_FUND_QUOTE_UNVERIFIED/);
assert.equal(historicalYahooClose("GLD",{meta:fridayMeta},friday.end*1000-1),null);
for(const patch of [{symbol:"SLV"},{exchangeName:"NMS"},{currency:"EUR"},
  {regularMarketTime:friday.start+1},{regularMarketPrice:0}]){
  assert.equal(historicalYahooClose("GLD",{meta:{...fridayMeta,...patch}},weekend),null);
}

const monday={start:Date.parse("2026-12-14T14:30:00Z")/1000,end:Date.parse("2026-12-14T21:00:00Z")/1000};
const mondayQuoteAt="2026-12-14T14:31:00.000Z";
const reopened=Date.parse(mondayQuoteAt)+1000;
const mondayMeta={...fridayMeta,regularMarketPrice:51,regularMarketTime:Date.parse(mondayQuoteAt)/1000,
  tradingPeriods:[[friday],[monday]],currentTradingPeriod:{regular:monday}};
const chart={meta:mondayMeta,timestamp:[friday.end-900,monday.start],indicators:{quote:[{close:[50,51]}]}};
const historicalAfterOpen=historicalYahooClose("GLD",chart,reopened);
assert.equal(historicalAfterOpen.sessionClosedAt,fridayClose);
assert.equal(historicalAfterOpen.barStartedAt,"2026-12-11T20:45:00.000Z");
assert.equal(historicalAfterOpen.observedAt,undefined);
assert.equal(historicalAfterOpen.price,50);
assert.equal(historicalAfterOpen.priceSemantics,"FINAL_15_MINUTE_BAR_CLOSE");
assert.equal(historicalAfterOpen.paperEligible,false);
assert.equal(historicalYahooClose("GLD",{...chart,timestamp:[friday.end-1800,monday.start]},reopened),null);
assert.equal(historicalYahooClose("GLD",{...chart,meta:{...mondayMeta,dataGranularity:"1d"}},reopened),null);
validateResearchFund("GLD",mondayMeta,reopened);
assert.equal(admissibleQuote(mondayMeta.regularMarketPrice,1,mondayQuoteAt,reopened),true);

const archive=new Map();
retainHistoricalClose(archive,historicalAfterOpen,reopened);
assert.equal(archive.get("GLD"),historicalAfterOpen);
retainHistoricalClose(archive,historical,reopened);
retainHistoricalClose(archive,historicalAfterOpen,reopened);
assert.equal(archive.get("GLD"),historical);
const mondayClose=new Date(monday.end*1000).toISOString();
const nextClose={...historical,price:51,observedAt:mondayClose,sessionClosedAt:mondayClose};
retainHistoricalClose(archive,nextClose,reopened);
assert.equal(archive.get("GLD"),historical);
retainHistoricalClose(archive,nextClose,monday.end*1000);
retainHistoricalClose(archive,historical,monday.end*1000);
assert.equal(archive.get("GLD"),nextClose);
console.log('Weekend close archive, original timestamps and reopening admission passed');

const rebuildRoot=mkdtempSync(join(tmpdir(),"fenice-foundation-history-"));
try{
  mkdirSync(join(rebuildRoot,"scripts"));
  mkdirSync(join(rebuildRoot,"data"));
  for(const file of ["run-autonomy.mjs","alpha-vantage-ipo-calendar.mjs","foundation-source-admission.mjs"]){
    copyFileSync(new URL(file,import.meta.url),join(rebuildRoot,"scripts",file));
  }
  const snapshotPath=join(rebuildRoot,"data","latest-snapshot.json");
  writeFileSync(snapshotPath,JSON.stringify({historicalMarketCloses:[historical]}));
  const collector=pathToFileURL(join(rebuildRoot,"scripts","run-autonomy.mjs")).href;
  execFileSync(process.execPath,["--input-type=module","--eval",`
    globalThis.fetch=async()=>{throw Error("offline fixture");};
    await import(process.argv[1]);
  `,collector],{env:{},timeout:10000});
  const rebuilt=JSON.parse(readFileSync(snapshotPath,"utf8"));
  assert.deepEqual(rebuilt.historicalMarketCloses,[historical]);
  assert.deepEqual(rebuilt.markets,[]);
}finally{
  rmSync(rebuildRoot,{recursive:true,force:true});
}
console.log('Foundation snapshot rebuild preserves the historical close during a provider outage');
