/** Separate operational authority: genesis alone cannot authorize trading.
 * The reviewed release and owner confirmation are immutable; no automatic renewal.
 * Only an authenticated production owner-event handler may construct this record.
 */
import {authorityFromGenesisWitness,EXIT_POLICY} from './one-global-strategy-genesis.mjs';
import {assessOneGlobalStrategyAuthority} from './one-global-strategy-exits.mjs';
const DAY=86400000;
// Original owner approval: issue #585 comment 7424605468, 2026-12-04T21:22:50Z.
// A new exact-commit confirmation must never restart this campaign's clock.
const CAMPAIGN_EXPIRES_AT='2027-01-03T21:22:50.000Z';
const operatingExpiry=approvedAt=>new Date(Math.min(Date.parse(approvedAt)+30*DAY,Date.parse(CAMPAIGN_EXPIRES_AT))).toISOString();
export const OPERATION_COMMAND='FENICE_AUTHORIZE_PAPER_OPERATION_V1';
const REPO='romitoorazio/fenice-investment-system',OWNER='romitoorazio',OWNER_ID=255534957;
const validSha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const validTime=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString()===s;
const fail=()=>{throw Error('STRATEGY_OPERATING_AUTHORITY_INVALID');};
export function operatingAuthorityFromOwnerEvent({event,env,checkedOutSha,nowIso}={}){
  const c=event?.comment,sha=env?.GITHUB_SHA;
  if(env?.GITHUB_EVENT_NAME!=='issue_comment'||env.GITHUB_REPOSITORY!==REPO
    ||env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_RUN_ATTEMPT!=='1'
    ||env.GITHUB_ACTOR!==OWNER||env.GITHUB_TRIGGERING_ACTOR!==OWNER
    ||event?.action!=='created'||event?.repository?.full_name!==REPO||event.repository.owner?.id!==OWNER_ID
    ||event?.issue?.number!==585||event.issue.pull_request||event?.sender?.id!==OWNER_ID
    ||c?.user?.id!==OWNER_ID||c.user.login!==OWNER||c.author_association!=='OWNER'
    ||!validSha(sha)||sha!==checkedOutSha||c.body!==OPERATION_COMMAND+' '+sha
    ||c.created_at!==c.updated_at||!Number.isSafeInteger(c.id)||c.id<=0)fail();
  const created=Date.parse(c.created_at);if(!Number.isFinite(created))fail();
  return operatingAuthorityFromWitness({reviewedCommit:sha,issueCommentId:c.id,
    approvedAt:new Date(created).toISOString(),nowIso});
}
export function operatingAuthorityFromWitness({reviewedCommit,issueCommentId,approvedAt,nowIso,issuedAt=null}={}){
  const authority=authorityFromGenesisWitness({reviewedCommit,issueCommentId,approvedAt,nowIso,issuedAt});
  const capped={...authority,expiresAt:operatingExpiry(approvedAt),approvalEvidence:{...authority.approvalEvidence,
    purpose:'FORWARD_STRATEGY_PAPER_OPERATION',issueNumber:585,command:OPERATION_COMMAND}};
  if(!assessOneGlobalStrategyAuthority(capped,nowIso,reviewedCommit))fail();
  return capped;
}
export function validOperatingAuthorityRecord(record,{reviewedCommit,nowIso,requireActive=true}={}){
  if(!validSha(reviewedCommit)||!validTime(nowIso)||record?.kind!=='ONE_GLOBAL_STRATEGY_OPERATING_AUTHORITY'
    ||record.version!==1||!validTime(record.recordedAt)||record.recordedAt>nowIso
    ||record.brokerConnectivityAllowed!==false||record.liveTradingAllowed!==false
    ||record.automaticRenewalAllowed!==false)return false;
  const a=record.authority,e=a?.approvalEvidence;
  if(!validTime(a?.approvedAt)||!validTime(a?.expiresAt)||a.approvedAt>record.recordedAt
    ||Date.parse(record.recordedAt)-Date.parse(a.approvedAt)>DAY
    ||a.expiresAt!==operatingExpiry(a.approvedAt)
    ||e?.purpose!=='FORWARD_STRATEGY_PAPER_OPERATION'||e.issueNumber!==585||e.command!==OPERATION_COMMAND
    ||!Number.isSafeInteger(e.issueCommentId)||e.issueCommentId<=0
    ||Object.keys(EXIT_POLICY).some(k=>a.exitPolicy?.[k]!==EXIT_POLICY[k]))return false;
  // Validate immutable record at its creation time even if it is now expired.
  if(!assessOneGlobalStrategyAuthority(a,record.recordedAt,reviewedCommit))return false;
  return !requireActive||assessOneGlobalStrategyAuthority(a,nowIso,reviewedCommit);
}
export function buildOperatingAuthorityRecord({authority,reviewedCommit,recordedAt}={}){
  const record={kind:'ONE_GLOBAL_STRATEGY_OPERATING_AUTHORITY',version:1,recordedAt,
    authority,automaticRenewalAllowed:false,brokerConnectivityAllowed:false,liveTradingAllowed:false};
  if(!validOperatingAuthorityRecord(record,{reviewedCommit,nowIso:recordedAt}))fail();
  return record;
}
