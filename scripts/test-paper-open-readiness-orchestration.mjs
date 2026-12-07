import assert from "node:assert/strict";
import { assessPersistedPaperSession } from "../lib/intelligence/persisted-paper-session-gate.mjs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checker = await readFile(path.join(root, "scripts/check-paper-open-readiness.mjs"), "utf8");
const workflow = await readFile(path.join(root, ".github/workflows/paper-open-readiness.yml"), "utf8");

assert.match(checker, /readJson\("data\/paper-fx-evidence\.json"\)/, "readiness must load the canonical PAPER FX evidence produced by the refresh workflow");
assert.doesNotMatch(checker, /paper-market-fx\.json/, "readiness must not reference the obsolete/non-produced paper-market-fx.json path");
assert.match(checker, /readJson\("data\/paper-validation-approval\.json"\)/, "readiness must load PAPER approval policy");
assert.match(checker, /evaluatePaperBaselineEligibility\(\{[\s\S]*?fxEvidence,[\s\S]*?approval,[\s\S]*?fingerprint,[\s\S]*?\}\)/, "readiness must pass FX evidence and approval into baseline evaluation");

assert.match(workflow, /id: session_gate[\s\S]*?market_open=\$\{open\}/, "workflow must derive an authoritative open-session gate before provider refreshes");

for (const stepName of [
  "Refresh critical source health",
  "Build fresh intelligence quality",
  "Build fresh base execution evidence",
  "Refresh coherent Twelve Data batch evidence",
  "Measure per-symbol PAPER coverage",
]) {
  const escaped = stepName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  assert.match(
    workflow,
    new RegExp(`- name: ${escaped}\\n\\s+if: steps\\.session_gate\\.outputs\\.market_open == 'true'`),
    `${stepName} must be skipped when the authoritative market session is not open`,
  );
}

// Slow intelligence and provider workflows previously left the initially
// valid Alpaca clock stale by the time final PAPER readiness was checked.
const firstClock = workflow.indexOf("- name: Read authoritative PAPER market session");
const lastClock = workflow.indexOf("- name: Recheck authoritative PAPER market session after provider collection");
const coverage = workflow.indexOf("- name: Measure per-symbol PAPER coverage");
const classify = workflow.indexOf("- name: Classify market-open PAPER readiness");
assert(firstClock >= 0 && firstClock < coverage && coverage < lastClock && lastClock < classify,
  "final PAPER decision must use an independent post-collection exchange-clock observation");
const recheckBlock = workflow.slice(lastClock, classify);
assert.match(recheckBlock, /if: steps\.session_gate\.outputs\.market_open == 'true'/,
  "post-collection clock lookup must not run for initially closed exchanges");
assert.match(recheckBlock, /run: node --experimental-strip-types scripts\/check-paper-market-session\.mjs/,
  "final clock must be re-observed from the authenticated PAPER endpoint; never extend an expired timestamp");
for (const stepName of [
  "Install dependencies",
  "Validate instrument identities and venues",
  "Read authoritative PAPER market session",
  "Gate provider refresh to authoritative open session",
  "Classify market-open PAPER readiness",
]) {
  const step = new RegExp(`- name: ${stepName}\\n\\s+if: steps\\.schedule_guard\\.outcome == 'success'`);
  assert.match(workflow, step,
    `${stepName} must be skipped for delayed/untrusted scheduled audits without provider calls`);
}
assert.match(workflow, /if: always\(\)[\s\S]*?fenice-paper-open-readiness/,
  "missed-schedule evidence must still be persisted as an artifact");
assert.match(workflow, /if: always\(\) && github\.event_name == 'schedule' && steps\.schedule_guard\.outcome == 'failure'[\s\S]*?exit 1/,
  "late scheduled runs must still terminate as failures, never falsely certify PAPER");
assert.match(workflow, /data\/paper-fx-evidence\.json/, "readiness artifact must retain the canonical FX evidence used by the gate");
assert.doesNotMatch(workflow, /paper-market-fx\.json/, "workflow must not retain or reference the obsolete/non-produced FX path");

assert.match(checker, /assessPersistedPaperSession\(session\)/, "readiness script must re-evaluate persisted evidence using current time");
assert.match(workflow, /assessPersistedPaperSession\(session\)\.marketOpen/, "provider refresh must reject an old persisted OPEN snapshot");
const observedNow = Date.parse("2026-10-09T13:40:10.000Z");
const currentSession = {
  version: 1, generatedAt: "2026-10-09T13:40:00.000Z", configured: true,
  evidence: { venue: "US_EQUITIES", state: "OPEN", authoritative: true, observedAt: "2026-10-09T13:39:55.000Z" },
  decision: { allowed: true, ageSeconds: 5, reasons: [] },
};
assert.equal(assessPersistedPaperSession(currentSession, observedNow).marketOpen, true);
assert.equal(assessPersistedPaperSession({ ...currentSession, decision: { allowed: true, ageSeconds: 0, reasons: [] } }, observedNow + 180000).marketOpen, false, "previously-fresh stored age must not hide a 3-minute-old clock");
assert.equal(assessPersistedPaperSession({ ...currentSession, generatedAt: "2026-10-08T13:40:00.000Z" }, observedNow).marketOpen, false, "stale generated files must fail closed");
assert.equal(assessPersistedPaperSession({ ...currentSession, evidence: { ...currentSession.evidence, observedAt: "2026-10-10T13:40:00Z" } }, observedNow).marketOpen, false, "future-dated provider evidence must fail closed");
assert.equal(assessPersistedPaperSession({ ...currentSession, evidence: { ...currentSession.evidence, state: "CLOSED" }, decision: { allowed: false, ageSeconds: 5, reasons: ["market is closed"] } }, observedNow).marketClosed, true);
assert.equal(assessPersistedPaperSession({ ...currentSession, decision: { allowed: false, ageSeconds: 5, reasons: [] } }, observedNow).marketOpen, false, "contradictory OPEN/allowed flags must fail closed");
assert.equal(assessPersistedPaperSession({ ...currentSession, decision: { allowed: true, ageSeconds: "0", reasons: [] } }, observedNow).marketOpen, false, "untyped age metadata must fail closed");
assert.match(workflow, /- cron: "45 9 \* \* 1-5"\n\s+timezone: "America\/New_York"/,
  "one local 09:45 opening check must follow New York DST");
assert.equal((workflow.match(/^\s*-\s*cron\s*:/gm) ?? []).length, 2,
  "exactly one opening cron plus the 16:15 recovery; no duplicate opening trigger");
assert(!workflow.includes('- cron: "5 15 * * 1-5"'), "must not delay the sole market-open diagnosis by more than 90 minutes");

assert(workflow.includes('- cron: "15 16 * * 1-5"'), "must retain a DST-independent intraday recovery sampling window");
assert.match(workflow, /id: schedule_guard[\s\S]*?continue-on-error: true[\s\S]*?run: node scripts\/verify-market-open-schedule\.mjs/, "workflow must audit schedule timeliness without skipping evidence upload");
assert.match(workflow, /data\/paper-open-schedule-audit\.json/, "readiness artifact must retain scheduler audit evidence");
assert.match(workflow, /workflow_run:\n\s+workflows: \["Fenice Foundation", "Fenice World Market Collection"\]/,
  "workflow must be independently recoverable after Foundation or World Market completion");
assert.match(workflow, /workflow_run\.name == 'Fenice Foundation'[\s\S]*workflow_run\.workflow_id == 312466084[\s\S]*workflow\.id == 312466084[\s\S]*workflow\.path == '\.github\/workflows\/autonomy\.yml'/);
assert.match(workflow, /workflow_run\.name == 'Fenice World Market Collection'[\s\S]*workflow_run\.event == 'schedule'[\s\S]*workflow_run\.workflow_id == 406966348[\s\S]*workflow\.id == 406966348[\s\S]*workflow\.path == '\.github\/workflows\/world-market-collection\.yml'[\s\S]*workflow_run\.run_attempt == 1/);
assert.match(workflow, /github\.event\.workflow_run\.conclusion == 'success'[\s\S]*head_branch == 'main'[\s\S]*head_repository\.full_name == github\.repository/,
  "only a successful main-branch same-repository Foundation event may trigger a runner");
assert.match(workflow, /UPSTREAM_NAME:.*workflow_run\.name[\s\S]*UPSTREAM_EVENT:.*workflow_run\.event[\s\S]*UPSTREAM_HEAD_REPOSITORY:/,
  "readiness scheduling guard must authenticate upstream provenance");
assert.match(workflow, /cancel-in-progress: false/,
  "Foundation cannot cancel a scheduled opening audit");
assert.match(workflow, /ref:.*github\.event_name == 'workflow_run' && 'main' \|\| github\.sha/,
  "workflow_run must checkout trusted main rather than the upstream event sha");
// schedule_guard deliberately continues on error to upload its evidence,
// but failed Foundation recovery must finish RED. Otherwise a no-proof
// readiness run cascades as "success" into the frozen V8 execution lab.
const recoveryFinal = workflow.slice(
  workflow.indexOf("- name: Reject refused upstream recovery without PAPER opening proof"),
  workflow.indexOf("- name: Reject missed scheduled market-open window"),
);
assert.match(recoveryFinal,
  /if: always\(\) && github\.event_name == 'workflow_run' && steps\.schedule_guard\.outcome == 'failure'/,
  "Refused Foundation recovery must be handled even if prior audit failed");
assert.match(recoveryFinal, /exit 1/,
  "Invalid recovery must terminate red, not green with skipped quote requests");
assert(workflow.indexOf("- name: Upload readiness evidence")
  < workflow.indexOf("- name: Reject refused upstream recovery"),
  "Keep scheduler/no-quote artifacts before explicit refusal");
const labWorkflow=await readFile(path.join(root,".github/workflows/paper-execution-lab.yml"),"utf8");
assert.match(labWorkflow,
  /github\.event\.workflow_run\.conclusion == 'success'/,
  "V8 lab must refuse an invalid readiness recovery's downstream observe");


assert.match(workflow, /if: always\(\) && github\.event_name == 'schedule' && steps\.schedule_guard\.outcome == 'failure'[\s\S]*?exit 1/, "late market-open checks must never finish green");

console.log("Fenice PAPER open-readiness orchestration regression: PASS.");
