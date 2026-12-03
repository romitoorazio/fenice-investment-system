/** Owner-authorized private genesis ONLY. No quotes, fills, append or broker access. */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createR2StrategyPaperStore } from "../lib/trading/one-global-r2-prospective-paper-store.mjs";
import { assessOneGlobalStrategyAuthority } from "../lib/trading/one-global-strategy-exits.mjs";
import { ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID, ONE_GLOBAL_STRATEGY_PAPER_CAPITAL_EURO } from "../lib/trading/world-paper-v7.mjs";

const REPO = "romitoorazio/fenice-investment-system";
const OWNER = "romitoorazio";
const OWNER_ID = 255534957;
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
export function authorityFromGenesisEvent({event, env, checkedOutSha, nowIso}) {
  const comment = event?.comment;
  const sha = env?.GITHUB_SHA;
  if (env?.GITHUB_EVENT_NAME !== "issue_comment" || env.GITHUB_REPOSITORY !== REPO
      || env.GITHUB_REF !== "refs/heads/main" || env.GITHUB_RUN_ATTEMPT !== "1"
      || env.GITHUB_ACTOR !== OWNER || env.GITHUB_TRIGGERING_ACTOR !== OWNER
      || event?.action !== "created" || event?.repository?.full_name !== REPO
      || event?.repository?.owner?.id !== OWNER_ID
      || event?.issue?.number !== 585 || event.issue.pull_request
      || event?.sender?.id !== OWNER_ID || comment?.user?.id !== OWNER_ID
      || comment.user.login !== OWNER || comment.author_association !== "OWNER"
      || !Number.isSafeInteger(comment.id) || comment.id <= 0
      || !/^[a-f0-9]{40}$/.test(sha || "") || sha !== checkedOutSha
      || comment.body !== "FENICE_AUTHORIZE_PAPER_GENESIS_V1 " + sha
      || comment.created_at !== comment.updated_at) refuse();
  const created = Date.parse(comment.created_at);
  const now = Date.parse(nowIso);
  // A stale comment or delayed replay must not become a fresh approval.
  if (!Number.isFinite(created) || !Number.isFinite(now) || created > now || now-created > DAY) refuse();
  const authority = {
    mode: "ONE_GLOBAL_FORWARD_STRATEGY_PAPER",
    campaignId: ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID,
    initialCapitalEuro: ONE_GLOBAL_STRATEGY_PAPER_CAPITAL_EURO,
    approved: true, humanConfirmation: true, approvedForWorldPaper: true,
    approvalEvidence: {kind: "EXPLICIT_OWNER_CONSENT", reviewedCommit: sha, issueCommentId: comment.id},
    approvedAt: new Date(created).toISOString(),
    expiresAt: new Date(created+30*DAY).toISOString(),
    exitPolicy: EXIT_POLICY,
    allowBackfill: false, liveTradingAllowed: false,
    brokerConnectivityAllowed: false, realBrokerOrdersAllowed: false,
  };
  if (!assessOneGlobalStrategyAuthority(authority, nowIso, checkedOutSha)) refuse();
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

async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
  const sha = execFileSync("git", ["rev-parse","HEAD"], {encoding:"utf8"}).trim();
  const authority = authorityFromGenesisEvent({event,env:process.env,checkedOutSha:sha,nowIso:new Date().toISOString()});
  const store = createR2StrategyPaperStore({reviewedCommit:sha});
  console.log(JSON.stringify(await initializeOnly({authority,store})));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(); }
  catch (error) {
    const code = error?.message;
    console.error(typeof code==="string" && /^(?:PAPER_GENESIS|R2_PROSPECTIVE|R2_CONFIGURATION|R2_ENDPOINT|R2_BUCKET)_[A-Z_]+$/.test(code) ? code : "PAPER_GENESIS_FAILED_CLOSED");
    process.exitCode = 1;
  }
}
