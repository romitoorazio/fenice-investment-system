// Event-driven, request-only fallback. Never approves, merges or trades.
// Only GitHub's trusted main workflow executes this file; PR code is not run.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";

const REPO="romitoorazio/fenice-investment-system";
const SHA=/^[a-f0-9]{40}$/;
const COMMAND="@cubic-dev-ai review this PR";
const CODEX="@codex review";
const isCodex=user=>isBot(user,"chatgpt-codex-connector[bot]");
const BOT="coderabbitai[bot]";
const isBot=(user,login)=>user?.login===login&&user?.type==="Bot";
const isPublisherSkip=comment=>isBot(comment?.user,BOT)
  &&typeof comment.body==="string"
  &&comment.body.includes("<!-- coderabbit-ai-generated:v1 -->")
  &&comment.body.includes("<!-- This is an auto-generated comment: skip review by coderabbit.ai -->")
  &&comment.body.includes("Bot user detected.");
const isResearchHandoff=pr=>isBot(pr?.user,"fenice-publisher[bot]")
  &&/^data\/(foundation|terminal|global-sources|autonomous|strategies|world-v7-eod|engineering-evidence)-handoff-[1-9]\d*-[1-9]\d*$/.test(pr.head.ref??"");
const isRateLimited=comment=>isBot(comment?.user,BOT)
  &&typeof comment.body==="string"
  &&((comment.body.includes("<!-- coderabbit-ai-generated:v1 -->")
    &&comment.body.includes("<!-- This is an auto-generated comment: rate limited by coderabbit.ai -->"))
    ||(comment.body.includes("<!-- This is an auto-generated reply by CodeRabbit -->")
      &&comment.body.split(/\r?\n/).some(line=>line.trim()==="Review rate limited.")));
const validPr=pr=>pr?.state==="open"&&pr.draft===false&&pr.base?.ref==="main"
  &&pr.base?.repo?.full_name===REPO&&pr.base.repo.private===false
  &&pr.head?.repo?.full_name===REPO&&pr.head.repo.private===false
  &&typeof pr.head.sha==="string"&&SHA.test(pr.head.sha);
const skip=reason=>({action:"SKIP",reason,mergeAllowed:false,liveTradingAllowed:false});
function validEvent(event){
  return event?.action==="created"&&event.repository?.full_name===REPO
    &&event.repository.private===false&&event.issue?.pull_request
    &&Number.isSafeInteger(event.issue.number)&&event.issue.number>0
    &&Number.isSafeInteger(event.comment?.id)&&event.comment.id>0
    &&isBot(event.sender,BOT)&&(isRateLimited(event.comment)||isPublisherSkip(event.comment));
}
export function reviewFallbackPlan(event,pr,comments,reviews,now=Date.now()){
  if(!validEvent(event)||!validPr(pr)||pr.number!==event.issue.number)return skip("UNTRUSTED_EVENT_OR_PR");
  if(!Array.isArray(comments)||!Array.isArray(reviews)||comments.length>=100||reviews.length>=100)
    return skip("INCOMPLETE_HISTORY");
  const source=comments.find(c=>c.id===event.comment.id);
  const created=Date.parse(source?.created_at);
  if(!(isRateLimited(source)||(isResearchHandoff(pr)&&isPublisherSkip(source)))
    ||!Number.isFinite(created)||!Number.isFinite(now)
    ||created>now||now-created>30*60*1000)return skip("STALE_OR_UNVERIFIED_RATE_LIMIT");
  // Prefer no duplicate over guessing whether a prior manual request used this head.
  // Any prior Cubic request or response holds automatic fallback on this PR.
  if(comments.some(c=>typeof c.body==="string"&&(
    c.body.split(/\r?\n/).some(l=>l.trim()===COMMAND)
    ||isBot(c.user,"cubic-dev-ai[bot]")))
    ||reviews.some(v=>isBot(v.user,"cubic-dev-ai[bot]")||v.user?.login==="cubic-dev-ai"))
    return skip("CUBIC_ALREADY_REQUESTED_OR_REVIEWED");
  // Cubic requires a paid plan for bot-authored changes. Use the existing
  // repository Codex integration only on verified Publisher handoffs.
  const publisher=isResearchHandoff(pr);
  if(publisher&&(comments.some(c=>isCodex(c.user)||
    (typeof c.body==="string"&&/^\s*@codex\s+review\b/im.test(c.body)))||
    reviews.some(r=>isCodex(r.user))))
    return skip("CODEX_ALREADY_REQUESTED_OR_REVIEWED");
  // The router never interprets or dismisses findings as approvals.
  if(reviews.some(v=>v.state==="CHANGES_REQUESTED"))return skip("EXISTING_CHANGE_REQUEST");
  const head=pr.head.sha;
  return {action:publisher?"REQUEST_CODEX":"REQUEST_CUBIC",pr:pr.number,head,body:(publisher?CODEX:COMMAND)+"\n\n<!-- fenice-review-fallback:v1:"+head+" -->",
    mergeAllowed:false,liveTradingAllowed:false};
}
export async function routeIndependentReview(event,token,fetcher=fetch,clock=Date.now,publisherToken=""){
  if(!validEvent(event)||typeof token!=="string"||!token)return skip("UNTRUSTED_EVENT_OR_TOKEN");
  const number=event.issue.number;
  const root="https://api.github.com/repos/"+REPO;
  async function request(path,method="GET",body,credential=token){
    const operation=method==="POST"?"POST_COMMENT":path.includes("/comments?")?"GET_COMMENTS":path.includes("/reviews?")?"GET_REVIEWS":"GET_PR";
    const fail=reason=>Error("GITHUB_REQUEST_FAILED_"+operation+"_"+reason);
    let response;
    try { response=await fetcher(root+path,{
      method,redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer "+credential,Accept:"application/vnd.github+json",
        "X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},
      ...(body?{body:JSON.stringify(body)}:{})
    }); } catch { throw fail("NETWORK"); }
    if(!response.ok){
      const status=response.status;
      throw fail(Number.isInteger(status)&&status>=100&&status<=599?"HTTP_"+status:"HTTP_UNKNOWN");
    }
    try { return await response.json(); } catch { throw fail("JSON"); }
  }
  const [pr,comments,reviews]=await Promise.all([
    request("/pulls/"+number),request("/issues/"+number+"/comments?per_page=100"),
    request("/pulls/"+number+"/reviews?per_page=100")
  ]);
  const plan=reviewFallbackPlan(event,pr,comments,reviews,clock());
  if(!["REQUEST_CODEX","REQUEST_CUBIC"].includes(plan.action))return plan;
  // Recheck the head and history immediately before the sole write. A PR-wide
  // workflow concurrency group serializes requests; manual races remain possible.
  const [latest,latestComments,latestReviews]=await Promise.all([
    request("/pulls/"+number),request("/issues/"+number+"/comments?per_page=100"),
    request("/pulls/"+number+"/reviews?per_page=100")
  ]);
  const fresh=reviewFallbackPlan(event,latest,latestComments,latestReviews,clock());
  if(fresh.action!==plan.action||fresh.head!==plan.head)return skip("PR_OR_HISTORY_CHANGED");
  // App credentials are never sent on reads or on behalf of another author.
  const publisher=isBot(event.issue.user,"fenice-publisher[bot]");
  if(publisher!==(fresh.action==="REQUEST_CODEX")||(publisher&&!publisherToken))
    return skip("PUBLISHER_HANDOFF_OR_TOKEN_UNVERIFIED");
  const receipt=await request("/issues/"+number+"/comments","POST",{body:fresh.body},
    publisher?publisherToken:token);
  if(!Number.isSafeInteger(receipt?.id))throw Error("COMMENT_RECEIPT_UNVERIFIED");
  return {...fresh,action:"REQUEST_POSTED",commentId:receipt.id};
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
    const result=await routeIndependentReview(event,process.env.GH_TOKEN,fetch,Date.now,process.env.PUBLISHER_COMMENT_TOKEN);
    console.log(JSON.stringify(result));
  }catch(error){
    const message=error instanceof Error?error.message:"";
    const safe=/^GITHUB_REQUEST_FAILED_(GET_PR|GET_COMMENTS|GET_REVIEWS|POST_COMMENT)_(NETWORK|JSON|HTTP_(?:[1-5][0-9]{2}|UNKNOWN))$/.test(message)||message==="COMMENT_RECEIPT_UNVERIFIED"?message:"UNCLASSIFIED";
    console.error("FENICE_REVIEW_FALLBACK_UNAVAILABLE: "+safe+"; no automatic retry; inspect GitHub state");
    process.exitCode=1;
  }
}
