import assert from 'node:assert/strict';
import {classifyMilanResearchDay as day,nextMilanResearchFullDay as next,MILAN_RESEARCH_CALENDAR_SOURCE} from '../lib/market/milan-research-calendar-2027.mjs';
for(const date of ['2026-12-24','2026-12-31','2027-01-01','2027-03-26','2027-03-29','2027-05-01','2027-12-25','2027-12-26'])assert.equal(day(date).session,'CLOSED',date);
for(const date of ['2026-12-29','2026-12-30','2027-01-04','2027-01-06','2027-03-25','2027-03-30','2027-06-02','2027-11-01','2027-12-08','2027-12-27','2027-12-28'])assert.equal(day(date).session,'FULL_DAY',date);
for(const date of ['2027-12-24','2027-12-31']){
  assert.equal(day(date).session,'HALF_DAY');
  assert.equal(day(date).closingTime,null);
  assert.equal(day(date).regularSessionCandidate,false);
}
assert.equal(next('2026-12-29'),'2026-12-30');
assert.equal(next('2026-12-30'),'2027-01-04');
assert.equal(next('2026-12-31'),'2027-01-04');
assert.equal(next('2027-03-25'),'2027-03-30');
assert.equal(next('2027-12-23'),'2027-12-27');
assert.equal(next('2027-12-30'),null);
for(const date of [null,'2027-02-29','2027-13-01','2027-2-02','2028-01-03','2025-12-31']){
  assert.equal(day(date).session,'UNREVIEWED');
  assert.equal(next(date),null);
}
for(const date of ['2027-01-04','2027-12-24','2027-01-01','2028-01-03']){
  const d=day(date);
  assert.equal(d.rightsApproved,false);
  assert.equal(d.liveTradingAllowed,false);
  assert.equal(d.marketProof,false);
  assert.equal(d.certificationCredit,0);
  assert.equal(d.source,MILAN_RESEARCH_CALENDAR_SOURCE);
}
console.log('PASS Milan research calendar 2026/2027 rollover, half-day and rights isolation (offline date contract only)');
