/** Authenticate the owner comment locally, then use a short-lived GitHub OIDC identity.
 * R2 credentials stay exclusively on the production server. No local writer fallback.
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { STRATEGY_GENESIS_AUDIENCE } from "../lib/trading/one-global-cloud-workflow-auth.mjs";
import { authorityFromGenesisWitness } from "../lib/trading/one-global-strategy-genesis.mjs";
export { EXIT_POLICY, initializeOnly } from "../lib/trading/one-global-strategy-genesis.mjs";

const REPO = "romitoorazio/fenice-investment-system";
const OWNER = "romitoorazio";
const OWNER_ID = 255534957;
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
  const created=Date.parse(comment.created_at);
  if(!Number.isFinite(created))refuse();
  return authorityFromGenesisWitness({reviewedCommit:sha,issueCommentId:comment.id,
    approvedAt:new Date(created).toISOString(),nowIso});
}


export async function invokeGenesis({authority,env=process.env,fetcher=fetch}){
  const url=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  if(url.protocol!=="https:"||!url.hostname.endsWith(".actions.githubusercontent.com")
    ||url.username||url.password||url.port||!env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
    throw Error("PAPER_GENESIS_OIDC_UNAVAILABLE");
  url.searchParams.set("audience",STRATEGY_GENESIS_AUDIENCE);
  const identity=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(10000),
    headers:{Authorization:"Bearer "+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
  if(!identity.ok)throw Error("PAPER_GENESIS_OIDC_UNAVAILABLE");
  const raw=await identity.text();
  if(raw.length>20000)throw Error("PAPER_GENESIS_OIDC_UNAVAILABLE");
  const {value}=JSON.parse(raw);
  if(typeof value!=="string"||value.length<100||value.length>16000)throw Error("PAPER_GENESIS_OIDC_UNAVAILABLE");
  const response=await fetcher(STRATEGY_GENESIS_AUDIENCE,{method:"POST",redirect:"error",
    signal:AbortSignal.timeout(50000),headers:{Authorization:"Bearer "+value,"Content-Type":"application/json"},
    body:JSON.stringify({issueCommentId:authority.approvalEvidence.issueCommentId,approvedAt:authority.approvedAt})});
  const body=await response.text();
  if(body.length>2000)throw Error("PAPER_GENESIS_RESPONSE_INVALID");
  const report=JSON.parse(body);
  if(!response.ok){
    if(["PAPER_GENESIS_ALREADY_EXISTS","PAPER_GENESIS_DEPLOYMENT_OR_AUTH_MISMATCH","PAPER_GENESIS_RECHECK_REQUIRED"].includes(report?.state))throw Error(report.state);
    throw Error("PAPER_GENESIS_CLOUD_UNCONFIRMED");
  }
  if(report?.campaignId!==authority.campaignId||report.initialCapitalEuro!==5000
    ||report.created!==true||report.privateReadbackVerified!==true||report.existingEvents!==0
    ||report.newFills!==0||report.certificationCredit!==0||report.liveTradingAllowed!==false)
    throw Error("PAPER_GENESIS_RESPONSE_INVALID");
  return {campaignId:report.campaignId,initialCapitalEuro:5000,created:true,privateReadbackVerified:true,
    existingEvents:0,newFills:0,certificationCredit:0,liveTradingAllowed:false};
}
async function main(){
  const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
  const sha=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
  const authority=authorityFromGenesisEvent({event,env:process.env,checkedOutSha:sha,nowIso:new Date().toISOString()});
  console.log(JSON.stringify(await invokeGenesis({authority})));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await main();}
  catch(error){
    const code=error?.message;
    console.error(typeof code==="string"&&/^PAPER_GENESIS_[A-Z_]+$/.test(code)?code:"PAPER_GENESIS_FAILED_CLOSED");
    process.exitCode=1;
  }
}
