import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {withoutStoredFunds,validateResearchFund,currentQuote,admissibleQuote,templateTitle,recentNvdUrl,recentNvdRecords,safeStatus,quoteFreshness,nvdResponseComplete,internetSignalKey} from "./foundation-source-admission.mjs";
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
