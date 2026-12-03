import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflow = await readFile(path.join(root, ".github/workflows/intelligence-quality.yml"), "utf8");

assert.match(
  workflow,
  /id: execution_session[\s\S]*paper-probe-request-window\.mjs[\s\S]*--github-output "\$GITHUB_OUTPUT"/,
  "Intelligence Quality must compute a deterministic regular-session gate before execution provider calls",
);

// New York business hours alone do not prove the exchange is open. The
// authoritative read-only Alpaca clock must fail closed for holidays/stale data.
assert.match(workflow, /node --experimental-strip-types scripts\/check-paper-market-session\.mjs/,
  "Quality must query an authoritative market clock before quote providers");
assert.match(workflow, /assessPersistedPaperSession\(session\)\.marketOpen/,
  "A fresh authenticated OPEN clock is required to spend provider credits");
assert.match(workflow, /if \(!open\) appendFileSync\(process\.env\.GITHUB_OUTPUT, "allowed=false/,
  "Closed, unknown and stale clock states must disable execution provider refresh");

for (const stepName of [
  "Build independent execution market evidence",
  "Measure per-symbol PAPER execution quorum coverage",
]) {
  const escapedName = stepName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  assert.match(
    workflow,
    new RegExp(`- name: ${escapedName}\\n\\s+if: steps\\.execution_session\\.outputs\\.allowed == 'true'`),
    `${stepName} must be skipped outside the regular New York session`,
  );
}

assert.match(
  workflow,
  /EXECUTION_SESSION_OPEN: \$\{\{ steps\.execution_session\.outputs\.allowed \}\}/,
  "Validation must receive the execution-session result",
);
assert.match(
  workflow,
  /executionSessionOpen && \(!Number\.isFinite\(executionAge\)/,
  "Execution evidence freshness may only be required when providers were refreshed",
);
assert.match(
  workflow,
  /executionSessionOpen && \(!Number\.isFinite\(coverageAge\)/,
  "Execution coverage freshness may only be required when providers were refreshed",
);

const stageBlock = workflow.split("- name: Stage bounded quality evidence handoff")[1]?.split("- name: Retain verified quality handoff before publication")[0] || "";
const publishBlock = workflow.split("- name: Publish refreshed quality evidence")[1] || "";
assert.match(
  stageBlock,
  /if \[ "\$EXECUTION_SESSION_OPEN" = "true" \]; then[\s\S]*cp data\/execution-market-evidence\.json[\s\S]*cp data\/execution-market-coverage\.json/,
  "Closed-market runs must not stage execution-provider artifacts for publication",
);
assert.match(
  publishBlock,
  /if \[ "\$EXECUTION_SESSION_OPEN" = "true" \]; then[\s\S]*git add data\/execution-market-evidence\.json data\/execution-market-coverage\.json/,
  "Closed-market runs must not republish stale execution-provider artifacts",
);

console.log("Intelligence Quality closed-market provider budget invariants: PASS");

assert.match(workflow,/ref: \$\{\{ github\.sha \}\}/);
assert.match(workflow,/Require exact current main before quality generation/);
const directMain=/git push[^\n]*[\s"']\+?(?:[^\s"']*:)?(?:refs\/heads\/)?main(?:[\s"';]|$)/m;
for(const line of ["git push origin HEAD:main",'git push origin "HEAD:refs/heads/main"',"git push origin +HEAD:refs/heads/main","git push --force origin main"]){
  assert.match(line,directMain);
}
assert.doesNotMatch(publishBlock,directMain);
assert.doesNotMatch(publishBlock,/git reset --hard|--force(?:\s|$)/);
const guard=workflow.split("- name: Require exact current main before quality generation")[1]?.split("- name: Setup Node.js")[0]||"";
for(const required of ['test "$GITHUB_REPOSITORY" = "romitoorazio/fenice-investment-system"','test "$GITHUB_REF" = "refs/heads/main"','test "$(git rev-parse HEAD)" = "$GITHUB_SHA"','test "$(git ls-remote origin refs/heads/main | cut -f1)" = "$GITHUB_SHA"']){
  assert.ok(guard.includes(required),required);
}
assert.doesNotMatch(stageBlock,/git ls-remote/,"preserve archive even when main moved during generation");
const retainBlock=workflow.split("- name: Retain verified quality handoff before publication")[1]?.split("- name: Publish refreshed quality evidence")[0]||"";
assert.match(retainBlock,/uses: actions\/upload-artifact@v4[\s\S]*path: \$\{\{ runner\.temp \}\}\/quality-handoff\/[\s\S]*if-no-files-found: error[\s\S]*retention-days: 7/);
assert.match(publishBlock,/git push --atomic --force-with-lease="refs\/heads\/\$branch:\$head" origin "HEAD:refs\/heads\/\$quarantine" ":refs\/heads\/\$branch"/);
assert.match(publishBlock,/quarantine="data\/quality-quarantine-\$GITHUB_RUN_ID-\$GITHUB_RUN_ATTEMPT"/);
assert.match(publishBlock,/test "\$\(git ls-remote origin refs\/heads\/main \| cut -f1\)" = "\$GITHUB_SHA"/);
assert.match(stageBlock,/baseSha256:hash\(prior\)/);
assert.match(publishBlock,/hash\(prior\)!==x\.baseSha256/);
assert.match(publishBlock,/publicationPaths\.includes\(x\.path\)\?!b\.equals\(indexed\):!prior\.equals\(indexed\)/);
assert.match(publishBlock,/git push origin "HEAD:refs\/heads\/\$branch"/);
assert.match(publishBlock,/QUALITY_HANDOFF_STALE_AFTER_PUSH[\s\S]*exit 1[\s\S]*QUALITY_HANDOFF_BRANCH[\s\S]*QUALITY_PROTECTED_PUBLICATION_PENDING/);
assert.ok(workflow.indexOf("Retain verified quality handoff before publication")<workflow.indexOf('git push origin "HEAD:refs/heads/$branch"'));
console.log("PASS protected Quality diagnostic handoff; no direct main write or certification credit");

assert.match(stageBlock,/cp data\/latest-snapshot\.json data\/intelligence-quality\.json data\/source-health\.json data\/global-source-health\.json/);
assert.match(stageBlock,/version:2,kind:'QUALITY_PROTECTED_DIAGNOSTIC_HANDOFF'/);
assert.match(stageBlock,/publicationPaths,files:entries/);
assert.match(publishBlock,/m\.version!==2/);
assert.match(publishBlock,/JSON\.stringify\(m\.publicationPaths\)!==JSON\.stringify\(publicationPaths\)/);
assert.match(publishBlock,/staged\.some\(p=>!publicationPaths\.includes\(p\)\)/);
const stageCommands=publishBlock.split("\n").filter(l=>l.trim().startsWith("git add "));
assert.deepEqual(stageCommands.map(l=>l.trim()),[
  "git add data/intelligence-quality.json data/global-source-health.json",
  "git add data/execution-market-evidence.json data/execution-market-coverage.json",
]);
assert.doesNotMatch(publishBlock,/git add[^\n]*data\/(?:latest-snapshot|source-health)\.json/);
console.log("PASS full diagnostic archive retained; Foundation canonical radar/source health never overwritten");
