import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(".github/workflows/terminal.yml", "utf8");

assert.match(
  workflow,
  /workflow_run:\n\s+workflows: \["Fenice Foundation"\]\n\s+types: \[completed\]\n\s+branches: \[main\]/,
  "World Terminal must refresh after a successful Foundation workflow",
);
assert.match(
  workflow,
  /if: \$\{\{ github\.event_name != 'workflow_run' \|\| github\.event\.workflow_run\.conclusion == 'success' \}\}/,
  "failed or cancelled Foundation runs must not refresh World Terminal",
);

assert.doesNotMatch(
  workflow,
  /^  schedule:/m,
  "World Terminal must not schedule a second refresh independently of Foundation",
);

const pushPaths = workflow.match(/  push:\n[\s\S]*?    paths:\n([\s\S]*?)\n\npermissions:/)?.[1] ?? "";
assert.ok(pushPaths, "terminal push path configuration must remain present");
assert.doesNotMatch(
  pushPaths,
  /data\/(?:fundamental-research|global-source-health)\.json/,
  "Only the canonical Foundation snapshot, not companion source files, may trigger Terminal",
);
assert.match(pushPaths, /scripts\/run-terminal-engine\.mjs/, "terminal code changes must still trigger validation");
assert.match(pushPaths, /data\/latest-snapshot\.json/, "reviewed Foundation publication on main must wake Terminal");
assert.equal([...pushPaths.matchAll(/data\/latest-snapshot\.json/g)].length,1,"one canonical Foundation publication trigger");
assert.doesNotMatch(pushPaths,/data\/investment-committee\.json|data\/terminal-intelligence\.json/,"Terminal publication cannot recursively wake itself");
assert.doesNotMatch(pushPaths,/data\/one-global-forward-research-ledger\.json/,
  "Appending a research observation must not recursively re-dispatch the Terminal");
assert.match(
  workflow,
  /Verify Foundation-to-Terminal trigger is not duplicated\n\s+run: node scripts\/test-terminal-trigger-config\.mjs/,
  "the trigger regression must run inside World Terminal",
);

// After a confirmed production cancellation of a pending Terminal run,
// prevent unrelated data writers from evicting its queued refresh.
assert.match(workflow,/concurrency:\n\s+group: fenice-world-terminal-writer\n\s+cancel-in-progress: false/,
  "World Terminal must own a dedicated non-cancelling queue");
assert.doesNotMatch(workflow,/\s+group: fenice-data-writer\n/,
  "Shared data-bot concurrency can starve Terminal of fresh snapshots");
// Exact-main and unique protected data branch; no stale overwrite or direct push.
assert.match(workflow,/ref: \$\{\{ github\.sha \}\}/);
assert.match(workflow,/Require exact current main before Terminal generation/);
assert.match(workflow,/branch="data\/terminal-handoff-\$GITHUB_RUN_ID-\$GITHUB_RUN_ATTEMPT"/);
assert.match(workflow,/git push origin "HEAD:refs\/heads\/\$branch"/);
assert.doesNotMatch(workflow,/git push origin ["']?HEAD:(?:refs\/heads\/)?main["']?|git reset --hard|--force/);
const stage=workflow.indexOf('Stage bounded Terminal research handoff');
const retain=workflow.indexOf('Retain verified Terminal handoff before publication');
const publish=workflow.indexOf('Commit terminal intelligence without touching PAPER state');
assert.ok(stage>=0&&retain>stage&&publish>retain);
const writer=workflow.slice(publish,workflow.indexOf('# Explicit provenance',publish));
assert.match(writer,/verify-and-stage/);
assert.match(writer,/TERMINAL_PROTECTED_PUBLICATION_PENDING[\s\S]*exit 1\s*$/);
const guards=[...writer.matchAll(/git ls-remote origin refs\/heads\/main/g)].map(x=>x.index);
assert.equal(guards.length,3);
assert.ok(guards[0]<writer.indexOf('verify-and-stage')&&guards[1]>writer.indexOf('verify-and-stage')&&guards[1]<writer.indexOf('git push origin')&&guards[2]>writer.indexOf('git push origin'));
assert.match(writer,/TERMINAL_HANDOFF_STALE_AFTER_PUSH/);

const publication=workflow.split("- name: Confirm scheduled Foundation Terminal publication for PAPER")[1];
assert.ok(publication,"post-publication scheduled provenance marker must exist");
const requiredConditions=[
  "github.event_name == 'workflow_run'",
  "github.event.workflow_run.name == 'Fenice Foundation'",
  "github.event.workflow_run.event == 'schedule'",
  "github.event.workflow_run.conclusion == 'success'",
  "github.event.workflow_run.head_branch == 'main'",
  "github.event.workflow_run.head_repository.full_name == github.repository",
];
const publicationGuard=publication.match(/\n\s+if: >-\n([\s\S]*?)\n\s+run:/)?.[1];
assert.ok(publicationGuard,"publication guard must exist");
assert.equal(publicationGuard.trim().replace(/\s+/g," "),requiredConditions.join(" && "));
const commitIndex=workflow.indexOf("- name: Commit terminal intelligence without touching PAPER state");
assert.ok(commitIndex>=0 && workflow.indexOf("- name: Confirm scheduled Foundation Terminal publication for PAPER")>commitIndex);
console.log("World Terminal trigger deduplication tests: PASS");
