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
  "Foundation output files must not also dispatch World Terminal through push",
);
assert.match(pushPaths, /scripts\/run-terminal-engine\.mjs/, "terminal code changes must still trigger validation");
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
// Running Terminal independently is safe only because its writer replays the
// generated data on latest main and retries rejected concurrent pushes.
assert.match(workflow,/for attempt in 1 2 3 4 5 6; do/);
assert.match(workflow,/git fetch origin main/);
assert.match(workflow,/git reset --hard origin\/main/);
assert.match(workflow,/git push origin HEAD:main/);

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
