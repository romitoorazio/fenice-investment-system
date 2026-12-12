import {selectResearchDisplayFile} from './research-r2-display.mjs';
export const DISPLAY_FALLBACK_WARNING='Snapshot incorporato: aggiornamento della ricerca non disponibile o non utilizzabile.';
export function selectTerminalDisplayPair(bundle,terminal,alerts){
  const t=selectResearchDisplayFile(bundle,'terminal-intelligence.json',terminal,value=>
    Array.isArray(value.assets)&&Array.isArray(value.portfolio)&&Number.isFinite(value.dataQuality)&&
    value.assets.every(a=>a&&typeof a.technical==='object'&&a.technical&&typeof a.valuation==='object'&&a.valuation));
  const a=selectResearchDisplayFile(bundle,'terminal-alerts.json',alerts,value=>
    Number.isSafeInteger(value.version)&&value.version>=0&&Array.isArray(value.alerts)&&value.alerts.every(row=>
      row&&typeof row.id==='string'&&row.id.length>0&&typeof row.title==='string'&&typeof row.detail==='string'&&
      typeof row.generatedAt==='string'&&Number.isFinite(Date.parse(row.generatedAt))&&Date.parse(row.generatedAt)<=Date.parse(value.generatedAt)&&
      ['informazione','attenzione','critico'].includes(row.severity)&&
      ['decisione','segnale','punteggio','prezzo','freschezza','rischio'].includes(row.type)&&
      (row.symbol===undefined||typeof row.symbol==='string')&&
      [row.previous,row.current].every(x=>x===undefined||typeof x==='string'||Number.isFinite(x))));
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

// DCF must consume the exact Foundation digest verified by the Terminal reader.
export function selectDcfDisplayPair(foundationBundle,terminalBundle,fundamental,terminal){
  const f=selectResearchDisplayFile(foundationBundle,'fundamental-research.json',fundamental,value=>
    Array.isArray(value.companies)&&value.companies.every(c=>c&&typeof c.symbol==='string'&&c.financials&&c.scores));
  const t=selectResearchDisplayFile(terminalBundle,'terminal-intelligence.json',terminal,value=>
    Array.isArray(value.assets)&&value.assets.every(a=>a&&typeof a.symbol==='string'&&a.technical));
  return f.source==='R2_RESEARCH'&&t.source==='R2_RESEARCH'&&
    /^[a-f0-9]{64}$/.test(foundationBundle.digest??'')&&foundationBundle.digest===terminalBundle.foundationDigest
    ?{fundamental:f.value,terminal:t.value,source:'R2_RESEARCH'}
    :{fundamental,terminal,source:'BUNDLED'};
}
