import {oneGlobalNextReviewedMilanSession2026} from '../market/one-global-eu-delayed-eod.mjs';
import {selectOneGlobalStrategyIntents} from '../../scripts/run-one-global-strategy-paper.mjs';
import {createProspectiveR2PaperStore,createR2StrategyOperatingAuthorityStore,
  createR2StrategyPaperStore} from './one-global-r2-prospective-paper-store.mjs';
import {ensureOneGlobalEuEvidenceContext} from './one-global-eu-evidence-context.mjs';
import {assessOneGlobalStrategyAuthority,proposeOneGlobalVirtualExits} from './one-global-strategy-exits.mjs';
import {collectStrategyEodMarks,STRATEGY_EOD_RECEIPT,strategyEodSnapshotHash,
  strategyMilanInstrument,strategyMilanPostCloseDate} from './one-global-strategy-eod-evidence.mjs';
import {ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID,runWorldPaperV7} from './world-paper-v7.mjs';

const flags=Object.freeze({certificationCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false});
const noFill=(state='NO_NEW_VIRTUAL_FILLS',details={})=>({state,newFills:0,...details,...flags});
const listingKey=instrument=>instrument.exchangeMic+':'+instrument.ticker;
const plannedKey=intent=>intent.exchangeMic+':'+intent.symbol;

/** Separate settlement rules on the existing EUR 5,000 strategy ledger. */
export async function runPrivateStrategyEodCycle({env=process.env,reviewedCommit,committee,instruments,
  clock=()=>new Date().toISOString(),transport,fetcher=fetch,workflow,
  verifyWaitProvenance=async()=>false}={}){
  if(typeof reviewedCommit!=='string'||!/^[a-f0-9]{40}$/.test(reviewedCommit)
    ||!committee||!Array.isArray(instruments)
    ||(env.VERCEL_ENV==='production'?env.VERCEL_GIT_COMMIT_SHA!==reviewedCommit:typeof transport!=='function'))
    throw Error('STRATEGY_EOD_RUNTIME_CONFIG_INVALID');
  const date=strategyMilanPostCloseDate(clock());
  if(!date)return noFill(undefined,{eodState:'OUTSIDE_POST_CLOSE_WINDOW'});
  const options={env,reviewedCommit,clock,transport};
  const store=createR2StrategyPaperStore(options);
  const evidenceStorage=createProspectiveR2PaperStore(options);
  const grant=await createR2StrategyOperatingAuthorityStore(options).read();
  if(grant.state!=='OPERATING_AUTHORITY_VERIFIED')return noFill(grant.state);
  const previous=await store.read();
  if(!previous)return noFill('GENESIS_NOT_INITIALIZED');
  const {ledger,eodPlan}=previous.record;
  const targetDate=oneGlobalNextReviewedMilanSession2026(date);
  const duePlan=eodPlan?.targetDate===date&&eodPlan.reviewedCommit===reviewedCommit
    &&eodPlan.ledgerTip===ledger.lastHash&&eodPlan.committedAt>=grant.recordedAt?eodPlan:null;
  if(!duePlan&&(!targetDate||eodPlan?.targetDate>=targetDate))
    return noFill(undefined,{eodState:'NO_QUALIFIED_PLAN'});
  const holdings=Object.keys(ledger.positions).filter(key=>ledger.positions[key].quantity>0);
  const dueKeys=duePlan?.intents.map(plannedKey)??[];
  const wanted=new Set([...holdings,...dueKeys]);
  const symbols=[...new Set(instruments.filter(instrument=>instrument.exchangeMic==='XMIL'
    &&instrument.currency==='EUR'&&wanted.has(listingKey(instrument))
    &&strategyMilanInstrument(instrument.ticker)).map(instrument=>instrument.ticker))];
  const {marks,archiveHash}=symbols.length
    ?await collectStrategyEodMarks({storage:evidenceStorage,date,symbols,clock,fetcher}):{marks:new Map(),archiveHash:null};
  const nowIso=clock();
  if(nowIso<grant.recordedAt||!assessOneGlobalStrategyAuthority(grant.authority,nowIso,reviewedCommit))
    return noFill('OPERATING_AUTHORITY_EXPIRED');
  if(strategyMilanPostCloseDate(nowIso)!==date)return noFill(undefined,{eodState:'OUTSIDE_POST_CLOSE_WINDOW'});
  const input={nowIso,instruments,previousLedger:ledger,strategyEodMarks:marks,
    paperCampaignId:ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID};
  // Keep the entire due plan available on a recoverable partial provider
  // response. A fill would advance its bound portfolio tip.
  if(duePlan&&dueKeys.some(key=>!marks.has(key)))
    return noFill(undefined,{eodState:'CLOSE_EVIDENCE_UNAVAILABLE',qualifiedMarketListings:marks.size});
  if(duePlan&&archiveHash){
    const cycle=runWorldPaperV7({...input,paperRunAuthorized:true,
      intents:duePlan.intents.map(intent=>({...intent,approvedForWorldPaper:true}))});
    const events=cycle.paperLedger.events.slice(ledger.events.length);
    if(events.length){
      const planSnapshot=strategyEodSnapshotHash(previous.record),receiptDigests=[];
      for(const event of events){
        const receipt={kind:STRATEGY_EOD_RECEIPT,version:1,reviewedCommit,planSnapshot,closeArchive:archiveHash,event};
        const saved=await store.archiveExecutionReceipt(receipt,grant.authority);
        if(saved.privateReadbackVerified!==true)throw Error('STRATEGY_EOD_RECEIPT_READBACK_REQUIRED');
        receiptDigests.push(saved.digest);
      }
      const committed=await store.append({expectedEtag:previous.etag,ledger:cycle.paperLedger,receiptDigests,
        authority:grant.authority});
      if(committed.record.ledger.lastHash!==cycle.paperLedger.lastHash)throw Error('STRATEGY_EOD_LEDGER_READBACK_REQUIRED');
      return {state:'VIRTUAL_FILLS_COMMITTED_PRIVATE',newFills:events.length,eodState:'FILL_COMMITTED',
        qualifiedMarketListings:marks.size,privateLedgerReadbackVerified:true,privateReceiptReadbackVerified:true,...flags};
    }
  }
  if(!targetDate||eodPlan?.targetDate>=targetDate)
    return noFill(undefined,{eodState:'NO_QUALIFIED_PLAN',qualifiedMarketListings:marks.size});
  const portfolio=runWorldPaperV7(input);
  const buy=selectOneGlobalStrategyIntents({committee,instruments,nowIso,paperEquityEuro:portfolio.markToMarketEquityEuro});
  const committeeDetails={buySignals:buy.buySignals,qualifiedMarketListings:marks.size,blockers:buy.reasons};
  const exit=proposeOneGlobalVirtualExits({ledger,listings:portfolio.listings,nowIso,
    authorityValid:true,policy:grant.authority.exitPolicy});
  const sellKeys=new Set(exit.intents.map(plannedKey));
  const eligible=[...exit.intents,...buy.intents.filter(intent=>!sellKeys.has(plannedKey(intent)))]
    .filter(intent=>intent.exchangeMic==='XMIL'&&strategyMilanInstrument(intent.symbol)).slice(0,30);
  if(!eligible.length){
    const autonomous=workflow?.eventName==='schedule'||workflow?.eventName==='workflow_run';
    const waitConfirmed=committee.executionGate==='ATTENDERE'&&buy.buySignals===0&&
      buy.reasons.length===1&&buy.reasons[0]==='COMMITTEE_NOT_READY_WITH_CONFIRMATION'&&
      typeof committee.foundationCommit==='string'&&/^[a-f0-9]{40}$/.test(committee.foundationCommit)&&
      !duePlan&&!holdings.length;
    const provenanceVerified=autonomous&&waitConfirmed&&await verifyWaitProvenance()===true;
    const decisionReceipt=provenanceVerified?await store.archiveEodWait({
      expectedEtag:previous.etag,authority:grant.authority,runId:workflow.runId,
      sourceCommit:workflow.sourceCommit,foundationCommit:committee.foundationCommit,
      committeeSha256:buy.decisionSnapshotSha256,asOf:nowIso,sessionDate:date,
    }):undefined;
    return noFill(undefined,{eodState:'NO_QUALIFIED_PLAN',...committeeDetails,decisionReceipt});
  }
  const contextSnapshot=await evidenceStorage.readSettlementContext();
  const context=contextSnapshot?JSON.parse(contextSnapshot.body):null;
  // Reuse approvals for mapped listings only. A committee decision never
  // grants vendor permissions or a new listing mapping.
  const known=new Set((context?.markets??[]).filter(market=>market.mic==='XMIL'&&market.currency==='EUR').map(market=>market.key));
  const intents=eligible.filter(intent=>known.has(plannedKey(intent)));
  if(!intents.length)return noFill(undefined,{eodState:'CLOSE_EVIDENCE_UNAVAILABLE',...committeeDetails});
  await ensureOneGlobalEuEvidenceContext({storage:evidenceStorage,sessionDate:targetDate,nowIso,fetcher,
    observedSymbols:intents.map(intent=>intent.symbol)});
  const committedAt=clock();
  if(strategyMilanPostCloseDate(committedAt)!==date)return noFill(undefined,{eodState:'OUTSIDE_POST_CLOSE_WINDOW',...committeeDetails});
  await store.recordEodPlan({expectedEtag:previous.etag,authority:grant.authority,plan:{
    kind:'ONE_GLOBAL_STRATEGY_DELAYED_EOD_PLAN',version:1,reviewedCommit,ledgerTip:ledger.lastHash,
    referenceDate:date,targetDate,decisionSnapshotSha256:buy.decisionSnapshotSha256,committedAt,
    intents:intents.map(intent=>({...intent,createdAt:committedAt})),
  }});
  return noFill(undefined,{eodState:'PLAN_RECORDED',...committeeDetails});
}
