/** Fixed virtual genesis authority and private readback; never a trade executor. */
import { assessOneGlobalStrategyAuthority } from "./one-global-strategy-exits.mjs";
import { ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID, ONE_GLOBAL_STRATEGY_PAPER_CAPITAL_EURO } from "./world-paper-v7.mjs";

const DAY = 86400000;
export const EXIT_POLICY = Object.freeze({
  mode: "ONE_GLOBAL_VIRTUAL_EXIT_POLICY",
  strategyId: "one-global-committee-forward",
  approvedForVirtualExits: true,
  brokerConnectivityAllowed: false,
  liveTradingAllowed: false,
  allowHistoricalBackfill: false,
  stopLossPercent: 5, takeProfitPercent: 8, maxHoldingDays: 10,
});

const refuse = () => { throw Error("PAPER_GENESIS_OWNER_EVENT_INVALID"); };
// The caller MUST establish an authenticated owner event and reviewed commit.
// The Vercel route does so via a dedicated, signed GitHub workflow identity.
export function authorityFromGenesisWitness({reviewedCommit,issueCommentId,approvedAt,nowIso,issuedAt=null}={}){
  const created=Date.parse(approvedAt), now=Date.parse(nowIso);
  if(!/^[a-f0-9]{40}$/.test(reviewedCommit||"")
    ||!Number.isSafeInteger(issueCommentId)||issueCommentId<=0
    ||!Number.isFinite(created)||new Date(created).toISOString()!==approvedAt
    ||!Number.isFinite(now)||new Date(now).toISOString()!==nowIso
    ||created>now||now-created>DAY
    ||(issuedAt!==null&&(!Number.isSafeInteger(issuedAt)||created>(issuedAt+1)*1000)))refuse();
  const authority={
    mode:"ONE_GLOBAL_FORWARD_STRATEGY_PAPER",
    campaignId:ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID,
    initialCapitalEuro:ONE_GLOBAL_STRATEGY_PAPER_CAPITAL_EURO,
    approved:true,humanConfirmation:true,approvedForWorldPaper:true,
    approvalEvidence:{kind:"EXPLICIT_OWNER_CONSENT",reviewedCommit,issueCommentId},
    approvedAt,expiresAt:new Date(created+30*DAY).toISOString(),exitPolicy:EXIT_POLICY,
    allowBackfill:false,liveTradingAllowed:false,brokerConnectivityAllowed:false,realBrokerOrdersAllowed:false,
  };
  if(!assessOneGlobalStrategyAuthority(authority,nowIso,reviewedCommit))refuse();
  return authority;
}

export async function initializeOnly({authority, store}) {
  const result = await store.initialize(authority);
  if (result?.created !== true) throw Error("PAPER_GENESIS_ALREADY_EXISTS");
  const confirmed = await store.read();
  if (!confirmed || !confirmed.record || !confirmed.record.ledger
      || confirmed.record.ledger.campaignId !== ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID
      || confirmed.record.ledger.initialCapitalEuro !== ONE_GLOBAL_STRATEGY_PAPER_CAPITAL_EURO
      || confirmed.record.liveTradingAllowed !== false || confirmed.record.brokerConnectivityAllowed !== false
      || (confirmed.record.ledger.events.length !== 0
         || confirmed.record.ledger.cashEuro !== 5000
         || Object.keys(confirmed.record.ledger.positions).length !== 0))
    throw Error("PAPER_GENESIS_READBACK_INVALID");
  return {campaignId: ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID,
    initialCapitalEuro: ONE_GLOBAL_STRATEGY_PAPER_CAPITAL_EURO,
    created: result.created, privateReadbackVerified: true,
    existingEvents: confirmed.record.ledger.events.length,
    newFills: 0, certificationCredit: 0, liveTradingAllowed: false};
}

