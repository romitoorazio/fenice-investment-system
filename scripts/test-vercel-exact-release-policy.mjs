import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/vercel-deploy.yml",import.meta.url),"utf8");
const vercelConfig = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
// Prevent bot data-only commits from creating Vercel Git auto-deployments.
// The existing exact-SHA API workflow still refreshes production daily.
// PR previews remain enabled because only main is excluded.
assert.equal(vercelConfig.git?.deploymentEnabled?.main, false,
  "Git auto-deploy from main must be disabled to prevent Vercel Hobby quota flood");
assert.equal(vercelConfig.git?.deploymentEnabled?.preview, undefined,
  "Do not disable PR previews by accident");
assert.equal(vercelConfig.commandForIgnoringBuildStep, undefined,
  "Ignored builds still consume deployment quota and do not solve the root cause");
const yaml = workflow.split("\npermissions:")[0];
assert.ok(yaml.includes('cron: "41 22 * * *"'), "Only one daily controlled opportunity");
assert.ok(yaml.includes('".ops/vercel-deploy-request.json"'), "Keep explicitly guarded operator request");
assert.ok(yaml.includes("workflow_dispatch:"), "Preserve safe manual dry-run");
assert.ok(workflow.includes('Manual dispatch is dry-run only'), "No unguarded manual production deploy");
assert.ok(workflow.includes('if [[ "$GITHUB_REF_NAME" != "main" ]]'), "Reject wrong branch");
assert.ok(workflow.includes('ref: "main",\n                sha: $sha'), "Require exact Git commit SHA in gitSource");
assert.ok(workflow.includes('commitSha: $sha'), "Metadata must correspond to source SHA");
assert.ok(!workflow.includes("withLatestCommit:"), "Never override exact Git SHA with latest");
assert.ok(workflow.includes("Skip duplicate production deployment for an already READY commit"));
assert.ok(workflow.includes('select(.state == "READY" and .meta.githubCommitSha == $sha)'));
assert.ok(workflow.includes('steps.duplicate.outputs.deploy == \'true\''), "Skip duplicates downstream");
assert.ok(workflow.includes('Missing GitHub Actions secret VERCEL_TOKEN'), "Fail closed if missing token");
assert.ok(workflow.includes("unexpected Vercel project"), "Strict target identity expected");
assert.ok(workflow.includes('.cleanupOriginalEodRecoveryEnv == true'), 'Obsolete input removal needs explicit scoped release request');
assert.ok(workflow.includes('node scripts/cleanup-one-global-recovery-env.mjs'));
assert.ok(workflow.indexOf('node scripts/cleanup-one-global-recovery-env.mjs')
  <workflow.indexOf('Create exact Fenice production deployment'), 'Remove obsolete input before the new env snapshot');
assert.ok(workflow.includes('Deployment entered terminal failure state'), "Runtime build failure remains fatal");
assert.ok(workflow.includes("Production alias did not move to expected deployment"), "Don't falsely claim production success");
assert.ok(workflow.includes("VERCEL_PROJECT_ID: prj_KuTRkfN5G5cSMkqOaH5xlEV1K5By"));
assert.ok(workflow.includes("VERCEL_TEAM_ID: team_qi2mFTw4tEjq6x5zWqDyjNDP"));
assert.ok(workflow.includes("VERCEL_PRODUCTION_ALIAS: fenice-investment-system.vercel.app"));
assert.ok(workflow.includes("/api/brokers/status"),"Smoke test must exercise current broker endpoint");
assert.ok(workflow.includes('.purpose == "RESEARCH_ONLY"'));
assert.ok(workflow.includes(".brokerOrderSubmissionEnabled == false"));
assert.ok(workflow.includes(".liveTradingReleased == false"));
assert.ok(!workflow.includes("Broker scelto: Directa SIM"),"Obsolete homepage copy may not block a successful deployment");
// Scheduling/launch may not change frozen CI or PAPER policy.
const paper = JSON.parse(await readFile(new URL("../data/paper-validation-campaign.json",import.meta.url),"utf8"));
assert.equal(paper.liveTradingAllowed,false);
assert.equal(paper.baselineFingerprint.complete,true);
assert.equal(paper.baselineFingerprint.files.includes(".github/workflows/vercel-deploy.yml"),false);
assert.ok(workflow.includes("execute=false"),"Dryrun control retained");
assert.match(workflow, /for attempt in \$\(seq 1 24\)/, "guarded release must wait for same-SHA CI");
assert.match(workflow, /sleep 20/, "CI wait must be bounded");
assert.match(workflow, /node scripts\/release-checks-failed\.mjs/, "failed required CI checks stop the wait");
assert.match(workflow, /authorized=false/, "timeout must fail closed");
// CI verifier requires every required check for the exact deployed SHA;
// path-filtered safety workflows must also run when a guarded release is requested.
for (const path of [
  ".github/workflows/directa-service-continuity.yml",
  ".github/workflows/paper-owner-continuity-advisory.yml",
  ".github/workflows/global-market-session-safety.yml",
  ".github/workflows/one-global-eod-private-paper.yml",
]) {
  const source = await readFile(new URL("../" + path, import.meta.url), "utf8");
  const prPaths = source.split("  pull_request:")[1]?.split("\n  push:")[0];
  assert.ok(prPaths?.includes('".ops/vercel-deploy-request.json"'),
    path + " must validate the guarded release request before merge");
  const pushPaths = source.split("  push:")[1]?.split("\n  workflow_dispatch:")[0];
  assert.ok(pushPaths?.includes('".ops/vercel-deploy-request.json"'),
    path + " must produce same-SHA required check on requested main release");
  assert.ok(pushPaths?.includes('".github/workflows/vercel-deploy.yml"'),
    path + " must produce same-SHA required check when the release guard changes");
}
// Check-runs are keyed by job name: a research publication failure must
// not masquerade as the required Production CI quality job.
const productionCI = await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
const researchQuality = await readFile(new URL("../.github/workflows/intelligence-quality.yml", import.meta.url), "utf8");
assert.match(productionCI, /^  quality:$/m);
assert.doesNotMatch(researchQuality, /^  quality:$/m);
assert.match(researchQuality, /^  intelligence-quality-refresh:$/m);
console.log("Fenice exact-SHA daily production deployment contract: PASS");
