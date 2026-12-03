/** Private, prospective receipt archive for the isolated EUR 5000 strategy.
 * Original response bodies must be collected and normalized by a trusted
 * server-side adapter. This is not a vendor signature or a legal opinion.
 * No HTTP input or diagnostic report is itself an authenticated collector.
 */
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {ONE_GLOBAL_STRATEGY_PAPER_CAMPAIGN_ID as campaignId,runWorldPaperV7} from './world-paper-v7.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=()=>{throw Error('STRATEGY_EXECUTION_RECEIPT_INVALID');};
const kinds=['quotes','sessions','fx'];
const MAX_RAW_BYTES=200000;
// One shared byte ceiling includes JSON encoding and storage's final newline.
export const MAX_STRATEGY_EXECUTION_RECEIPT_BYTES=1_500_000;
const captureKeys=['kind','observation','receivedAt','bodyBase64','bodySha256'];
const observationKeys={
  quotes:['symbol','exchangeMic','currency','price','sourceFamily','provider','observedAt',
    'realtime','provenanceVerified','exactVenueVerified','entitlement'],
  sessions:['exchangeMic','source','state','authoritative','observedAt'],
  fx:['from','to','rate','sourceFamily','observedAt','provenanceVerified','realtime'],
};
const entitlementKeys=['status','usageScope','automatedUseAllowed','dualControlVerified',
  'evidenceRef','evidenceSha256','validUntil'];
const exactKeys=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)
  &&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function allowedObservation(kind,o){
  return exactKeys(o,observationKeys[kind]||[])
    &&(kind!=='quotes'||exactKeys(o.entitlement,entitlementKeys));
}
// This initial internal profile replays self-contained normalized JSON bodies.
// A raw vendor-specific response must be decoded by a fixed reviewed parser
// before it can be admitted; hashing unrelated bytes is insufficient.
// No external collector/route is enabled by this PR.
function decodeNormalizedBody(bytes,kind){
  const decoded=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!allowedObservation(kind,decoded))fail();
  return decoded;
}
export function captureStrategyObservation({kind,observation,rawBody,receivedAt}={}){
  if(!kinds.includes(kind)||!observation||typeof observation!=='object'||Array.isArray(observation)
    ||!Buffer.isBuffer(rawBody)||rawBody.length<2||rawBody.length>MAX_RAW_BYTES
    ||!iso(receivedAt)||!iso(observation.observedAt)||observation.observedAt>receivedAt
    ||!allowedObservation(kind,observation))fail();
  let decoded;
  try{decoded=decodeNormalizedBody(rawBody,kind);}catch{fail();}
  if(!isDeepStrictEqual(decoded,observation))fail();
  // Never capture request headers, URLs or credentials. Only the successful
  // response body as obtained by the fixed collector.
  return {kind,observation:decoded,receivedAt,
    bodyBase64:rawBody.toString('base64'),bodySha256:hash(rawBody)};
}
function captureValid(c,executedAt){
  if(!exactKeys(c,captureKeys)||!kinds.includes(c.kind)||!allowedObservation(c.kind,c.observation)||!iso(c.observation.observedAt)
    ||!iso(c.receivedAt)||c.receivedAt>executedAt||c.observation.observedAt>c.receivedAt
    ||typeof c.bodyBase64!=='string'||c.bodyBase64.length>Math.ceil(MAX_RAW_BYTES/3)*4
    ||!digest(c.bodySha256))return false;
  const bytes=Buffer.from(c.bodyBase64,'base64');
  if(bytes.length<2||bytes.length>MAX_RAW_BYTES||bytes.toString('base64')!==c.bodyBase64
    ||hash(bytes)!==c.bodySha256)return false;
  try{return isDeepStrictEqual(decodeNormalizedBody(bytes,c.kind),c.observation);}catch{return false;}
}
export function normalizeStrategyCaptures(captures,nowIso){
  if(!iso(nowIso)||!Array.isArray(captures)||captures.length>250
    ||captures.some(c=>!captureValid(c,nowIso)))fail();
  return Object.fromEntries(kinds.map(kind=>[kind,captures.filter(c=>c.kind===kind).map(c=>c.observation)]));
}
export function buildStrategyExecutionReceipt({event,instrument,captures,entitlements,reviewedCommit,decisionSnapshotSha256}={}){
  if(!instrument||!Array.isArray(captures))fail();
  normalizeStrategyCaptures(captures,event?.executedAt);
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
    captures:evidence.map(c=>({kind:c.kind,observation:structuredClone(c.observation),receivedAt:c.receivedAt,
      bodyBase64:c.bodyBase64,bodySha256:c.bodySha256})),entitlements:scope,providerSignatureCertified:false,
    certificationCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false};
  verifyStrategyExecutionReceipt(receipt,{event,reviewedCommit});
  return receipt;
}
export function verifyStrategyExecutionReceipt(receipt,{event,reviewedCommit}={}){
  const e=event??receipt?.event;
  const i=receipt?.instrument;
  const {hash:eventHash,...eventBody}=e||{};
  if(!e||!i||receipt?.kind!=='ONE_GLOBAL_STRATEGY_EXECUTION_RECEIPT'||receipt.version!==1
    ||receipt.campaignId!==campaignId||! /^[a-f0-9]{40}$/.test(receipt.reviewedCommit||'')
    ||(reviewedCommit!==undefined&&receipt.reviewedCommit!==reviewedCommit)
    ||!digest(receipt.decisionSnapshotSha256)||!digest(eventHash)||hash(JSON.stringify(eventBody))!==eventHash
    ||!digest(e.prevHash)||!iso(e.executedAt)
    ||!same(receipt.event,e)||e.simulated!==true||e.liveTradingAllowed!==false
    ||receipt.liveTradingAllowed!==false||receipt.brokerConnectivityAllowed!==false
    ||receipt.providerSignatureCertified!==false||receipt.certificationCredit!==0
    ||e.key!==i.exchangeMic+':'+i.ticker||e.mic!==i.exchangeMic||e.region!==i.region
    ||!Array.isArray(receipt.captures)||receipt.captures.length>24
    ||!['sources','sessions','fx'].every(k=>Array.isArray(receipt.entitlements?.[k])))fail();
  if(Buffer.byteLength(JSON.stringify(receipt)+'\n')>MAX_STRATEGY_EXECUTION_RECEIPT_BYTES)fail();
  const observations=normalizeStrategyCaptures(receipt.captures,e.executedAt);
  const proof=runWorldPaperV7({instruments:[i],...observations,entitlements:receipt.entitlements,nowIso:e.executedAt});
  const market=proof.listings[0];
  if(!market?.ready||market.key!==e.key||market.verifiedPrice!==e.unitPrice||market.fxToEuro!==e.fxToEuro
    ||!same(market.independentFamilies,e.evidenceFamilies)||market.independentFamilies.length<2)fail();
  return true;
}
