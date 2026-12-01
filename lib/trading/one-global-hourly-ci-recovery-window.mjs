/**
 * Bounded, read-only preflight for ONE GLOBAL's existing scheduled backups.
 *
 * A trusted completed scheduled job can recover a missing GitHub EOD cron
 * only during EXISTING Milan/New York post-close research windows.
 * This is not exchange-session, owner, source, price, trade or PAPER proof.
 */
import {isOneGlobalMilanRegularSessionDate2026} from '../market/one-global-eu-delayed-eod.mjs';
import {privateEodNewYorkClock} from './one-global-private-eod-autopilot.mjs';

const existingUpstreams=new Set(['Fenice Production Deploy','Fenice World V7 EOD Research']);
// These jobs already run on separate published schedules. They are not new
// market-data providers or alternative owners of the original private journal.
const scheduledRecoveryUpstreams=new Set([
  'Fenice Production CI','Fenice Foundation',
  'Fenice ONE GLOBAL — Unified PAPER Evidence',
  'Fenice World Market Collection',
]);
function romeClock(nowIso){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
    timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',
    weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }).formatToParts(new Date(nowIso)).map(row=>[row.type,row.value]));
  return {date:[p.year,p.month,p.day].join('-'),minute:Number(p.hour)*60+Number(p.minute)};
}
export function assessOneGlobalHourlyCiRecovery({
  nowIso,workflowEvent,upstreamName='',upstreamEvent='',terminalPublicationVerified=false
}={}){
  if(typeof nowIso!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(nowIso)
    ||!Number.isFinite(Date.parse(nowIso))||new Date(nowIso).toISOString()!==nowIso)
    throw Error('ONE_GLOBAL_HOURLY_CI_CLOCK_INVALID');
  if(['schedule','workflow_dispatch'].includes(workflowEvent))
    return {shouldInvoke:true,reason:'ORIGINAL_TRUSTED_TRIGGER',isExchangeProof:false};
  if(workflowEvent!=='workflow_run')
    return {shouldInvoke:false,reason:'UNEXPECTED_EVENT_REJECTED',isExchangeProof:false};
  if(existingUpstreams.has(upstreamName))
    return {shouldInvoke:true,reason:'PREEXISTING_TRUSTED_FALLBACK',isExchangeProof:false};
  // Terminal is a downstream workflow_run, not a scheduled producer itself.
  // Only an independently checked successful scheduled-Foundation publication
  // may recover R2, and only within the pre-existing Milan window.
  if(upstreamName==='Fenice World Terminal'){
    if(upstreamEvent!=='workflow_run'||terminalPublicationVerified!==true)
      return {shouldInvoke:false,reason:'UNTRUSTED_TERMINAL_PUBLICATION',isExchangeProof:false};
    const eu=romeClock(nowIso);
    const allowed=isOneGlobalMilanRegularSessionDate2026(eu.date)
      &&eu.minute>=18*60&&eu.minute<=21*60;
    return {shouldInvoke:allowed,reason:allowed?'EU_TERMINAL_PUBLICATION_RECOVERY':'OUTSIDE_EXISTING_POSTCLOSE_WINDOWS',isExchangeProof:false};
  }
  if(!scheduledRecoveryUpstreams.has(upstreamName)||upstreamEvent!=='schedule')
    return {shouldInvoke:false,reason:'UNTRUSTED_CI_TRIGGER_REJECTED',isExchangeProof:false};
  const eu=romeClock(nowIso),ny=privateEodNewYorkClock(nowIso);
  const euAllowed=isOneGlobalMilanRegularSessionDate2026(eu.date)
    &&eu.minute>=18*60&&eu.minute<=21*60;
  const usAllowed=!['Sat','Sun'].includes(ny.weekday)
    &&ny.minute>=16*60+35&&ny.minute<=18*60+55;
  return {shouldInvoke:euAllowed||usAllowed,
    reason:euAllowed?'EU_POSTCLOSE_RECOVERY_WINDOW':usAllowed?'US_POSTCLOSE_RECOVERY_WINDOW'
      :'OUTSIDE_EXISTING_POSTCLOSE_WINDOWS',isExchangeProof:false};
}

// Diagnostic classification only. Never used to authorize PAPER or prove autonomy.
export function describePaperTrigger({workflowEvent,upstreamName='',upstreamEvent='',terminalPublicationVerified=false,runAttempt}={}){
  const validAttempt=typeof runAttempt==='string'&&/^[1-9]\d*$/.test(runAttempt)&&Number.isSafeInteger(Number(runAttempt));
  const attempt=validAttempt?Number(runAttempt):null;
  let triggerOrigin='UNRECOGNIZED';
  if(workflowEvent==='schedule')triggerOrigin='DIRECT_CRON';
  else if(workflowEvent==='workflow_dispatch')triggerOrigin='MANUAL_DISPATCH';
  else if(workflowEvent==='workflow_run'){
    if(upstreamName==='Fenice Production Deploy')triggerOrigin='DEPLOYMENT_FALLBACK';
    else if(upstreamName==='Fenice World Terminal')triggerOrigin=upstreamEvent==='workflow_run'&&terminalPublicationVerified===true?'VERIFIED_TERMINAL_RECOVERY':'UNVERIFIED_TERMINAL_RECOVERY';
    else if(['Fenice Production CI','Fenice Foundation','Fenice ONE GLOBAL — Unified PAPER Evidence','Fenice World Market Collection','Fenice World V7 EOD Research'].includes(upstreamName)){
      triggerOrigin=upstreamEvent==='schedule'?'SCHEDULED_UPSTREAM_RECOVERY':'NON_SCHEDULED_UPSTREAM_FALLBACK';
    }
  }
  return {triggerOrigin,runAttempt:attempt,attemptKind:attempt===null?'UNKNOWN':attempt===1?'FIRST_ATTEMPT':'RERUN',upstreamAttemptVerified:false,provesAutonomy:false};
}
