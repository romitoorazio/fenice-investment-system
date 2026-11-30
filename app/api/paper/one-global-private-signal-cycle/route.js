/** Fixed trusted workflow only. Never accepts journals, source data, consent or orders. */
import {authorizeOneGlobalCloudWorkflow} from '../../../../lib/trading/one-global-cloud-workflow-auth.mjs';
import {createVercelPrivateEodBlobStore} from '../../../../lib/trading/one-global-vercel-private-blob-store.mjs';
import {inspectOneGlobalPrivateEodCloudStatus} from '../../../../lib/trading/one-global-cloud-private-status.mjs';
import {publicOneGlobalJournalReadOnlySummary} from '../../../../lib/trading/one-global-cloud-journal-readonly-summary.mjs';
import {pinOneGlobalRecoveredOriginalStore} from '../../../../lib/trading/one-global-cloud-prospective-cycle.mjs';
import {runOneGlobalCloudPaperCycle} from '../../../../lib/trading/one-global-cloud-paper-cycle.mjs';
import {auditOneGlobalFirstPrivateFill} from '../../../../lib/trading/one-global-private-forensic-audit.mjs';
import {publicOneGlobalFirstFillForensicSummary,publicOneGlobalSecondFillForensicSummary,publicOneGlobalLatestFillForensicSummary,classifyOriginalCycleFailureReason} from '../../../../lib/trading/one-global-cloud-cycle-report.mjs';
import {fetchOneGlobalCloudDualEod} from '../../../../lib/market/one-global-cloud-dual-eod-fetch.mjs';
import {inspectOneGlobalCloudSourceAccess} from '../../../../lib/trading/one-global-cloud-source-access.mjs';
import {alpacaSipCredentialsPresent} from '../../../../lib/market/one-global-alpaca-sip-eod.mjs';
import {createProspectiveR2PaperStore,createR2WorldResearchArchive} from '../../../../lib/trading/one-global-r2-prospective-paper-store.mjs';
import {inspectOneGlobalEuSourceAccess} from '../../../../lib/trading/one-global-cloud-eu-prospective-cycle.mjs';
import {runR2EuSourcePreflight,runR2UsSourcePreflight,runAuthorizedR2PaperCycle} from '../../../../lib/trading/one-global-r2-paper-control.mjs';
import {readLatestWorldTerminal} from '../../../../lib/ui/one-global-world-radar-runtime.mjs';
import {runScheduledWorldResearch} from '@/lib/ai/fenice-scheduled-world-research';
import {reserveProductionAiBudget,inspectProductionAiReadiness} from '@/lib/ai/fenice-budget-blob';
import {getFeniceAnalystContext} from '@/lib/ui/fenice-analyst-context';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=60;
const headers={'Cache-Control':'private, no-store, max-age=0',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'X-Robots-Tag':'noindex, nofollow'};
const json=(state,status)=>Response.json({state,paperFillsCreated:0,
  certifiedTrades:0,phase9Credit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false},{status,headers});
export async function POST(request){
  if(process.env.VERCEL_ENV!=='production')return json('PRODUCTION_ONLY',403);
  const auth=request.headers.get('authorization');
  try{
    await authorizeOneGlobalCloudWorkflow({token:auth?.startsWith('Bearer ')?auth.slice(7):null});
  }catch{return json('TRUSTED_WORKFLOW_AUTH_REQUIRED',401);}
  let originalFailureStage=null;
  try{
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json'
      ||Number(request.headers.get('content-length')||0)>80)return json('CYCLE_REQUEST_INVALID',400);
    const text=await request.text();if(text.length>80)return json('CYCLE_REQUEST_INVALID',400);
    const input=JSON.parse(text);
    if(!input||Object.keys(input).length!==1
      ||!['R2_PROSPECTIVE_PAPER_CYCLE','R2_PROSPECTIVE_BACKUP','R2_EU_SOURCE_PREFLIGHT','R2_US_SOURCE_PREFLIGHT','R2_AI_WORLD_RESEARCH','R2_AI_BUDGET_PREFLIGHT','RESEARCH_SIGNAL_CYCLE','AUDIT_FIRST_FILL_READ_ONLY','AUDIT_SECOND_FILL_READ_ONLY','AUDIT_LATEST_FILL_READ_ONLY',
        'AUDIT_JOURNAL_STATUS_READ_ONLY'].includes(input.action))
      return json('CYCLE_REQUEST_INVALID',400);
    if(input.action==='R2_AI_BUDGET_PREFLIGHT'){
      return Response.json(await inspectProductionAiReadiness(Date.now()),{headers});
    }
    if(input.action==='R2_AI_WORLD_RESEARCH'){
      try{
        const report=await runScheduledWorldResearch({
          archive:createR2WorldResearchArchive(),now:Date.now(),env:process.env,
          loadTerminal:readLatestWorldTerminal,loadContext:getFeniceAnalystContext,
          reserveBudget:(cents)=>reserveProductionAiBudget(Date.now(),cents),
        });
        return Response.json(report,{headers});
      }catch{return json('WORLD_AI_RESEARCH_NOT_CONFIRMED',409);}
    }
    if(input.action==='R2_US_SOURCE_PREFLIGHT'){
      try{
        return Response.json(await runR2UsSourcePreflight({storage:createProspectiveR2PaperStore()}),{headers});
      }catch{return json('R2_US_PREFLIGHT_NOT_CONFIRMED',409);}
    }
    if(input.action==='R2_EU_SOURCE_PREFLIGHT'){
      try{
        const report=await runR2EuSourcePreflight({storage:createProspectiveR2PaperStore(),qualify:inspectOneGlobalEuSourceAccess});
        return Response.json(report,{headers});
      }catch{return json('R2_EU_PREFLIGHT_NOT_CONFIRMED',409);}
    }
    // Same protected main-workflow identity; backup never invokes the engine.
    if(input.action==='R2_PROSPECTIVE_BACKUP'){
      try{
        const storage=createProspectiveR2PaperStore();
        const saved=await storage.backupCurrent();
        const restored=await storage.verifyIndependentBackup(saved.digest);
        if(saved.verified!==true||restored.verified!==true||saved.eventCount!==restored.eventCount
          ||saved.startedAt!==restored.startedAt||saved.backupAccountSeparated!==restored.backupAccountSeparated)
          return json('R2_AUTOMATIC_BACKUP_NOT_CONFIRMED',409);
        return json('R2_AUTOMATIC_BACKUP_VERIFIED',200);
      }catch{return json('R2_AUTOMATIC_BACKUP_NOT_CONFIRMED',409);}
    }
    if(input.action==='R2_PROSPECTIVE_PAPER_CYCLE'){
      try{
        const report=await runAuthorizedR2PaperCycle({storage:createProspectiveR2PaperStore(),collect:fetchOneGlobalCloudDualEod,
          readWorldTerminal:readLatestWorldTerminal});
        return Response.json(report,{headers});
      }catch{return Response.json({state:'R2_PROSPECTIVE_CYCLE_RECHECK_REQUIRED',paperFillsCreated:null,
        certifiedTrades:0,phase9Credit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false},{status:409,headers});}
    }
    originalFailureStage='ORIGINAL_STORE_INIT';
    const originalStore=await createVercelPrivateEodBlobStore();
    originalFailureStage='ORIGINAL_STORE_PIN';
    const storage=pinOneGlobalRecoveredOriginalStore(originalStore);
    if(input.action==='AUDIT_JOURNAL_STATUS_READ_ONLY'){
      originalFailureStage='ORIGINAL_JOURNAL_STATUS';
      // The signed status action replays the pinned original without requiring
      // a CAS version. The versioned storage remains mandatory for writers.
      const readOnly=pinOneGlobalRecoveredOriginalStore({
        privateAccess:originalStore.privateAccess,durable:originalStore.durable,
        async read(){
          const snapshot=await originalStore.readStatusSnapshot();
          return snapshot===null?null:{body:snapshot.body,etag:snapshot.representationEtag};
        },
      });
      const status=await inspectOneGlobalPrivateEodCloudStatus({storage:readOnly});
      return Response.json(publicOneGlobalJournalReadOnlySummary(status),{headers});
    }
    if(input.action==='AUDIT_FIRST_FILL_READ_ONLY'){
      originalFailureStage='ORIGINAL_FORENSIC_AUDIT';
      // Trusted workflow identity already passed the existing OIDC guard.
      // Read private originals; return only a strict, hash-free attestation.
      const audit=await auditOneGlobalFirstPrivateFill({storage});
      return Response.json(publicOneGlobalFirstFillForensicSummary(audit),{headers});
    }
    if(input.action==='AUDIT_SECOND_FILL_READ_ONLY'){
      originalFailureStage='ORIGINAL_FORENSIC_AUDIT';
      // Static OIDC-scoped read-only action; no user-provided ordinal, inputs or writes.
      const audit=await auditOneGlobalFirstPrivateFill({storage,fillOrdinal:2});
      return Response.json(publicOneGlobalSecondFillForensicSummary(audit),{headers});
    }
    if(input.action==='AUDIT_LATEST_FILL_READ_ONLY'){
      originalFailureStage='ORIGINAL_FORENSIC_AUDIT';
      const audit=await auditOneGlobalFirstPrivateFill({storage,fillOrdinal:'latest'});
      return Response.json(publicOneGlobalLatestFillForensicSummary(audit),{headers});
    }
    originalFailureStage='ORIGINAL_PAPER_CYCLE';
    const report=await runOneGlobalCloudPaperCycle({storage,collect:fetchOneGlobalCloudDualEod,checkSourceAccess:inspectOneGlobalCloudSourceAccess,
      onOriginalStage:stage=>{originalFailureStage=stage;}});
    originalFailureStage='ORIGINAL_REPORT_RESPONSE';
    return Response.json({...report,providerConfiguration:{
      alphaVantageKeyPresent:Boolean(process.env.ALPHA_VANTAGE_API_KEY),
      alpacaSipKeyPresent:alpacaSipCredentialsPresent(),
      eodhdPersonalKeyPresent:Boolean(process.env.EODHD_API_TOKEN),
      twelveDataKeyPresent:Boolean(process.env.TWELVE_DATA_API_KEY||process.env.TWELVEDATA_API_KEY),
    }},{headers});
  }catch(error){
    // Error bodies and hashes from providers/Blob never enter response/logs.
    return Response.json({state:'PRIVATE_CYCLE_BLOCKED_RECHECK_ORIGINAL',
      ...(originalFailureStage===null?{}:{failureStage:originalFailureStage,
        failureReason:classifyOriginalCycleFailureReason(error)}),paperFillsCreated:null,
      certifiedTrades:0,phase9Credit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false},{status:409,headers});
  }
}
