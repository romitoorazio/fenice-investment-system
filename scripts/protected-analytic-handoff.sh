#!/usr/bin/env bash
# Bounded evidence handoff. Never merge, deploy, invoke PAPER, or write main.
set -euo pipefail
mode="$1"
kind="$2"
case "$kind:$mode" in
  autonomous:stage|autonomous:publish|global-sources:stage|global-sources:publish|strategies:stage|strategies:publish|quality:open|financial-snapshot:stage|financial-snapshot:publish|europe-universe:stage|europe-universe:publish|world-equity:stage|world-equity:publish|world-equity:restore|v7-shadow:stage|v7-shadow:publish|v7-shadow:restore|official-listing:stage|official-listing:publish|official-listing:restore|foundation:request|terminal:request|dcf:request|v8-observation:stage|v8-observation:publish) ;;
  world-v7-eod:stage|world-v7-eod:publish|world-v7-eod:restore) ;;
  *) exit 1 ;;
esac
test "$GITHUB_REPOSITORY" = "romitoorazio/fenice-investment-system"
test "$GITHUB_REF" = refs/heads/main
[[ "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ && "$GITHUB_RUN_ID" =~ ^[1-9][0-9]*$ && "$GITHUB_RUN_ATTEMPT" =~ ^[1-9][0-9]*$ ]]
current_main() { git ls-remote origin refs/heads/main | cut -f1; }
require_current() {
  if [[ "$(current_main)" != "$GITHUB_SHA" ]]; then
    echo "::error::ANALYTIC_HANDOFF_STALE_BASE"
    exit 1
  fi
}
branch="data/$kind-handoff-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
archive="$RUNNER_TEMP/$kind-handoff"
patch_flags=(--cached --binary --no-renames)
validate_recent_report() {
  case "$kind" in
    global-sources|autonomous|strategies) ;;
    *) return 0 ;;
  esac
  node --input-type=module - "$kind" <<'NODE'
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {summarizeSourceHealth} from './lib/intelligence/source-health-summary.mjs';
const kind=process.argv[2],now=Date.now();
const read=name=>JSON.parse(execFileSync('git',['show',':data/'+name+'.json'],{encoding:'utf8',maxBuffer:6_000_000}));
const time=report=>{
  const ms=Date.parse(report?.generatedAt);
  if(!(ms<=now&&now-ms<=45*60_000)||new Date(ms).toISOString()!==report.generatedAt)
    throw Error('ANALYTIC_HANDOFF_STALE_OR_FUTURE');
  return ms;
};
if(kind==='strategies'){
  const report=read('strategy-lab');
  time(report);
  if(!Array.isArray(report.assets)||report.assets.length!==report.assetCount||report.assetCount<12
    ||!Number.isFinite(report.coveragePercent)||report.coveragePercent<60||!report.source)
    throw Error('STRATEGY_HANDOFF_COVERAGE_INVALID');
}else{
  const health=read('global-source-health');
  const healthAt=time(health);
  const expected=summarizeSourceHealth(read('global-source-registry'),health.sources);
  if(!['GREEN','AMBER'].includes(health.gate)
    ||!Object.entries(expected).every(([key,value])=>isDeepStrictEqual(health[key],value))
    ||health.sources.some(source=>source.checkedAt!==health.generatedAt))
    throw Error('ANALYTIC_HANDOFF_SOURCE_GATE_INVALID');
  if(kind==='autonomous'){
    const snapshot=read('latest-snapshot'),snapshotAt=time(snapshot);
    if(snapshotAt<healthAt||snapshotAt-healthAt>30*60_000
      ||!Array.isArray(snapshot.providers)||!Array.isArray(snapshot.markets)||!Array.isArray(snapshot.discoveries)
      ||snapshot.executionPolicy?.autonomousTrading!==false||snapshot.executionPolicy?.humanConfirmationRequired!==true)
      throw Error('AUTONOMOUS_HANDOFF_INPUT_MISMATCH');
  }
}
NODE
}
if [[ "$kind" == world-v7-eod ]]; then
  # Full IDs keep V7 patches stable across runner checkouts.
  # Europe keeps the patch format expected by its separate restore step.
  patch_flags+=(--full-index)
fi
if [[ "$mode" == stage ]]; then
  test "$kind" != quality
  test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
  test -z "$(git diff --cached --name-only)"
  case "$kind" in
    autonomous) git add -- data/latest-snapshot.json data/global-source-health.json ;;
    global-sources) git add -A -- data/global-source-health.json data/source-history ;;
    strategies) git add -- data/strategy-lab.json ;;
    financial-snapshot) git add -- data/latest-snapshot.json ;;
    europe-universe) git add -- data/europe-instrument-universe.json ;;
    world-equity) git add -- data/world-equity-funnel-status.json ;;
    world-v7-eod) git add -- data/world-v7-eod-research.json ;;
    v7-shadow) git add -- data/shadow-calibration.json data/shadow-calibration-ledger.json ;;
    official-listing) git add -- data/official-listing-discovery.json ;;
    v8-observation)
      git add -- data/paper-execution-lab-ledger.json data/paper-execution-lab-report.json \
        data/paper-v8-technical-samples.json data/paper-v8-technical-days.json data/paper-v8-technical-status.json ;;
    *) exit 1 ;;
  esac
  # The existing source-history retention policy remains unchanged.
  while IFS= read -r -d '' p; do
    case "$kind:$p" in
      autonomous:data/latest-snapshot.json|autonomous:data/global-source-health.json|global-sources:data/global-source-health.json) ;;
      strategies:data/strategy-lab.json) ;;
      financial-snapshot:data/latest-snapshot.json|europe-universe:data/europe-instrument-universe.json) ;;
      world-equity:data/world-equity-funnel-status.json|world-v7-eod:data/world-v7-eod-research.json) ;;
      v7-shadow:data/shadow-calibration.json|v7-shadow:data/shadow-calibration-ledger.json) ;;
      official-listing:data/official-listing-discovery.json) ;;
      v8-observation:data/paper-execution-lab-ledger.json|v8-observation:data/paper-execution-lab-report.json) ;;
      v8-observation:data/paper-v8-technical-samples.json|v8-observation:data/paper-v8-technical-days.json|v8-observation:data/paper-v8-technical-status.json) ;;
      global-sources:data/source-history/*)
        [[ "$p" =~ ^data/source-history/[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}-[0-9]{3}Z\.json$ ]] || exit 1 ;;
      *) echo "::error::ANALYTIC_HANDOFF_SCOPE"; exit 1 ;;
    esac
  done < <(git diff --cached --no-renames --name-only -z)
  validate_recent_report
  git diff --cached --check
  node scripts/scan-repository-secrets.mjs
  mkdir "$archive"
  git diff "${patch_flags[@]}" > "$archive/changes.patch"
  test "$(wc -c < "$archive/changes.patch")" -le 26214400
  printf '%s\n' "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$kind" > "$archive/provenance"
  (cd "$archive"; sha256sum changes.patch provenance > SHA256SUMS)
  exit 0
fi
if [[ "$mode" == restore ]]; then
  test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
  test -z "$(git status --porcelain)"
  for file in changes.patch provenance SHA256SUMS; do
    test -f "$archive/$file" && test ! -L "$archive/$file" || exit 1
  done
  test "$(wc -c < "$archive/changes.patch")" -le 26214400
  (cd "$archive"; cmp SHA256SUMS <(sha256sum changes.patch provenance))
  cmp "$archive/provenance" <(printf '%s\n' "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$kind")
  if [[ "$kind" == v7-shadow || "$kind" == official-listing || "$kind" == world-v7-eod ]]; then
    if [[ -s "$archive/changes.patch" ]]; then
      git apply --cached -- "$archive/changes.patch"
      while IFS= read -r -d '' p; do
        case "$kind:$p" in
          v7-shadow:data/shadow-calibration.json|v7-shadow:data/shadow-calibration-ledger.json|official-listing:data/official-listing-discovery.json|world-v7-eod:data/world-v7-eod-research.json) ;;
          *) echo "::error::ANALYTIC_HANDOFF_SCOPE"; exit 1 ;;
        esac
        test "$(git ls-files -s -- "$p" | cut -d' ' -f1)" = 100644
      done < <(git diff --cached --no-renames --name-only -z)
      git diff --cached --check
      cmp "$archive/changes.patch" <(git diff "${patch_flags[@]}")
    fi
    # Validate exactly the staged bytes, never the unchanged checkout.
    node --input-type=module - "$kind" <<'NODE'
import {execFileSync} from 'node:child_process';
const read=name=>JSON.parse(execFileSync('git',['show',':data/'+name],{encoding:'utf8',maxBuffer:26214400}));
const fail=()=>{throw Error('UNSAFE_RESTORED_RESEARCH_HANDOFF');};
if(process.argv[2]==='v7-shadow'){
  const report=read('shadow-calibration.json'),ledger=read('shadow-calibration-ledger.json');
  const locks=['executionEligible','paperCertificationEligible','brokerSubmissionAllowed','liveTradingAllowed'];
  for(const d of [report,ledger]){
    if(locks.some(k=>d.isolation?.[k]!==false)||d.isolation?.modifiesV6DecisionLedger!==false)fail();
  }
  if(report.methodology?.feedsV6CalibrationPolicy!==false||report.version!==4||
    report.methodology?.calibrationInput!=='ONLY_EXPLICIT_ASOF_POSITIVE_RETURN_PROBABILITY'||
    report.confidenceSemantics?.rawConfidenceIsDataQuality!==true||
    report.confidenceSemantics?.rawConfidenceIsPositiveReturnProbability!==false||
    report.confidenceSemantics?.strategyProfitabilityOrAlphaCertified!==false||
    !report.directionalOutcomes?.['7d']||!report.researchCalibration?.['7d']||
    !Array.isArray(report.candidates)||report.candidates.some(c=>locks.some(k=>c[k]!==false)))fail();
}else if(process.argv[2]==='official-listing'){
  const report=read('official-listing-discovery.json');
  if(report.status!=='OFFICIAL_LISTING_RESEARCH_ONLY'||report.safety?.noTrading!==true||
    !Array.isArray(report.events)||report.events.some(e=>e.paperAllowed!==false||e.liveAllowed!==false||
    e.brokerOrderAllowed!==false||e.ipoOfferPrice!==null||e.firstTradeAt!==null))fail();
}else if(process.argv[2]==='world-v7-eod'){
  const report=read('world-v7-eod-research.json');
  const previous=JSON.parse(execFileSync('git',['show','HEAD:data/world-v7-eod-research.json'],{encoding:'utf8'}));
  const generatedAt=Date.parse(report.generatedAt);
  const replay=report.historicalReplay,fx=report.fxHistory,crosscheck=report.bamiOfficialCloseCrosscheck;
  const rawKeys=new Set(['price','open','high','low','close','volume','ohlc','value','html','rawPayload','historicalTrades','pendingPositions']);
  const hasRawValues=value=>Object.keys(value??{}).some(key=>rawKeys.has(key));
  if(report.version!==1||report.mode!=='WORLD_V7_EOD_RESEARCH_ONLY'||
    !(generatedAt>Date.parse(previous.generatedAt)&&generatedAt<=Date.now())||
    new Date(generatedAt).toISOString()!==report.generatedAt||
    report.liveTradingAllowed!==false||report.brokerConnectivityAllowed!==false||
    report.realtimePaperEligible!==false||hasRawValues(report)||
    !['XMIL','XETR','XTKS'].every(mic=>report.records?.[mic]?.venue===mic)||
    Object.values(report.records).some(row=>row?.paperFillCount!==0||row.licensedPaperSource!==false||
      row.liveTradingAllowed===true||row.dataUsedForOrderExecution===true||row.rawPricePublished===true||hasRawValues(row))||
    replay?.forwardVerifiedPaperFills!==0||replay.liveTradingAllowed!==false||
    replay.marketDataRightsCertified!==false||replay.realtimePaperEligible!==false||hasRawValues(replay)||
    fx?.dailyReferenceOnly!==true||fx.pricingExecutionEligible!==false||Object.hasOwn(fx,'rates')||hasRawValues(fx)||
    crosscheck?.independentPriceReceiptsAdmitted!==0||crosscheck.marketDataRightsCertified!==false||
    crosscheck.officialCloseCertifiedForPaper!==false||crosscheck.liveTradingAllowed!==false||
    crosscheck.virtualPaperFillEligible!==false||crosscheck.privatePricePublished!==false||hasRawValues(crosscheck))fail();
}else fail();
NODE
    exit 0
  fi
  if [[ -s "$archive/changes.patch" ]]; then
    git apply --index -- "$archive/changes.patch"
    test "$(git diff --cached --no-renames --name-only)" = data/world-equity-funnel-status.json
    test "$(git ls-files -s -- data/world-equity-funnel-status.json | cut -d' ' -f1)" = 100644
    git diff --cached --check
  fi
  node scripts/check-world-equity-funnel-status.mjs
  exit 0
fi
if [[ "$mode" == publish ]]; then
  test "$kind" != quality
  test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
  (cd "$archive"; sha256sum -c SHA256SUMS)
  cmp "$archive/provenance" <(printf '%s\n' "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$kind")
  cmp "$archive/changes.patch" <(git diff "${patch_flags[@]}")
  if git diff --cached --quiet; then echo ANALYTIC_HANDOFF_NO_CHANGES; exit 0; fi
  require_current
  validate_recent_report
  # The legacy financial writer is serialized. Retain the fresh artifact, but
  # do not accumulate another review request while one is already open.
  # Never discard the timestamp or overwrite a branch under review.
  if [[ "$kind" == financial-snapshot ]]; then
    if ! pending_refs=$(gh api --paginate "repos/$GITHUB_REPOSITORY/pulls?state=open&base=main&per_page=100" --jq '.[] | select(.head.repo.full_name == "romitoorazio/fenice-investment-system") | .head.ref'); then
      echo "::error::FINANCIAL_HANDOFF_PENDING_LOOKUP_FAILED"
      exit 1
    fi
    if grep -Eq '^data/financial-snapshot-handoff-[1-9][0-9]*-[1-9][0-9]*$' <<< "$pending_refs"; then
      echo "::error::FINANCIAL_HANDOFF_EXISTING_REVIEW_PENDING: new artifact retained; no additional draft or publication"
      exit 1
    fi
  fi
  test -z "$(git ls-remote origin "refs/heads/$branch")"
  git config user.name "fenice-data-bot"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git commit -m "data: $kind diagnostic handoff $GITHUB_RUN_ID"
  test "$(git rev-parse HEAD^)" = "$GITHUB_SHA"
  require_current
  git push origin "HEAD:refs/heads/$branch"
fi
# For open and request, the workflow has already verified the bounded
# manifest and staged index and pushed its dedicated branch.
test "$(git rev-parse HEAD^)" = "$GITHUB_SHA"
head="$(git rev-parse HEAD)"
test "$(git ls-remote origin "refs/heads/$branch" | cut -f1)" = "$head"
git fetch --no-tags origin "refs/heads/$branch"
test "$(git rev-parse FETCH_HEAD)" = "$head"
require_current
echo "ANALYTIC_HANDOFF_BRANCH=$branch"
# Only these verified research handoffs can request review immediately.
# V8 / economic evidence and every other kind keep the independent draft gate.
draft=true
case "$kind" in
  foundation|terminal|dcf|world-v7-eod|v7-shadow|global-sources|autonomous|strategies) draft=false ;;
esac
verify_request() {
  gh pr view "$branch" --repo "$GITHUB_REPOSITORY" --json state,isDraft,baseRefName,baseRefOid,headRefName,headRefOid,isCrossRepository |
    jq -e --arg head "$head" --arg base "$GITHUB_SHA" --arg branch "$branch" --argjson draft "$draft" '
      .state=="OPEN" and .isDraft==$draft and .baseRefName=="main" and .baseRefOid==$base and
      .headRefName==$branch and .isCrossRepository==false and .headRefOid==$head' >/dev/null
}
if ! verify_request; then
  review="Independent review of schema, coverage, source rights, current freshness and PAPER authority required. No certification credit or production publication."
  if [[ "$kind" == v8-observation ]]; then
    review="Independently verify the same-session evidence, prior ledger prefix and exact approved V8 core before merging. V8 technical scope only. No credit until protected publication. No economic credit or LIVE authority."
  fi
  args=(--head "$branch" --repo "$GITHUB_REPOSITORY" --title "data: $kind handoff $GITHUB_RUN_ID" --body "Base $GITHUB_SHA; run $GITHUB_RUN_ID attempt $GITHUB_RUN_ATTEMPT; commit $head. $review")
  if [[ "$draft" == true ]]; then
    if ! gh pr create --draft --base main "${args[@]}"; then
      echo "::error::ANALYTIC_HANDOFF_PR_NOT_CREATED: retained branch requires independent PR"
      exit 1
    fi
  else
    # Coalesce duplicate writers on the same input revision only. A stale
    # request cannot block the next refresh or cause a pending branch rewrite.
    pending="$(gh api --paginate "repos/$GITHUB_REPOSITORY/pulls?state=open&base=main&per_page=100" |
      jq -r --arg repo "$GITHUB_REPOSITORY" --arg prefix "data/$kind-handoff-" --arg base "Base $GITHUB_SHA;" '
        .[] | select(.draft==false and .user.login=="fenice-publisher[bot]" and
        .head.repo.full_name==$repo and (.head.ref|startswith($prefix)) and
        ((.body//"")|startswith($base)) and (.created_at|fromdateiso8601)>now-2700) | .number')"
    if [[ -n "$pending" ]]; then
      echo "::error::ANALYTIC_EXISTING_REVIEW_PENDING: same base under review, retained current branch"
      exit 1
    fi
    require_current
    if ! gh pr create --base main "${args[@]}"; then
      echo "::error::ANALYTIC_HANDOFF_PR_NOT_CREATED: retained branch requires independent PR"
      exit 1
    fi
  fi
  if ! verify_request; then
    echo "::error::ANALYTIC_HANDOFF_PR_UNCONFIRMED: check exact branch, head and independent review"
    exit 1
  fi
fi
require_current
if [[ "$mode" == request ]]; then exit 0; fi
echo "::error::ANALYTIC_PROTECTED_PUBLICATION_PENDING: PR requires independent review; no production publication"
exit 1
