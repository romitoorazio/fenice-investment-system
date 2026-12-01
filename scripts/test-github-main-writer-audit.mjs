import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyWorkflowText, inventoryWorkflows, assessCompatibility, inspectInvokedScripts, classifyDataReferences,
} from "./audit-github-main-writers.mjs";

test("identifies direct main pushes, including refs/heads/main", () => {
  const text = [
    "permissions:",
    "  contents: write",
    "run: |",
    "  if git push origin HEAD:main; then exit 0; fi",
    "  git push origin HEAD:refs/heads/main",
  ].join("\n");
  const row = classifyWorkflowText(text, "fixture.yml");
  assert.equal(row.contentsWrite, true);
  assert.deepEqual(row.directMainPush.map(p => p.line), [4, 5]);
  assert.equal(row.otherGitPush.length, 0);
});

test("a separate evidence branch is not falsely classified as main", () => {
  const row = classifyWorkflowText(
    "run: git push origin HEAD:refs/heads/fenice-phase4-evidence",
    "fixture.yml");
  assert.equal(row.directMainPush.length, 0);
  assert.equal(row.otherGitPush.length, 1);
  assert.equal(assessCompatibility([row]).rulesetReady, false);
});

test("reports unclassified GitHub writes without authorizing activation", () => {
  const row = classifyWorkflowText([
    "permissions:",
    "  contents: read",
    "steps:",
    "  - run: gh api repos/owner/repo/git/refs",
  ].join("\n"));
  const report = assessCompatibility([row]);
  assert.equal(report.directMainWriterCount, 0);
  assert.equal(report.requiresManualReview.length, 1);
  assert.equal(report.rulesetReady, false);
  assert.equal(report.approvalToActivateRuleset, false);
  assert.equal(report.evidenceType, "STATIC_SOURCE_ONLY");
});

test("does not treat a read-only workflow as a writer", () => {
  const row = classifyWorkflowText([
    "permissions:",
    "  contents: read",
    "steps:",
    "  - run: node scripts/read-only.mjs",
  ].join("\n"));
  assert.equal(row.directMainPush.length, 0);
  assert.equal(row.otherGitPush.length, 0);
  assert.equal(assessCompatibility([row]).staticYamlBlockersAbsent, true);
  assert.equal(assessCompatibility([row]).rulesetReady, false);
});

test("inventory scans current workflow source without changing it", () => {
  const rows = inventoryWorkflows();
  assert.ok(rows.length > 0);
  assert.ok(rows.every(r => r.path.startsWith(".github/workflows/")));
  assert.equal(assessCompatibility(rows).workflowCount, rows.length);
});

test("flags indirect writes and write-all without explicit git commands", () => {
  const indirect = classifyWorkflowText("permissions:\n  contents: write\nsteps:\n  - run: node scripts/publish.mjs", "indirect.yml");
  const broad = classifyWorkflowText("permissions: write-all\nsteps:\n  - run: node scripts/publish.mjs", "broad.yml");
  assert.equal(indirect.contentsWrite, true);
  assert.equal(broad.contentsWrite, true);
  const report = assessCompatibility([indirect, broad]);
  assert.equal(report.directMainWriterCount, 0);
  assert.equal(report.requiresManualReview.length, 2);
  assert.equal(report.staticYamlBlockersAbsent, false);
  assert.equal(report.rulesetReady, false);
});


test("traces workflow npm aliases, nested script candidates and missing references", () => {
  const sources = {
    "scripts/publish.mjs": 'writeFile("data/report.json", body);\nconst command = "git push origin HEAD:main";',
    "scripts/chain.sh": "node scripts/publish.mjs\nnode scripts/missing.mjs",
  };
  const result = inspectInvokedScripts("run: npm run terminal", {
    npmScripts: {terminal:"npm run nested && bash scripts/chain.sh", nested:"node scripts/publish.mjs && npm run terminal"},
    read: path => { if (!(path in sources)) throw Error("missing"); return sources[path]; },
  });
  assert.deepEqual(result.scripts.map(s=>s.path), ["scripts/chain.sh","scripts/publish.mjs"]);
  assert.deepEqual(result.scripts[1].writeLines, [2]);
  assert.deepEqual(result.scripts[1].dataLines, [1]);
  assert.deepEqual(result.unresolved, ["scripts/missing.mjs"]);
  const row = {...classifyWorkflowText("run: npm run terminal"), invoked:result};
  const report = assessCompatibility([row]);
  assert.equal(report.staticYamlBlockersAbsent,false);
  assert.equal(report.rulesetReady,false);
  assert.equal(report.invokedScriptCandidates.length,1);
});

test("missing npm alias remains unresolved rather than declaring compatibility", () => {
  const invoked = inspectInvokedScripts("run: npm run absent", {read:()=>{throw Error("unexpected")}});
  assert.deepEqual(invoked.unresolved, ["npm:absent"]);
  assert.equal(assessCompatibility([{...classifyWorkflowText("run: npm run absent"),invoked}]).staticYamlBlockersAbsent,false);
});


test("reports alternate checkout refs and keeps fixture strings out of invocation traversal", () => {
  const text="  - uses: actions/checkout@v4\n    with:\n      ref: legacy/research\n  - run: node scripts/test-fixture.mjs";
  const row=classifyWorkflowText(text);
  assert.deepEqual(row.checkoutRefCandidates,[{line:3,ref:"legacy/research"}]);
  const result=inspectInvokedScripts(text,{read:path=>{
    assert.equal(path,"scripts/test-fixture.mjs");
    return 'const fixture = "node scripts/not-a-real-writer.mjs";';
  }});
  assert.equal(result.scripts[0].fixtureOrDiagnostic,true);
  assert.deepEqual(result.unresolved,[]);
});

test("maps data candidates without treating same basenames as exact runtime consumers", () => {
  const datasets=["data/report.json","data/history/report.json","data/only.json"];
  const row=classifyDataReferences("lib/report.mjs",[
    'const p = "data/history/report.json";',
    'const value = readFile("only.json");',
    'writeFile("report.json", value);'
  ].join("\n"),datasets);
  assert.equal(row.mayRead,true);
  assert.equal(row.mayWrite,true);
  assert.equal(row.context,"runtime-candidate");
  assert.deepEqual(row.references.map(r=>r.dataset),["data/history/report.json","data/only.json","data/report.json"]);
  assert.equal(row.references.find(r=>r.dataset==="data/report.json").ambiguous,true);
  assert.equal(row.references.find(r=>r.dataset==="data/only.json").ambiguous,false);
  const dynamic=classifyDataReferences("scripts/test-fixture.mjs",'writeFile(join("data", name), body)',datasets);
  assert.equal(dynamic.context,"fixture-or-diagnostic");
  assert.equal(dynamic.dynamicPathReview,true);
});


test("flags flow-style content write permissions at workflow or job level", () => {
  for (const permissions of [
    "permissions: { contents: write }",
    "  permissions: { issues: read, contents: write }",
    "  permissions: { 'contents': 'write', issues: read }",
    "permissions: {\n  contents: write,\n  issues: read\n}",
    'permissions: "write-all"',
  ]) {
    const row = classifyWorkflowText(permissions + "\nsteps:\n  - uses: actions/github-script@v7");
    assert.equal(row.contentsWrite, true, permissions);
    assert.equal(assessCompatibility([row]).staticYamlBlockersAbsent, false, permissions);
  }
  for (const permissions of [
    "permissions: { contents: read }",
    "permissions: { issues: write, contents: read }",
    "permissions: {}",
    "# permissions: { contents: write }",
  ]) {
    assert.equal(classifyWorkflowText(permissions).contentsWrite, false, permissions);
  }
});


test("detects Git global options in direct and nested push candidates", () => {
  const row = classifyWorkflowText([
    "run: git -C repo push origin HEAD:main",
    "run: git -c credential.helper= push origin HEAD:refs/heads/main",
    "run: git -C main push origin HEAD:other",
    "run: git status"
  ].join("\n"));
  assert.deepEqual(row.directMainPush.map(p => p.line), [1, 2]);
  assert.deepEqual(row.otherGitPush.map(p => p.line), [3]);
  const invoked=inspectInvokedScripts("run: node ./scripts/publish.mjs", {
    read:()=> "git -C repo push origin HEAD:main"
  });
  assert.deepEqual(invoked.scripts[0].writeLines, [1]);
});

test("normalizes explicit relative script paths and reports missing ones", () => {
  const invoked=inspectInvokedScripts("node ./scripts/publish.mjs\nnode scripts/publish.mjs\nbash ./.github/scripts/missing.sh", {
    read:path=>{if(path==="scripts/publish.mjs")return 'writeFile("data/a.json", body)';throw Error("missing");}
  });
  assert.deepEqual(invoked.scripts.map(s=>s.path),["scripts/publish.mjs"]);
  assert.deepEqual(invoked.unresolved,[".github/scripts/missing.sh"]);
  assert.equal(assessCompatibility([{...classifyWorkflowText(""),invoked}]).staticYamlBlockersAbsent,false);
});

test("alternate and dynamic refs require manual review even without explicit writes", () => {
  const alternate=classifyWorkflowText("ref: legacy/research");
  const dynamic=classifyWorkflowText('ref: ${{ github.event.pull_request.head.sha }}');
  const canonical=classifyWorkflowText("ref: refs/heads/main");
  const report=assessCompatibility([alternate,dynamic,canonical]);
  assert.equal(report.requiresManualReview.length,2);
  assert.equal(report.staticYamlBlockersAbsent,false);
  assert.deepEqual(report.requiresManualReview[0].alternateCheckoutRefs,[{line:1,ref:"legacy/research"}]);
  assert.equal(report.requiresManualReview[1].alternateCheckoutRefs[0].ref,"<dynamic-or-complex>");
  assert.equal(assessCompatibility([canonical]).staticYamlBlockersAbsent,true);
});
