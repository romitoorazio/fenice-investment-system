import {pathToFileURL} from 'node:url';
// Isolated synthetic PAPER economics laboratory; no broker, network, journal or production imports.
// Directa MTA variable public tariff checked 2026-12-01: https://www.directa.it/prodotti-strumenti-finanziari/azioni
// Baseline constants observed in lib/trading/one-global-eod-paper.mjs (not a change to that model).
// Slippage is assumed, not observed; before tax, spread beyond slippage, and other costs.
// Fractional theoretical notionals, distinct hypothetical assets per round; no lot-size or intraround marks.
// Fixed and volatility-proxy sizing are hypothetical, never operational risk authorizations.
const profiles={directaMtaVariable:{rate:.0019,min:1.5,max:18,sideSlippageBps:10},paperBaseline:{rate:.0015,min:1,max:Infinity,sideSlippageBps:5}};
function fee(n,p){if(!Number.isFinite(n)||n<0)throw Error("INVALID_NOTIONAL");return Math.max(p.min,Math.min(p.max,n*p.rate));}
function settlement(n,ret,p,extraBuyCost=0){if(!Number.isFinite(n)||n<=0||!Number.isFinite(ret)||ret< -1||!Number.isFinite(extraBuyCost)||extraBuyCost<0)throw Error("INVALID_SCENARIO");const s=p.sideSlippageBps/10000;const buy=n*(1+s),sell=n*(1+ret)*(1-s);const cashOut=buy+fee(buy,p)+extraBuyCost,cashIn=sell-fee(sell,p);return {cashOut,cashIn,net:cashIn-cashOut};}
function breakEven(n,p,extraBuyCost=0){let lo=0,hi=1;while(settlement(n,hi,p,extraBuyCost).net<0){hi*=2;if(hi>1024)throw Error("BREAK_EVEN_OUT_OF_RANGE");}for(let i=0;i<80;i++){const m=(lo+hi)/2;if(settlement(n,m,p,extraBuyCost).net<0)lo=m;else hi=m;}return (lo+hi)/2;}
function scenario(rounds,cap,p,volatilitySized=false){let equity=1000,peak=1000,maxDrawdown=0,maxExposure=0,maxPositions=0,roundTrips=0,returns=[],exposures=[],wins=0,losses=0,grossWins=0,grossLosses=0;for(const round of rounds){const start=equity;let reserved=0,notional=0,pnl=0,positions=0;for(const asset of round){const n=volatilitySized?Math.min(cap,5/asset.stopProxy):cap;const x=settlement(n,asset.ret,p);if(reserved+x.cashOut>start)continue;reserved+=x.cashOut;notional+=n;pnl+=x.net;positions++;roundTrips++;if(x.net>0){wins++;grossWins+=x.net;}else if(x.net<0){losses++;grossLosses-=x.net;}}equity+=pnl;peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,1-equity/peak);maxExposure=Math.max(maxExposure,reserved/start);maxPositions=Math.max(maxPositions,positions);returns.push(pnl/start);exposures.push(reserved/start);}const avg=returns.reduce((a,b)=>a+b,0)/returns.length;const volatility=Math.sqrt(returns.reduce((a,b)=>a+(b-avg)**2,0)/returns.length);return {cap,volatilitySized,finalEquity:equity,net:equity-1000,returnPct:(equity/1000-1)*100,maxDrawdownPct:maxDrawdown*100,maxCashExposurePct:maxExposure*100,averageCashExposurePct:exposures.reduce((a,b)=>a+b,0)/exposures.length*100,maxConcurrentDistinctPositions:maxPositions,roundTrips,wins,losses,expectancyEuro:roundTrips?(grossWins-grossLosses)/roundTrips:null,profitFactor:grossLosses>0?grossWins/grossLosses:null,averageIdleCashPct:100-exposures.reduce((a,b)=>a+b,0)/exposures.length*100,executions:roundTrips*2,roundReturnVolatilityPct:volatility*100};}
const rounds=[[{"ret":0.08,"stopProxy":0.025},{"ret":-0.02,"stopProxy":0.05},{"ret":0.04,"stopProxy":0.035}],[{"ret":-0.07,"stopProxy":0.08},{"ret":0.015,"stopProxy":0.025},{"ret":0.035,"stopProxy":0.04}],[{"ret":0.11,"stopProxy":0.07},{"ret":0.04,"stopProxy":0.04},{"ret":-0.03,"stopProxy":0.045}],[{"ret":-0.05,"stopProxy":0.06},{"ret":0.02,"stopProxy":0.04},{"ret":0.01,"stopProxy":0.035}]];
function selfTest(){const check=(x,msg)=>{if(!x)throw Error(msg);};const p=profiles.directaMtaVariable;check(fee(50,p)===1.5,"minimum");check(Math.abs(fee(1000,p)-1.9)<1e-10,"rate");check(fee(100000,p)===18,"maximum");check(settlement(50,0,p).net<0,"flat market loss");for(const n of [50,100,150,200,250,350,500]){const b=breakEven(n,p);check(Math.abs(settlement(n,b,p).net)<1e-9,"break-even zero");check(breakEven(n,p,.1)>b,"extra buy cost");}check(breakEven(50,p)>breakEven(250,p),"size impact");for(const cap of [50,100,150,200,250,350,500]){for(const profile of Object.values(profiles)){for(const v of [false,true]){const x=scenario(rounds,cap,profile,v);check(x.maxCashExposurePct<=100+1e-9,"no leverage");check(x.executions===2*x.roundTrips,"execution count");check(x.wins+x.losses<=x.roundTrips,"outcome count");check(Math.abs(x.expectancyEuro*x.roundTrips-x.net)<1e-8,"expectancy reconciles");check(x.averageIdleCashPct>=-1e-9&&x.averageIdleCashPct<=100+1e-9,"idle cash");check(x.profitFactor===null||Number.isFinite(x.profitFactor),"profit factor");check(x.maxConcurrentDistinctPositions<=3,"diversification count");check(Number.isFinite(x.net)&&x.maxDrawdownPct>=0,"finite metrics");}}}let rejected=false;try{settlement(-1,0,p);}catch{rejected=true;}check(rejected,"bad notional");return "PASS isolated economic lab";}

 // Independent synthetic accounts, each funded once with EUR 1,000. The adaptive
 // selector sees only completed round statistics; never future returns or live data.
const capitalPolicies=Object.freeze({
  conservative:Object.freeze({cap:.25,stopBudget:.012,maxPositions:3}),
  balanced:Object.freeze({cap:.35,stopBudget:.022,maxPositions:3}),
  dynamic:Object.freeze({cap:.50,stopBudget:.035,maxPositions:2}),
  controlledAggressive:Object.freeze({cap:.60,stopBudget:.045,maxPositions:1}),
  cash:Object.freeze({cap:0,stopBudget:0,maxPositions:0})
});
const challengers=['conservative','balanced','dynamic','controlledAggressive'];
function newLabAccount(name){return {name,capital:1000,peak:1000,drawdown:0,rounds:[],trades:0,wins:0,losses:0,grossWins:0,grossLosses:0,fees:0,slippage:0,spread:0,fx:0,tax:0,gross:0};}
function selectCapitalPolicy(completed,accounts){
  if(completed<2)return 'conservative';
  let best='cash',score=0;
  for(const name of challengers){
    const a=accounts[name],candidate=(a.capital/1000-1)-2*a.drawdown;
    if(candidate>score){best=name;score=candidate;}
  }
  return best;
}
function executeCapitalRound(a,assets,policyName,p,assumptions){
  const rule=capitalPolicies[policyName],start=a.capital;
  let reserved=0,pnl=0,positions=0;
  const operations=[];
  // Selection order and stopProxy are assumed available before the round.
  // Actual asset.ret is consulted only after position sizing and admission.
  for(const asset of assets){
    if(positions>=rule.maxPositions)break;
    const n=Math.min(rule.cap*start,rule.stopBudget*start/asset.stopProxy);
    if(n<150)continue;
    const slip=p.sideSlippageBps/10000,sp=assumptions.spreadBpsPerSide/10000,fx=asset.foreign===true?assumptions.fxBpsPerSide/10000:0;
    const buy=n*(1+slip),buyFee=fee(buy,p),entry=buy+buyFee+n*(sp+fx);
    // Reserve at least the minimum exit commission even in a total-loss scenario.
    const committed=entry+fee(0,p);
    if(reserved+committed>start)continue;
    reserved+=committed;positions++;
    const grossExit=n*(1+asset.ret),sell=grossExit*(1-slip),sellFee=fee(sell,p);
    const fees=buyFee+sellFee,slippage=n*slip+grossExit*slip,spread=(n+grossExit)*sp,fxCost=(n+grossExit)*fx;
    const gross=n*asset.ret,preTax=gross-fees-slippage-spread-fxCost;
    const tax=Math.max(0,preTax)*assumptions.illustrativePositiveTradeTaxRate;
    const net=preTax-tax;
    operations.push({instrument:asset.instrument??null,notionalEuro:n,grossEuro:gross,commissionEuro:fees,slippageEuro:slippage,spreadEuro:spread,fxCostEuro:fxCost,illustrativeTaxEuro:tax,netEuro:net});
    pnl+=net;a.trades++;a.gross+=gross;a.fees+=fees;a.slippage+=slippage;a.spread+=spread;a.fx+=fxCost;a.tax+=tax;
    if(net>0){a.wins++;a.grossWins+=net;}else if(net<0){a.losses++;a.grossLosses-=net;}
  }
  a.capital+=pnl;a.peak=Math.max(a.peak,a.capital);a.drawdown=Math.max(a.drawdown,1-a.capital/a.peak);
  a.rounds.push({policy:policyName,positions,operations,capital:a.capital,returnFraction:start>0?pnl/start:0,exposureFraction:start>0?reserved/start:0});
}
export function runAdaptiveCapitalLab(sample,p=profiles.directaMtaVariable,assumptions={spreadBpsPerSide:5,fxBpsPerSide:15,illustrativePositiveTradeTaxRate:.26}){
  if(!Array.isArray(sample)||!sample.length||!Number.isFinite(assumptions.spreadBpsPerSide)||assumptions.spreadBpsPerSide<0||assumptions.spreadBpsPerSide>1000||!Number.isFinite(assumptions.fxBpsPerSide)||assumptions.fxBpsPerSide<0||assumptions.fxBpsPerSide>1000||!Number.isFinite(assumptions.illustrativePositiveTradeTaxRate)||assumptions.illustrativePositiveTradeTaxRate<0||assumptions.illustrativePositiveTradeTaxRate>1)throw Error('ADAPTIVE_LAB_ASSUMPTIONS_INVALID');
  const accounts=Object.fromEntries([...challengers,'adaptiveCapital'].map(name=>[name,newLabAccount(name)]));
  for(let i=0;i<sample.length;i++){
    const assets=sample[i];
    if(!Array.isArray(assets)||assets.some(a=>!a||!Number.isFinite(a.ret)||a.ret< -1||!Number.isFinite(a.stopProxy)||a.stopProxy<=0))throw Error('ADAPTIVE_LAB_SAMPLE_INVALID');
    // Freeze decision before any account sees the current round outcome.
    const chosen=selectCapitalPolicy(i,accounts);
    for(const name of challengers)executeCapitalRound(accounts[name],assets,name,p,assumptions);
    executeCapitalRound(accounts.adaptiveCapital,assets,chosen,p,assumptions);
  }
  const metrics=Object.values(accounts).map(a=>{
    const n=a.rounds.length,avg=a.rounds.reduce((sum,r)=>sum+r.returnFraction,0)/n;
    return {name:a.name,startingCapitalEuro:1000,finalCapitalEuro:a.capital,netEuro:a.capital-1000,preTaxNetEuro:a.capital-1000+a.tax,
      grossPricePnlEuro:a.gross,commissionEuro:a.fees,slippageEuro:a.slippage,spreadEuro:a.spread,fxEuro:a.fx,illustrativeTaxEuro:a.tax,
      netReturnPct:(a.capital/1000-1)*100,maxRoundEndDrawdownPct:a.drawdown*100,
      roundVolatilityPct:Math.sqrt(a.rounds.reduce((sum,r)=>sum+(r.returnFraction-avg)**2,0)/n)*100,
      averageIdleCashPct:100*(1-a.rounds.reduce((sum,r)=>sum+r.exposureFraction,0)/n),maxCashExposurePct:100*Math.max(...a.rounds.map(r=>r.exposureFraction)),
      roundTrips:a.trades,wins:a.wins,losses:a.losses,expectancyEuro:a.trades?(a.grossWins-a.grossLosses)/a.trades:null,
      profitFactor:a.grossLosses?a.grossWins/a.grossLosses:null,policyHistory:a.rounds.map(r=>r.policy),rounds:a.rounds};
  });
  return {syntheticOnly:true,certificationCredit:0,liveTradingAllowed:false,officialPaperPolicyChanged:false,
    decisionEngine:'deterministic walk-forward prototype, not trained AI',taxModel:'illustrative positive-trade tax with no loss offset; not legal or actual tax calculation',
    spreadModel:'extra assumed spread cost distinct from assumed slippage',assumptions,policyLimits:capitalPolicies,
    benchmark:{name:'cash',startingCapitalEuro:1000,finalCapitalEuro:1000,netEuro:0},metrics};
}
function testAdaptiveCapitalLab(){
  const check=(c,msg)=>{if(!c)throw Error('ADAPTIVE_LAB_'+msg);};
  const fixture=rounds.map((row,i)=>row.map((asset,j)=>({...asset,foreign:(i+j)%3===0})));
  const result=runAdaptiveCapitalLab(fixture),changed=fixture.map((row,i)=>row.map(a=>({...a,ret:i===fixture.length-1?-1:a.ret})));
  const future=runAdaptiveCapitalLab(changed);
  check(result.metrics.length===5,'FIVE_ACCOUNTS');
  check(result.metrics.every(a=>a.startingCapitalEuro===1000),'INDEPENDENT_CAPITAL');
  for(const a of result.metrics){
    check(a.maxCashExposurePct<=100+1e-8&&a.finalCapitalEuro>=0,'NO_LEVERAGE');
    check(Math.abs(a.grossPricePnlEuro-a.commissionEuro-a.slippageEuro-a.spreadEuro-a.fxEuro-a.illustrativeTaxEuro-a.netEuro)<1e-8,'COST_RECONCILIATION');
    check(a.roundTrips===0||Math.abs(a.expectancyEuro*a.roundTrips-a.netEuro)<1e-8,'EXPECTANCY_RECONCILIATION');
    check(a.rounds.every(r=>r.positions<=capitalPolicies[r.policy].maxPositions),'POSITION_CAP');
    check(a.averageIdleCashPct>=-1e-8&&a.averageIdleCashPct<=100+1e-8,'IDLE_CASH');
  }
  const adaptive=result.metrics.find(a=>a.name==='adaptiveCapital'),other=future.metrics.find(a=>a.name==='adaptiveCapital');
  check(JSON.stringify(adaptive.policyHistory)===JSON.stringify(other.policyHistory),'NO_CURRENT_OR_FUTURE_RETURN_LEAKAGE');
  check(JSON.stringify(adaptive.rounds.slice(0,-1))===JSON.stringify(other.rounds.slice(0,-1)),'PREFIX_INVARIANCE');
  check(result.certificationCredit===0&&result.liveTradingAllowed===false&&!result.officialPaperPolicyChanged,'AUTHORITY');
  return result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
const adaptiveCapitalExperiment=testAdaptiveCapitalLab();
console.log(selfTest());
console.log(JSON.stringify({syntheticOnly:true,drawdownBasis:'round-end only; intraround risk unobserved',taxBasis:'PRE_TAX',profitFactorNullMeaning:'no losing round trips',certificationCredit:0,liveTradingAllowed:false,capitalEuro:1000,adaptiveCapitalExperiment,breakEven:[50,100,150,200,250,350,500].map(n=>({notional:n,directaPct:breakEven(n,profiles.directaMtaVariable)*100,paperBaselinePct:breakEven(n,profiles.paperBaseline)*100})),scenarios:Object.entries(profiles).flatMap(([profile,p])=>[50,100,150,200,250,350,500].flatMap(cap=>[false,true].map(v=>({profile,...scenario(rounds,cap,p,v)}))))},null,2));

}
