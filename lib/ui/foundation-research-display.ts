import snapshot from "@/data/latest-snapshot.json";
import globalHealth from "@/data/global-source-health.json";
import legacyHealth from "@/data/source-health.json";
import type {AutonomySnapshot} from "@/lib/autonomy";
import {readResearchDisplayBundle,selectResearchDisplayFile,type ResearchDisplayBundle} from "./research-r2-display.mjs";
import {validPublicMissionSnapshot} from "./public-mission-snapshot-runtime.mjs";
import {buildSelectedResearchDisplay} from "./research-display-response.mjs";

// A research-only selector for pages and API routes, preserving their bundled baseline
// when disabled. It never uses the old public GitHub reader.
export function selectFoundationSourceDisplay(bundle:ResearchDisplayBundle){
  const validSources=(report:{sources:unknown})=>Array.isArray(report.sources)&&
    report.sources.every(source=>source&&typeof source.id==="string"&&typeof source.status==="string"&&typeof source.checkedAt==="string");
  return {
    legacy:selectResearchDisplayFile(bundle,'source-health.json',legacyHealth,validSources),
    global:selectResearchDisplayFile(bundle,'global-source-health.json',globalHealth,report=>
      validSources(report)&&typeof report.gate==="string"&&Number.isFinite(report.summary?.healthy)),
  };
}

export async function buildFoundationResearchDisplay<T>(build:(data:AutonomySnapshot,bundle?:ResearchDisplayBundle)=>T,{degradeLive=false}={}){
  const bundle=await readResearchDisplayBundle('foundation');
  const selected=selectResearchDisplayFile(bundle,'latest-snapshot.json',snapshot,value=>
    validPublicMissionSnapshot(value)&&value.discoveries.every(s=>s&&typeof s.id==='string'&&typeof s.name==='string'&&
      typeof s.signal==='string'&&typeof s.source==='string'&&typeof s.category==='string'&&Number.isFinite(s.score)&&Number.isFinite(s.risk)));
  return buildSelectedResearchDisplay({bundle,source:selected.source,degradeLive,
    build:fresh=>build((fresh?selected.value:snapshot) as AutonomySnapshot,fresh?bundle:undefined),
    log:()=>console.warn('RESEARCH_FOUNDATION_DISPLAY_BUILD_FAILED')});
}
