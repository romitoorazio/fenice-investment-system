import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assessEuropeProviderObservationWindow as check} from "./check-world-europe-provider-window.mjs";

const c=(nowIso,schedule="37 8 * * 1-5",eventName="schedule")=>
  check({nowIso,schedule,eventName});
const winter=c("2026-11-12T08:44:00.000Z");
assert.equal(winter.allowed,true);
assert.equal(winter.delayMinutes,7);
assert.match(winter.romeLocalSchedule,/09:37$/);
assert.equal(winter.authoritativeExchangeProof,false);
assert.equal(winter.sourceRightsCertified,false);
assert.equal(winter.paperAuthorizationGranted,false);
assert.equal(c("2026-07-10T07:44:00.000Z","37 7 * * 1-5").allowed,true,
  "summer 09:37 Rome requires 07:37 UTC");
assert.equal(c("2026-11-12T07:44:00.000Z","37 7 * * 1-5").allowed,false,
  "summer cron during winter is not an exchange-opening window");
assert.equal(c("2026-07-10T08:44:00.000Z").allowed,false,
  "winter cron in summer must not assert a timely European opening");
assert.equal(c("2026-11-12T09:08:00.000Z").status,"MISSED_DIAGNOSTIC_WINDOW");
assert.equal(c("2026-11-14T08:44:00.000Z").allowed,false,"weekends fail closed");
assert.equal(c("2026-11-12T08:44:00.000Z","37 8 * * 1-5","workflow_run").allowed,false);
assert.equal(c("2026-11-12T08:44:00.000Z","0 8 * * 1-5").allowed,false);
assert.equal(c("not-a-time").status,"INVALID_CLOCK");
assert.equal(c("2026-11-12T08:36:00.000Z").allowed,false,"early runs do not claim a session");
const workflow=readFileSync(".github/workflows/world-v7-provider-observation.yml","utf8");
assert.match(workflow,/37 7 \* \* 1-5/);
assert.match(workflow,/37 8 \* \* 1-5/);
assert.match(workflow,/check-world-europe-provider-window\.mjs/);
assert.match(workflow,/steps\.window\.outputs\.allowed == 'true'/);
assert.match(workflow,/XMIL XETR/);
assert.match(workflow,/world-v7-observation-\$MIC\.json/);
assert.match(workflow,/paperReady!==false/);
assert.match(workflow,/quoteFamiliesApproved!==0/);
assert.match(workflow,/liveTradingAllowed!==false/);
assert.match(workflow,/privatePricePublished!==false/);
console.log("PASS EUROPE OPEN diagnostics CET/CEST, 2 venues / 6 credit budget, no fabricated market rights, no PAPER/LIVE");

assert.doesNotMatch(workflow,/git push\s+\S+\s+["\']?(?:HEAD:)?(?:refs\/heads\/)?main\b/,"protected main must never be directly written");
assert.match(workflow,/STALE_PROVIDER_OBSERVATION/);
assert.match(workflow,/Math\.max\(\.\.\.times\)/);
assert.match(workflow,/baseSha256:hash/);
assert.match(workflow,/certificationCredit:0/);
assert.match(workflow,/git show ":\$file" \| cmp - "\$archive\/\$file"/);
assert.match(workflow,/git push origin "HEAD:refs\/heads\/\$branch"/);
const publication=workflow.split("Stage unique branch for independently reviewed data-only PR")[1];
assert.ok(publication);
assert.match(publication,/remote_refs="\$\(git ls-remote origin "refs\/heads\/\$branch"\)"\s+test -z "\$remote_refs"/);
const stale=publication.match(/if \[ "\$\(git rev-parse origin\/main\)" != "\$base" \]; then([\s\S]*?)\n\s*fi/);
assert.ok(stale);
assert.match(stale[1],/PROVIDER_HANDOFF_STALE_AFTER_PUSH[\s\S]*exit 1/);
assert.doesNotMatch(stale[1],/PROVIDER_PROTECTED_PUBLICATION_PENDING|PROVIDER_HANDOFF_BRANCH/,"quarantined branches are not eligible publication candidates");
assert.match(publication.slice(publication.indexOf(stale[0])+stale[0].length),/PROVIDER_HANDOFF_BRANCH[\s\S]*PROVIDER_PROTECTED_PUBLICATION_PENDING[\s\S]*exit 1/);
assert.ok(workflow.indexOf("Retain merged provider handoff before protected publication") < workflow.indexOf('git push origin "HEAD:refs/heads/$branch"'));
console.log("PASS protected European diagnostic handoff contract");
