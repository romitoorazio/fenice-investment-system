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
