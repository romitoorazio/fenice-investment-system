import assert from 'node:assert/strict';
import {invokeStrategyCycle} from './invoke-one-global-strategy-cycle.mjs';
import {STRATEGY_CYCLE_AUDIENCE} from '../lib/trading/one-global-cloud-workflow-auth.mjs';
const env={GITHUB_REPOSITORY:'romitoorazio/fenice-investment-system',GITHUB_REF:'refs/heads/main',
  ACTIONS_ID_TOKEN_REQUEST_URL:'https://fixture.actions.githubusercontent.com/token',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'synthetic'};
const flags={certificationCredit:0,brokerConnectivityAllowed:false,liveTradingAllowed:false};
let calls=0,logs=[],errors=[];
const args={env,log:x=>logs.push(x),error:x=>errors.push(x)};
function fetchFor(report,status=200){
  return async(url,opt)=>{
    calls++;
    if(url instanceof URL){
      assert.equal(url.searchParams.get('audience'),STRATEGY_CYCLE_AUDIENCE);
      return Response.json({value:'x'.repeat(100)});
    }
    assert.equal(url,STRATEGY_CYCLE_AUDIENCE);assert.equal(opt.method,'POST');
    assert.equal(opt.body,undefined);
    return Response.json(report,{status});
  };
}
assert.equal(await invokeStrategyCycle({...args,env:{},fetcher:fetchFor({})}),1);
assert.equal(calls,0);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'NO_NEW_VIRTUAL_FILLS',newFills:0,...flags})}),0);
assert.equal(calls,2);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'PRIVATE_REGISTRY_MISSING',newFills:0,...flags},409)}),1);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'FORGED',newFills:0,...flags})}),1);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'NO_NEW_VIRTUAL_FILLS',newFills:1,...flags})}),1);
assert.equal(await invokeStrategyCycle({...args,fetcher:fetchFor({state:'NO_NEW_VIRTUAL_FILLS',newFills:0,...flags,padding:'z'.repeat(3000)})}),1);
assert(errors.some(x=>x.includes('CYCLE_REPORT_HTTP_OTHER')));
assert(!JSON.stringify({logs,errors}).includes('z'.repeat(100)));
console.log('PASS fixed scheduled invoker scope, allowlist, bounded report and exit codes.');
