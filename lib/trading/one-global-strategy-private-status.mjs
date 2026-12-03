/** Owner-only strategy ledger reporting. Never initializes or changes R2. */
import {auditOneGlobalStrategyLedger} from './one-global-strategy-ledger-audit.mjs';
import {ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID as campaignId,ONE_GLOBAL_STRATEGY_PAPER_CAPITAL_EURO as initialCapitalEuro} from './world-paper-v7.mjs';
const policy=Object.freeze({readOnly:true,brokerConnectivityAllowed:false,liveTradingAllowed:false,
  certificationCredit:0,independentExecutionReceiptsVerified:false,executionReadinessVerified:false});
const iso=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  &&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const fail=()=>{throw Error('STRATEGY_PRIVATE_STATUS_UNVERIFIED');};
export async function readPrivateStrategyAccounting({store,clock=()=>new Date().toISOString()}={}){
  const found=await store.read();
  const verifiedAt=clock();
  if(!iso(verifiedAt))fail();
  if(found===null)return {state:'GENESIS_NOT_INITIALIZED',campaignId,initialized:false,
    privateReadbackVerified:false,verifiedAt,...policy};
  const record=found?.record;
  if(record?.kind!=='ONE_GLOBAL_STRATEGY_PAPER'||record.version!==1
    ||record.liveTradingAllowed!==false||record.brokerConnectivityAllowed!==false
    ||!iso(record.startedAt)||record.startedAt>verifiedAt
    ||record.ledger?.campaignId!==campaignId||record.ledger.initialCapitalEuro!==initialCapitalEuro
    ||!Array.isArray(record.ledger.events)||!Array.isArray(record.receiptDigests)
    ||record.receiptDigests.length!==record.ledger.events.length
    ||record.ledger.events.some(e=>!iso(e.executedAt)||e.executedAt<record.startedAt))fail();
  const audit=auditOneGlobalStrategyLedger({ledger:record.ledger,nowIso:verifiedAt,paperCampaignId:campaignId});
  if(!audit.valid||audit.forwardStrategyCertificationCredit!==0||audit.liveTradingAllowed!==false
    ||audit.brokerConnectivityAllowed!==false||!audit.accounting)fail();
  const a=audit.accounting;
  // Only aggregated account metrics, no prices, source payloads, identifiers,
  // receipt digests, holdings, ledger hashes or storage version tags.
  // Open positions lack current entitled marks in this read-only report:
  // market value, total equity and unrealized return remain null.
  return {state:'R2_ACCOUNTING_VERIFIED',campaignId,initialized:true,privateReadbackVerified:true,
    verifiedAt,startedAt:record.startedAt,initialCapitalEuro,
    cashAvailableEuro:a.cashAvailableEuro,capitalRemainingEuro:a.capitalRemainingEuro,
    positionsMarketValueEuro:a.positionsMarketValueEuro,realizedNetEuro:a.realizedNetEuro,
    unrealizedNetEuro:a.unrealizedNetEuro,commissionsEuro:a.commissionsEuro,slippageEuro:a.slippageEuro,
    netReturnPercent:a.netReturnPercent,profitableRoundTripsPercent:a.profitableRoundTripsPercent,
    averageWinLossRatio:a.averageWinLossRatio,virtualBuys:a.virtualBuys,virtualSells:a.virtualSells,
    openPositions:a.openStrategyPositions,closedRoundTrips:a.closedPositionRoundTrips,
    eventCount:record.ledger.events.length,allOpenPositionsMarked:a.openStrategyPositions===0,
    ...policy};
}
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'};
export async function handlePrivateStrategyStatus(request,{env=process.env,authorize,createStore,clock}={}){
  const reply=(state,status)=>Response.json({state,...policy},{status,headers});
  if(request.method!=='GET')return reply('METHOD_NOT_ALLOWED',405);
  if(env.VERCEL_ENV!=='production')return reply('PRODUCTION_ONLY',403);
  try{if(await authorize(request)!==true)return reply('OWNER_AUTH_REQUIRED',401);}
  catch{return reply('OWNER_AUTH_REQUIRED',401);}
  try{
    const report=await readPrivateStrategyAccounting({store:createStore(),clock});
    return Response.json(report,{headers});
  }catch{return reply('STRATEGY_PRIVATE_STATUS_UNVERIFIED',503);}
}
