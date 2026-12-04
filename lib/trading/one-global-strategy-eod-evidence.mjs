import {createHash} from 'node:crypto';
import {
  ONE_GLOBAL_R2_MILAN_INSTRUMENTS, discoverOneGlobalCboeCeuxMinute,
  fetchOneGlobalCboeCeuxFile, fetchOneGlobalEuronextMilanFile, isOneGlobalMilanRegularSessionDate2026,
  oneGlobalMilanSession, oneGlobalNextReviewedMilanSession2026, scanOneGlobalEuDualVenueReports,
} from '../market/one-global-eu-delayed-eod.mjs';
import {validateOneGlobalMilanCloseContext} from './one-global-cloud-settlement.mjs';
import {STRATEGY_EOD_MODE,isVerifiedStrategyEodMark,strategyEodMark} from './one-global-strategy-eod-mark.mjs';

export const STRATEGY_EOD_RECEIPT='ONE_GLOBAL_STRATEGY_DELAYED_EOD_RECEIPT';
export const STRATEGY_EOD_IMPACT_FACTOR=1.0005;
const MAX_CLOSE_DIFFERENCE_PCT=0.5;
const FAIL='STRATEGY_EOD_EVIDENCE_INVALID';
const validHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const validCommit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const positive=x=>Number.isFinite(x)&&x>0;
export const strategyEodHash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const strategyEodSnapshotHash=value=>strategyEodHash(JSON.stringify(value)+'\n');

export function strategyMilanInstrument(symbol){
  return typeof symbol==='string'&&Object.hasOwn(ONE_GLOBAL_R2_MILAN_INSTRUMENTS,symbol)
    ?ONE_GLOBAL_R2_MILAN_INSTRUMENTS[symbol]:null;
}

export function strategyMilanPostCloseDate(nowIso){
  if(!iso(nowIso))return null;
  const date=nowIso.slice(0,10);
  if(!isOneGlobalMilanRegularSessionDate2026(date))return null;
  const sinceClose=Date.parse(nowIso)-Date.parse(oneGlobalMilanSession(date).sessionClosedAt);
  return sinceClose>=24.5*60000&&sinceClose<=204.5*60000?date:null;
}

export function validStrategyEodPlan(plan){
  if(plan?.kind!=='ONE_GLOBAL_STRATEGY_DELAYED_EOD_PLAN'||plan.version!==1
    ||!validCommit(plan.reviewedCommit)||!validHash(plan.decisionSnapshotSha256)
    ||!validHash(plan.ledgerTip)||!iso(plan.committedAt)
    ||strategyMilanPostCloseDate(plan.committedAt)!==plan.referenceDate
    ||oneGlobalNextReviewedMilanSession2026(plan.referenceDate)!==plan.targetDate
    ||!plan.targetDate||!Array.isArray(plan.intents)||plan.intents.length<1||plan.intents.length>30)return false;
  const keys=new Set();
  for(const intent of plan.intents){
    if(!strategyMilanInstrument(intent?.symbol)||keys.has(intent.symbol)||intent.exchangeMic!=='XMIL'
      ||intent.createdAt!==plan.committedAt||intent.strategyId!=='one-global-committee-forward'
      ||intent.fractionalPaperAllowed!==true||!positive(intent.maxNotionalEuro)
      ||(intent.side==='BUY'
        ? !/^oneglobal-[a-f0-9]{24}$/.test(intent.id)||!positive(intent.maximumLimitPrice)
        : intent.side!=='SELL'||!/^oneglobal-exit-[a-f0-9]{24}$/.test(intent.id)))return false;
    keys.add(intent.symbol);
  }
  return true;
}

function validatedMarks({context,date,observedAt,raw,symbols}){
  if(strategyMilanPostCloseDate(observedAt)!==date)throw Error(FAIL);
  discoverOneGlobalCboeCeuxMinute({apiRaw:raw.discovery,sessionDate:date});
  const permitted=[];
  for(const symbol of symbols){
    const listing=strategyMilanInstrument(symbol);
    if(!listing)continue;
    let market;
    try{market=validateOneGlobalMilanCloseContext({context,key:listing.key,sessionDate:date,nowIso:observedAt});}
    catch{continue;}
    if(market.sources.length===2&&market.sources.some(source=>source.providerId==='euronext-mifir'
      &&source.sourceFamily==='euronext-mtaa-primary')&&market.sources.some(source=>source.providerId==='cboe-eu-mifir'
      &&source.sourceFamily==='cboe-ceux-orderbook'))permitted.push(symbol);
  }
  const rows=scanOneGlobalEuDualVenueReports({euronextRaw:raw.euronext,cboeRaw:raw.cboe,
    symbols:permitted,sessionDate:date,observedAt}).filter(report=>report.closeDifferencePct<=MAX_CLOSE_DIFFERENCE_PCT
      &&report.primary.marketPublishedAt<=observedAt&&report.secondary.marketPublishedAt<=observedAt);
  const marks=new Map();
  for(const row of rows){
    // The Milan auction supplies the simulated mark. CEUX corroborates it.
    marks.set(row.key,strategyEodMark(row));
  }
  return marks;
}

/** Fetch official fixed-origin files once, then pin context and original bytes in R2. */
export async function collectStrategyEodMarks({storage,date,symbols,clock,fetcher}){
  const snapshot=await storage.readSettlementContext();
  if(!snapshot)return {marks:new Map(),archiveHash:null};
  const context=JSON.parse(snapshot.body);
  let euronext,cboe;
  try{
    [euronext,cboe]=await Promise.all([
      fetchOneGlobalEuronextMilanFile({fetcher}),fetchOneGlobalCboeCeuxFile({sessionDate:date,fetcher}),
    ]);
  }catch{return {marks:new Map(),archiveHash:null};}
  const observedAt=clock();
  const raw={euronext:euronext.raw,cboe:cboe.raw,discovery:cboe.discoveryRaw};
  const marks=validatedMarks({context,date,observedAt,raw,symbols});
  if(!marks.size)return {marks,archiveHash:null};
  const refs={};
  for(const [name,contentType] of [['euronext','application/zip'],['cboe','text/csv'],['discovery','application/json']]){
    refs[name]=strategyEodHash(raw[name]);
    const result=await storage.createSourceArtifact({hash:refs[name],body:raw[name],contentType});
    if(result?.verified!==true)throw Error(FAIL);
  }
  const document={kind:'ONE_GLOBAL_STRATEGY_DELAYED_EOD_SOURCE_ARCHIVE',version:1,
    date,observedAt,context,refs,symbols:[...marks.keys()].map(key=>key.slice(5)),liveTradingAllowed:false};
  const body=JSON.stringify(document)+'\n',archiveHash=strategyEodHash(body);
  if((await storage.createResearchObservation({hash:archiveHash,body}))?.verified!==true)throw Error(FAIL);
  return {marks,archiveHash};
}

export async function replayStrategyEodMarks(storage,archiveHash){
  if(!validHash(archiveHash))throw Error(FAIL);
  const record=await storage.readResearchObservation(archiveHash);
  if(!Buffer.isBuffer(record?.body)||strategyEodHash(record.body)!==archiveHash)throw Error(FAIL);
  const archive=JSON.parse(record.body.toString('utf8'));
  if(archive?.kind!=='ONE_GLOBAL_STRATEGY_DELAYED_EOD_SOURCE_ARCHIVE'||archive.version!==1
    ||archive.liveTradingAllowed!==false||!Array.isArray(archive.symbols)
    ||archive.symbols.length<1||archive.symbols.length>30||new Set(archive.symbols).size!==archive.symbols.length)throw Error(FAIL);
  const raw={};
  await Promise.all(['euronext','cboe','discovery'].map(async name=>{
    const digest=archive.refs?.[name];
    if(!validHash(digest))throw Error(FAIL);
    const artifact=await storage.readSourceArtifact(digest);
    if(!Buffer.isBuffer(artifact?.body)||strategyEodHash(artifact.body)!==digest)throw Error(FAIL);
    raw[name]=artifact.body;
  }));
  const marks=validatedMarks({context:archive.context,date:archive.date,observedAt:archive.observedAt,raw,symbols:archive.symbols});
  if(marks.size!==archive.symbols.length)throw Error(FAIL);
  return marks;
}

export function verifyStrategyEodReceipt({receipt,event,plan,marks,reviewedCommit}){
  if(!validStrategyEodPlan(plan)||!validHash(receipt?.planSnapshot)||!validHash(receipt?.closeArchive)
    ||receipt?.kind!==STRATEGY_EOD_RECEIPT||receipt.version!==1
    ||receipt.reviewedCommit!==plan.reviewedCommit||(reviewedCommit&&reviewedCommit!==receipt.reviewedCommit)
    ||JSON.stringify(receipt.event)!==JSON.stringify(event))throw Error(FAIL);
  const mark=marks.get(event.key);
  const intent=plan.intents.find(item=>item.id===event.intentId&&'XMIL:'+item.symbol===event.key);
  if(!isVerifiedStrategyEodMark(mark)||!intent||event.marketEvidenceMode!==STRATEGY_EOD_MODE
    ||event.side!==intent.side||event.mic!=='XMIL'||event.fxToEuro!==1||event.sessionDate!==plan.targetDate
    ||event.unitPrice!==mark.verifiedPrice||mark.sessionDate!==plan.targetDate
    ||strategyMilanPostCloseDate(event.executedAt)!==plan.targetDate||event.executedAt<mark.observedAt
    ||event.notionalEuro>intent.maxNotionalEuro+0.00005
    ||JSON.stringify(event.evidenceFamilies)!==JSON.stringify(mark.independentFamilies)
    ||(event.side==='BUY'&&mark.verifiedPrice*STRATEGY_EOD_IMPACT_FACTOR>intent.maximumLimitPrice))throw Error(FAIL);
}
