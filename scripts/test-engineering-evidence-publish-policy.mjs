import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assessEngineeringEvidencePublication, ENGINEERING_EVIDENCE_MIN_INTERVAL_MS }
  from "../lib/ui/engineering-evidence-publish-policy.mjs";

const now = new Date("2026-10-14T18:00:00.000Z");
const a = "a".repeat(40);
const b = "b".repeat(40);
const previous = {
  generatedAt: "2026-10-14T17:30:00.000Z", state: "VERIFIED",
  source: { validatedCommit:a,branch:"main",conclusion:"success" },
  policy: { liveTradingAllowed:false, brokerConnectivityAllowed:false },
};
const get = (changes={}) => assessEngineeringEvidencePublication({
  previous, testedSha:b, now, codeChangedSincePrevious:false, ...changes,
});
assert.equal(ENGINEERING_EVIDENCE_MIN_INTERVAL_MS,6*60*60*1000);
const unchanged = get();
assert.equal(unchanged.publish,false);
assert.equal(unchanged.reason,"RECENT_UNCHANGED_CODE_EVIDENCE");
assert.equal(unchanged.evidenceAgeMinutes,30);
assert.equal(get({codeChangedSincePrevious:true}).publish,true);
assert.equal(get({codeChangedSincePrevious:undefined}).publish,true);
assert.equal(get({previous:null}).publish,true);
assert.equal(get({previous:{...previous,state:"UNVERIFIED"}}).publish,true);
assert.equal(get({previous:{...previous,source:{...previous.source,conclusion:"failure"}}}).publish,true);
assert.equal(get({previous:{...previous,source:{...previous.source,validatedCommit:"invalid"}}}).publish,true);
assert.equal(get({previous:{...previous,policy:{...previous.policy,liveTradingAllowed:true}}}).publish,true);
assert.equal(get({previous:{...previous,generatedAt:"2026-10-15T17:30:00.000Z"}}).publish,true);
assert.equal(get({previous:{...previous,generatedAt:"2026-10-14T11:30:00.000Z"}}).publish,true);
assert.equal(get({testedSha:"bad-sha"}).publish,true);
assert.equal(get({now:new Date("invalid")}).publish,true);
const justExpired = get({now:new Date("2026-10-14T23:30:00.000Z")});
assert.equal(justExpired.reason,"EVIDENCE_RENEWAL_DUE");
assert.equal(justExpired.publish,true);
const workflow = await readFile(new URL("../.github/workflows/engineering-validation-evidence.yml",import.meta.url),"utf8");
const script = await readFile(new URL("./decide-engineering-evidence-publication.mjs",import.meta.url),"utf8");
assert.match(workflow,/run: node scripts\/decide-engineering-evidence-publication\.mjs >> "\$GITHUB_OUTPUT"/);
assert.match(script,/git", \["diff", "--quiet", prev, testedSha/);
assert.match(script,/:\(exclude\)data\/\*\*/);
assert.match(script,/:\(exclude\)\*\*\/\*\.md/);
assert.match(script,/codeChangedSincePrevious = false/);

const writer = workflow.split("- name: Stage evidence-only branch for protected review\n")[1]?.split("\n  # Read-only")[0] ?? "";
assert.match(workflow, /github\.event\.workflow_run\.head_repository\.full_name == github\.repository/);
assert.match(writer, /git fetch origin main[\s\S]*?git reset --hard origin\/main/);
assert.match(writer, /git diff --quiet "\$TESTED_SHA"\.\.HEAD -- \. ':\(exclude\)data\/\*\*'/);
assert.match(writer, /decision="\$\(node scripts\/decide-engineering-evidence-publication\.mjs\)"/);
assert.match(writer, /git diff --cached --quiet/);
assert.match(writer, /git cat-file blob ":\$report" \| cmp - "\$generated_dir\/evidence\.json"/);
const pushCommands = workflow.split("\n").filter(line => /^\s*(?:if\s+)?git push\b/.test(line));
assert.deepEqual(pushCommands.map(line=>line.trim()), ['git push origin "HEAD:refs/heads/$branch"']);
assert.match(writer, /branch="data\/engineering-evidence-handoff-\$GITHUB_RUN_ID-\$GITHUB_RUN_ATTEMPT"/);
assert.match(writer, /existing="\$\(git ls-remote --heads origin "refs\/heads\/\$branch"\)"/);
assert.equal((writer.match(/git ls-remote --heads origin refs\/heads\/main/g)||[]).length,2);
assert.match(writer, /ENGINEERING_EVIDENCE_HANDOFF_STALE/);
assert.match(writer, /ENGINEERING_EVIDENCE_PUBLICATION_PENDING/);
// Staging can exit early without a branch. Only a verified head may mint a
// publisher token and request review, never approve or merge.
assert.match(writer, /echo "head=\$\(git rev-parse HEAD\)" >> "\$GITHUB_OUTPUT"/);
assert.equal(writer.match(/if: steps\.stage\.outputs\.head != ''/g)?.length, 2);
const mintAt=writer.indexOf("- name: Mint scoped Fenice Publisher token for evidence review");
const requestAt=writer.indexOf("- name: Request independent review of the exact evidence branch");
const stageAt=writer.indexOf('echo "head=$(git rev-parse HEAD)"');
assert.ok(stageAt>=0 && stageAt<mintAt && mintAt<requestAt && requestAt<writer.indexOf("gh pr create"));
const mint=writer.slice(mintAt,requestAt);
assert.deepEqual(mint.split("\n").map(line=>line.trim()).filter(line=>line.startsWith("permission-")),
  ["permission-contents: read","permission-pull-requests: write"]);
assert.match(mint,/id: evidence-token/);
assert.match(writer.slice(requestAt),/GH_TOKEN: \$\{\{ steps\.evidence-token\.outputs\.token \}\}/);
assert.match(writer, /git diff --name-only --no-renames "\$BASE" "\$HEAD_SHA"\)" == data\/engineering-validation-evidence\.json/);
assert.match(writer, /gh pr create [^\n]*--base main --head "\$branch"/);
assert.match(writer, /\.state=="OPEN" and \.isDraft==false and \.isCrossRepository==false and\s+\.baseRefName=="main" and \.baseRefOid==\$base and \.headRefName==\$branch and \.headRefOid==\$head/);
assert.match(writer, /gh api --paginate "[^"]+pulls\?state=open&base=main&per_page=100"[\s\S]*\.head\.repo\.full_name==\$repo[\s\S]*\^data\/engineering-evidence-handoff-[\s\S]*if \[\[ -n "\$pending" \]\]; then[\s\S]*exit 1\s+fi[\s\S]*gh pr create/);
assert.equal((workflow.match(/gh pr create/g)??[]).length,1);
assert.doesNotMatch(workflow, /gh\s+pr\s+(?:merge|review)|--auto-merge|permission-contents: write|pulls\/[^\s]+\/(?:merge|reviews)\b|event["']?\s*[:=]\s*["']?APPROVE|mergePullRequest|addPullRequestReview/i);
const archiveStep = workflow.split("- name: Archive generated engineering evidence for protected handoff\n")[1]?.split("\n      - name:")[0];
assert.ok(archiveStep, "exact generated evidence must survive a rejected publication");
assert.match(archiveStep, /if: steps\.applicability\.outputs\.eligible == 'true' && steps\.publication\.outputs\.publish == 'true'/);
assert.match(archiveStep, /uses: actions\/upload-artifact@v4/);
assert.match(archiveStep, /name: engineering-validation-evidence-\$\{\{ github\.event\.workflow_run\.head_sha \}\}-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/);
assert.match(archiveStep, /path: data\/engineering-validation-evidence\.json/);
assert.match(archiveStep, /if-no-files-found: error/);
assert.match(archiveStep, /retention-days: 7/);
assert.ok(workflow.indexOf("- name: Write fail-closed engineering evidence") < workflow.indexOf("- name: Archive generated engineering evidence for protected handoff")
  && workflow.indexOf("- name: Archive generated engineering evidence for protected handoff") < workflow.indexOf("- name: Stage evidence-only branch for protected review"),
  "archive must occur after generation and before staging the handoff branch");
assert.doesNotMatch(workflow, /git push --force|git push -f\b|git reset --soft/,
  "never destroy competing data commits or rewrite main history");
console.log("Fenice engineering evidence data-only publication budget: PASS");
