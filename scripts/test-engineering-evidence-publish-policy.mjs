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

assert.match(workflow, /for attempt in 1 2 3; do/,
  "concurrent Foundation/V7 data pushes must be retried a bounded number of times");
assert.match(workflow, /git fetch origin main[\s\S]*?git reset --hard origin\/main/,
  "every retry must start from the latest remote head without a force push");
assert.match(workflow, /git diff --quiet "\$TESTED_SHA"\.\.HEAD -- \. ':.?\(exclude\)data\/\*\*'/,
  "a changed code revision cannot inherit an older CI attestation");
assert.match(workflow, /decision="\$\(node scripts\/decide-engineering-evidence-publication\.mjs\)"/,
  "the publication budget must be re-checked after every competing main update");
assert.match(workflow, /git diff --cached --quiet/,
  "replayed identical evidence must never produce a duplicate commit");
assert.match(workflow, /if git push origin HEAD:main >"\$generated_dir\/push\.log" 2>&1; then/,
  "the only allowed push is an ordinary fast-forward with captured output");
const pushCommands = workflow.split("\n").filter(line => /^\s*(?:if\s+)?git push\b/.test(line));
assert.equal(pushCommands.length, 1, "only one guarded push command is allowed");
assert.match(workflow, /if grep -Fq 'GH013:' "\$generated_dir\/push\.log"; then\n[^\n]*\n\s*exit 1\n\s*fi\n\s*echo "::warning::Concurrent data push/,
  "a protected-main rejection must fail closed before any concurrency retry");
const archiveStep = workflow.split("- name: Archive generated engineering evidence for protected handoff\n")[1]?.split("\n      - name:")[0];
assert.ok(archiveStep, "exact generated evidence must survive a rejected publication");
assert.match(archiveStep, /if: steps\.applicability\.outputs\.eligible == 'true' && steps\.publication\.outputs\.publish == 'true'/);
assert.match(archiveStep, /uses: actions\/upload-artifact@v4/);
assert.match(archiveStep, /name: engineering-validation-evidence-\$\{\{ github\.event\.workflow_run\.head_sha \}\}-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/);
assert.match(archiveStep, /path: data\/engineering-validation-evidence\.json/);
assert.match(archiveStep, /if-no-files-found: error/);
assert.match(archiveStep, /retention-days: 7/);
assert.ok(workflow.indexOf("- name: Write fail-closed engineering evidence") < workflow.indexOf("- name: Archive generated engineering evidence for protected handoff")
  && workflow.indexOf("- name: Archive generated engineering evidence for protected handoff") < workflow.indexOf("- name: Persist evidence only"),
  "archive must occur after generation and before legacy persistence");
assert.doesNotMatch(workflow, /git push --force|git push -f\b|git reset --soft/,
  "never destroy competing data commits or rewrite main history");
console.log("Fenice engineering evidence data-only publication budget: PASS");
