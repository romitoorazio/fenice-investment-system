// One authoritative source-health summary, used by producer and validator.
function authorityWeight(source) {
  if (source.critical) return 3;
  if (source.authority === "central-bank" || source.authority === "regulator") return 2.5;
  if (source.authority === "institutional") return 2;
  if (source.authority === "market-data") return 1.5;
  return 1;
}
const scores={healthy:1,degraded:0.65,failed:0,unconfigured:0};
export function summarizeSourceHealth(registry,results){
  const expected=new Map(registry.sources.map(s=>[s.id,s]));
  if(!Array.isArray(results)||!expected.size||expected.size!==registry.sources.length||results.length!==expected.size)
    throw Error("SOURCE_HEALTH_INVALID");
  const seen=new Set(),summary={healthy:0,degraded:0,failed:0,unconfigured:0};
  let earned=0,possible=0,total=0,ready=0;
  const failures=[];
  for(const s of results){
    const registered=s&&expected.get(s.id);
    if(!registered||seen.has(s.id)||s.critical!==Boolean(registered.critical)||!Object.hasOwn(scores,s.status))
      throw Error("SOURCE_HEALTH_INVALID");
    seen.add(s.id);
    summary[s.status]++;
    const weight=authorityWeight(registered);
    possible+=weight;earned+=weight*scores[s.status];
    if(registered.critical){
      total++;
      if(s.status==="healthy"||s.status==="degraded")ready++;
      else failures.push(s.id);
    }
  }
  const reliabilityScore=Math.round(earned/possible*100);
  const gate=failures.length===0&&reliabilityScore>=80?"GREEN":reliabilityScore>=65?"AMBER":"RED";
  return {totalSources:results.length,summary,reliabilityScore,qualityScore:reliabilityScore,gate,institutionalGate:gate,critical:{ready,total,failures,gate}};
}

// Minimal public Foundation contract. Do not retain free-text errors,
// endpoints, response bodies, content types or credentials.
export function compactFoundationHealth(registry,results,generatedAt){
  const time=value=>{
    if(typeof value!=="string")return NaN;
    const t=Date.parse(value);
    return Number.isFinite(t)&&new Date(t).toISOString()===value?t:NaN;
  };
  const at=time(generatedAt);
  if(!Number.isFinite(at))throw Error("SOURCE_HEALTH_INVALID");
  const summary=summarizeSourceHealth(registry,results);
  const byId=new Map(registry.sources.map(s=>[s.id,s]));
  const sources=results.map(s=>{
    const ref=byId.get(s.id);
    if(s.checkedAt!==generatedAt||typeof s.stale!=="boolean")throw Error("SOURCE_HEALTH_INVALID");
    const last=time(s.lastSuccessfulAt);
    const ready=s.status==="healthy"||s.status==="degraded";
    if(ready){
      if(!Number.isFinite(last)||last>at)throw Error("SOURCE_HEALTH_INVALID");
      if(s.stale){
        if(s.status!=="degraded"||at-last>(ref.critical?24:72)*3600000)throw Error("SOURCE_HEALTH_INVALID");
      }else if(last!==at)throw Error("SOURCE_HEALTH_INVALID");
    }else if(s.stale||s.lastSuccessfulAt!=null)throw Error("SOURCE_HEALTH_INVALID");
    return {id:ref.id,name:ref.name,category:ref.category,authority:ref.authority,regions:ref.regions,
      critical:Boolean(ref.critical),status:s.status,checkedAt:generatedAt,stale:s.stale,
      ...(ready?{lastSuccessfulAt:s.lastSuccessfulAt}:{}),
      ...(s.stale?{staleAgeMinutes:Math.round((at-last)/60000)}:{}),
      detail:s.stale?"Ultimo esito valido conservato; dato non nuovo.":({healthy:"Controllo fonte riuscito.",degraded:"Controllo fonte parziale.",failed:"Controllo fonte non riuscito.",unconfigured:"Fonte non configurata."})[s.status]};
  });
  return {version:registry.version,generatedAt,...summary,sources};
}
