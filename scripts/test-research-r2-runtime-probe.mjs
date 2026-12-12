import assert from 'node:assert/strict';
import {probeResearchR2Runtime} from '../lib/ui/research-r2-runtime-probe.mjs';
const env={VERCEL_ENV:'production',FENICE_RESEARCH_VIEW_R2_ENABLED:'false'};
const digest='a'.repeat(64),terminalDigest='b'.repeat(64);
let calls=0;
const reader=async(p,{env:e})=>{
  calls++;assert.equal(e.FENICE_RESEARCH_VIEW_R2_ENABLED,'true');
  return {source:'R2_RESEARCH',reason:'VERIFIED',generatedAt:'2026-12-12T08:00:00.000Z',
    digest:p==='foundation'?digest:terminalDigest,foundationDigest:digest,data:{private:'DO_NOT_RETURN'}};
};
assert.equal((await probeResearchR2Runtime({env:{VERCEL_ENV:'preview'},reader})).state,'PRODUCTION_RUNTIME_REQUIRED');
assert.equal(calls,0);
const r=await probeResearchR2Runtime({env,reader});
assert.equal(r.state,'RESEARCH_R2_RUNTIME_MATCHED');assert.equal(r.connected,true);assert.equal(r.matched,true);
assert.equal(r.liveTradingAllowed,false);assert.equal(r.certificationCredit,0);assert.equal(r.journalMutationAllowed,false);
assert.equal(env.FENICE_RESEARCH_VIEW_R2_ENABLED,'false');assert.equal(calls,2);
assert.ok(!JSON.stringify(r).includes('DO_NOT_RETURN'));
const stale=await probeResearchR2Runtime({env,reader:async()=>({source:'BUNDLED',reason:'STALE_OR_FUTURE'})});
assert.equal(stale.state,'RESEARCH_R2_RUNTIME_CONNECTED_NOT_CURRENT');assert.equal(stale.matched,false);
const mismatch=await probeResearchR2Runtime({env,reader:async(p,o)=>({...await reader(p,o),foundationDigest:'c'.repeat(64)})});
assert.equal(mismatch.state,'RESEARCH_R2_RUNTIME_CONNECTED_NOT_CURRENT');
const failure=await probeResearchR2Runtime({env,reader:async()=>{throw Error('SECRET');}});
assert.equal(failure.state,'RESEARCH_R2_RUNTIME_UNCONFIRMED');assert.ok(!JSON.stringify(failure).includes('SECRET'));
const bogus=await probeResearchR2Runtime({env,reader:async()=>({source:'BUNDLED',reason:'VERIFIED'})});
assert.equal(bogus.connected,false);
console.log('PASS owner diagnostic core: explicit local flag, verified readback vs current pair, safe metadata and no PAPER authority');
