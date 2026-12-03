"use client";
import {useCallback,useEffect,useState} from "react";
import FenicePrivateOwnerLogin from "./FenicePrivateOwnerLogin";

type Lead={listing:string,observedAt:string,sourceCount:number};
type Report={state:string,archivedReports?:number,leads?:Lead[]};
const italianTime=new Intl.DateTimeFormat("it-IT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Rome"});

export default function FeniceRadarResearchLeads(){
  const [report,setReport]=useState<Report>({state:"IDLE"});
  const refresh=useCallback(async(signal?:AbortSignal)=>{
    setReport({state:"LOADING"});
    try{
      const response=await fetch("/api/research/private-radar-leads",{credentials:"same-origin",cache:"no-store",signal});
      if(response.status===401){setReport({state:"OWNER_AUTH_REQUIRED"});return;}
      if(!response.ok)throw Error("RADAR_UNAVAILABLE");
      setReport(await response.json() as Report);
    }catch{if(!signal?.aborted)setReport({state:"UNAVAILABLE"});}
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>{void refresh(controller.signal);},0);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[refresh]);
  return <section className="rounded-2xl border border-cyan-300/25 bg-cyan-400/5 p-4">
    <h2 className="font-bold">Candidati dalla ricerca IA</h2>
    <p className="mt-1 text-sm text-slate-300">Spunti da verificare nel radar. Non sono raccomandazioni né segnali PAPER.</p>
    {report.state==="OWNER_AUTH_REQUIRED"&&<FenicePrivateOwnerLogin onAuthenticated={()=>refresh()}/>}
    {report.state==="LOADING"&&<p role="status">Verifica dell’archivio privato…</p>}
    {report.state==="UNAVAILABLE"&&<p role="status">Archivio privato non verificabile al momento.</p>}
    {report.state==="NO_LINKED_REPORT_YET"&&<p role="status">{report.archivedReports
      ?"Ci sono rapporti recenti, ma nessuno è ancora passato dal nuovo collegamento."
      :"Nessun rapporto recente trovato nelle ultime sei fasce orarie."}</p>}
    {report.state==="RADAR_LEADS_READ"&&(report.leads?.length
      ?<ul className="mt-2 space-y-1 text-sm">{report.leads.map(lead=><li key={lead.listing}>
          <strong>{lead.listing}</strong> · {lead.sourceCount} riferimenti da verificare · {italianTime.format(new Date(lead.observedAt))}
        </li>)}</ul>
      :<p role="status">Collegamento attivo. Nessuna corrispondenza univoca nei rapporti recenti.</p>)}
    {report.state!=="OWNER_AUTH_REQUIRED"&&<button type="button" className="mt-3 rounded-lg border px-3 py-1 text-sm"
      disabled={report.state==="LOADING"} onClick={()=>{void refresh();}}>Aggiorna candidati</button>}
  </section>;
}
