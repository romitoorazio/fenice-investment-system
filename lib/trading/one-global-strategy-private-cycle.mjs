/** Internal execution coordinator. Never accepts HTTP/user-supplied prices,
 * orders, authorization, cash, or ledger. The fixed authenticated provider
 * collector must supply original response captures and existing entitlements.
 * No production route is enabled until that adapter is connected.
 */
import {createR2StrategyPaperStore,createR2StrategyOperatingAuthorityStore} from './one-global-r2-prospective-paper-store.mjs';
import {normalizeStrategyCaptures,buildStrategyExecutionReceipt} from './one-global-strategy-execution-receipts.mjs';
import {evaluateOneGlobalStrategyPaper} from '../../scripts/run-one-global-strategy-paper.mjs';
import {assessOneGlobalStrategyAuthority} from './one-global-strategy-exits.mjs';
const flags=Object.freeze({certificationCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false});
const fail=code=>{throw Error('STRATEGY_CYCLE_'+code);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function runPrivateStrategyCycle({env=process.env,reviewedCommit,committee,instruments,
  collectMarketEvidence,clock=()=>new Date().toISOString(),transport}={}){
  if(typeof reviewedCommit!=='string'||!/^[a-f0-9]{40}$/.test(reviewedCommit)
    ||typeof collectMarketEvidence!=='function'||!Array.isArray(instruments)||!committee)fail('CONFIG_REQUIRED');
  // Production identity is trusted deployment metadata, not caller choice.
  // Outside production only an injected synthetic transport may be used.
  if(env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_SHA!==reviewedCommit)
    fail('DEPLOYMENT_SHA_MISMATCH');
  if(env.VERCEL_ENV!=='production'&&typeof transport!=='function')
    fail('SYNTHETIC_TRANSPORT_REQUIRED');
  const storage=createR2StrategyPaperStore({env,reviewedCommit,clock,transport});
  const grants=createR2StrategyOperatingAuthorityStore({env,reviewedCommit,clock,transport});
  const grant=await grants.read();
  if(grant.state!=='OPERATING_AUTHORITY_VERIFIED')
    return {state:grant.state,newFills:0,...flags};
  const previous=await storage.read();
  if(!previous)return {state:'GENESIS_NOT_INITIALIZED',newFills:0,...flags};
  // Collector receives only identity/market needs. It cannot provide intents
  // or replace the owner authorization, account state or committee decision.
  if(!Array.isArray(committee.allDecisions)||committee.allDecisions.length>300
    ||committee.allDecisions.filter(d=>d?.decision==='COMPRA').length>30)fail('COMMITTEE_LIMIT');
  const snapshot=structuredClone(committee),universe=structuredClone(instruments);
  const requestedSymbols=new Set((snapshot.allDecisions||[]).filter(d=>d?.decision==='COMPRA').map(d=>d.symbol));
  const held=new Set(Object.entries(previous.record.ledger.positions).filter(([,p])=>p.quantity>0).map(([k])=>k));
  const targets=universe.filter(i=>requestedSymbols.has(i.ticker)||held.has(i.exchangeMic+':'+i.ticker));
  const beforeCollection=clock();
  if(!assessOneGlobalStrategyAuthority(grant.authority,beforeCollection,reviewedCommit)||beforeCollection<grant.recordedAt)
    return {state:'OPERATING_AUTHORITY_EXPIRED',newFills:0,...flags};
  const gathered=await collectMarketEvidence({targets:structuredClone(targets)});
  if(!gathered||!Array.isArray(gathered.captures)||!['sources','sessions','fx'].every(k=>Array.isArray(gathered.entitlements?.[k])))fail('COLLECTOR_EVIDENCE_REQUIRED');
  const captures=structuredClone(gathered.captures),entitlements=structuredClone(gathered.entitlements);
  const nowIso=clock();
  if(!assessOneGlobalStrategyAuthority(grant.authority,nowIso,reviewedCommit)||nowIso<grant.recordedAt)
    return {state:'OPERATING_AUTHORITY_EXPIRED',newFills:0,...flags};
  const observations=normalizeStrategyCaptures(captures,nowIso,{nativeOnly:env.VERCEL_ENV==='production'});
  const result=evaluateOneGlobalStrategyPaper({committee:snapshot,instruments:universe,nowIso,
    authority:grant.authority,reviewedCommit,previousLedger:previous.record.ledger,...observations,entitlements});
  const events=result.outputPaperLedger.events.slice(previous.record.ledger.events.length);
  if(!result.authorizedForForwardStrategyPaper||result.liveTradingAllowed!==false||result.brokerConnectivityAllowed!==false
    ||result.strategyVirtualAccounting.certifiedForwardTrades!==0||result.cycle.newlySimulatedOrders!==events.length)
    fail('SAFETY_INVARIANT');
  const info={buySignals:result.buySignals,qualifiedMarketListings:result.qualifiedMarketListings,
    blockers:result.blockers,readbackVerified:true,...flags};
  if(!events.length)return {state:'NO_NEW_VIRTUAL_FILLS',newFills:0,...info};
  // Construct all receipts before any private write. Archive each receipt
  // immutably, then the store validates their readback again before CAS.
  const receipts=events.map(event=>{
    const candidates=universe.filter(i=>i.exchangeMic+':'+i.ticker===event.key);
    if(candidates.length!==1)fail('AMBIGUOUS_EVENT_LISTING');
    return buildStrategyExecutionReceipt({event,instrument:candidates[0],captures,entitlements,
      reviewedCommit,decisionSnapshotSha256:result.decisionSnapshotSha256});
  });
  const receiptDigests=[];
  for(const receipt of receipts){
    const archived=await storage.archiveExecutionReceipt(receipt,grant.authority);
    if(archived.privateReadbackVerified!==true)fail('RECEIPT_READBACK_REQUIRED');
    receiptDigests.push(archived.digest);
  }
  // An ambiguous commit response is never counted as zero or as a new fill.
  // The next caller must reread the ledger before evaluating another cycle.
  const committed=await storage.append({expectedEtag:previous.etag,ledger:result.outputPaperLedger,
    receiptDigests,authority:grant.authority});
  if(!same(committed.record.ledger,result.outputPaperLedger)
    ||!same(committed.record.receiptDigests.slice(-events.length),receiptDigests))fail('COMMIT_RECHECK_REQUIRED');
  return {state:'VIRTUAL_FILLS_COMMITTED_PRIVATE',newFills:events.length,
    virtualBuys:events.filter(e=>e.side==='BUY').length,virtualSells:events.filter(e=>e.side==='SELL').length,
    privateReceiptReadbackVerified:true,privateLedgerReadbackVerified:true,...info};
}
