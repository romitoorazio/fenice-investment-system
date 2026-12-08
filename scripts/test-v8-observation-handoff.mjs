import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {checkV8ObservationHandoff} from "./check-v8-observation-handoff.mjs";

const load = name => JSON.parse(readFileSync(new URL("../data/" + name + ".json", import.meta.url)));
const approval = load("paper-v8-technical-approval");
const days = load("paper-v8-technical-days");
const samples = load("paper-v8-technical-samples");
const lab = load("paper-execution-lab-ledger");
const now = days.records.at(-1).observedAt;
const before = {days: {...days, records: days.records.slice(0, -1)}, samples, lab};
const after = {
  days, samples, lab, labReport: load("paper-execution-lab-report"),
  status: {...load("paper-v8-technical-status"), generatedAt: now, newValidDay: true,
    validDays: days.records.length, validTechnicalSamples: samples.events.length},
};
const input = {before, after, approval, now};
checkV8ObservationHandoff(input);
assert.throws(() => checkV8ObservationHandoff({...input, before: {...before, days}}), /DAY_HISTORY_CHANGED/);
const changed = structuredClone(after);
changed.days.records[0].proof.fx.rate += 1;
assert.throws(() => checkV8ObservationHandoff({...input, after: changed}), /DAY_HISTORY_CHANGED/);
const changedSamples = {...after, samples: {...samples, events: samples.events.slice(1)}};
assert.throws(() => checkV8ObservationHandoff({...input, after: changedSamples}), /SAMPLE_HISTORY_CHANGED/);
assert.throws(() => checkV8ObservationHandoff({...input, now: new Date(Date.parse(now) + 120_001).toISOString()}),
  /OBSERVATION_NOT_CURRENT/);
assert.throws(() => checkV8ObservationHandoff({...input, after: {...after, status: {...after.status, liveTradingAllowed: true}}}),
  /REPORT_INCONSISTENT/);
console.log("V8 handoff admits a same-session append and rejects duplicates, edited history and stale or unsafe records. Offline replay only.");
