import snapshot from "@/data/latest-snapshot.json";
import type {AutonomySnapshot} from "@/lib/autonomy";
import {readResearchDisplayBundle,selectResearchDisplayFile} from "./research-r2-display.mjs";
import {validPublicMissionSnapshot} from "./public-mission-snapshot-runtime.mjs";
import {buildSelectedResearchDisplay} from "./research-display-response.mjs";

// A research-only selector for pages and API routes, preserving their bundled baseline
// when disabled. It never uses the old public GitHub reader.
export async function buildFoundationResearchDisplay<T>(build:(data:AutonomySnapshot)=>T,{degradeLive=false}={}){
  const bundle=await readResearchDisplayBundle('foundation');
  const selected=selectResearchDisplayFile(bundle,'latest-snapshot.json',snapshot,value=>
    validPublicMissionSnapshot(value)&&value.discoveries.every(s=>s&&typeof s.id==='string'&&typeof s.name==='string'&&
      typeof s.signal==='string'&&typeof s.source==='string'&&typeof s.category==='string'&&Number.isFinite(s.score)&&Number.isFinite(s.risk)));
  return buildSelectedResearchDisplay({bundle,source:selected.source,degradeLive,
    build:fresh=>build((fresh?selected.value:snapshot) as AutonomySnapshot),
    log:()=>console.warn('RESEARCH_FOUNDATION_DISPLAY_BUILD_FAILED')});
}
