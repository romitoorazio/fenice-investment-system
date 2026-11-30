/** Safety contract: retries only via the pre-existing trusted ONE GLOBAL cloud writer. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isLegacyWorldAiResearchWindow,isWorldAiResearchWeekday,worldAiResearchSlot} from '../lib/ai/fenice-world-ai-slots.mts';
import {newOneGlobalEodPaperLedger} from '../lib/trading/one-global-eod-paper.mjs';
import {planPrivateEodSignalCycle} from '../lib/trading/one-global-private-eod-autopilot.mjs';

const workflow=readFileSync('.github/workflows/one-global-eod-private-paper.yml','utf8');
const research=readFileSync('.github/workflows/world-v7-eod-research.yml','utf8');
const worldCollection=readFileSync('.github/workflows/world-market-collection.yml','utf8');
const trigger=workflow.split('\njobs:\n')[0];
const aiJob=workflow.split('\n  cloud-world-ai-research:\n')[1]?.split('\n  cloud-ai-budget-preflight:\n')[0];
assert(aiJob,'scheduled AI job must exist');
for(const trust of [
  "github.ref == 'refs/heads/main'",
  "github.event.workflow_run.name == 'Fenice Foundation'",
  "github.event.workflow_run.event == 'schedule'",
  "github.event.workflow_run.conclusion == 'success'",
  "github.event.workflow_run.head_branch == 'main'",
  "github.event.workflow_run.head_repository.full_name == github.repository",
  "steps.ai_recovery.outputs.should_invoke == 'true'",
])assert(aiJob.includes(trust),'Missing AI recovery gate: '+trust);
assert.match(aiJob,/const shouldInvoke = isWorldAiResearchWeekday\(now\) &&\s*\(worldAiResearchSlot\(now\) !== null \|\| isLegacyWorldAiResearchWindow\(now\)\)/);
assert.match(aiJob,/FENICE_R2_AI_RESEARCH_ONLY: "true"/);
assert.doesNotMatch(aiJob,/FENICE_R2_PROSPECTIVE_ENABLED|secrets\.|DIRECTA/);

// Foundation completed at 18:26:59 CET on 30 Nov. The only delivered AI
// cron started at 20:29:22 CET. Reuse the former without widening AI slots.
const scheduledFoundationCompletion=Date.parse('2026-11-30T17:26:59Z');
const delayedAiCron=Date.parse('2026-11-30T19:29:22Z');
assert.equal(worldAiResearchSlot(scheduledFoundationCompletion)?.id,'1745');
assert.equal(worldAiResearchSlot(delayedAiCron),null);
assert.equal(isLegacyWorldAiResearchWindow(delayedAiCron),false);
assert.equal(isWorldAiResearchWeekday(scheduledFoundationCompletion),true);
assert.equal(isWorldAiResearchWeekday(Date.parse('2026-11-29T17:26:59Z')),false);
const originalJob=workflow.split('\n  cloud-original-private-signal-cycle:\n')[1]
  ?.split(/\n  (?:cloud-|safe-)[a-z-]+:\n/)[0];
assert(originalJob,'trusted original cloud cycle job must exist');
const r2Job=workflow.split('\n  cloud-r2-prospective-paper:\n')[1]?.split('\n  cloud-original-private-signal-cycle:\n')[0];
assert(r2Job,'R2 must report a distinct job result');
assert.match(r2Job,/FENICE_R2_PROSPECTIVE_ENABLED: "true"/);
assert.match(r2Job,/steps\.ci_recovery\.outputs\.should_invoke == 'true'/);
assert.match(r2Job,/scripts\/check-one-global-hourly-ci-recovery\.mjs/);
assert.match(r2Job,/id-token: write/);
assert(r2Job.includes("if: github.event_name == 'workflow_run' && github.event.workflow_run.name == 'Fenice World Terminal'"));
assert(r2Job.includes('actions/runs/$TERMINAL_RUN_ID/jobs?filter=latest'));
assert(r2Job.includes('select(.name == "terminal" and .conclusion == "success")'));
assert(r2Job.includes('select(.conclusion == "success") | .name'));
assert(r2Job.includes('($steps | index("Commit terminal intelligence without touching PAPER state") != null) and'));
assert(r2Job.includes('($steps | index("Confirm scheduled Foundation Terminal publication for PAPER") != null)'));
assert(r2Job.includes('echo "verified=$verified" >> "$GITHUB_OUTPUT"'));
assert(r2Job.includes('[[ "$verified" == true || "$verified" == false ]]'));
assert.doesNotMatch(originalJob,/Fenice World Terminal/);
assert.match(r2Job,/github\.ref == 'refs\/heads\/main'/);
for(const trustedGate of [
  "github.event_name == 'schedule'",
  "github.event_name == 'workflow_dispatch'",
  "github.event_name == 'workflow_run' && github.event.workflow_run.conclusion == 'success'",
  "github.event.workflow_run.head_branch == 'main'",
  "github.event.workflow_run.head_repository.full_name == github.repository",
  "github.event.workflow_run.name == 'Fenice Production Deploy'",
  "github.event.workflow_run.name == 'Fenice World V7 EOD Research'",
  "github.event.workflow_run.name == 'Fenice Production CI'",
  "github.event.workflow_run.name == 'Fenice Foundation'",
  "github.event.workflow_run.name == 'Fenice ONE GLOBAL — Unified PAPER Evidence'",
  "github.event.workflow_run.name == 'Fenice World Market Collection'",
  "github.event.workflow_run.event == 'schedule'"
])assert(r2Job.includes(trustedGate),'Missing R2 trust gate: '+trustedGate);
assert.doesNotMatch(r2Job,/secrets\.|DIRECTA|continue-on-error/);
assert.match(originalJob,/needs: cloud-r2-prospective-paper/);
assert.match(originalJob,/always\(\) && !cancelled\(\)/);
assert.match(originalJob,/FENICE_R2_PROSPECTIVE_ENABLED: "false"/);
assert.doesNotMatch(originalJob,/FENICE_R2_PROSPECTIVE_ENABLED: "true"|continue-on-error/);


// Preserve the original EU post-close windows, with exactly one extra set of
// off-minute retries. No new writer, new broker path or widened evidence gate.
assert.match(trigger,/- cron: "15 17-19 \* \* 1-5"/);
assert.equal((trigger.match(/- cron: "41 17-18 \* \* 1-5"/g)||[]).length,1,
  'only one bounded EU off-minute recovery schedule');
assert.match(trigger,/- cron: "45 20 \* \* 1-5"/);
assert.match(trigger,/- cron: "45 21 \* \* 1-5"/);
// Extra late US EOD attempt never widens the in-process New York gate.
assert.equal((trigger.match(/- cron: "15 21-22 \* \* 1-5"/g)||[]).length,1,
  'exactly one bounded US post-close recovery cron');
// Simulate each scheduled US slot across EST/EDT using the real existing
// fail-closed autopilot. The runner cannot force a research SIGNAL or FILL.
const emptyOriginal=newOneGlobalEodPaperLedger();
const canProbe=nowIso=>planPrivateEodSignalCycle({nowIso,originalLedger:emptyOriginal}).expectedPostcloseWindow;
assert.equal(canProbe('2026-07-13T21:15:00.000Z'),true,'17:15 EDT summer retry');
assert.equal(canProbe('2026-11-16T22:15:00.000Z'),true,'17:15 EST winter retry');
assert.equal(canProbe('2026-11-16T21:15:00.000Z'),false,'16:15 EST pre-close must fail closed');
assert.equal(canProbe('2026-07-13T22:15:00.000Z'),true,'18:15 EDT delayed retry within window');
assert.equal(canProbe('2026-07-13T23:00:00.000Z'),false,'19:00 EDT old close must be rejected');


const recovery=trigger.split("  workflow_run:\n")[1];
assert(recovery,"workflow_run fallback trigger must exist");
assert.match(recovery,/workflows: \["Fenice Production Deploy", "Fenice World V7 EOD Research", "Fenice Production CI", "Fenice Foundation", "Fenice ONE GLOBAL — Unified PAPER Evidence", "Fenice World Market Collection", "Fenice World Terminal"\]/);
assert.match(originalJob,/github\.event\.workflow_run\.name == 'Fenice Foundation'/);
assert.match(originalJob,/github\.event\.workflow_run\.name == 'Fenice ONE GLOBAL — Unified PAPER Evidence'/);
assert.match(originalJob,/github\.event\.workflow_run\.name == 'Fenice World Market Collection'/);
const autonomous=readFileSync('.github/workflows/autonomy.yml','utf8');
const unified=readFileSync('.github/workflows/fenice-unica-paper-cycle.yml','utf8');
assert.match(autonomous,/name: Fenice Foundation/);
assert.match(autonomous,/- cron: "17 \*\/3 \* \* \*"/);
assert.match(unified,/name: Fenice ONE GLOBAL — Unified PAPER Evidence/);
assert.match(unified,/- cron: "25 22 \* \* \*"/);
assert.match(worldCollection,/name: Fenice World Market Collection/);
assert.match(worldCollection,/- cron: "23 \* \* \* \*"/);
assert.match(recovery,/types: \[completed\]/);
assert.match(recovery,/branches: \[main\]/);
assert.match(research,/name: Fenice World V7 EOD Research/);
assert.match(research,/- cron: "40 23 \* \* 1-5"/,
  'the independent late-night recovery must remain scheduled');

assert.match(originalJob,/github\.ref == 'refs\/heads\/main'/);
assert.match(originalJob,/github\.event_name == 'schedule'/);
assert.match(originalJob,/github\.event_name == 'workflow_dispatch'/);
assert.match(originalJob,/github\.event_name == 'workflow_run' && github\.event\.workflow_run\.conclusion == 'success'/);
assert.match(originalJob,/github\.event\.workflow_run\.head_branch == 'main'/);
assert.match(originalJob,/github\.event\.workflow_run\.head_repository\.full_name == github\.repository/);
assert.match(originalJob,/github\.event\.workflow_run\.name == 'Fenice Production CI'/);
assert.match(originalJob,/github\.event\.workflow_run\.event == 'schedule'/);
assert.match(originalJob,/needs\.cloud-r2-prospective-paper\.outputs\.should_invoke == 'true'/);
assert.match(r2Job,/scripts\/check-one-global-hourly-ci-recovery\.mjs/);
assert.match(originalJob,/id-token: write/);
assert.match(originalJob,/ref: main/);
assert.match(originalJob,/persist-credentials: false/);
assert.match(originalJob,/node scripts\/invoke-one-global-cloud-signal-cycle\.mjs/);
const replayPolicy=originalJob.split('FENICE_RECHECK_HISTORICAL_FILLS: ')[1]?.split('\n')[0];
assert(replayPolicy?.includes("github.event_name == 'workflow_dispatch'"));
assert(!replayPolicy.includes("workflow_run"),"no workflow completion may trigger historical fill replay");
assert.equal(replayPolicy.trim(),"${{ github.event_name == 'workflow_dispatch' || (github.event_name == 'schedule' && github.event.schedule == '15 0 * * 2-6') }}","only explicit dispatch and the daily audit slot may replay historical fills");
assert(replayPolicy.includes("github.event_name == 'schedule' && github.event.schedule == '15 0 * * 2-6'"));
assert(workflow.includes('cron: "15 0 * * 2-6"'));

assert.doesNotMatch(originalJob,/secrets\.|ALPHA_VANTAGE_API_KEY|EODHD_API_TOKEN|DIRECTA/);

const runner=readFileSync('scripts/invoke-one-global-cloud-signal-cycle.mjs','utf8');
const auth=readFileSync('lib/trading/one-global-cloud-workflow-auth.mjs','utf8');
assert.match(runner,/GITHUB_REF!=='refs\/heads\/main'/);
assert.match(runner,/ACTIONS_ID_TOKEN_REQUEST_URL/);
assert.match(runner,/oneGlobalActionsCycleSummary/);
assert.match(auth,/\.github\/workflows\/one-global-eod-private-paper\.yml@refs\/heads\/main/);
assert.match(auth,/\['schedule','workflow_dispatch','workflow_run'\]/);
assert.match(auth,/c\.ref!=='refs\/heads\/main'/);

// The same engine settles first, then looks for new signals; it verifies the
// original private journal, applies the strict next-session/48h rules and CAS.
const cycle=readFileSync('lib/trading/one-global-cloud-paper-cycle.mjs','utf8');
const settlement=readFileSync('lib/trading/one-global-cloud-settlement.mjs','utf8');
assert.match(cycle,/runOneGlobalCloudSettlementCycle/);
assert.match(settlement,/STRICT_NEXT_SESSION_48H_WINDOW_ELAPSED/);
assert.match(settlement,/atomicCompareAndSwap/);
console.log('PASS ONE GLOBAL: independent EU and overnight recovery, main-only OIDC, original ledger/CAS and strict 48h gates retained; no Directa.');

const historicalCba=workflow.split('  cloud-asx-cba-next-session:')[1].split('    runs-on:')[0];
assert.match(historicalCba,/if: github.ref == 'refs\/heads\/main' && github.event_name == 'workflow_dispatch'\s*$/);

// Backup runs separately even if PAPER failed, on the same restricted identity.
assert.match(r2Job,/if: always\(\) && !cancelled\(\) && steps\.ci_recovery\.outputs\.should_invoke == 'true'/);
assert.match(r2Job,/FENICE_R2_BACKUP_ONLY: "true"/);
assert.match(runner,/R2_PROSPECTIVE_BACKUP/);
assert.match(runner,/R2_AUTOMATIC_BACKUP_VERIFIED/);
assert.match(runner,/R2_AUTOMATIC_BACKUP_NOT_CONFIRMED/);
const route=readFileSync('app/api/paper/one-global-private-signal-cycle/route.js','utf8');
const backup=route.split("if(input.action==='R2_PROSPECTIVE_BACKUP')")[1]?.split("if(input.action==='R2_PROSPECTIVE_PAPER_CYCLE')")[0];
assert(backup);
assert.match(backup,/backupCurrent\(\)/);
assert.match(backup,/verifyIndependentBackup\(saved\.digest\)/);
assert.doesNotMatch(backup,/runAuthorizedR2PaperCycle|compareAndSwap|initialize\(/);
