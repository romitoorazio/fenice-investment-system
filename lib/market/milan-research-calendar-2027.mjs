// Research calendar only. Official Euronext cash/derivatives holiday table,
// Milan column, reviewed 2026-12-02:
// https://www.euronext.com/en/trading/trading-hours-holidays
// The 2027 half-day closing hours are not yet established by this table.
// No market-data rights, execution eligibility, or live-session proof is implied.
import {isOneGlobalMilanRegularSessionDate2026} from './one-global-eu-delayed-eod.mjs';
export const MILAN_RESEARCH_CALENDAR_SOURCE='https://www.euronext.com/en/trading/trading-hours-holidays';
const closed2027=new Set(['2027-01-01','2027-03-26','2027-03-29']);
const half2027=new Set(['2027-12-24','2027-12-31']);
const valid=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T12:00:00Z'))&&new Date(x+'T12:00:00Z').toISOString().slice(0,10)===x;
export function classifyMilanResearchDay(date){
  const base={date,source:MILAN_RESEARCH_CALENDAR_SOURCE,marketProof:false,rightsApproved:false,certificationCredit:0,liveTradingAllowed:false};
  if(!valid(date)||!/^202[67]-/.test(date))return {...base,session:'UNREVIEWED'};
  const weekday=new Date(date+'T12:00:00Z').getUTCDay();
  if(weekday===0||weekday===6)return {...base,session:'CLOSED'};
  if(date.startsWith('2026-'))return {...base,session:isOneGlobalMilanRegularSessionDate2026(date)?'FULL_DAY':'CLOSED'};
  if(closed2027.has(date))return {...base,session:'CLOSED'};
  if(half2027.has(date))return {...base,session:'HALF_DAY',regularSessionCandidate:false,closingTime:null};
  return {...base,session:'FULL_DAY'};
}
// Strictly after a reviewed date. Never extrapolate into an unreviewed year.
// Half days cannot be passed to a regular closing-auction strategy.
export function nextMilanResearchFullDay(date){
  if(classifyMilanResearchDay(date).session==='UNREVIEWED')return null;
  const d=new Date(date+'T12:00:00Z');
  for(let i=0;i<10;i++){
    d.setUTCDate(d.getUTCDate()+1);
    const candidate=d.toISOString().slice(0,10),status=classifyMilanResearchDay(candidate).session;
    if(status==='UNREVIEWED')return null;
    if(status==='FULL_DAY')return candidate;
  }
  return null;
}
