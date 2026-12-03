/** Private, prospective receipt archive for the isolated EUR 5000 strategy.
 * Original response bodies must be collected and normalized by a trusted
 * server-side adapter. This is not a vendor signature or a legal opinion.
 * No HTTP input or diagnostic report is itself an authenticated collector.
 */
import {createHash} from 'node:crypto';
import {ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID as campaignId,runWorldPaperV7} from './world-paper-v7.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=()=>{throw Error('STRATEGY_EXECUTION_RECEIPT_INVALID');};
const kinds=['quotes','sessions','fx'];
const MAX_RAW_BYTES=200000;
export function captureStrategyObservation({kind,observation,rawBody,receivedAt}={}){
  if(!kinds.includes(kind)||!observation||typeof observation!=='object'||Array.isArray(observation)
    ||!Buffer.isBuffer(rawBody)||rawBody.length<2||rawBody.length>MAX_RAW_BYTES
    ||!iso(receivedAt)||!iso(observation.observedAt)||observation.observedAt>receivedAt)fail();
  // Never capture request headers, URLs or credentials. Only the successful
  // response body as obtained by the fixed collector.
  return {kind,observation:structuredClone(observation),receivedAt,
    bodyBase64:rawBody.toString('base64'),bodySha256:hash(rawBody)};
}
function captureValid(c,executedAt){
  if(!c||!kinds.includes(c.kind)||!c.observation||!iso(c.observation.observedAt)
    ||!iso(c.receivedAt)||c.receivedAt>executedAt||c.observation.observedAt>c.receivedAt
    ||typeof c.bodyBase64!=='string'||c.bodyBase64.length>Math.ceil(MAX_RAW_BYTES/3)*4
    ||!digest(c.bodySha256))return false;
  const bytes=Buffer.from(c.bodyBase64,'base64');
  return bytes.length>=2&&bytes.length<=MAX_RAW_BYTES
    &&bytes.toString('base64')===c.bodyBase64&&hash(bytes)===c.bodySha256;
}
export function normalizeStrategyCaptures(captures,nowIso){
  if(!iso(nowIso)||!Array.isArray(captures)||captures.length>250
    ||captures.some(c=>!captureValid(c,nowIso)))fail();
  return Object.fromEntries(kinds.map(kind=>[kind,captures.filter(c=>c.kind===kind).map(c=>c.observation)]));
}
export function buildStrategyExecutionReceipt({event,instrument,captures,entitlements,reviewedCommit,decisionSnapshotSha256}={}){
  if(!instrument||!Array.isArray(captures))fail();
  const evidence=captures.filter(c=>{
    const v=c?.observation;
    return c.kind==='quotes'?v?.exchangeMic===instrument.exchangeMic&&v?.symbol===instrument.ticker&&v?.currency===instrument.currency
      :c.kind==='sessions'?v?.exchangeMic===instrument.exchangeMic
      :c.kind==='fx'&&v?.from===instrument.currency&&v?.to==='EUR';
  });
  const scope={sources:(entitlements?.sources||[]).filter(x=>x.exchangeMic===instrument.exchangeMic&&x.currency===instrument.currency),
    sessions:(entitlements?.sessions||[]).filter(x=>x.exchangeMic===instrument.exchangeMic),
    fx:(entitlements?.fx||[]).filter(x=>x.from===instrument.currency&&x.to==='EUR')};
  const receipt={kind:'ONE_GLOBAL_STRATEGY_EXECUTION_RECEIPT',version:1,campaignId,reviewedCommit,
    decisionSnapshotSha256,event,instrument:{ticker:instrument.ticker,exchangeMic:instrument.exchangeMic,currency:instrument.currency,
      country:instrument.country,region:instrument.region,status:instrument.status,assetClass:instrument.assetClass,
      ...(Object.hasOwn(instrument,'paperExecutionAllowed')?{paperExecutionAllowed:instrument.paperExecutionAllowed}:{})},
    captures:evidence,entitlements:scope,providerSignatureCertified:false,
    certificationCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false};
  verifyStrategyExecutionReceipt(receipt,{event,reviewedCommit});
  return receipt;
}
export function verifyStrategyExecutionReceipt(receipt,{event,reviewedCommit}={}){
  const e=event??receipt?.event;
  const i=receipt?.instrument;
  if(!e||!i||receipt?.kind!=='ONE_GLOBAL_STRATEGY_EXECUTION_RECEIPT'||receipt.version!==1
    ||receipt.campaignId!==campaignId||! /^[a-f0-9]{40}$/.test(receipt.reviewedCommit||'')
    ||(reviewedCommit!==undefined&&receipt.reviewedCommit!==reviewedCommit)
    ||!digest(receipt.decisionSnapshotSha256)||!digest(e.hash)||!iso(e.executedAt)
    ||!same(receipt.event,e)||e.simulated!==true||e.liveTradingAllowed!==false
    ||receipt.liveTradingAllowed!==false||receipt.brokerConnectivityAllowed!==false
    ||receipt.providerSignatureCertified!==false||receipt.certificationCredit!==0
    ||e.key!==i.exchangeMic+':'+i.ticker||e.mic!==i.exchangeMic||e.region!==i.region
    ||!Array.isArray(receipt.captures)||receipt.captures.length>24
    ||!['sources','sessions','fx'].every(k=>Array.isArray(receipt.entitlements?.[k])))fail();
  const observations=normalizeStrategyCaptures(receipt.captures,e.executedAt);
  const proof=runWorldPaperV7({instruments:[i],...observations,entitlements:receipt.entitlements,nowIso:e.executedAt});
  const market=proof.listings[0];
  if(!market?.ready||market.key!==e.key||market.verifiedPrice!==e.unitPrice||market.fxToEuro!==e.fxToEuro
    ||!same(market.independentFamilies,e.evidenceFamilies)||market.independentFamilies.length<2)fail();
  return true;
}
