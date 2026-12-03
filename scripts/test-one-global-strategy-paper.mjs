import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  selectOneGlobalStrategyIntents,assessOneGlobalStrategyAuthority,evaluateOneGlobalStrategyPaper,
} from "./run-one-global-strategy-paper.mjs";
import {
  ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID,runWorldPaperV7,
} from "../lib/trading/world-paper-v7.mjs";
import {auditOneGlobalStrategyLedger} from "../lib/trading/one-global-strategy-ledger-audit.mjs";
const read=name=>JSON.parse(readFileSync("data/"+name,"utf8"));
const now="2026-11-10T14:00:00.000Z";
const goodUntil="2026-12-01T00:00:00.000Z";
const MIC="XMIL";
const listing={ticker:"ENEL",exchangeMic:MIC,currency:"EUR",country:"IT",
  region:"europe",status:"active",assetClass:"equity"};
const buyDecision={
  symbol:"ENEL",currency:"EUR",decision:"COMPRA",committeeScore:85,
  confidence:84,riskScore:35,terminalDecision:"ACCUMULA",
  entryPlan:{orderMode:"LIMITE",maxEntryPrice:11,firstTranchePercent:4,firstTrancheEuro:40},
  buyGapEvidence:{gaps:[],paperExecutionEligible:false},
  priceEvidence:{executionEligible:false,paperCertificationEligible:false},
};
const makeCommittee=(decision=buyDecision)=>({
  generatedAt:now,sourceGate:"GREEN",dataQuality:98,executionGate:"PRONTO_CON_CONFERMA",
  buyCandidateCount:1,allDecisions:[decision],
});
const reviewedCommit="a".repeat(40);
const exitPolicy={mode:"ONE_GLOBAL_VIRTUAL_EXIT_POLICY",
  strategyId:"one-global-committee-forward",approvedForVirtualExits:true,
  brokerConnectivityAllowed:false,liveTradingAllowed:false,allowHistoricalBackfill:false,
  stopLossPercent:5,takeProfitPercent:8,maxHoldingDays:10};
const ownerApproval={
  mode:"ONE_GLOBAL_FORWARD_STRATEGY_PAPER",
  campaignId:ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID,initialCapitalEuro:5000,exitPolicy,
  approved:true,humanConfirmation:true,approvedForWorldPaper:true,
  approvalEvidence:{kind:"EXPLICIT_OWNER_CONSENT",reviewedCommit},
  allowBackfill:false,brokerConnectivityAllowed:false,
  liveTradingAllowed:false,realBrokerOrdersAllowed:false,
  approvedAt:"2026-11-10T10:00:00.000Z",expiresAt:"2026-11-30T00:00:00.000Z",
};
const proof=sourceFamily=>({
  sourceFamily,provider:sourceFamily,exchangeMic:MIC,currency:"EUR",
  evidenceRef:"approval://synthetic-test",evidenceSha256:"b".repeat(64),
  usageScope:"NON_DISPLAY_INTERNAL",automatedUseAllowed:true,validUntil:goodUntil,
});
const entitlement=()=>({
  ...proof("provider-a"),sources:["provider-a","provider-b"].map(proof),
  sessions:[{exchangeMic:MIC,source:"test-exchange-clock",marketStateEntitled:true,validUntil:goodUntil}],
  fx:[],
});
const q=(sourceFamily,price,observedAt="2026-11-10T13:59:50.000Z")=>({
  symbol:"ENEL",exchangeMic:MIC,currency:"EUR",price,sourceFamily,provider:sourceFamily,
  observedAt,realtime:true,provenanceVerified:true,exactVenueVerified:true,
  entitlement:{status:"VERIFIED",usageScope:"NON_DISPLAY_INTERNAL",
    automatedUseAllowed:true,dualControlVerified:true,
    evidenceRef:"approval://synthetic-test",evidenceSha256:"b".repeat(64),
    validUntil:goodUntil},
});
const session=[{exchangeMic:MIC,source:"test-exchange-clock",
  state:"OPEN",authoritative:true,observedAt:"2026-11-10T13:59:55.000Z"}];
const fixture={
  committee:makeCommittee(),instruments:[listing],nowIso:now,authority:ownerApproval,reviewedCommit,
  sessions:session,quotes:[q("provider-a",10),q("provider-b",10.001)],
  entitlements:entitlement(),fx:[],
};
assert.equal(assessOneGlobalStrategyAuthority(null,now,reviewedCommit),false);
assert.equal(assessOneGlobalStrategyAuthority(ownerApproval,now,reviewedCommit),true);
assert.equal(assessOneGlobalStrategyAuthority(ownerApproval,now),false);
assert.equal(assessOneGlobalStrategyAuthority(ownerApproval,now,"b".repeat(40)),false);
assert.equal(assessOneGlobalStrategyAuthority({...ownerApproval,mode:"PAPER_TECHNICAL_V8"},now,reviewedCommit),false);
assert.equal(assessOneGlobalStrategyAuthority({...ownerApproval,brokerConnectivityAllowed:true},now,reviewedCommit),false);
assert.equal(assessOneGlobalStrategyAuthority({...ownerApproval,allowBackfill:true},now,reviewedCommit),false);
assert.equal(assessOneGlobalStrategyAuthority({...ownerApproval,initialCapitalEuro:1000},now,reviewedCommit),false);
assert.equal(assessOneGlobalStrategyAuthority({...ownerApproval,approvalEvidence:{kind:"SELF_REPORTED"}},now,reviewedCommit),false);
const plan=selectOneGlobalStrategyIntents(fixture);
assert.equal(plan.buySignals,1);
assert.equal(plan.qualifiedResearchIntents,1);
assert.equal(plan.intents[0].approvedForWorldPaper,false,
  "Adapter MUST NOT approve a committee signal by itself");
assert.equal(plan.intents[0].maxNotionalEuro,200);
assert.equal(selectOneGlobalStrategyIntents({...fixture,paperEquityEuro:4000}).intents[0].maxNotionalEuro,160);
assert.equal(plan.intents[0].fractionalPaperAllowed,true);
assert.equal(plan.intents[0].brokerExecutionEligible,false);
const dry=evaluateOneGlobalStrategyPaper({...fixture,authority:null});
assert.equal(dry.cycle.newlySimulatedOrders,0,"No explicit strategy authorization: zero fills");
assert.equal(dry.cycle.cashEuro,5000);
assert.deepEqual(dry.outputPaperLedger,read("one-global-strategy-paper-5000-genesis.json"));
assert.deepEqual(runWorldPaperV7({nowIso:now}).paperLedger,read("one-global-strategy-paper-ledger.json"));
assert.throws(()=>evaluateOneGlobalStrategyPaper({
  ...fixture,previousLedger:read("one-global-strategy-paper-ledger.json"),
}),/INVALID_WORLD_PAPER_LEDGER/);
assert.throws(()=>runWorldPaperV7({nowIso:now,previousLedger:dry.outputPaperLedger}),/INVALID_WORLD_PAPER_LEDGER/);
assert.equal(dry.outputPaperLedger.events.length,0);
assert.equal(dry.authorizedForForwardStrategyPaper,false);
const run=evaluateOneGlobalStrategyPaper(fixture);
assert.equal(run.authorizedForForwardStrategyPaper,true);
assert.equal(run.cycle.newlySimulatedOrders,1,"Two independent entitled quote proofs may simulate BUY");
assert.equal(run.cycle.simulatedFills[0].side,"BUY");
assert.equal(run.cycle.simulatedFills[0].key,"XMIL:ENEL");
assert.equal(run.cycle.simulatedFills[0].simulated,true);
assert.equal(run.cycle.simulatedFills[0].liveTradingAllowed,false);
assert.equal(run.outputPaperLedger.events.length,1);
assert(run.outputPaperLedger.cashEuro<4800);
assert(run.outputPaperLedger.cashEuro>=4799);
assert.equal(run.outputPaperLedger.events[0].prevHash,dry.outputPaperLedger.lastHash);
assert.equal(run.strategyVirtualAccounting.commissionsEuro,1);
assert(run.strategyVirtualAccounting.slippageEuro>0);
assert(run.strategyVirtualAccounting.unrealizedNetEuro<0);
const audited=auditOneGlobalStrategyLedger({ledger:run.outputPaperLedger,nowIso:now,
  paperCampaignId:ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID});
assert.equal(audited.valid,true);
assert.equal(audited.accounting.capitalRemainingEuro,null);
assert.equal(audited.forwardStrategyCertificationCredit,0);
assert.equal(auditOneGlobalStrategyLedger({ledger:run.outputPaperLedger,nowIso:now}).valid,false);
// A lower current mark must reduce the next tranche. Losses on open positions
// and entry fees cannot be hidden behind the historical cost basis.
const nextAt="2026-11-10T14:00:20.000Z";
const secondBuy={
  ...fixture,nowIso:nextAt,previousLedger:run.outputPaperLedger,
  instruments:[listing,{...listing,ticker:"ENI"}],
  committee:{...makeCommittee({...buyDecision,symbol:"ENI"}),generatedAt:nextAt},
  quotes:[
    q("provider-a",9.7),q("provider-b",9.701),
    {...q("provider-a",8),symbol:"ENI"},{...q("provider-b",8.001),symbol:"ENI"},
  ],
};
const marked=evaluateOneGlobalStrategyPaper(secondBuy);
const expectedEquity=run.outputPaperLedger.cashEuro
  +run.outputPaperLedger.positions["XMIL:ENEL"].quantity*9.7005;
const expectedNotional=Math.floor(expectedEquity*4)/100;
assert.equal(marked.cycle.newVirtualEntries,1);
assert.equal(marked.cycle.newVirtualExits,0);
assert(Math.abs(marked.cycle.simulatedFills[0].notionalEuro-expectedNotional)<.0002);
assert(expectedNotional<200);
const unmarked=evaluateOneGlobalStrategyPaper({...secondBuy,quotes:secondBuy.quotes.slice(2)});
assert.equal(unmarked.cycle.newVirtualEntries,0);
assert(unmarked.blockers.includes("STRATEGY_PAPER_EQUITY_UNAVAILABLE"));
assert.equal(run.realBrokerOrdersAllowed,false);
assert.equal(run.creditTechnicalV8AsStrategy,false);
// A EUR 500 virtual share cannot be purchased whole within the EUR 200 tranche.
// The committee bridge must allow a fractional PAPER-only lot without
// weakening risk limits or claiming it is directly broker-executable.
const highPrice=evaluateOneGlobalStrategyPaper({
  ...fixture,
  committee:makeCommittee({...buyDecision,entryPlan:{
    ...buyDecision.entryPlan,maxEntryPrice:550,
  }}),
  quotes:[q("provider-a",500),q("provider-b",500.01)],
});
assert.equal(highPrice.cycle.newlySimulatedOrders,1);
assert(highPrice.cycle.simulatedFills[0].quantity > 0
  && highPrice.cycle.simulatedFills[0].quantity < 1);
assert.equal(highPrice.cycle.simulatedFills[0].fractionalPaperOnly,true);
assert.equal(highPrice.cycle.simulatedFills[0].executionTransferableToBroker,false);
assert(highPrice.cycle.simulatedFills[0].notionalEuro<=200);
const duplicate=evaluateOneGlobalStrategyPaper({...fixture,previousLedger:run.outputPaperLedger});
assert.equal(duplicate.cycle.newlySimulatedOrders,0);
assert(duplicate.cycle.rejectedIntents[0].reasons.includes("DUPLICATE_OR_INVALID_INTENT_ID"));
const oneFeed=evaluateOneGlobalStrategyPaper({...fixture,quotes:[q("provider-a",10)]});
assert.equal(oneFeed.cycle.newlySimulatedOrders,0);
const oneProvider=evaluateOneGlobalStrategyPaper({...fixture,quotes:[
  q("provider-a",10),{...q("provider-b",10.001),provider:"provider-a"},
],entitlements:{
  ...fixture.entitlements,sources:fixture.entitlements.sources.map(p=>
    p.sourceFamily==="provider-b"?{...p,provider:"provider-a"}:p),
}});
assert.equal(oneProvider.cycle.newlySimulatedOrders,0);
const noRights=evaluateOneGlobalStrategyPaper({...fixture,entitlements:{sources:[],sessions:[],fx:[]}});
assert.equal(noRights.cycle.newlySimulatedOrders,0);
const closed=evaluateOneGlobalStrategyPaper({...fixture,sessions:session.map(s=>({...s,state:"CLOSED"}))});
assert.equal(closed.cycle.newlySimulatedOrders,0);
const stale=evaluateOneGlobalStrategyPaper({...fixture,quotes:[
  q("provider-a",10,"2026-11-10T13:00:00.000Z"),q("provider-b",10.001)]});
assert.equal(stale.cycle.newlySimulatedOrders,0);
const expensive=evaluateOneGlobalStrategyPaper({...fixture,quotes:[
  q("provider-a",12),q("provider-b",12.001)]});
assert.equal(expensive.cycle.newlySimulatedOrders,0,"Never fill above committee entry limit");
assert(expensive.proposedPaperIntents[0].blockers.includes("LIVE_VERIFIED_PRICE_ABOVE_STRATEGY_ENTRY_LIMIT"));
const limitAfterSlippage=evaluateOneGlobalStrategyPaper({
  ...fixture,
  committee:makeCommittee({...buyDecision,entryPlan:{...buyDecision.entryPlan,maxEntryPrice:10.001}}),
});
assert.equal(limitAfterSlippage.cycle.newlySimulatedOrders,0);
assert(limitAfterSlippage.cycle.rejectedIntents[0].reasons.includes("SIMULATED_PRICE_ABOVE_ENTRY_LIMIT_OR_INVALID"));
const noBuy=evaluateOneGlobalStrategyPaper({...fixture,committee:{
  ...makeCommittee(),buyCandidateCount:0,executionGate:"ATTENDERE",
  allDecisions:[{...buyDecision,decision:"ATTENDI"}],
}});
assert.equal(noBuy.cycle.newlySimulatedOrders,0);
assert(noBuy.blockers.includes("NO_COMPRA_DECISIONS"));
assert.equal(selectOneGlobalStrategyIntents({...fixture,committee:{
  ...fixture.committee,generatedAt:"2026-11-08T14:00:00.000Z"}}).qualifiedResearchIntents,0);
assert.equal(selectOneGlobalStrategyIntents({...fixture,committee:{
  ...fixture.committee,sourceGate:"RED"}}).qualifiedResearchIntents,0);
assert.equal(selectOneGlobalStrategyIntents({...fixture,committee:{
  ...fixture.committee,buyCandidateCount:0}}).qualifiedResearchIntents,0);
assert.equal(selectOneGlobalStrategyIntents({...fixture,instruments:[listing,listing]}).qualifiedResearchIntents,0);
assert.equal(selectOneGlobalStrategyIntents({...fixture,committee:makeCommittee({
  ...buyDecision,currency:"USD"})}).qualifiedResearchIntents,0);
assert.equal(selectOneGlobalStrategyIntents({...fixture,committee:makeCommittee({
  ...buyDecision,buyGapEvidence:{gaps:["RISK_TOO_HIGH"]}})}).qualifiedResearchIntents,0);
const altered=structuredClone(run.outputPaperLedger);
altered.cashEuro+=100;
assert.throws(()=>evaluateOneGlobalStrategyPaper({...fixture,previousLedger:altered}),
  /INVALID_WORLD_PAPER_LEDGER/);
// Complete entry -> approved virtual exit -> net EUR accounting across days.
// These provider/owner objects are SYNTHETIC fixtures, never real entitlements.
const tomorrow="2026-11-11T14:02:00.000Z";
const later=(price,authority={...ownerApproval,exitPolicy},when=tomorrow)=>{
  const quoteAt=new Date(Date.parse(when)-10000).toISOString();
  const sessionAt=new Date(Date.parse(when)-5000).toISOString();
  return evaluateOneGlobalStrategyPaper({...fixture,nowIso:when,authority,
    previousLedger:run.outputPaperLedger,
    sessions:session.map(x=>({...x,observedAt:sessionAt})),
    quotes:[q("provider-a",price,quoteAt),q("provider-b",price+0.001,quoteAt)]});
};
const profitExit=later(12.4);
assert.equal(profitExit.cycle.newVirtualExits,1,
  "Authorized risk exits must execute even when next-day Committee evidence is stale");
assert.equal(profitExit.cycle.newVirtualEntries,0);
assert.equal(profitExit.outputPaperLedger.positions["XMIL:ENEL"].quantity,0);
assert.equal(profitExit.strategyVirtualAccounting.closedPositionRoundTrips,1);
assert.equal(profitExit.strategyVirtualAccounting.virtualBuys,1);
assert.equal(profitExit.strategyVirtualAccounting.virtualSells,1);
assert(profitExit.strategyVirtualAccounting.realizedNetEuro>0);
assert.equal(profitExit.strategyVirtualAccounting.commissionsEuro,2);
assert.equal(profitExit.strategyVirtualAccounting.capitalRemainingEuro,profitExit.cycle.cashEuro);
assert.equal(profitExit.strategyVirtualAccounting.profitableRoundTripsPercent,100);
assert(profitExit.strategyVirtualAccounting.netReturnPercent>0);
assert.equal(profitExit.strategyVirtualAccounting.certifiedForwardTrades,0);
assert.equal(profitExit.realBrokerOrdersAllowed,false);
const repeatedExit=evaluateOneGlobalStrategyPaper({...fixture,
  nowIso:tomorrow,authority:{...ownerApproval,exitPolicy},
  previousLedger:profitExit.outputPaperLedger,
  sessions:session.map(x=>({...x,observedAt:"2026-11-11T14:01:55.000Z"})),
  quotes:[q("provider-a",12.4,"2026-11-11T14:01:50.000Z"),
    q("provider-b",12.401,"2026-11-11T14:01:50.000Z")]});
assert.equal(repeatedExit.cycle.newVirtualExits,0,
  "Closed virtual position must not be liquidated twice");
const stopExit=later(8.5);
assert.equal(stopExit.cycle.newVirtualExits,1);
assert(stopExit.strategyVirtualAccounting.realizedNetEuro<0,
  "Virtual strategy must report losses, not only profitable exits");
assert.equal(later(10.1).cycle.newVirtualExits,0,
  "Without stop/take/time trigger the virtual position remains open");
assert.equal(later(12.4,{...ownerApproval,exitPolicy:null}).cycle.newVirtualExits,0);
assert.equal(later(12.4,null).cycle.newVirtualExits,0);
assert.equal(later(12.4,{...ownerApproval,exitPolicy:{
  ...exitPolicy,brokerConnectivityAllowed:true}}).cycle.newVirtualExits,0);
const noEntitledExit=evaluateOneGlobalStrategyPaper({...fixture,
  nowIso:tomorrow,authority:{...ownerApproval,exitPolicy},
  previousLedger:run.outputPaperLedger,quotes:[],sessions:[]});
assert.equal(noEntitledExit.cycle.newVirtualExits,0,
  "No executable venue proof: virtual exit remains blocked, never invented");
assert(noEntitledExit.virtualExitPlans[0].blockers.includes(
  "EXACT_VENUE_OR_TWO_QUOTE_FX_PROOF_MISSING"));
const current=evaluateOneGlobalStrategyPaper({
  committee:read("investment-committee.json"),
  instruments:[...read("instrument-master.json").instruments,
    ...read("world-paper-v7-research-seeds.json").instruments],
  nowIso:"2026-11-10T18:23:25.000Z",
});
assert.equal(current.buySignals,0);
assert.equal(current.cycle.newlySimulatedOrders,0);
assert.equal(current.qualifiedMarketListings,0);
assert.equal(current.liveTradingAllowed,false);
assert.equal(current.brokerConnectivityAllowed,false);
console.log("PASS ONE GLOBAL signal-to-PAPER bridge: real repository 0 COMPRA, synthetic buy with licensed dual sources and explicit PAPER-only approval, invalid evidence and duplicates fail closed");
