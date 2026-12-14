import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {
  buildOneGlobalEuDualVenueReport,
  ONE_GLOBAL_MILAN_INSTRUMENTS,ONE_GLOBAL_R2_MILAN_INSTRUMENTS,
  CBOE_POLICY_URL,
  ONE_GLOBAL_EU_RIGHTS_DOCUMENTS,
  MAX_ONE_GLOBAL_EURONEXT_CSV_BYTES,
  oneGlobalEuronextZipExpansionSafe,
  discoverOneGlobalCboeCeuxMinute,
  extractOneGlobalEuronextCsv,
  fetchOneGlobalCboeCeuxFile,
  fetchOneGlobalEuronextMilanFile,
  oneGlobalEuReceipt,
  oneGlobalMilanSession,
  oneGlobalNextReviewedMilanSession2026,
  parseOneGlobalCboeCeux,
  parseOneGlobalEuronextMilan,
  scanOneGlobalEuDualVenueReports,
} from '../lib/market/one-global-eu-delayed-eod.mjs';
import {createProspectiveR2PaperStore,createR2StrategyOperatingAuthorityStore,
  createR2StrategyPaperStore} from '../lib/trading/one-global-r2-prospective-paper-store.mjs';
import {runPrivateStrategyEodCycle} from '../lib/trading/one-global-strategy-eod-cycle.mjs';
import {operatingAuthorityFromWitness} from '../lib/trading/one-global-strategy-operating-authority.mjs';
import {newOneGlobalEodPaperLedger,recordOneGlobalEodSignal,replayOneGlobalEodPaperLedger,
  settleOneGlobalEodSignal} from '../lib/trading/one-global-eod-paper.mjs';
import {inspectOneGlobalEuSourceAccess,runOneGlobalCloudEuProspectiveCycle,
  isOneGlobalEuConfirmedExitResearch} from '../lib/trading/one-global-cloud-eu-prospective-cycle.mjs';
import {ensureOneGlobalEuEvidenceContext,refreshExistingEuRights} from '../lib/trading/one-global-eu-evidence-context.mjs';
import {oneGlobalReviewSubjectSha256,validOneGlobalEvidenceReview} from '../lib/trading/one-global-technical-review.mjs';
import {fetchOneGlobalSettlementSource} from '../lib/market/one-global-cloud-settlement-sources.mjs';
import {runOneGlobalCloudSettlementCycle,validateOneGlobalMilanCloseContext,validateOneGlobalSettlementContext} from '../lib/trading/one-global-cloud-settlement.mjs';

// Every value in this file is synthetic. The test validates the strict parser
// and official-interface contract; it does not claim a real market observation.
const sessionDate='2026-11-13',isin='IT0003128367';
const HEADER=['TradingDateTime','PublicationDateTime','MifidInstrumentID','MifidPrice','MifidQuantity',
  'MifidPriceNotation','MifidCurrency','MmtMarketMechanism','MmtNegotiationIndicator','MmtModificationIndicator',
  'MmtBenchMarkIndicator','MmtContributionToPrice','MmtAlgorithmicIndicator','MmtPublicationMode','Venue',
  'ThirdCountryTradingVenueExecution','TradeUniqueIdentifier','MissingPrice','MmtContingentTransactionIndicator','VenueOfPublication'];

let crcTable;
function crc32(bytes){
  crcTable??=Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
  let c=0xffffffff;for(const byte of bytes)c=crcTable[(c^byte)&255]^(c>>>8);return (c^0xffffffff)>>>0;
}
function zipCsv(csv,options){
  const name=Buffer.from('Trades_Equities.csv'),data=Buffer.from(csv),compressed=deflateRawSync(data,options),crc=crc32(data);
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);
  local.writeUInt32LE(crc,14);local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);
  const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);
  central.writeUInt16LE(8,10);central.writeUInt32LE(crc,16);central.writeUInt32LE(compressed.length,20);
  central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(0,42);
  const offset=local.length+name.length+compressed.length,eocd=Buffer.alloc(22);eocd.writeUInt32LE(0x06054b50);
  eocd.writeUInt16LE(1,8);eocd.writeUInt16LE(1,10);eocd.writeUInt32LE(central.length+name.length,12);eocd.writeUInt32LE(offset,16);
  return Buffer.concat([local,name,compressed,central,name,eocd]);
}
const q=value=>'"'+String(value).replaceAll('"','""')+'"';
function euronextRow({tradeAt,price,quantity=100,id,venue='MTAA'}){
  return [tradeAt,tradeAt.replace('000000Z','001000Z'),isin,price,quantity,'MONE','EUR','1','-','-','-','-','-','-',venue,'',id,'','-',venue].map(q).join(',');
}
function euronextCsv({auctionPrices=['10.0000000'],venue='MTAA'}={}){
  const rows=[];
  for(let i=0;i<12;i++)rows.push(euronextRow({tradeAt:`2026-11-13T${String(8+i<16?8+i:16).padStart(2,'0')}:${i<8?'00':String(20+i).padStart(2,'0')}:00.000000Z`,
    price:(9.70+i*.02).toFixed(7),quantity:100+i,id:'REGULAR'+String(i).padStart(3,'0'),venue}));
  rows.push(euronextRow({tradeAt:'2026-11-13T16:29:59.000000Z',price:'9.9600000',quantity:500,id:'REGULAR999',venue}));
  auctionPrices.forEach((price,i)=>rows.push(euronextRow({tradeAt:`2026-11-13T16:35:${String(i).padStart(2,'0')}.000000Z`,price,quantity:1000,id:'AUCTION'+i,venue})));
  return '(c) 2026 Euronext N.V. All Rights Reserved.\n'+HEADER.join(',')+'\n'+rows.join('\n')+'\n';
}
function cboeCsv({venue='CEUX',condition='',price='9.9900'}={}){
  return [
    `2026-11-13 16:28:59.000000,${isin},1.0000,EUR,MONE,1,${venue},CLOB,2026-11-13 16:28:59.001000,${venue},EARLY01,\"${condition}\"`,
    `2026-11-13 16:29:20.000000,${isin},9.9800,EUR,MONE,10,${venue},CLOB,2026-11-13 16:29:20.001000,${venue},ELIGIBLE01,\"${condition}\"`,
    `2026-11-13 16:29:59.000000,${isin},${price},EUR,MONE,20,${venue},CLOB,2026-11-13 16:29:59.001000,${venue},ELIGIBLE02,\"${condition}\"`,
  ].join('\n')+'\n';
}

const csv=euronextCsv(),zip=zipCsv(csv),cboe=Buffer.from(cboeCsv());
assert.equal(extractOneGlobalEuronextCsv(zip).toString(),csv);
// Real 20 November official Milan ZIP metadata (no private prices or data).
// Prior hard cap rejected a legitimate file BEFORE its CRC/venue verification.
assert.equal(MAX_ONE_GLOBAL_EURONEXT_CSV_BYTES,70_000_000);
assert.equal(oneGlobalEuronextZipExpansionSafe(6_369_738,63_569_009),true);
assert.equal(oneGlobalEuronextZipExpansionSafe(6_369_738,70_000_001),false);
assert.equal(oneGlobalEuronextZipExpansionSafe(1_000_000,63_569_009),false,
  'Never admit a highly expanded ZIP bomb solely because it is below the size ceiling');
assert.equal(oneGlobalEuronextZipExpansionSafe(7_900_001,63_569_009),false);
assert.equal(oneGlobalEuronextZipExpansionSafe(6_369_738,-1),false);

// Shared 2026 reviewed calendar; no inference across holiday or into 2027.
assert.equal(oneGlobalNextReviewedMilanSession2026('2026-04-02'),'2026-04-07');
assert.equal(oneGlobalNextReviewedMilanSession2026('2026-12-23'),'2026-12-28');
assert.equal(oneGlobalNextReviewedMilanSession2026('2026-04-03'),null);
assert.equal(oneGlobalNextReviewedMilanSession2026('2026-12-30'),null);
assert.equal(oneGlobalNextReviewedMilanSession2026('2027-01-04'),null);
assert.deepEqual(oneGlobalMilanSession(sessionDate),{
  sessionDate,sessionOpenedAt:'2026-11-13T08:00:00.000Z',continuousEndedAt:'2026-11-13T16:30:00.000Z',
  closingAuctionNominalAt:'2026-11-13T16:35:00.000Z',sessionClosedAt:'2026-11-13T16:35:30.000Z',
  cboeSessionClosedAt:'2026-11-13T16:30:00.000Z',
});
for(const [date,open,close,cboeClose] of [
  ['2026-03-27','08:00','16:35:30','16:30'],
  ['2026-03-30','07:00','15:35:30','15:30'],
  ['2026-10-23','07:00','15:35:30','15:30'],
  ['2026-10-26','08:00','16:35:30','16:30'],
]){
  const bounds=oneGlobalMilanSession(date);
  assert.equal(bounds.sessionOpenedAt,date+'T'+open+':00.000Z');
  assert.equal(bounds.sessionClosedAt,date+'T'+close+'.000Z');
  assert.equal(bounds.cboeSessionClosedAt,date+'T'+cboeClose+':00.000Z');
}
const primary=parseOneGlobalEuronextMilan({raw:zip,isin,sessionDate});
assert.equal(primary.close,10);assert.equal(primary.open,9.7);assert.equal(primary.observedVenueMic,'MTAA');
assert.equal(primary.priceSemantics,'PRIMARY_CLOSING_AUCTION');assert(primary.vwap>9.7&&primary.vwap<9.96);
const secondary=parseOneGlobalCboeCeux({raw:cboe,isin,sessionDate});
assert.equal(secondary.close,9.99);assert.equal(secondary.tradeAt,'2026-11-13T16:29:59.000Z');
assert.equal(secondary.priceSemantics,'INDEPENDENT_VENUE_LAST_REGULAR_TRADE');
const report=buildOneGlobalEuDualVenueReport({euronextRaw:zip,cboeRaw:cboe,symbol:'ENEL',sessionDate,
  observedAt:'2026-11-13T17:00:00.000Z'});
assert.equal(report.researchIndicator,'UPTREND_RESEARCH_ONLY');assert(report.closeDifferencePct<.5);
assert.equal(report.paperSettlementEligible,false);assert.equal(report.certifiedVirtualFills,0);
const bamiIsin=ONE_GLOBAL_MILAN_INSTRUMENTS.BAMI.isin;
const multiZip=zipCsv(csv+csv.split('\n').slice(2).join('\n').replaceAll(isin,bamiIsin));
const multiCboe=Buffer.from(cboeCsv()+cboeCsv().replaceAll(isin,bamiIsin));
const batchInput={euronextRaw:multiZip,cboeRaw:multiCboe,sessionDate,
  observedAt:'2026-11-13T17:00:00.000Z'};
assert.deepEqual(scanOneGlobalEuDualVenueReports({...batchInput,symbols:['BAMI','ISP','ENEL']}),
  ['BAMI','ENEL'].map(symbol=>buildOneGlobalEuDualVenueReport({...batchInput,symbol})),
  'Reuse only validated file bytes and preserve independent proofs and listing order');
assert.deepEqual(scanOneGlobalEuDualVenueReports({...batchInput,euronextRaw:Buffer.from('invalid'),
  symbols:['ENEL','BAMI']}),[]);
// The batched scan must exactly equal the single-listing validators, not
// hide invalid rows or lose duplicates/order. All prices are synthetic.
{
  const catalog=Object.values(ONE_GLOBAL_R2_MILAN_INSTRUMENTS);
  const allPrimary=Buffer.from(csv.split('\n').slice(0,2).join('\n')+'\n'
    +catalog.map(x=>csv.split('\n').slice(2).join('\n').replaceAll(isin,x.isin)).join(''));
  const allSecondary=Buffer.from(catalog.map(x=>cboeCsv().replaceAll(isin,x.isin)).join(''));
  const full={...batchInput,euronextRaw:allPrimary,cboeRaw:allSecondary};
  const symbols=catalog.map(x=>x.symbol).reverse();
  assert.deepEqual(scanOneGlobalEuDualVenueReports({...full,symbols}),
    symbols.map(symbol=>buildOneGlobalEuDualVenueReport({...full,symbol})));
  const duplicateSymbols=['ENEL','BAMI','ENEL','SPM','UNKNOWN'];
  assert.deepEqual(scanOneGlobalEuDualVenueReports({...full,symbols:duplicateSymbols}),
    duplicateSymbols.filter(symbol=>symbol!=='UNKNOWN').map(symbol=>buildOneGlobalEuDualVenueReport({...full,symbol})));
  // A malformed line can mention a valid ISIN in a non-identity field.
  // Reject only affected names, never the unrelated market candidates.
  for(const source of ['euronextRaw','cboeRaw']){
    // Euronext identity is column 3; Cboe identity is column 2.
    const malformed=source==='euronextRaw'?'bad,'+isin+',bad\n':'bad,bad,'+isin+'\n';
    const bad={...full,[source]:Buffer.concat([full[source],Buffer.from(malformed)])};
    assert.throws(()=>buildOneGlobalEuDualVenueReport({...bad,symbol:'ENEL'}),/ROW_SHAPE_INVALID/);
    assert.deepEqual(scanOneGlobalEuDualVenueReports({...bad,symbols:['ENEL','BAMI']}),
      [buildOneGlobalEuDualVenueReport({...bad,symbol:'BAMI'})]);
  }
  // Many repeated mentions in a malformed row still affect exactly one
  // configured identity, and must never suppress unrelated candidates.
  const repeatedMentions={...full,euronextRaw:Buffer.concat([allPrimary,Buffer.from('bad,'+isin.repeat(100000)+'\n')])};
  assert.deepEqual(scanOneGlobalEuDualVenueReports({...repeatedMentions,symbols:['ENEL','BAMI']}),
    [buildOneGlobalEuDualVenueReport({...repeatedMentions,symbol:'BAMI'})]);
  // Retain repeated actual lines; duplicate mentions within one row must
  // not double-count. Unrelated garbage remains irrelevant to each listing.
  const repeated=euronextRow({tradeAt:'2026-11-13T16:29:59.000000Z',price:'9.9600000',quantity:1,id:isin});
  const repeats={...full,euronextRaw:Buffer.concat([full.euronextRaw,Buffer.from(repeated+'\n'+repeated+'\nunknown malformed row\n')])};
  assert.deepEqual(scanOneGlobalEuDualVenueReports({...repeats,symbols:['ENEL','BAMI']}),
    ['ENEL','BAMI'].map(symbol=>buildOneGlobalEuDualVenueReport({...repeats,symbol})));
  assert.deepEqual(scanOneGlobalEuDualVenueReports({...full,cboeRaw:Buffer.concat([allSecondary,Buffer.from([0xff])]),symbols:['ENEL']}),[]);
  console.log('PASS synthetic 30-listing indexed batch parity, repeated mentions/rows, malformed row isolation, invalid UTF-8 rejection.');
}
// Regression: additional official Milan identities reuse the SAME unchanged
// dual-venue parser and never become signals from the radar by themselves.
// Synthetic observations are not license/owner/session evidence.
assert.deepEqual(Object.keys(ONE_GLOBAL_MILAN_INSTRUMENTS).sort(),
  ['BAMI','ENEL','ENI','ISP','TRN','UCG']);
for(const [symbol,expectedIsin] of [
  ['UCG','IT0005239360'],['ENI','IT0003132476'],
  ['ISP','IT0000072618'],['TRN','IT0003242622'],
]){
  const item=ONE_GLOBAL_MILAN_INSTRUMENTS[symbol];
  assert.equal(item.isin,expectedIsin);
  assert.equal(item.key,'XMIL:'+symbol);
  const candidate=buildOneGlobalEuDualVenueReport({
    euronextRaw:zipCsv(csv.replaceAll(isin,expectedIsin)),
    cboeRaw:Buffer.from(cboeCsv().replaceAll(isin,expectedIsin)),
    symbol,sessionDate,observedAt:'2026-11-13T17:00:00.000Z',
  });
  assert.equal(candidate.key,item.key);
  assert.equal(candidate.primary.observedVenueMic,'MTAA');
  assert.equal(candidate.secondary.observedVenueMic,'CEUX');
  assert.equal(candidate.paperSettlementEligible,false);
  assert.equal(candidate.researchIndicator,'UPTREND_RESEARCH_ONLY');
}
const signal={key:'XMIL:ENEL',mic:'XMIL',currency:'EUR'};
const primaryReceipt=oneGlobalEuReceipt({source:{providerId:'euronext-mifir',sourceFamily:'euronext-mtaa-primary',symbol:isin},
  signal,sessionDate,raw:zip,observedAt:'2026-11-13T17:00:00.000Z'});
const secondaryReceipt=oneGlobalEuReceipt({source:{providerId:'cboe-eu-mifir',sourceFamily:'cboe-ceux-orderbook',symbol:isin},
  signal,sessionDate,raw:cboe,observedAt:'2026-11-13T17:00:00.000Z'});
assert.equal(primaryReceipt.observedVenueMic,'MTAA');assert.equal(secondaryReceipt.observedVenueMic,'CEUX');
assert.notEqual(primaryReceipt.payloadSha256,secondaryReceipt.payloadSha256);

const euSignal=recordOneGlobalEodSignal({previousLedger:newOneGlobalEodPaperLedger(),nowIso:'2026-11-12T17:15:00.000Z',signal:{
  signalId:'synthetic-xmil-enel-eu-settlement',key:'XMIL:ENEL',mic:'XMIL',currency:'EUR',side:'BUY',
  decisionAt:'2026-11-12T17:15:00.000Z',referenceSessionDate:'2026-11-12',referenceCloseAt:'2026-11-12T16:35:00.000Z',
  referencePublishedAt:'2026-11-12T17:00:00.000Z',sourceSnapshotHash:'e'.repeat(64),maxNotionalEuro:50,
  strategyReason:'UPTREND_CONFIRMATION',researchSignalOnly:true,sourceRightsIndependentlyCertified:false,
}});
const authority={mode:'ONE_GLOBAL_FORWARD_EOD_PRIVATE_PAPER',ownerConsent:true,approvedForVirtualSimulation:true,
  approvalEvidence:{kind:'EXPLICIT_OWNER_CONSENT',reviewedCommit:'a'.repeat(40)},executionMethod:'NEXT_COMPLETED_SESSION_CLOSE_PLUS_IMPACT',
  allowBackfill:false,liveTradingAllowed:false,brokerConnectivityAllowed:false,realBrokerOrdersAllowed:false,
  strategyPerformanceCertified:false,approvedAt:'2026-11-11T18:00:00.000Z',expiresAt:'2026-12-01T00:00:00.000Z'};
const syntheticRights=['euronext-mifir','cboe-eu-mifir'].map((providerId,i)=>({providerId,mic:'XMIL',currency:'EUR',
  evidenceSha256:String(i+1).repeat(64),usageScope:'PRIVATE_PERSONAL_PAPER_SIMULATION',reviewedByOwner:true,
  automatedUseAllowed:true,validUntil:'2026-12-31T23:59:59.000Z'}));
const euMarketEvidence={...oneGlobalMilanSession(sessionDate),providerReceipts:[primaryReceipt,secondaryReceipt]};
const settled=settleOneGlobalEodSignal({previousLedger:euSignal.ledger,nowIso:'2026-11-13T17:10:00.000Z',
  signalHash:euSignal.signalHash,marketEvidence:euMarketEvidence,ownerReviewedRights:syntheticRights,authority});
assert.equal(settled.ledger.events.at(-1).kind,'FILL');assert.equal(replayOneGlobalEodPaperLedger(settled.ledger).virtualBuys,1);
const forgedSemantics=structuredClone(euMarketEvidence);forgedSemantics.providerReceipts[1].priceSemantics='PRIMARY_CLOSING_AUCTION';
assert.throws(()=>settleOneGlobalEodSignal({previousLedger:euSignal.ledger,nowIso:'2026-11-13T17:10:00.000Z',
  signalHash:euSignal.signalHash,marketEvidence:forgedSemantics,ownerReviewedRights:syntheticRights,authority}),
  /EU_VENUE_INDEPENDENCE_OR_PRICE_SEMANTICS_INVALID/);

const discoveryUrl='https://cdn.cboe.com/data/europe/equities/delayed_data/eqt_trade_CEUX/0123456789/minute/eqt_trade_CEUX_20261113_1629.csv';
const discovery=Buffer.from(JSON.stringify({daily:[],minute:[{filename:'eqt_trade_CEUX_20261113_1629.csv',serveUrl:discoveryUrl}]}));
assert.equal(discoverOneGlobalCboeCeuxMinute({apiRaw:discovery,sessionDate}),discoveryUrl);
const ambiguous=Buffer.from(JSON.stringify({daily:[],minute:[
  {filename:'eqt_trade_CEUX_20261113_1629.csv',serveUrl:discoveryUrl},
  {filename:'eqt_trade_CEUX_20261113_1629.csv',serveUrl:discoveryUrl.replace('0123456789','abcdef0123')},
]}));
assert.throws(()=>discoverOneGlobalCboeCeuxMinute({apiRaw:ambiguous,sessionDate}),
  /CBOE_EXACT_MINUTE_LINK_MISSING_OR_AMBIGUOUS/);

const calls=[];
const fetcher=async(url,init)=>{
  const href=String(url);calls.push(href);assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
  if(href.includes('marketdata.euronext.com'))return new Response(zip);
  if(href.startsWith('https://www-api.cboe.com/europe/equities/transparency_data/get_file_map?')){
    const u=new URL(href);assert.deepEqual(Object.fromEntries(u.searchParams),
      {category:'equities',venue:'dxe',trade_type:'trade',date:sessionDate});return new Response(discovery);
  }
  if(href===discoveryUrl)return new Response(cboe);
  throw Error('unexpected synthetic URL');
};
assert.equal((await fetchOneGlobalEuronextMilanFile({fetcher})).raw.equals(zip),true);
assert.equal((await fetchOneGlobalCboeCeuxFile({sessionDate,fetcher})).raw.equals(cboe),true);
assert.equal(calls.length,3);

let accessArtifacts=0,accessObservations=0,accessContexts=0;
const accessStore={
  async createSourceArtifact({hash,body,contentType}){assert.equal(createHash('sha256').update(body).digest('hex'),hash);
    assert(['application/zip','text/csv','application/json'].includes(contentType));accessArtifacts++;return {created:true,verified:true};},
  async createResearchObservation({hash,body}){const value=JSON.parse(body);assert.equal(value.kind,'ONE_GLOBAL_PRIVATE_EU_SOURCE_ACCESS_OBSERVATION');
    assert.match(hash,/^[a-f0-9]{64}$/);accessObservations++;return {created:true};},
};
const access=await inspectOneGlobalEuSourceAccess({storage:accessStore,clock:()=>'2026-11-14T17:15:00.000Z',fetcher,
  ensureEvidenceContext:async input=>{assert.equal(input.rawEvidence.sessionDate,sessionDate);accessContexts++;return {changed:true};}});
assert.equal(access.state,'EU_SOURCE_PAIR_DIVERGES_OR_INCOMPLETE');assert.equal(access.sourcePairsReceived,1);
assert.equal(access.rawArtifactsVerified,true);assert.equal(access.rightsEvidenceConnected,true);
assert.equal(accessArtifacts,3);assert.equal(accessObservations,1);assert.equal(accessContexts,1);
const symbols=Object.keys(ONE_GLOBAL_MILAN_INSTRUMENTS);
const primaryRows=csv.trimEnd().split('\n').slice(2).join('\n');
const allPrimary=zipCsv(csv.split('\n').slice(0,2).join('\n')+'\n'
  +symbols.map(s=>primaryRows.replaceAll(isin,ONE_GLOBAL_MILAN_INSTRUMENTS[s].isin)).join('\n')+'\n',{level:0});
const allSecondary=Buffer.from(symbols.map(s=>cboeCsv().replaceAll(isin,ONE_GLOBAL_MILAN_INSTRUMENTS[s].isin)).join(''));
for(const [secondary,expectedSymbols,expectedState] of [
  [allSecondary,symbols,'EU_TWO_INDEPENDENT_VENUE_OBSERVATIONS_VERIFIED'],
  [cboe,['ENEL'],'EU_SOURCE_PAIR_DIVERGES_OR_INCOMPLETE'],
  [Buffer.from(cboeCsv({price:'8.0000'})),[],'EU_SOURCE_PAIR_DIVERGES_OR_INCOMPLETE'],
]){
  const contextCalls=[];
  const screen=await inspectOneGlobalEuSourceAccess({storage:accessStore,clock:()=>'2026-11-14T17:15:00.000Z',
    fetcher:async(url,init)=>String(url).includes('marketdata.euronext.com')?new Response(allPrimary)
      :String(url)===discoveryUrl?new Response(secondary):fetcher(url,init),
    ensureEvidenceContext:async input=>{contextCalls.push(input.observedSymbols);return {changed:true};}});
  assert.equal(screen.state,expectedState);assert.equal(screen.sourcePairsAgree,expectedSymbols.length);
  assert.equal(screen.rightsEvidenceConnected,expectedSymbols.length>0);
  assert.deepEqual(contextCalls,expectedSymbols.length?[expectedSymbols]:[]);
}
const blockedAccess=await inspectOneGlobalEuSourceAccess({storage:accessStore,clock:()=>'2026-11-14T17:15:00.000Z',
  fetcher:async()=>{throw Error('synthetic network failure');}});
assert.equal(blockedAccess.state,'EU_SOURCE_ACCESS_NOT_CONFIRMED');
assert.equal(blockedAccess.blocker,'EU_DELAYED_EOD_TRANSPORT_UNAVAILABLE');

const damaged=Buffer.from(zip);damaged[60]^=1;
assert.throws(()=>extractOneGlobalEuronextCsv(damaged),/EU_DELAYED_EOD_ZIP_(?:INFLATE_INVALID|INTEGRITY_MISMATCH)/);
assert.throws(()=>parseOneGlobalEuronextMilan({raw:Buffer.from(euronextCsv({venue:'XPAR'})),isin,sessionDate}),/EURONEXT_SESSION_INCOMPLETE/);
assert.throws(()=>parseOneGlobalEuronextMilan({raw:Buffer.from(euronextCsv({auctionPrices:['10.0','10.1']})),isin,sessionDate}),
  /EURONEXT_AUCTION_PRICE_AMBIGUOUS/);
assert.throws(()=>parseOneGlobalCboeCeux({raw:Buffer.from(cboeCsv({venue:'BATE'})),isin,sessionDate}),/CBOE_EXACT_PRECLOSE_TRADE_MISSING/);
assert.throws(()=>parseOneGlobalCboeCeux({raw:Buffer.from(cboeCsv({condition:'CANC'})),isin,sessionDate}),/CBOE_EXACT_PRECLOSE_TRADE_MISSING/);
assert.throws(()=>buildOneGlobalEuDualVenueReport({euronextRaw:zip,cboeRaw:Buffer.from(cboeCsv({price:'9.0000'})),
  symbol:'ENEL',sessionDate,observedAt:'2026-11-13T17:00:00.000Z'}).closeDifferencePct>.5?(()=>{throw Error('divergent');})():null,/divergent/);

// Full synthetic cloud path: private raw archive -> exact evidence callback ->
// one forward SIGNAL CAS. It must never manufacture a same-day or test FILL.
const existing=recordOneGlobalEodSignal({previousLedger:newOneGlobalEodPaperLedger(),nowIso:'2026-11-12T06:00:00.000Z',signal:{
  signalId:'synthetic-existing-asx-eu-cycle',key:'XASX:FIXTURE',mic:'XASX',currency:'AUD',side:'BUY',
  decisionAt:'2026-11-12T06:00:00.000Z',referenceSessionDate:'2026-11-12',referenceCloseAt:'2026-11-12T05:11:00.000Z',
  referencePublishedAt:'2026-11-12T05:30:00.000Z',sourceSnapshotHash:'f'.repeat(64),maxNotionalEuro:50,
  strategyReason:'UPTREND_CONFIRMATION',researchSignalOnly:true,sourceRightsIndependentlyCertified:false,
}}).ledger;
function memory(ledger=existing){
  let body=ledger===null?null:JSON.stringify(ledger),etag='"eu-1"',writes=0,observations=0,artifacts=0;
  // Synthetic-only immutable archive backing the forensic HEAD readback.
  const originals=new Map();
  return {privateAccess:true,durable:true,atomicCompareAndSwap:true,
    async read(){return body===null?null:{body,etag};},
    async createSourceArtifact({hash,body:raw,contentType}){assert.equal(createHash('sha256').update(raw).digest('hex'),hash);
      assert(['application/zip','text/csv','application/json'].includes(contentType));artifacts++;return {created:true,verified:true};},
    async createResearchObservation({hash,body:observation}){const parsed=JSON.parse(observation);
      assert.equal(createHash('sha256').update(JSON.stringify(parsed.report??parsed)).digest('hex'),hash);
      assert.equal(originals.has(hash),false,'Synthetic immutable research archive cannot be overwritten');
      // The synthetic provenance clock equals the research observation time
      // and never comes from local HTTP Last-Modified.
      const originAt=parsed.report?.observedAt??'2026-11-17T17:14:59.500Z';
      originals.set(hash,{body:observation,uploadedAt:new Date(originAt)});
      observations++;return {created:true};},
    async readResearchObservation(hash){
      const item=originals.get(hash);
      return item===undefined?null:{
        body:Buffer.from(item.body),
        uploadedAt:item.uploadedAt,
        uploadedAtSource:'VERCEL_CONTROL_PLANE_HEAD',
      };
    },
    async compareAndSwap(input){assert.equal(input.expectedEtag,etag);body=input.body;etag='"eu-2"';writes++;return {committed:true,etag};},
    get ledger(){return body===null?null:JSON.parse(body);},get writes(){return writes;},get observations(){return observations;},get artifacts(){return artifacts;},
  };
}
const cycleNow='2026-11-13T17:15:00.000Z';let evidenceCalls=0;
const radarAsset=(symbol,exchangeMic='XMIL')=>({
  symbol,name:symbol,assetClass:'Azioni',currency:exchangeMic==='XMIL'?'EUR':'USD',price:20,riskScore:40,
  technical:{exchangeMic,yahooSymbol:symbol+'.MI',source:'Yahoo Finance chart (synthetic)',
    observedAt:'2026-11-13T08:00:00.000Z',timestampSemantics:'DAILY_CANDLE_SESSION_BUCKET_NOT_LAST_TRADE',
    dailyBarCompletion:{status:'RESEARCH_SESSION_COMPLETED'},scores:{dataCompleteness:100,trend:80},
    indicators:{rsi14:60,sma20:18,sma50:17},returns:{oneMonthPercent:8,threeMonthPercent:12}},
});
const radarTerminal=(...assets)=>({generatedAt:cycleNow,assets,
  worldResearch:{brokerOrdersAllowed:false,paperEligible:0,verifiedExecutableQuotes:0}});
const ensureEvidenceContext=async input=>{evidenceCalls++;assert.equal(input.sessionDate,'2026-11-16');
  assert.deepEqual(input.observedSymbols,['ENEL']);
  assert.equal(input.rawEvidence.sessionDate,sessionDate);assert.match(input.rawEvidence.euronextHash,/^[a-f0-9]{64}$/);return {changed:true};};
const cycleStore=memory();
const cycle=await runOneGlobalCloudEuProspectiveCycle({storage:cycleStore,clock:()=>cycleNow,fetcher,ensureEvidenceContext,
  readWorldTerminal:async()=>radarTerminal(radarAsset('ENEL'),radarAsset('AAPL','XNAS'))});
assert.equal(cycle.state,'EU_PROSPECTIVE_SIGNAL_COMMITTED_PRIVATE');assert.equal(cycle.newSignals,1);
assert.equal(cycle.radarState,'WORLD_RADAR_BUY_PRIORITIZED');
assert.equal(cycle.radarOpportunities,2);
assert.equal(cycle.radarMatchedInstruments,1);
assert.equal(cycle.radarQualifiedBuys,1);
// SYNTHETIC partial coverage: only ENEL exists in fixture; the other five
// official identities fail parsing. The successful SIGNAL must still account
// for ALL six attempted pairs, or the strict public forensic report rejects
// the result after the original journal CAS has already committed.
assert.equal(cycle.validatedCandidatePairs,1);
assert.equal(cycle.rejectedCandidatePairs,5);
assert.equal(cycle.sourcePairsAttempted,Object.keys(ONE_GLOBAL_MILAN_INSTRUMENTS).length);
assert.equal(cycle.sourcePairsAttempted,cycle.validatedCandidatePairs+cycle.rejectedCandidatePairs);
assert.equal(cycle.paperFillsCreated,0);assert.equal(cycleStore.writes,1);assert.equal(cycleStore.observations,1);
assert.equal(cycleStore.artifacts,3);assert.equal(evidenceCalls,1);
assert.deepEqual(cycleStore.ledger.events.slice(0,existing.events.length),existing.events);
assert.equal(cycleStore.ledger.events.at(-1).kind,'SIGNAL');assert.equal(cycleStore.ledger.events.at(-1).key,'XMIL:ENEL');
const selectedArchive=await cycleStore.readResearchObservation(cycleStore.ledger.events.at(-1).sourceSnapshotHash);
assert.equal(JSON.parse(selectedArchive.body).radarSelection.isin,isin);
assert.equal(replayOneGlobalEodPaperLedger(cycleStore.ledger).virtualBuys,0);
const multiVenueFetcher=(url,init)=>String(url).includes('marketdata.euronext.com')?new Response(allPrimary)
  :String(url)===discoveryUrl?new Response(allSecondary):fetcher(url,init);
for(const [readWorldTerminal,inputFetcher,expectedState,expectedKey,matched] of [
  [async()=>radarTerminal(radarAsset('BAMI')),multiVenueFetcher,'WORLD_RADAR_BUY_PRIORITIZED','XMIL:BAMI',1],
  [async()=>radarTerminal(radarAsset('BAMI')),fetcher,'WORLD_RADAR_NO_QUALIFIED_BUY','XMIL:ENEL',1],
  [async()=>radarTerminal({...radarAsset('BAMI'),currency:'USD'}),multiVenueFetcher,'WORLD_RADAR_NO_QUALIFIED_BUY','XMIL:ENEL',0],
  [async()=>radarTerminal({...radarAsset('BAMI'),globalVenueResearchOnly:true,targetWeightPercent:1}),
    multiVenueFetcher,'WORLD_RADAR_UNAVAILABLE','XMIL:ENEL',0],
  [async()=>{throw Error('synthetic terminal failure');},multiVenueFetcher,'WORLD_RADAR_UNAVAILABLE','XMIL:ENEL',0],
  [async()=>({...radarTerminal(radarAsset('BAMI')),generatedAt:'2026-11-13T08:00:00.000Z'}),multiVenueFetcher,
    'WORLD_RADAR_STALE','XMIL:ENEL',0],
]){
  const storage=memory();
  const result=await runOneGlobalCloudEuProspectiveCycle({storage,clock:()=>cycleNow,fetcher:inputFetcher,
    ensureEvidenceContext:async()=>({changed:true}),readWorldTerminal});
  assert.equal(result.radarState,expectedState);
  assert.equal(result.radarMatchedInstruments,matched);
  assert.equal(storage.ledger.events.at(-1).key,expectedKey);
  assert.equal(result.paperFillsCreated,0);
  assert.equal(result.liveTradingAllowed,false);
}

// R2 expansion regression: a candidate outside the six-name legacy set
// receives a forward signal from the SAME two verified synthetic venue files.
// Real R2 adapter with memory transport; no genuine trade or rights claimed.
for(const candidateSymbol of ['A2A','SPM']){
  const candidateKey='XMIL:'+candidateSymbol;
  const catalog=Object.values(ONE_GLOBAL_R2_MILAN_INSTRUMENTS);
  assert.equal(catalog.length,30);
  assert.equal(new Set(catalog.map(x=>x.isin)).size,30);
  assert.equal(Object.keys(ONE_GLOBAL_MILAN_INSTRUMENTS).length,6);
  assert.deepEqual(catalog.slice(6,18).map(x=>[x.symbol,x.isin]),[["A2A","IT0001233417"],["ACE","IT0001207098"],["BGN","IT0001031084"],["BMED","IT0004776628"],["BMPS","IT0005508921"],["FBK","IT0000072170"],["G","IT0000062072"],["HER","IT0001250932"],["PST","IT0003796171"],["PRY","IT0004176001"],["REC","IT0003828271"],["SRG","IT0003153415"]]);
  assert.deepEqual(catalog.slice(18).map(x=>[x.symbol,x.isin]),[["AZM","IT0003261697"],["BPE","IT0000066123"],["BC","IT0004764699"],["DIA","IT0003492391"],["INW","IT0005090300"],["ITG","IT0005211237"],["LDO","IT0003856405"],["MONC","IT0004965148"],["NEXI","IT0005366767"],["PIRC","IT0005278236"],["SPM","IT0005495657"],["UNI","IT0004810054"]]);
  const newIsin=ONE_GLOBAL_R2_MILAN_INSTRUMENTS[candidateSymbol].isin;
  const newPrimary=zipCsv(csv.replaceAll(isin,newIsin));
  const newSecondary=Buffer.from(cboeCsv().replaceAll(isin,newIsin));
  const objects=new Map();let version=0,sourceCalls=0,contextCalls=0;
  const transport=async({method,key,body,condition})=>{
    const current=objects.get(key);
    if(method==='GET'){
      if(condition['if-match']&&current?.etag!==condition['if-match'])return {status:412};
      return current?{status:200,...current}:{status:404};
    }
    if((condition['if-match']&&condition['if-match']!==current?.etag)||(condition['if-none-match']==='*'&&current))return {status:412};
    objects.set(key,{body:Buffer.from(body),etag:'"r2-eu-'+(++version)+'"'});
    return {status:200};
  };
  let fixtureClock=cycleNow;
  const r2=createProspectiveR2PaperStore({transport,clock:()=>fixtureClock});
  await r2.initialize();
  const qualifiedFetcher=async(url,init)=>{
    sourceCalls++;
    const href=String(url);
    if(href.includes('marketdata.euronext.com'))return new Response(newPrimary);
    if(href===discoveryUrl)return new Response(newSecondary);
    return fetcher(url,init);
  };
  const result=await runOneGlobalCloudEuProspectiveCycle({storage:r2,clock:()=>cycleNow,
    fetcher:qualifiedFetcher,readWorldTerminal:async()=>radarTerminal(radarAsset(candidateSymbol)),
    ensureEvidenceContext:async input=>{contextCalls++;assert.deepEqual(input.observedSymbols,[candidateSymbol]);return {changed:true};}});
  assert.equal(result.sourcePairsAttempted,30);
  assert.equal(result.validatedCandidatePairs,1);
  assert.equal(result.rejectedCandidatePairs,29);
  assert.equal(result.radarState,'WORLD_RADAR_BUY_PRIORITIZED');
  assert.equal(result.newSignals,1);
  assert.equal(result.paperFillsCreated,0);
  assert.equal(sourceCalls,3,'same shared source calls with expanded universe');
  assert.equal(contextCalls,1);
  // Independent R2 campaign: a stronger later catalog entry wins fallback
  // selection. A fresh qualified radar candidate keeps its existing priority.
  // Legacy campaign ordering is intentionally unchanged.
  if(candidateSymbol==='SPM'){
    const strongCsv=euronextCsv({auctionPrices:['10.2000000']}).replaceAll('9.9600000','10.1500000').replaceAll(isin,newIsin);
    const weakCsv=csv;
    const primaryPair=zipCsv(weakCsv+strongCsv.split('\n').slice(2).join('\n'));
    const secondaryPair=Buffer.from(cboeCsv()+cboeCsv({price:'10.1900'}).replaceAll('9.9800','10.1800').replaceAll(isin,newIsin));
    const pairFetcher=async(url,init)=>String(url).includes('marketdata.euronext.com')?new Response(primaryPair)
      :String(url)===discoveryUrl?new Response(secondaryPair):fetcher(url,init);
    // Exercise opposing metrics and each deterministic tie-break through the
    // real prospective cycle, not through a duplicate of the ranking logic.
    const makeRankFetcher=(otherPrimary,otherSecondary,otherIsin=newIsin)=>{
      const p=zipCsv(weakCsv+otherPrimary.replaceAll(isin,otherIsin).split('\n').slice(2).join('\n'));
      const s=Buffer.from(cboeCsv()+otherSecondary.replaceAll(isin,otherIsin));
      return async(url,init)=>String(url).includes('marketdata.euronext.com')?new Response(p)
        :String(url)===discoveryUrl?new Response(s):fetcher(url,init);
    };
    // SPM has higher closing prices and smaller venue divergence, but its
    // weaker continuous-last/VWAP component must lose to ENEL.
    const conflicting=euronextCsv({auctionPrices:['10.2000000']}).replaceAll('9.9600000','9.9000000');
    // Equal weakest strength: a closer independent price wins on divergence.
    const closer=cboeCsv({price:'10.0000'});
    // Double every trade quantity; prices and VWAP remain identical.
    const higherTurnover=weakCsv.replace(/,"(10[0-9]|11[01]|500|1000)","MONE"/g,
      (_,qty)=>',"'+String(Number(qty)*2)+'","MONE"');
    assert.notEqual(higherTurnover,weakCsv);
    // A2A appears later in the catalog but its key sorts before ENEL.
    const a2aIsin=ONE_GLOBAL_R2_MILAN_INSTRUMENTS.A2A.isin;
    const cases=[
      [pairFetcher,undefined,candidateKey],
      [pairFetcher,async()=>{throw Error('synthetic unavailable radar');},candidateKey],
      [pairFetcher,async()=>radarTerminal(radarAsset('ENEL')),'XMIL:ENEL'],
      [makeRankFetcher(conflicting,cboeCsv({price:'10.1900'})),undefined,'XMIL:ENEL'],
      [makeRankFetcher(weakCsv,closer),undefined,candidateKey],
      [makeRankFetcher(higherTurnover,cboeCsv()),undefined,candidateKey],
      [makeRankFetcher(weakCsv,cboeCsv(),a2aIsin),undefined,'XMIL:A2A'],
    ];
    for(const [caseFetcher,radarReader,expectedKey] of cases){
      const isolated=new Map();let seq=0,probes=0;
      const isolatedTransport=async({method,key,body,condition})=>{
        const current=isolated.get(key);
        if(method==='GET'){
          if(condition['if-match']&&current?.etag!==condition['if-match'])return {status:412};
          return current?{status:200,...current}:{status:404};
        }
        if((condition['if-match']&&condition['if-match']!==current?.etag)||(condition['if-none-match']==='*'&&current))return {status:412};
        isolated.set(key,{body:Buffer.from(body),etag:'"rank-'+(++seq)+'"'});return {status:200};
      };
      const rankStore=createProspectiveR2PaperStore({transport:isolatedTransport,clock:()=>cycleNow});
      await rankStore.initialize();
      const rank=await runOneGlobalCloudEuProspectiveCycle({storage:rankStore,clock:()=>cycleNow,readWorldTerminal:radarReader,
        fetcher:async(...args)=>{probes++;return caseFetcher(...args);},ensureEvidenceContext:async input=>{
          assert.deepEqual(input.observedSymbols,[expectedKey.split(':')[1]]);return {changed:true};}});
      assert.equal(rank.eligibleBuyCandidates,2);
      assert.equal(rank.newSignals,1);assert.equal(rank.paperFillsCreated,0);assert.equal(probes,3);
      const rankedLedger=JSON.parse((await rankStore.read()).body);
      assert.equal(rankedLedger.events[0].key,expectedKey);
      assert.equal(replayOneGlobalEodPaperLedger(rankedLedger).cashEuro,1000);
    }
    const legacy=memory();
    await runOneGlobalCloudEuProspectiveCycle({storage:legacy,clock:()=>cycleNow,fetcher:pairFetcher,
      ensureEvidenceContext:async()=>({changed:true})});
    assert.equal(legacy.ledger.events.at(-1).key,'XMIL:ENEL');
    console.log('PASS synthetic R2 fallback ranks qualified dual-venue BUYs, radar priority retained, no extra requests or fills.');
  }
  const ledger=JSON.parse((await r2.read()).body);
  assert.equal(ledger.events.length,1);
  assert.equal(ledger.events[0].key,candidateKey);
  assert.equal(ledger.events[0].sourceRightsIndependentlyCertified,false);
  assert.equal(replayOneGlobalEodPaperLedger(ledger).virtualBuys,0);
  const duplicate=await runOneGlobalCloudEuProspectiveCycle({storage:r2,clock:()=>cycleNow,
    fetcher:async()=>{throw Error('same-day duplicate must not collect');}});
  assert.equal(duplicate.state,'EU_SESSION_SIGNAL_ALREADY_COMMITTED');
  assert.equal(duplicate.newSignals,0);
  assert.equal(JSON.parse((await r2.read()).body).events.length,1);
  const bearish=buildOneGlobalEuDualVenueReport({euronextRaw:zipCsv(euronextCsv({auctionPrices:['9.1000000']}).replaceAll('9.9600000','9.0000000').replaceAll(isin,newIsin)),
    cboeRaw:Buffer.from(cboeCsv({price:'9.0900'}).replaceAll(isin,newIsin)),symbol:candidateSymbol,sessionDate,observedAt:cycleNow});
  assert.equal(isOneGlobalEuConfirmedExitResearch(bearish),true);
  assert.equal(isOneGlobalEuConfirmedExitResearch({...bearish,key:'XMIL:ENEL'}),false);

  // End-to-end R2 settlement on the reviewed NEXT session, then a confirmed
  // bearish SELL signal and its following-session FILL. All inputs below
  // (including owner review documents) are isolated synthetic fixtures.
  const nextDay='2026-11-16',exitDay='2026-11-17';
  const docs=[];
  const doc=(kind,value)=>{
    const bytes=Buffer.from(typeof value==='string'?value:JSON.stringify(value));
    const sha256=createHash('sha256').update(bytes).digest('hex');
    docs.push({kind,sha256,bodyBase64:bytes.toString('base64')});return sha256;
  };
  const authorityEvidenceSha256=doc('ORIGINAL_OWNER_PAPER_CONSENT',authority);
  const identity={key:candidateKey,mic:'XMIL',currency:'EUR'};
  const context={kind:'ONE_GLOBAL_PRIVATE_SETTLEMENT_CONTEXT',authority,authorityEvidenceSha256,documents:docs,
    markets:[{...identity,sources:['euronext-mifir','cboe-eu-mifir'].map((providerId,i)=>({
      providerId,...identity,symbol:newIsin,sourceFamily:i?'cboe-ceux-orderbook':'euronext-mtaa-primary',
      reviewedByOwner:true,reviewedAt:cycleNow,
      independenceEvidenceSha256:doc('PROVIDER_UPSTREAM_PROVENANCE','SYNTHETIC '+candidateSymbol+' dual venue proof '+i),
    })),ownerReviewedRights:syntheticRights.map((right,i)=>({...right,
      evidenceSha256:doc('ORIGINAL_PROVIDER_USAGE_RIGHTS','SYNTHETIC '+candidateSymbol+' private right '+i)}))}],
    sessions:[nextDay,exitDay].map(sessionDate=>({mic:'XMIL',sessionDate,...oneGlobalMilanSession(sessionDate),
      reviewedByOwner:true,reviewedAt:cycleNow,
      evidenceSha256:doc('ORIGINAL_EXCHANGE_SESSION','SYNTHETIC '+candidateSymbol+' exact session '+sessionDate)}))};
  await r2.writeSettlementContext({expectedEtag:null,body:JSON.stringify(context,null,2)+'\n'});
  const providerFixture=({day,down=false})=>{
    const compact=day.replaceAll('-',''),url=discoveryUrl.replace('20261113',compact);
    const primary=down?euronextCsv({auctionPrices:['9.1000000']}).replaceAll('9.9600000','9.0000000'):euronextCsv();
    const primaryBytes=zipCsv(primary.replaceAll(isin,newIsin).replaceAll(sessionDate,day));
    const secondaryBytes=Buffer.from(cboeCsv(down?{price:'9.0900'}:{}).replaceAll(isin,newIsin).replaceAll(sessionDate,day));
    return async(input,init)=>{
      const href=String(input);assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
      if(href.includes('marketdata.euronext.com'))return new Response(primaryBytes);
      if(href.startsWith('https://www-api.cboe.com/europe/equities/transparency_data/get_file_map?')){
        assert.equal(new URL(href).searchParams.get('date'),day);
        return Response.json({daily:[],minute:[{filename:'eqt_trade_CEUX_'+compact+'_1629.csv',serveUrl:url}]});
      }
      assert.equal(href,url);return new Response(secondaryBytes);
    };
  };
  // Wrong exact instrument mapping must fail even with a real catalog ISIN.
  const wrongContext=structuredClone(context);
  wrongContext.markets[0].sources[0].symbol=ONE_GLOBAL_MILAN_INSTRUMENTS.BAMI.isin;
  assert.throws(()=>validateOneGlobalSettlementContext({context:wrongContext,signal:ledger.events[0],
    nowIso:nextDay+'T17:15:00.000Z'}),/MILAN_SOURCE_ISIN_MISMATCH/);
  fixtureClock=nextDay+'T17:15:00.000Z';
  const declined=providerFixture({day:nextDay,down:true});
  const buy=await runOneGlobalCloudSettlementCycle({storage:r2,clock:()=>fixtureClock,fetcher:declined});
  assert.equal(buy.paperFillsCreated,1,JSON.stringify(buy.settlementBlockers));
  assert.equal(buy.prospectiveJournalVerified,true);
  assert.equal(buy.originalJournalVerified,false);
  const acquired=JSON.parse((await r2.read()).body);
  assert.deepEqual(acquired.events.slice(0,1),ledger.events);
  assert.equal(acquired.events.at(-1).kind,'FILL');
  assert.equal(acquired.events.at(-1).key,candidateKey);
  assert.equal(acquired.events.at(-1).side,'BUY');
  assert.equal(acquired.events.at(-1).sessionDate,nextDay);
  const position=replayOneGlobalEodPaperLedger(acquired).positions[candidateKey];
  assert(position.quantity>0);
  fixtureClock=nextDay+'T17:20:00.000Z';
  const exit=await runOneGlobalCloudEuProspectiveCycle({storage:r2,clock:()=>fixtureClock,fetcher:declined,
    ensureEvidenceContext:async input=>{assert.deepEqual(input.observedSymbols,[candidateSymbol]);
      assert.equal(input.sessionDate,exitDay);return {changed:false};}});
  assert.equal(exit.state,'EU_PROSPECTIVE_EXIT_SIGNAL_COMMITTED_PRIVATE');
  assert.equal(exit.newSignals,1);assert.equal(exit.paperFillsCreated,0);
  const exiting=JSON.parse((await r2.read()).body);
  assert.deepEqual(exiting.events.slice(0,2),acquired.events);
  assert.equal(exiting.events.at(-1).side,'SELL');
  assert.equal(exiting.events.at(-1).key,candidateKey);
  fixtureClock=exitDay+'T17:15:00.000Z';
  const sale=await runOneGlobalCloudSettlementCycle({storage:r2,clock:()=>fixtureClock,
    fetcher:providerFixture({day:exitDay,down:true})});
  assert.equal(sale.paperFillsCreated,1,JSON.stringify(sale.settlementBlockers));
  const final=JSON.parse((await r2.read()).body),replay=replayOneGlobalEodPaperLedger(final);
  assert.deepEqual(final.events.slice(0,3),exiting.events);
  assert.equal(final.events.at(-1).side,'SELL');
  assert.equal(final.events.at(-1).sessionDate,exitDay);
  assert.equal(replay.virtualBuys,1);assert.equal(replay.virtualSells,1);
  assert.equal(replay.closedVirtualRoundTrips,1);
  assert.equal(replay.positions[candidateKey]?.quantity??0,0);
  assert.equal(replay.pendingSignals.length,0);
  assert(Number.isFinite(replay.realizedNetEuro));
  assert.equal((await r2.verifyCurrentSnapshot()).verified,true);
  for(const report of [buy,sale]){
    assert.equal(report.certifiedTrades,0);assert.equal(report.phase9Credit,0);
    assert.equal(report.liveTradingAllowed,false);assert.equal(report.brokerConnectivityAllowed,false);
  }
  assert.equal((await runOneGlobalCloudSettlementCycle({storage:r2,clock:()=>fixtureClock,
    fetcher:async()=>{throw Error('Closed cycle must never fetch');}})).paperFillsCreated,0);
  console.log('PASS synthetic R2 '+candidateSymbol+' BUY/FILL/SELL/FILL, exact next sessions and net result, no real or certified trades.');

}

// Before the EU journal CAS, re-read the immutable original bytes and
// authoritative provider HEAD timestamp. All failures refuse a SIGNAL.
const negativeEnsureContext=async()=>({changed:true});
for(const mode of ['MISSING_ORIGINAL','MUTATED_BYTES','UNTRUSTED_HTTP_DATE','FUTURE_ARCHIVE','MISSING_TIMESTAMP']){
  const st=memory(),read=st.readResearchObservation.bind(st);
  st.readResearchObservation=async hash=>{
    const original=await read(hash);
    if(mode==='MISSING_ORIGINAL')return null;
    if(mode==='MUTATED_BYTES')return {...original,body:Buffer.from('changed synthetic research data')};
    if(mode==='UNTRUSTED_HTTP_DATE')return {...original,uploadedAtSource:'HTTP_LAST_MODIFIED'};
    if(mode==='FUTURE_ARCHIVE')return {...original,uploadedAt:new Date('2026-11-13T17:15:01.000Z')};
    return {...original,uploadedAt:null};
  };
  await assert.rejects(runOneGlobalCloudEuProspectiveCycle({
    storage:st,clock:()=>cycleNow,fetcher,ensureEvidenceContext:negativeEnsureContext}),/CLOUD_SIGNAL_ORIGIN_/);
  assert.equal(st.writes,0,'Never add EU SIGNAL with unproven archive '+mode);
}
const noEuHead=memory();noEuHead.readResearchObservation=undefined;
await assert.rejects(runOneGlobalCloudEuProspectiveCycle({
  storage:noEuHead,clock:()=>cycleNow,fetcher,ensureEvidenceContext:negativeEnsureContext}),
  /CLOUD_EU_SIGNAL_CYCLE_PRIVATE_EVIDENCE_STORE_REQUIRED/);
assert.equal(noEuHead.writes,0);
const euRollback=memory();let euTicks=0;
const rollbackClock=()=>++euTicks<=4?cycleNow:'2026-11-13T17:14:59.000Z';
await assert.rejects(runOneGlobalCloudEuProspectiveCycle({
  storage:euRollback,clock:rollbackClock,fetcher,ensureEvidenceContext:negativeEnsureContext}),
  /CLOUD_SIGNAL_ORIGIN_ORIGINAL_ARCHIVE_LATER_THAN_SIGNAL_CLOCK/);
assert.equal(euRollback.writes,0,'EU rollback inside CAS cannot create SIGNAL');

const repeated=await runOneGlobalCloudEuProspectiveCycle({storage:cycleStore,clock:()=>cycleNow,fetcher,ensureEvidenceContext});
assert.equal(repeated.state,'EU_SESSION_SIGNAL_ALREADY_COMMITTED');assert.equal(cycleStore.writes,1);assert.equal(evidenceCalls,1);
// Confirmed deterioration can produce a prospective SELL even below original
// acquisition cost. No neutral/down-day-only EXIT and no duplicate BUY.
const dropZip=zipCsv(euronextCsv({auctionPrices:['9.1000000']}).replaceAll('9.9600000','9.0000000'));
const dropCboe=Buffer.from(cboeCsv({price:'9.0900'}));
const bearishReport=buildOneGlobalEuDualVenueReport({euronextRaw:dropZip,cboeRaw:dropCboe,
  symbol:'ENEL',sessionDate,observedAt:'2026-11-13T17:15:00.000Z'});
assert.equal(bearishReport.researchIndicator,'NO_UPTREND');
assert.equal(isOneGlobalEuConfirmedExitResearch(report),false);
assert.equal(isOneGlobalEuConfirmedExitResearch(bearishReport),true);
assert.equal(isOneGlobalEuConfirmedExitResearch({...bearishReport,closeDifferencePct:1}),false);
assert.equal(isOneGlobalEuConfirmedExitResearch({...bearishReport,
  primary:{...bearishReport.primary,continuousLast:bearishReport.primary.vwap}}),false);
const dropFetcher=async(url,init)=>{
  const href=String(url);
  if(href.includes('marketdata.euronext.com'))return new Response(dropZip);
  if(href.startsWith('https://www-api.cboe.com/europe/equities/transparency_data/get_file_map?'))
    return new Response(discovery);
  if(href===discoveryUrl)return new Response(dropCboe);
  throw Error('unexpected decline fixture URL');
};
const held=memory(settled.ledger);
const exitCycle=await runOneGlobalCloudEuProspectiveCycle({storage:held,
  clock:()=>cycleNow,fetcher:dropFetcher,ensureEvidenceContext});
assert.equal(exitCycle.state,'EU_PROSPECTIVE_EXIT_SIGNAL_COMMITTED_PRIVATE');
assert.equal(exitCycle.newSignals,1);assert.equal(exitCycle.paperFillsCreated,0);
assert.equal(held.ledger.events.at(-1).side,'SELL');
assert.equal(held.ledger.events.at(-1).strategyReason,'DOWNTREND_EXIT');
assert.equal(held.ledger.events.at(-1).sourceRightsIndependentlyCertified,false);
assert.deepEqual(held.ledger.events.slice(0,settled.ledger.events.length),settled.ledger.events);
assert.equal(held.ledger.cashEuro,settled.ledger.cashEuro);
assert.deepEqual(held.ledger.positions,settled.ledger.positions);
assert.equal(replayOneGlobalEodPaperLedger(held.ledger).virtualSells,0,
  'Research SELL is pending: execution requires the actual NEXT completed session');
const repeatedExit=await runOneGlobalCloudEuProspectiveCycle({storage:held,
  clock:()=>cycleNow,fetcher:async()=>{throw Error('duplicate must not fetch');},ensureEvidenceContext});
assert.equal(repeatedExit.state,'EU_SESSION_SIGNAL_ALREADY_COMMITTED');
const heldNeutral=memory(settled.ledger);
const neutralCycle=await runOneGlobalCloudEuProspectiveCycle({storage:heldNeutral,
  clock:()=>cycleNow,fetcher,ensureEvidenceContext});
assert.equal(neutralCycle.newSignals,0,'An uptrend cannot generate a duplicate BUY for holdings');
assert.equal(neutralCycle.state,'EU_PARTIAL_SOURCE_PAIR_UNAVAILABLE',
  'One usable venue pair cannot prove no uptrend across all six candidates');
assert(neutralCycle.validatedCandidatePairs>0&&neutralCycle.rejectedCandidatePairs>0);
assert.equal(neutralCycle.sourcePairsAttempted,
  neutralCycle.validatedCandidatePairs+neutralCycle.rejectedCandidatePairs);
assert.equal(heldNeutral.writes,0);
assert.equal(heldNeutral.artifacts,0);
assert.equal(heldNeutral.observations,0);
// Both HTTPS requests may succeed while neither official venue parser can
// establish a usable close. This is unavailable evidence, NOT a measured no-uptrend.
const invalidVenueStore=memory();
const invalidVenueZip=zipCsv(euronextCsv({venue:'XPAR'}));
const invalidVenueFetcher=async(url,init)=>String(url).includes('marketdata.euronext.com')
  ?new Response(invalidVenueZip):fetcher(url,init);
const invalidVenueCycle=await runOneGlobalCloudEuProspectiveCycle({storage:invalidVenueStore,
  clock:()=>cycleNow,fetcher:invalidVenueFetcher,ensureEvidenceContext});
assert.equal(invalidVenueCycle.state,'EU_OFFICIAL_SOURCE_PAIR_UNAVAILABLE');
assert(invalidVenueCycle.sourcePairsAttempted>=1);
assert.equal(invalidVenueCycle.validatedCandidatePairs,0);
assert.equal(invalidVenueCycle.eligibleBuyCandidates,0);
assert.equal(invalidVenueCycle.newSignals,0);
assert.equal(invalidVenueCycle.paperFillsCreated,0);
assert.equal(invalidVenueStore.writes,0);
assert.equal(invalidVenueStore.artifacts,0);
assert.equal(invalidVenueStore.observations,0);
// Valid independent venue files can still disagree materially on the exact
// close. A rejected BUY is then a source-consensus blocker, NOT "no uptrend".
const divergentStore=memory();
const divergentFetcher=async(url,init)=>String(url)===discoveryUrl
  ?new Response(Buffer.from(cboeCsv({price:'9.0000'})))
  :fetcher(url,init);
const divergentCycle=await runOneGlobalCloudEuProspectiveCycle({
  storage:divergentStore,clock:()=>cycleNow,fetcher:divergentFetcher,
  ensureEvidenceContext:async()=>{throw Error('Divergent sources must not reach consent/context writes');},
});
assert.equal(divergentCycle.state,'EU_DUAL_VENUE_CLOSE_DIVERGENCE');
assert.equal(divergentCycle.validatedCandidatePairs,1);
assert.equal(divergentCycle.agreedCandidatePairs,0);
assert.equal(divergentCycle.uptrendCandidatePairs,1);
assert.equal(divergentCycle.eligibleBuyCandidates,0);
assert.equal(divergentCycle.eligibleExitCandidates,0);
assert.equal(divergentCycle.newSignals,0);
assert.equal(divergentCycle.paperFillsCreated,0);
assert.equal(divergentStore.writes,0,'Disagreement cannot commit a SIGNAL');
assert.equal(divergentStore.artifacts,0,'No divergent raw files promoted to a paper archive');
assert.equal(divergentStore.observations,0);

const weekendStore=memory();
const weekend=await runOneGlobalCloudEuProspectiveCycle({storage:weekendStore,clock:()=>'2026-11-14T17:15:00.000Z',
  fetcher:async()=>{throw Error('weekend must not fetch');},ensureEvidenceContext});
assert.equal(weekend.state,'EU_OUTSIDE_POSTCLOSE_WINDOW');assert.equal(weekendStore.artifacts,0);assert.equal(weekendStore.writes,0);
await assert.rejects(runOneGlobalCloudEuProspectiveCycle({storage:memory(null),clock:()=>cycleNow,fetcher,ensureEvidenceContext}),/ORIGINAL_JOURNAL_REQUIRED/);

// Before Monday's market, verify the exact CET clock and Tuesday next-session
// reservation with SYNTHETIC provider bytes. Never fabricate actual BAMI/ENEL
// observations, market consent, external sources or Monday FILL evidence.
const monday='2026-11-16',tuesday='2026-11-17';
const mondayRaw=zipCsv(euronextCsv().replaceAll(sessionDate,monday));
const mondayCboe=Buffer.from(cboeCsv().replaceAll(sessionDate,monday));
const mondayDiscoveryUrl=discoveryUrl.replaceAll('20261113','20261116');
const mondayDiscovery=Buffer.from(JSON.stringify({
  daily:[],minute:[{filename:'eqt_trade_CEUX_20261116_1629.csv',serveUrl:mondayDiscoveryUrl}],
}));
const mondayFetcher=async(url,init)=>{
  const href=String(url);
  assert.equal(init.redirect,'error');
  assert.equal(init.cache,'no-store');
  if(href.includes('marketdata.euronext.com'))return new Response(mondayRaw);
  if(href.startsWith('https://www-api.cboe.com/europe/equities/transparency_data/get_file_map?')){
    assert.equal(new URL(href).searchParams.get('date'),monday);
    return new Response(mondayDiscovery);
  }
  if(href===mondayDiscoveryUrl)return new Response(mondayCboe);
  throw Error('Unexpected Monday synthetic provider URL');
};
const mondayClock='2026-11-16T17:15:00.000Z'; // 18:15 CET
const mondayStore=memory();let mondayEvidenceCalls=0;
const mondaySignal=await runOneGlobalCloudEuProspectiveCycle({storage:mondayStore,
  clock:()=>mondayClock,fetcher:mondayFetcher,
  readWorldTerminal:async()=>({...radarTerminal(radarAsset('ENEL')),generatedAt:mondayClock}),
  ensureEvidenceContext:async x=>{
    mondayEvidenceCalls++;
    assert.equal(x.sessionDate,tuesday,'Tuesday next session must be checked BEFORE signal CAS');
    assert.equal(x.rawEvidence.sessionDate,monday);
    assert.match(x.rawEvidence.cboeDiscoveryHash,/^[a-f0-9]{64}$/);
    return {changed:true};
  }});
assert.equal(mondaySignal.state,'EU_PROSPECTIVE_SIGNAL_COMMITTED_PRIVATE');
assert.equal(mondaySignal.radarState,'WORLD_RADAR_BUY_PRIORITIZED');
assert.equal(mondaySignal.newSignals,1);
assert.equal(mondaySignal.paperFillsCreated,0);
assert.equal(mondayEvidenceCalls,1);
assert.equal(mondayStore.writes,1);
assert.equal(mondayStore.ledger.events.at(-1).referenceSessionDate,monday);
assert.equal(replayOneGlobalEodPaperLedger(mondayStore.ledger).virtualBuys,0);
assert.equal(oneGlobalMilanSession(tuesday).sessionOpenedAt,'2026-11-17T08:00:00.000Z');
assert.equal(oneGlobalMilanSession(tuesday).sessionClosedAt,'2026-11-17T16:35:30.000Z');
// Within the strict 48h window, the Wednesday current-day endpoint no longer
// contains Tuesday's complete close. Read the previous file, then require
// the exact Tuesday rows; never substitute Wednesday's price or session.
const tuesdayZip=zipCsv(euronextCsv().replaceAll(sessionDate,tuesday));
const wednesdayZip=zipCsv(euronextCsv().replaceAll(sessionDate,'2026-11-18'));
const settlementSource={providerId:'euronext-mifir',symbol:isin,
  sourceFamily:'euronext-mtaa-primary',...signal};
const selectors=[];
const recoveredTuesday=await fetchOneGlobalSettlementSource({source:settlementSource,signal,
  sessionDate:tuesday,clock:()=>'2026-11-18T08:30:00.000Z',fetcher:async url=>{
    const selector=new URL(url).pathname.split('/').at(-2);selectors.push(selector);
    return new Response(selector==='CURRENT_TRADING_DAY'?wednesdayZip:tuesdayZip);
  }});
assert.deepEqual(selectors,['CURRENT_TRADING_DAY','PREVIOUS_TRADING_DAY']);
assert.equal(recoveredTuesday.receipt.sessionDate,tuesday);
assert.equal(recoveredTuesday.receipt.payloadSha256,createHash('sha256').update(tuesdayZip).digest('hex'));
assert.equal(recoveredTuesday.receipt.close,10);
assert.equal(recoveredTuesday.receipt.tradeAt,'2026-11-17T16:35:00.000Z');
// Carry the actual Monday fixture SIGNAL through Tuesday acquisition, original
// evidence gates, raw archival, CAS, full replay and idempotent second run.
// No production journal, network, consent or provider evidence is used here.
const docs=[];
const originalDoc=(kind,value)=>{
  const body=Buffer.from(typeof value==='string'?value:JSON.stringify(value));
  const sha256=createHash('sha256').update(body).digest('hex');
  docs.push({kind,sha256,bodyBase64:body.toString('base64')});return sha256;
};
const authorityEvidenceSha256=originalDoc('ORIGINAL_OWNER_PAPER_CONSENT',authority);
const mondayOriginalContext={kind:'ONE_GLOBAL_PRIVATE_SETTLEMENT_CONTEXT',authority,
  authorityEvidenceSha256,documents:docs,markets:[{...signal,sources:['euronext-mifir','cboe-eu-mifir'].map((providerId,i)=>({
    providerId,...signal,symbol:isin,sourceFamily:i?'cboe-ceux-orderbook':'euronext-mtaa-primary',
    reviewedByOwner:true,reviewedAt:mondayClock,
    independenceEvidenceSha256:originalDoc('PROVIDER_UPSTREAM_PROVENANCE','SYNTHETIC ONLY separate venue evidence '+i),
  })),ownerReviewedRights:syntheticRights.map((r,i)=>({...r,
    evidenceSha256:originalDoc('ORIGINAL_PROVIDER_USAGE_RIGHTS','SYNTHETIC ONLY internal-use right '+i)}))}],
  sessions:[{mic:'XMIL',sessionDate:tuesday,...oneGlobalMilanSession(tuesday),
    reviewedByOwner:true,reviewedAt:mondayClock,
    evidenceSha256:originalDoc('ORIGINAL_EXCHANGE_SESSION','SYNTHETIC ONLY exact Tuesday exchange session')}],
};
const originalContextBody=JSON.stringify(mondayOriginalContext);
// A valid ISIN from the same venue can still identify the wrong instrument.
// Check both provider mappings before the next session or any price request.
for(const providerId of ['euronext-mifir','cboe-eu-mifir']){
  const context=structuredClone(mondayOriginalContext);
  const source=context.markets[0].sources.find(item=>item.providerId===providerId);
  source.symbol=ONE_GLOBAL_MILAN_INSTRUMENTS.BAMI.isin;
  for(const nowIso of ['2026-11-17T17:15:00.000Z',mondayClock]){
    assert.throws(()=>validateOneGlobalSettlementContext({
      context,signal:mondayStore.ledger.events.at(-1),nowIso,
    }),/CLOUD_SETTLEMENT_MILAN_SOURCE_ISIN_MISMATCH/,providerId);
  }
}
{
  assert.throws(()=>validateOneGlobalSettlementContext({
    context:mondayOriginalContext,signal:mondayStore.ledger.events.at(-1),nowIso:mondayClock,
  }),/CLOUD_SETTLEMENT_NEXT_SESSION_NOT_COMPLETED/);
}
// An authenticating storage double exercises the context importer. Only the
// instrument with two agreeing reports may receive a new provenance mapping.
{
  const capturedPolicies=Object.values(ONE_GLOBAL_EU_RIGHTS_DOCUMENTS).map(policy=>{
    const body=Buffer.from(JSON.stringify({providerId:policy.providerId,
      originalDocumentSha256:policy.sha256,usageScope:'PRIVATE_PERSONAL_PAPER_SIMULATION'}));
    return {kind:'OFFICIAL_PROVIDER_USAGE_RIGHTS_CAPTURE',sha256:createHash('sha256').update(body).digest('hex'),
      bodyBase64:body.toString('base64')};
  });
  let snapshot={etag:'initial',body:JSON.stringify({...mondayOriginalContext,markets:[],sessions:[],
    documents:[docs.find(doc=>doc.sha256===authorityEvidenceSha256),...capturedPolicies]})};
  const storage={privateAccess:true,durable:true,atomicCompareAndSwap:true,
    read:async()=>({body:JSON.stringify(existing),etag:'journal'}),
    readSettlementContext:async()=>snapshot,
    createSourceArtifact:async()=>{throw Error('Existing policies require no download');},
    createResearchObservation:async()=>({created:true}),
    async writeSettlementContext({expectedEtag,body}){
      assert.equal(expectedEtag,snapshot.etag);snapshot={body,etag:'updated'};return {committed:true,etag:snapshot.etag};
    }};
  const rawEvidence={sessionDate:monday,euronextHash:'a'.repeat(64),cboeHash:'b'.repeat(64),cboeDiscoveryHash:'c'.repeat(64)};
  await ensureOneGlobalEuEvidenceContext({storage,nowIso:mondayClock,observedSymbols:['ENEL'],rawEvidence});
  assert.deepEqual(JSON.parse(snapshot.body).markets.map(m=>m.key),['XMIL:ENEL']);
}
mondayStore.readSettlementContext=async()=>({body:originalContextBody,etag:'"synthetic-monday-context"'});
const tuesdayDiscoveryUrl=discoveryUrl.replaceAll('20261113','20261117');
const tuesdayFetcher=async url=>{
  const href=String(url);
  if(href.includes('marketdata.euronext.com'))return new Response(tuesdayZip);
  if(href.startsWith('https://www-api.cboe.com/europe/equities/transparency_data/get_file_map?')){
    assert.equal(new URL(href).searchParams.get('date'),tuesday);
    return Response.json({daily:[],minute:[{filename:'eqt_trade_CEUX_20261117_1629.csv',serveUrl:tuesdayDiscoveryUrl}]});
  }
  assert.equal(href,tuesdayDiscoveryUrl);return new Response(cboeCsv().replaceAll(sessionDate,tuesday));
};
const beforeTuesday=structuredClone(mondayStore.ledger);
const tuesdayResult=await runOneGlobalCloudSettlementCycle({storage:mondayStore,
  clock:()=>'2026-11-17T17:15:00.000Z',fetcher:tuesdayFetcher});
assert.equal(tuesdayResult.paperFillsCreated,1);assert.equal(tuesdayResult.sourceEvidenceArchived,true);
assert.equal(mondayStore.writes,2,'Exactly one Monday SIGNAL and one Tuesday fixture FILL');
assert.deepEqual(mondayStore.ledger.events.slice(0,-1),beforeTuesday.events);
assert.equal(mondayStore.ledger.events.at(-1).signalHash,beforeTuesday.lastHash);
assert.equal(mondayStore.ledger.events.at(-1).sessionDate,tuesday);
assert.match(mondayStore.ledger.events.at(-1).settlementEvidenceArchiveSha256,/^[a-f0-9]{64}$/);
assert(Date.parse(mondayStore.ledger.events.at(-1).recordedAt)>=
  (await mondayStore.readResearchObservation(mondayStore.ledger.events.at(-1)
    .settlementEvidenceArchiveSha256)).uploadedAt.getTime(),
  'Original next-session synthetic FILL timestamp cannot predate private source evidence');
assert.equal(replayOneGlobalEodPaperLedger(mondayStore.ledger).virtualBuys,1);
const tuesdayAgain=await runOneGlobalCloudSettlementCycle({storage:mondayStore,
  clock:()=>'2026-11-17T18:15:00.000Z',fetcher:async()=>{throw Error('Already settled EU signal must not refetch');}});
assert.equal(tuesdayAgain.paperFillsCreated,0);assert.equal(mondayStore.writes,2);
assert.equal(tuesdayAgain.liveTradingAllowed,false);
// A held instrument must not acquire another BUY signal that the strict
// settlement engine can never execute. Other unheld candidates remain eligible.
const heldTuesday=await runOneGlobalCloudEuProspectiveCycle({storage:mondayStore,
  clock:()=>'2026-11-17T17:20:00.000Z',fetcher:tuesdayFetcher,
  ensureEvidenceContext:async()=>{throw Error('Held instrument must not archive another signal');}});
assert.equal(heldTuesday.newSignals,0);assert.equal(heldTuesday.sourcePairsAttempted,6,
  'Held ENEL must be observed for SELL while five other Milan candidates remain eligible for research');
assert.equal(heldTuesday.state,'EU_PARTIAL_SOURCE_PAIR_UNAVAILABLE',
  'Held ENEL uptrend cannot duplicate a BUY; remaining candidates require valid source pairs');
assert(heldTuesday.validatedCandidatePairs>=1,'A valid venue pair was parsed');
assert(heldTuesday.uptrendCandidatePairs>=1,'Measured uptrend must be distinguishable from eligible BUY');
assert.equal(heldTuesday.eligibleBuyCandidates,0,'Already held cannot count as qualified BUY');
assert.equal(heldTuesday.eligibleExitCandidates,0,'Uptrend is not a qualified SELL exit');
assert.equal(mondayStore.writes,2,'held ENEL must not create a permanently blocked second BUY');
console.log('PASS complete 16-17 November chain: Monday forward SIGNAL -> Tuesday exact dual venue -> originals -> archive -> CAS -> hash replay -> no duplicate. SYNTHETIC ONLY.');
const bothWrong=[];
await assert.rejects(fetchOneGlobalSettlementSource({source:settlementSource,signal,
  sessionDate:tuesday,clock:()=>'2026-11-18T08:30:00.000Z',fetcher:async url=>{
    bothWrong.push(String(url));return new Response(wednesdayZip);
  }}),/EURONEXT_SESSION_INCOMPLETE/);
assert.equal(bothWrong.length,2,'Never accept a different session from either official selector');
for(const errorMode of ['SAME_DAY','TRANSPORT','CORRUPTION']){
  let requests=0;
  await assert.rejects(fetchOneGlobalSettlementSource({source:settlementSource,signal,
    sessionDate:tuesday,clock:()=>errorMode==='SAME_DAY'?'2026-11-17T17:15:00.000Z':'2026-11-18T08:30:00.000Z',
    fetcher:async()=>{requests++;
      if(errorMode==='TRANSPORT')throw Error('PRIVATE_TRANSPORT_DETAIL');
      return new Response(errorMode==='CORRUPTION'?Buffer.from('invalid zip bytes for regression'):wednesdayZip);
    }}));
  assert.equal(requests,1,'No fallback for same-day, failed transport or damaged originals');
}
// Exercise each actual scheduled November slot, not only one mocked clock.
const workflow=readFileSync(new URL('../.github/workflows/one-global-eod-private-paper.yml',import.meta.url),'utf8');
assert.match(workflow,/cron: "15 17-19 \* \* 1-5"/);
for(const hour of [17,18,19]){
  const retryStore=memory(),retryClock=`2026-11-16T${hour}:15:00.000Z`;
  const retry=await runOneGlobalCloudEuProspectiveCycle({storage:retryStore,clock:()=>retryClock,
    fetcher:mondayFetcher,ensureEvidenceContext:async x=>{assert.equal(x.sessionDate,tuesday);}});
  assert.equal(retry.newSignals,1);assert.equal(retry.paperFillsCreated,0);
  const again=await runOneGlobalCloudEuProspectiveCycle({storage:retryStore,clock:()=>retryClock,
    fetcher:async()=>{throw Error('Duplicate must not fetch again');}});
  assert.equal(again.state,'EU_SESSION_SIGNAL_ALREADY_COMMITTED');
  assert.equal(retryStore.writes,1);
}
for(const badClock of ['2026-11-16T16:59:00.000Z','2026-11-16T20:01:00.000Z']){
  const outsideStore=memory();
  const outside=await runOneGlobalCloudEuProspectiveCycle({storage:outsideStore,
    clock:()=>badClock,fetcher:async()=>{throw Error('Outside postclose must not fetch');}});
  assert.equal(outside.state,'EU_OUTSIDE_POSTCLOSE_WINDOW');
  assert.equal(outsideStore.writes,0);
}
console.log('PASS Monday 16 Nov 18:15 CET prospective EU SIGNAL gate and Tuesday 17 Nov next-session preflight; SYNTHETIC ONLY, no actual market signal/FILL.');

// Policy rollover is a precise, document-hash-bound technical review.
assert.equal(CBOE_POLICY_URL,ONE_GLOBAL_EU_RIGHTS_DOCUMENTS.cboe.url);
assert.equal(ONE_GLOBAL_EU_RIGHTS_DOCUMENTS.cboe.sha256,
  'f7b94db1c37c79cb9deb63dca855907ff0f30db08ce40bc20f6c093b1a59929a');
assert.match(CBOE_POLICY_URL,/Cboe_Europe_Data_Policy_August_2026\.pdf$/);
const digest=x=>createHash('sha256').update(x).digest('hex');
function fixtureDocument(kind,value){
  const raw=Buffer.from(JSON.stringify(value));return {kind,sha256:digest(raw),bodyBase64:raw.toString('base64')};
}
const authHash='a'.repeat(64), reviewedAt='2026-11-14T23:20:00.000Z',
  revisionNow='2026-11-15T10:30:00.000Z';
function fixtureReview(subject,scope,proof){
  const x={...subject,reviewedByOwner:false,reviewedAt};
  x.technicalReview={kind:'DELEGATED_PROJECT_TECHNICAL_REVIEW',
    reviewer:{role:'DELEGATED_PROJECT_OPERATOR',name:'Codex'},scope,
    outcome:'APPROVED_FOR_DOCUMENTED_SCOPE',evidenceSha256:proof,
    authoritySnapshotHash:authHash,reviewedAt,
    reviewedCommit:'4611b2d31fa4a7c45a45cabd5fb531f79a639fc8',
    basis:'Synthetic historical public document review with exact verified original hash',
    subjectSha256:oneGlobalReviewSubjectSha256(x)};
  return x;
}
const pIds=['euronext-mifir','cboe-eu-mifir'];
const provenance=pIds.map(providerId=>fixtureDocument('OFFICIAL_PROVIDER_UPSTREAM_PROVENANCE_CAPTURE',
  {providerId,proof:'SYNTHETIC_MIC_SEPARATE_VENUE'}));
const rightCurrentEuronext=fixtureDocument('OFFICIAL_PROVIDER_USAGE_RIGHTS_CAPTURE',
  {version:1,providerId:pIds[0],usageScope:'PRIVATE_PERSONAL_PAPER_SIMULATION',
    originalDocumentSha256:ONE_GLOBAL_EU_RIGHTS_DOCUMENTS.euronext.sha256});
const rightOldCboe=fixtureDocument('OFFICIAL_PROVIDER_USAGE_RIGHTS_CAPTURE',
  {version:1,providerId:pIds[1],usageScope:'PRIVATE_PERSONAL_PAPER_SIMULATION',
    originalDocumentSha256:'9319ca470aa4cf8fb243b0ae3139f87a7936ea7c2ddf1c0c9e78e8743c2fd228'});
const rightNewCboe=fixtureDocument('OFFICIAL_PROVIDER_USAGE_RIGHTS_CAPTURE',
  {version:1,providerId:pIds[1],usageScope:'PRIVATE_PERSONAL_PAPER_SIMULATION',
    originalDocumentSha256:ONE_GLOBAL_EU_RIGHTS_DOCUMENTS.cboe.sha256});
const fixtureDocuments=[...provenance,rightCurrentEuronext,rightOldCboe,rightNewCboe];
const fixtureSources=pIds.map((providerId,i)=>fixtureReview({
  providerId,key:'XMIL:ENEL',mic:'XMIL',currency:'EUR',symbol:isin,
  sourceFamily:i?'cboe-ceux-orderbook':'euronext-mtaa-primary',
  independenceEvidenceSha256:provenance[i].sha256},'SOURCE_MAPPING',provenance[i].sha256));
const fixtureRights=[rightCurrentEuronext,rightOldCboe].map((doc,i)=>fixtureReview({
  providerId:pIds[i],mic:'XMIL',currency:'EUR',evidenceSha256:doc.sha256,
  usageScope:'PRIVATE_PERSONAL_PAPER_SIMULATION',automatedUseAllowed:true,
  validUntil:'2026-12-31T23:59:59.000Z'},'PROVIDER_USAGE_RIGHTS',doc.sha256));
const existingMarket={key:'XMIL:ENEL',mic:'XMIL',currency:'EUR',
  sources:fixtureSources,ownerReviewedRights:fixtureRights};
const reviewArgs={existing:existingMarket,instrument:{key:'XMIL:ENEL',isin},
  documents:fixtureDocuments,euronextRights:rightCurrentEuronext.sha256,
  cboeRights:rightNewCboe.sha256,authoritySnapshotHash:authHash,nowIso:revisionNow};
const upgraded=refreshExistingEuRights(reviewArgs);
assert.equal(upgraded.changed,true);
assert.deepEqual(existingMarket.ownerReviewedRights,fixtureRights,'Never mutate original review');
assert.deepEqual(upgraded.market.sources,fixtureSources,'Never rewrite source provenance');
assert.equal(upgraded.market.ownerReviewedRights[0],fixtureRights[0],
  'No re-review for unchanged Euronext policy');
const refreshed=upgraded.market.ownerReviewedRights[1];
assert.equal(refreshed.reviewedByOwner,false,'Never forge owner approval');
assert.equal(refreshed.evidenceSha256,rightNewCboe.sha256);
assert.equal(refreshed.technicalReview.reviewedCommit,
  'd47aa43e0baa2c61803b75c70393b07601b28012');
assert.equal(validOneGlobalEvidenceReview({subject:refreshed,scope:'PROVIDER_USAGE_RIGHTS',
  evidenceSha256:rightNewCboe.sha256,authoritySnapshotHash:authHash,nowIso:revisionNow}),true);
const stable=refreshExistingEuRights({...reviewArgs,existing:upgraded.market});
assert.equal(stable.changed,false,'Idempotent repeated policy review');
assert.equal(stable.market,upgraded.market);
assert.throws(()=>refreshExistingEuRights({...reviewArgs,
  documents:fixtureDocuments.filter(d=>d.sha256!==rightNewCboe.sha256)}),
  /CURRENT_POLICY_REVIEW_REQUIRED/,'Never upgrade without new official capture');
const wrongOld=fixtureDocument('OFFICIAL_PROVIDER_USAGE_RIGHTS_CAPTURE',{
  version:1,providerId:pIds[1],usageScope:'PRIVATE_PERSONAL_PAPER_SIMULATION',
  originalDocumentSha256:'f'.repeat(64)});
const wrongMarket={...existingMarket,ownerReviewedRights:[fixtureRights[0],
  fixtureReview({...fixtureRights[1],evidenceSha256:wrongOld.sha256,
    technicalReview:undefined},'PROVIDER_USAGE_RIGHTS',wrongOld.sha256)]};
assert.throws(()=>refreshExistingEuRights({...reviewArgs,existing:wrongMarket,
  documents:[...fixtureDocuments,wrongOld]}),/CURRENT_POLICY_REVIEW_REQUIRED/,
  'Unknown historical rights original must never be silently reclassified');
const ownerRight={...fixtureRights[1],reviewedByOwner:true};delete ownerRight.technicalReview;
assert.throws(()=>refreshExistingEuRights({...reviewArgs,existing:{
  ...existingMarket,ownerReviewedRights:[fixtureRights[0],ownerRight]}}),
  /CURRENT_POLICY_REVIEW_REQUIRED/,'Do not replace a personally approved document with delegated review');

// Exercise the separate EUR 5,000 route against the genuine persistence and
// raw replay code. The provider responses, consent, and R2 are all fixtures.
{
  const records=new Map();
  let version=0,nowIso=mondayClock;
  const clock=()=>nowIso;
  const transport=async ({method,key,condition,body})=>{
    const stored=records.get(key);
    if((condition['if-match']&&condition['if-match']!==stored?.etag)
      ||(condition['if-none-match']==='*'&&stored))return {status:412};
    if(method==='GET')return stored?{status:200,...stored}:{status:404};
    records.set(key,{etag:'"'+(++version)+'"',body:Buffer.from(body)});
    return {status:200};
  };
  const reviewedCommit='f'.repeat(40);
  const env={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_SHA:reviewedCommit};
  const options={env,reviewedCommit,clock,transport};
  const rightsContext=structuredClone(mondayOriginalContext);
  rightsContext.documents.push(rightCurrentEuronext,rightNewCboe);
  for(const [index,right] of rightsContext.markets[0].ownerReviewedRights.entries()){
    right.evidenceSha256=[rightCurrentEuronext,rightNewCboe][index].sha256;
    const source=rightsContext.markets[0].sources[index];
    rightsContext.documents.find(doc=>doc.sha256===source.independenceEvidenceSha256).kind='OFFICIAL_PROVIDER_UPSTREAM_PROVENANCE_CAPTURE';
  }
  const evidenceStorage=createProspectiveR2PaperStore(options);
  await evidenceStorage.initialize();
  await evidenceStorage.writeSettlementContext({expectedEtag:null,body:JSON.stringify(rightsContext)});
  const campaignBefore=(await evidenceStorage.read()).body;
  const owner=operatingAuthorityFromWitness({reviewedCommit,issueCommentId:7,
    approvedAt:'2026-11-16T08:00:00.000Z',nowIso});
  const store=createR2StrategyPaperStore(options);
  await store.initialize(owner);
  const instrument={ticker:'ENEL',exchangeMic:'XMIL',assetClass:'equity',region:'Europe',
    country:'IT',currency:'EUR',status:'active'};
  const committee={generatedAt:'2026-11-16T17:00:00.000Z',sourceGate:'GREEN',dataQuality:99,
    executionGate:'PRONTO_CON_CONFERMA',buyCandidateCount:1,
    allDecisions:[{symbol:'ENEL',decision:'COMPRA',committeeScore:86,confidence:85,riskScore:40,
      currency:'EUR',terminalDecision:'ACCUMULA',buyGapEvidence:{gaps:[]},
      entryPlan:{orderMode:'LIMITE',maxEntryPrice:11,firstTranchePercent:5}}]};
  let fetchCalls=0,providerUnavailable=false;
  const cycle=()=>runPrivateStrategyEodCycle({...options,committee,instruments:[instrument],
    fetcher:async url=>{
      fetchCalls++;
      if(providerUnavailable)throw Error('provider unavailable fixture');
      return tuesdayFetcher(url);
    }});
  assert.equal((await cycle()).state,'OPERATING_AUTHORITY_MISSING');
  await createR2StrategyOperatingAuthorityStore(options).create(owner);
  const waitCommittee={...committee,foundationCommit:'c'.repeat(40),
    executionGate:'ATTENDERE',buyCandidateCount:0,allDecisions:[]};
  const workflow={eventName:'schedule',runId:'1234',sourceCommit:'a'.repeat(40)};
  const waiting=(fields={})=>runPrivateStrategyEodCycle({...options,committee:waitCommittee,
    instruments:[instrument],workflow,verifyWaitProvenance:async()=>true,...fields});
  const initial=await store.read();
  assert.equal((await waiting({verifyWaitProvenance:async()=>false})).decisionReceipt,undefined);
  assert.equal((await waiting({workflow:{...workflow,eventName:'workflow_dispatch'}})).decisionReceipt,undefined);
  assert.equal((await waiting({committee:{...waitCommittee,researchOnly:true}})).decisionReceipt,undefined);
  assert.equal((await waiting({committee:{...waitCommittee,generatedAt:'2026-11-14T17:00:00.000Z'}})).decisionReceipt,undefined);
  const wait=await waiting();
  assert.match(wait.decisionReceipt,/^[a-f0-9]{64}$/);
  assert.equal(wait.newFills,0);
  assert.equal((await waiting()).decisionReceipt,wait.decisionReceipt);
  assert.equal((await store.read()).etag,initial.etag);
  const waitKey='strategy-paper-5000/decisions/1234.json';
  const recordedWait=records.get(waitKey);
  const evidence=JSON.parse(recordedWait.body);
  assert.equal(evidence.decision,'ATTENDERE');
  assert.equal(evidence.ledgerTip,initial.record.ledger.lastHash);
  assert.equal(evidence.sourceCommit,workflow.sourceCommit);
  records.set(waitKey,{...recordedWait,body:Buffer.from(JSON.stringify({...evidence,sourceCommit:'d'.repeat(40)}))});
  await assert.rejects(waiting(),/STRATEGY_WAIT_READBACK_UNCONFIRMED/);
  records.set(waitKey,recordedWait);
  const precommit=await cycle();
  assert.equal(precommit.eodState,'PLAN_RECORDED');
  assert.equal(precommit.newFills,0);
  const planned=await store.read();
  assert.equal(planned.record.ledger.cashEuro,5000);
  assert.equal(planned.record.ledger.events.length,0);
  assert.equal(planned.record.eodPlan.targetDate,tuesday);
  assert.equal((await cycle()).newFills,0);
  assert.equal(fetchCalls,0,'No next-session data is needed to persist the decision');
  nowIso='2026-11-17T15:40:00.000Z';
  assert.equal((await cycle()).eodState,'OUTSIDE_POST_CLOSE_WINDOW');
  nowIso='2026-11-17T17:15:00.000Z';
  providerUnavailable=true;
  assert.equal((await cycle()).eodState,'CLOSE_EVIDENCE_UNAVAILABLE');
  assert.equal((await store.read()).etag,planned.etag);
  providerUnavailable=false;
  assert.equal(validateOneGlobalMilanCloseContext({context:rightsContext,key:instrument.exchangeMic+':'+instrument.ticker,
    sessionDate:tuesday,nowIso}).sources.length,2);
  const fill=await cycle();
  assert.equal(fill.state,'VIRTUAL_FILLS_COMMITTED_PRIVATE',JSON.stringify(fill));
  assert.equal(fill.newFills,1);
  assert.equal(fill.certificationCredit,0);
  assert.equal(fill.liveTradingAllowed,false);
  const result=await store.read();
  const [event]=result.record.ledger.events;
  assert.equal(event.unitPrice,10);
  assert.equal(event.marketEvidenceMode,'DELAYED_EOD_NEXT_SESSION');
  assert.equal(event.sessionDate,tuesday);
  assert.equal(event.executedAt,nowIso);
  assert.equal(event.intentId,planned.record.eodPlan.intents[0].id);
  assert(event.notionalEuro<=250);
  assert.equal(result.record.ledger.initialCapitalEuro,5000);
  assert.equal(result.record.receiptDigests.length,1);
  assert.equal((await cycle()).newFills,0,'A retry cannot append a duplicate fill');
  assert.equal((await evidenceStorage.read()).body,campaignBefore,'The separate legacy EOD ledger is unchanged');
}

console.log('PASS EU delayed EOD: strict bounded ZIP/CSV, MTAA closing auction, independent CEUX pre-close trade, exact semantics, official API discovery, corruption/ambiguity/venue/condition rejection. SYNTHETIC fixtures only; no FILL claimed.');
