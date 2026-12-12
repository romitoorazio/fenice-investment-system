import {selectResearchDisplayFile} from './research-r2-display.mjs';
export const DISPLAY_FALLBACK_WARNING='Snapshot incorporato: aggiornamento della ricerca non disponibile o non utilizzabile.';
export function selectTerminalDisplayPair(bundle,terminal,alerts){
  const t=selectResearchDisplayFile(bundle,'terminal-intelligence.json',terminal,value=>
    Array.isArray(value.assets)&&Array.isArray(value.portfolio)&&Number.isFinite(value.dataQuality)&&
    value.assets.every(a=>a&&typeof a.technical==='object'&&a.technical&&typeof a.valuation==='object'&&a.valuation));
  const a=selectResearchDisplayFile(bundle,'terminal-alerts.json',alerts,value=>
    Array.isArray(value.alerts)&&value.alerts.every(row=>row&&typeof row.id==='string'&&typeof row.title==='string'));
  return t.source==='R2_RESEARCH'&&a.source==='R2_RESEARCH'
    ?{terminal:t.value,alerts:a.value,source:'R2_RESEARCH'}
    :{terminal,alerts,source:'BUNDLED'};
}
export function buildSelectedResearchDisplay({bundle,source,build,log=()=>{},degradeLive=false}){
  let report;
  try{report=build(source==='R2_RESEARCH');}
  catch(error){
    if(source!=='R2_RESEARCH')throw error;
    log();source='BUNDLED';report=build(false);
  }
  if(source==='BUNDLED'&&bundle.reason!=='DISABLED'){
    report={...report,warnings:[...new Set([...(report.warnings??[]),DISPLAY_FALLBACK_WARNING])]};
    if(degradeLive&&report.mode==='live')report.mode='partial';
  }
  return {report,source};
}
export function researchDisplayResponse(report,source,status=200){
  return Response.json(report,{status,headers:{'x-fenice-research-source':source,'cache-control':'no-store, max-age=0'}});
}
