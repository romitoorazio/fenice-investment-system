const ACTIVE=new Set(["NOT_YET_RECRUITING","RECRUITING","ENROLLING_BY_INVITATION","ACTIVE_NOT_RECRUITING"]);
const DAY_MS=86_400_000;
const LIMIT_DAYS=30;
export function selectRecentClinicalResearch(studies,now=Date.now()){
  if(!Array.isArray(studies)||!Number.isFinite(now))return [];
  const byId=new Map();
  for(const study of studies){
    const p=study?.protocolSection;
    const id=p?.identificationModule?.nctId;
    const status=p?.statusModule;
    const date=status?.lastUpdatePostDateStruct?.date;
    if(typeof id!=="string"||!/^NCT\d{8}$/.test(id)||!ACTIVE.has(status?.overallStatus)
      ||typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
    const timestamp=Date.parse(date);
    if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==date
      ||timestamp>now||now-timestamp>LIMIT_DAYS*DAY_MS)continue;
    if(byId.has(id)&&byId.get(id).date>=date)continue;
    const phases=Array.isArray(p?.designModule?.phases)?p.designModule.phases.join(", "):"";
    const title=p.identificationModule.briefTitle;
    byId.set(id,{id,title:typeof title==="string"&&title.trim()?title:id,date,overallStatus:status.overallStatus,phases});
  }
  return [...byId.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}
