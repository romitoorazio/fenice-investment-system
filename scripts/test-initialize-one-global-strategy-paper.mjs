import assert from "node:assert/strict";
import { authorityFromGenesisEvent, initializeOnly } from "./initialize-one-global-strategy-paper.mjs";
const sha="a".repeat(40);
const env={GITHUB_EVENT_NAME:"issue_comment",GITHUB_REPOSITORY:"romitoorazio/fenice-investment-system",
 GITHUB_REF:"refs/heads/main",GITHUB_RUN_ATTEMPT:"1",GITHUB_ACTOR:"romitoorazio",GITHUB_TRIGGERING_ACTOR:"romitoorazio",GITHUB_SHA:sha};
const user={id:255534957,login:"romitoorazio"};
const event={action:"created",repository:{full_name:env.GITHUB_REPOSITORY,owner:user},
 issue:{number:585},sender:user,comment:{id:123,user,author_association:"OWNER",body:"FENICE_AUTHORIZE_PAPER_GENESIS_V1 "+sha,
 created_at:"2026-12-03T17:00:00Z",updated_at:"2026-12-03T17:00:00Z"}};
const nowIso="2026-12-03T17:01:00.000Z";
const args={env,event,checkedOutSha:sha,nowIso};
const authority=authorityFromGenesisEvent(args);
assert.equal(authority.initialCapitalEuro,5000);
assert.equal(authority.exitPolicy.stopLossPercent,5);
assert.equal(authority.exitPolicy.takeProfitPercent,8);
assert.equal(authority.exitPolicy.maxHoldingDays,10);
assert.equal(authority.expiresAt,"2027-01-02T17:00:00.000Z");
for(const invalid of [
 {...args,checkedOutSha:"b".repeat(40)},
 {...args,event:{...event,comment:{...event.comment,body:"FENICE_AUTHORIZE_PAPER_GENESIS_V1 "+"b".repeat(40)}}},
 {...args,env:{...env,GITHUB_RUN_ATTEMPT:"2"}},
 {...args,env:{...env,GITHUB_REF:"refs/heads/feature"}},
 {...args,env:{...env,GITHUB_TRIGGERING_ACTOR:"other"}},
 {...args,event:{...event,issue:{number:586}}},
 {...args,event:{...event,issue:{number:585,pull_request:{}}}},
 {...args,event:{...event,action:"edited"}},
 {...args,event:{...event,sender:{id:1}}},
 {...args,event:{...event,comment:{...event.comment,user:{id:1,login:"romitoorazio"}}}},
 {...args,event:{...event,comment:{...event.comment,author_association:"MEMBER"}}},
 {...args,event:{...event,comment:{...event.comment,body:event.comment.body+" extra"}}},
 {...args,event:{...event,comment:{...event.comment,updated_at:nowIso}}},
 {...args,nowIso:"2026-12-05T17:00:00.000Z"},
 {...args,nowIso:"2026-12-03T16:59:59.000Z"},
]) assert.throws(()=>authorityFromGenesisEvent(invalid),/PAPER_GENESIS_OWNER_EVENT_INVALID/);
const record={liveTradingAllowed:false,brokerConnectivityAllowed:false,ledger:{
 campaignId:authority.campaignId,initialCapitalEuro:5000,cashEuro:5000,positions:{},events:[]}};
let calls=0;
const store={initialize:async a=>{assert.equal(a,authority);return {created:++calls===1,record}},read:async()=>({record})};
assert.equal((await initializeOnly({authority,store})).created,true);
await assert.rejects(initializeOnly({authority,store}),/PAPER_GENESIS_ALREADY_EXISTS/);
await assert.rejects(initializeOnly({authority,store:{initialize:async()=>({created:true}),read:async()=>null}}),/PAPER_GENESIS_READBACK_INVALID/);
await assert.rejects(initializeOnly({authority,store:{initialize:async()=>({created:true}),read:async()=>({record:{...record,ledger:{...record.ledger,cashEuro:4999}}})}}),/PAPER_GENESIS_READBACK_INVALID/);
console.log("Owner-gated private PAPER genesis regression: PASS (fixtures only).");
