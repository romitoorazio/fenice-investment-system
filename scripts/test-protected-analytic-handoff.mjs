import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('analytic writers stage and retain research-only handoff before protected push',()=>{
  for(const [file,kind] of [['fenice-autonomous-analysis','autonomous'],['global-sources','global-sources'],['strategies','strategies'],['financial-data-snapshot','financial-snapshot'],['europe-instrument-universe','europe-universe'],['v7-shadow-calibration','v7-shadow'],['official-listing-discovery','official-listing'],['world-v7-eod-research','world-v7-eod']]){
    const s=read('.github/workflows/'+file+'.yml');
    assert.doesNotMatch(s,/git push[^\n]*HEAD:(?:refs\/heads\/)?main|git reset --hard/);
    const stage=s.indexOf('protected-analytic-handoff.sh stage '+kind);
    const retain=s.indexOf('uses: actions/upload-artifact@v4',stage);
    const publish=s.indexOf('protected-analytic-handoff.sh publish '+kind,retain);
    assert.ok(stage>=0&&retain>stage&&publish>retain);
    const jobsStart=s.indexOf('\njobs:\n');
    assert.ok(jobsStart>=0);
    const headers=[...s.matchAll(/^  [a-zA-Z][\w-]*:\s*$/gm)].map(m=>m.index).filter(i=>i>jobsStart);
    const start=headers.filter(i=>i<stage).at(-1);
    const end=headers.find(i=>i>stage)??s.length;
    assert.ok(start!==undefined&&retain<end);
    const writer=s.slice(start,end);
    if(['v7-shadow','official-listing','world-v7-eod'].includes(kind)){
      assert.ok(publish>=end);
      assert.match(writer,/permissions:\s*\n\s+contents: read/);
      assert.doesNotMatch(writer,/contents: write|pull-requests: write/);
      assert.match(writer,/persist-credentials: false/);
      const publisher=s.slice(end);
      assert.match(publisher,/^  publish:\s*$/m);
      assert.match(publisher,kind==='world-v7-eod'?/needs: observe/:/needs: collect/);
      assert.ok(publisher.includes('protected-analytic-handoff.sh restore '+kind));
      assert.match(publisher,/actions\/download-artifact@v4/);
      assert.doesNotMatch(publisher,/SEC_USER_AGENT|ALPHA_VANTAGE_API_KEY|run-world-v7-eod-research|run-shadow-calibration|collect-official-listing/);
    }else if(kind==='europe-universe'){
      const publisherEnd=headers.find(i=>i>end)??s.length;
      assert.ok(publish>=end&&publish<publisherEnd);
      assert.match(writer,/permissions:\s*\n\s+contents: read/);
      assert.doesNotMatch(writer,/contents: write|pull-requests: write/);
      assert.match(writer,/persist-credentials: false/);
      const publisher=s.slice(end,publisherEnd);
      assert.match(publisher,/^  publish:\s*$/m);
      assert.match(publisher,/needs: refresh/);
      assert.ok(publisher.includes("github.ref == 'refs/heads/main'"));
      assert.ok(publisher.includes("ref: ${{ github.sha }}"));
      assert.match(publisher,/actions\/download-artifact@v4/);
      assert.match(publisher,/git apply --cached/);
      assert.match(publisher,/git diff --cached --no-renames --name-only/);
      assert.doesNotMatch(publisher,/TWELVE_DATA_API_KEY/);
    }else assert.ok(publish<end);
    assert.ok(writer.includes("ref: ${{ github.sha }}"));
    assert.ok(writer.includes("github.ref == 'refs/heads/main'"));
    if(kind==='strategies'){
      assert.match(s,/group: fenice-strategy-lab-writer\n  cancel-in-progress: false/);
      assert.ok(writer.indexOf('Require exact current main for strategy analysis')<writer.indexOf('Run out of sample strategy tests'));
    }
  }
  const s=read('scripts/protected-analytic-handoff.sh');
  assert.ok(s.includes('branch="data/$kind-handoff-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"'));
  assert.match(s,/git push origin "HEAD:refs\/heads\/\$branch"/);
  assert.match(s,/gh pr create --draft --base main/);
  assert.doesNotMatch(s,/gh pr merge|git push[^\n]*HEAD:(?:refs\/heads\/)?main|git push[^\n]*--force/);
  assert.match(s,/ANALYTIC_PROTECTED_PUBLICATION_PENDING/);
  assert.match(s,/sha256sum -c SHA256SUMS/);
  assert.match(s,/git rev-parse FETCH_HEAD/);
  assert.match(s,/ANALYTIC_HANDOFF_STALE_BASE/);
  const pending=s.indexOf("FINANCIAL_HANDOFF_EXISTING_REVIEW_PENDING");
  assert.ok(pending>0&&pending<s.indexOf('git push origin "HEAD:refs/heads/$branch"'));
  const lookup=s.match(/if ! pending_refs=\$\(gh api --paginate[^\n]*\); then\n\s*echo "::error::FINANCIAL_HANDOFF_PENDING_LOOKUP_FAILED"\n\s*exit 1\n\s*fi/);
  assert.ok(lookup&&lookup.index<pending);
  assert.match(s,/if grep -Eq[^\n]+<<< "\$pending_refs"; then\n\s*echo "::error::FINANCIAL_HANDOFF_EXISTING_REVIEW_PENDING:[^"\n]+"\n\s*exit 1\n\s*fi/);
  assert.match(read('.github/workflows/intelligence-quality.yml'),/protected-analytic-handoff.sh open quality/);
});

test('world equity publishes only the aggregate through a separate scoped job',()=>{
  const workflow=read('.github/workflows/world-equity-funnel.yml');
  const [collect,publish]=workflow.split('\n  publish:\n');
  assert.match(collect,/permissions:\n  contents: read/);
  assert.match(collect,/persist-credentials: false/);
  assert.doesNotMatch(collect,/contents: write|pull-requests: write/);
  assert.match(collect,/stage world-equity[\s\S]*upload-artifact@v4/);
  assert.match(publish,/needs: collect[\s\S]*download-artifact@v4[\s\S]*restore world-equity[\s\S]*publish world-equity/);
  assert.match(publish,/permissions:\s*\n\s+contents: write\s*\n\s+pull-requests: write/);
  for (const phase of [collect,publish])
    assert.ok(phase.includes('name: world-equity-handoff-${{ github.run_id }}-${{ github.run_attempt }}'));
  assert.doesNotMatch(workflow,/git push[^\n]*HEAD:(?:refs\/heads\/)?main/);
  assert.doesNotMatch(publish,/TWELVE_DATA_API_KEY|world-equity-research-references/);
  const shell=read('scripts/protected-analytic-handoff.sh');
  const restore=shell.slice(shell.indexOf('if [[ "$mode" == restore ]]'),shell.indexOf('if [[ "$mode" == publish ]]'));
  assert.match(restore,/sha256sum changes\.patch provenance[\s\S]*cmp "\$archive\/provenance"/);
  assert.match(restore,/git apply --index[\s\S]*--name-only\)" = data\/world-equity-funnel-status\.json[\s\S]*check-world-equity-funnel-status/);
});

test('Foundation, Terminal and DCF request independent review after protected readback',()=>{
  for (const [workflowName,kind,job] of [['autonomy','foundation','collect'],['terminal','terminal','terminal'],['valuation','dcf','valuation']]) {
    const workflow=read('.github/workflows/'+workflowName+'.yml');
    const retain=workflow.indexOf('upload-artifact@v4');
    const readback=workflow.lastIndexOf('test "$(git ls-remote origin "refs/heads/$branch" | cut -f1)"');
    const request=workflow.indexOf('protected-analytic-handoff.sh request '+kind);
    const pending=workflow.indexOf(kind.toUpperCase()+'_PROTECTED_PUBLICATION_PENDING');
    assert.ok(retain>=0 && readback>retain && request>readback && pending>request);
    const writer=workflow.slice(workflow.indexOf('\n  '+job+':\n'),pending);
    assert.match(writer,/^    permissions:\n(?:^      [^\n]+\n)*?^      pull-requests: write$/m);
  }
});


test('publisher token is scoped to trusted main publication steps',()=>{
  const names=["world-equity-funnel","financial-data-snapshot","fenice-autonomous-analysis","europe-instrument-universe","global-sources","valuation","autonomy","terminal","intelligence-quality","paper-execution-lab","v7-shadow-calibration","official-listing-discovery","world-v7-eod-research"];
  for(const name of names){
    const source=read('.github/workflows/'+name+'.yml');
    const mint=source.indexOf('- name: Mint scoped Fenice Publisher token');
    const use=source.indexOf('GH_TOKEN: ${{ steps.publisher-token.outputs.token }}');
    assert.ok(mint>=0&&use>mint,name);
    const step=source.slice(mint,source.indexOf('\n      - name:',mint+1));
    const allowed = "github.ref == 'refs/heads/main' && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || github.event_name == 'push' || github.event_name == 'workflow_run')";
    const expected = name==='valuation' ? allowed + " && steps.dcf_handoff.outputs.changed == 'true'" : name === 'paper-execution-lab' ? allowed + " && (steps.observation.outputs.ready == 'true')" : name==='autonomy' ? allowed + " && !(github.event_name == 'schedule' && (vars.FENICE_FOUNDATION_RESEARCH_R2_ONLY_ENABLED == 'true' || github.event.schedule == '47 1,4,7,10,13,16,19,22 * * *'))" : name==='terminal' ? allowed + " && steps.foundation_input.outcome == 'skipped'" : allowed;
    const conditions = [...step.matchAll(/^        if: (.+)$/gm)].map(match=>match[1].trim());
    assert.deepEqual(conditions,[expected],name + ': exact trusted-event condition');
    assert.doesNotMatch(step,/pull_request/);
    assert.match(step,/actions\/create-github-app-token@[a-f0-9]{40}/);
    assert.match(step,/permission-contents: read/);
    assert.match(step,/permission-pull-requests: write/);
    assert.ok(step.includes('private-key: ${{ secrets.FENICE_PUBLISHER_PRIVATE_KEY }}'),name);
    // A separate read-only Terminal job checks the exact upstream attempt.
    // No default token may be used for publication or in the writer job.
    const [reader,writer]=name==='terminal'?source.split('\n  terminal:\n'):[null,source];
    if(reader){
      assert.match(reader,/foundation_execution:[\s\S]*permissions:\n      contents: read\n      actions: read/);
      assert.doesNotMatch(reader,/: write|secrets\.|gh pr /m);
    }
    assert.doesNotMatch(writer,/GH_TOKEN: \$\{\{ github\.token \}\}/);
  }
});


test('legacy research writers use only exact-base allowlisted files and preserve evidence before review',()=>{
  const shell=read('scripts/protected-analytic-handoff.sh');
  for(const [kind,files] of [['v7-shadow',['data/shadow-calibration.json','data/shadow-calibration-ledger.json']],['official-listing',['data/official-listing-discovery.json']],['world-v7-eod',['data/world-v7-eod-research.json']]]){
    assert.ok(shell.includes(kind+':stage|'+kind+':publish|'+kind+':restore'));
    assert.ok(shell.includes(kind+') git add -- '+files.join(' ')+' ;;'));
    for(const file of files) assert.ok(shell.includes(kind+':'+file));
  }
  for(const [name,kind,job] of [['v7-shadow-calibration','v7-shadow','collect'],['official-listing-discovery','official-listing','collect'],['world-v7-eod-research','world-v7-eod','observe']]){
    const source=read('.github/workflows/'+name+'.yml');
    const [collect,publish]=source.slice(source.indexOf('\n  '+job+':\n')).split('\n  publish:\n');
    assert.ok(collect.includes("github.ref == 'refs/heads/main' && github.event_name != 'pull_request'"));
    assert.ok(collect.includes('ref: ${{ github.sha }}'));
    assert.match(collect,/permissions:\n      contents: read/);
    assert.match(collect,/persist-credentials: false/);
    assert.doesNotMatch(collect,/contents: write|pull-requests: write|FENICE_PUBLISHER_PRIVATE_KEY/);
    assert.match(publish,/permissions:\n      contents: write/);
    assert.doesNotMatch(publish,/^      pull-requests: write$|SEC_USER_AGENT|ALPHA_VANTAGE_API_KEY|run-world-v7-eod-research|run-shadow-calibration|collect-official-listing/m);
    assert.ok(publish.includes('protected-analytic-handoff.sh restore '+kind));
    assert.ok(publish.includes('name: '+kind+'-handoff-${{ github.run_id }}-${{ github.run_attempt }}'));
    assert.ok(collect.includes('name: '+kind+'-handoff-${{ github.run_id }}-${{ github.run_attempt }}'));
    assert.doesNotMatch(collect,/git push|git reset|gh pr merge/);
  }
});


test('isolated publisher revalidates patch scope, regular file mode and exact digest before write',()=>{
  const shell=read('scripts/protected-analytic-handoff.sh');
  const restore=shell.slice(shell.indexOf('if [[ "$mode" == restore ]]'),shell.indexOf('if [[ "$mode" == publish ]]'));
  assert.match(restore,/sha256sum changes\.patch provenance/);
  assert.match(restore,/git apply --cached[\s\S]*ANALYTIC_HANDOFF_SCOPE/);
  assert.match(restore,/git ls-files -s -- "\$p" \| cut -d' ' -f1\)" = 100644/);
  assert.match(restore,/cmp "\$archive\/changes.patch" <\(git diff "\$\{patch_flags\[@\]\}"\)/);
  assert.ok(restore.includes("['show',':data/'+name]"));
  assert.match(restore,/UNSAFE_RESTORED_RESEARCH_HANDOFF/);
  assert.match(restore,/report\.events\.some\(e=>e\.paperAllowed!==false/);
  assert.match(restore,/report\.candidates\.some\(c=>locks\.some/);
  assert.match(read('.github/workflows/official-listing-discovery.yml'),/^concurrency:\n  group: fenice-official-listing-discovery\n  cancel-in-progress: false$/m);
});

test('World V7 keeps stale EOD data and pending review out of the PAPER success trigger',()=>{
  const workflow=read('.github/workflows/world-v7-eod-research.yml');
  const push=workflow.slice(workflow.indexOf('\n  push:\n'),workflow.indexOf('\n  pull_request:\n'));
  assert.ok(push.includes('scripts/protected-analytic-handoff.sh'));
  assert.ok(push.includes('scripts/test-protected-analytic-handoff.mjs'));
  const publisher=workflow.slice(workflow.indexOf('\n  publish:\n'));
  assert.match(publisher,/restore world-v7-eod[\s\S]*publish world-v7-eod/);
  assert.doesNotMatch(publisher,/continue-on-error/);
  const shell=read('scripts/protected-analytic-handoff.sh');
  assert.match(shell,/generatedAt>Date\.parse\(previous\.generatedAt\)&&generatedAt<=Date\.now\(\)/);
  assert.match(shell,/replay\?\.forwardVerifiedPaperFills!==0/);
  assert.match(shell,/crosscheck\.officialCloseCertifiedForPaper!==false\|\|crosscheck\.liveTradingAllowed!==false/);
  assert.match(shell,/ANALYTIC_PROTECTED_PUBLICATION_PENDING[^\n]*\nexit 1\s*$/);
});

test('World V7 restores the same patch across different Git abbreviation settings',()=>{
  const temp=mkdtempSync(join(tmpdir(),'fenice-v7-eod-handoff-'));
  try{
    const collector=join(temp,'collector');
    const publisher=join(temp,'publisher');
    const handoff='scripts/protected-analytic-handoff.sh';
    const scanner='scripts/scan-repository-secrets.mjs';
    const reportPath='data/world-v7-eod-research.json';
    const report=JSON.parse(read(reportPath));
    const git=(cwd,args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();

    mkdirSync(join(collector,'scripts'),{recursive:true});
    mkdirSync(join(collector,'data'));
    for(const script of [handoff,scanner]) writeFileSync(join(collector,script),read(script));
    report.generatedAt='2000-01-01T00:00:00.000Z';
    writeFileSync(join(collector,reportPath),JSON.stringify(report,null,2)+'\n');
    git(collector,['init','-q']);
    git(collector,['add','.']);
    git(collector,['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Baseline']);
    git(temp,['clone','-q',collector,publisher]);
    git(collector,['config','core.abbrev','7']);
    git(publisher,['config','core.abbrev','12']);

    const env={...process.env,GITHUB_REPOSITORY:'romitoorazio/fenice-investment-system',
      GITHUB_REF:'refs/heads/main',GITHUB_SHA:git(collector,['rev-parse','HEAD']),
      GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',RUNNER_TEMP:temp};
    report.generatedAt=new Date().toISOString();
    const expected=Buffer.from(JSON.stringify(report,null,2)+'\n');
    writeFileSync(join(collector,reportPath),expected);
    execFileSync('bash',[handoff,'stage','world-v7-eod'],{cwd:collector,env});
    assert.match(readFileSync(join(temp,'world-v7-eod-handoff','changes.patch'),'utf8'),
      /^index [0-9a-f]{40}\.\.[0-9a-f]{40} 100644$/m);
    execFileSync('bash',[handoff,'restore','world-v7-eod'],{cwd:publisher,env});
    assert.equal(git(publisher,['diff','--cached','--name-only']),reportPath);
    assert.deepEqual(execFileSync('git',['show',':'+reportPath],{cwd:publisher}),expected);
  }finally{
    rmSync(temp,{recursive:true,force:true});
  }
});

test('research requests use exact reviewed heads, coalesce recent duplicates and keep other kinds draft',()=>{
  const temp=mkdtempSync(join(tmpdir(),'fenice-review-'));
  try{
    const repo='romitoorazio/fenice-investment-system',base='1'.repeat(40),head='2'.repeat(40);
    writeFileSync(join(temp,'handoff.sh'),read('scripts/protected-analytic-handoff.sh'));
    writeFileSync(join(temp,'git'),`#!/bin/bash
case "$*" in
  'rev-parse HEAD^'|'ls-remote origin refs/heads/main') echo "$GITHUB_SHA" ;;
  'rev-parse HEAD'|'rev-parse FETCH_HEAD'|'ls-remote origin refs/heads/data/'*) echo "$HEAD_OID" ;;
  'fetch --no-tags origin refs/heads/data/'*) ;;
  *) exit 88 ;;
esac
`,{mode:0o700});
    writeFileSync(join(temp,'gh'),`#!/bin/bash
ORIGINAL_ARGS="$*"
case "$1 $2" in
  "api --paginate") test "$SIM" != error || exit 1; echo "$PENDING" ;;
  "pr view") test "$3" = "$EXPECTED_BRANCH" && test "$4" = --repo && test "$5" = "$GITHUB_REPOSITORY" && test "$6" = --json && [[ "$7" == *baseRefOid* ]] || exit 1; test -f "$RECEIPT" || exit 1; echo "$RESULT" ;;
  "pr create") shift 2; if [[ "$1" == --draft ]]; then shift; fi; test "$1" = --base && test "$2" = main && test "$3" = --head && test "$4" = "$EXPECTED_BRANCH" && test "$5" = --repo && test "$6" = "$GITHUB_REPOSITORY" || exit 1; echo "$ORIGINAL_ARGS" > "$RECEIPT"; test "$SIM" != failure ;;
  *) exit 99 ;;
esac
`,{mode:0o700});
    for(const [kind,sim,created,ok] of [
      ['foundation','normal',true,true],['terminal','normal',true,true],['dcf','normal',true,true],
      ['foundation','mismatch',true,false],['foundation','fork',true,false],
      ['foundation','closed',true,false],['foundation','wrong-base',true,false],['foundation','wrong-base-oid',true,false],['terminal','pending',false,false],
      ['terminal','expired',true,true],['dcf','error',false,false],['dcf','failure',true,false],
      ['quality','draft',true,false]]){
      const draft=kind==='quality',receipt=join(temp,kind+'-'+sim);
      const pending=[{number:8,draft:false,user:{login:'fenice-publisher[bot]'},head:{repo:{full_name:repo},ref:'data/'+kind+'-handoff-41-1'},
        body:'Base '+base+'; run 41',created_at:new Date(sim==='pending'?Date.now():0).toISOString().replace(/\.\d+Z$/,'Z')}];
      const result={state:sim==='closed'?'CLOSED':'OPEN',isDraft:draft,baseRefName:sim==='wrong-base'?'other':'main',baseRefOid:sim==='wrong-base-oid'?head:base,headRefName:'data/'+kind+'-handoff-42-1',
        headRefOid:sim==='mismatch'?base:head,isCrossRepository:sim==='fork'};
      const env={PATH:temp+':'+process.env.PATH,RUNNER_TEMP:temp,GITHUB_REPOSITORY:repo,GITHUB_REF:'refs/heads/main',
        GITHUB_SHA:base,GITHUB_RUN_ID:'42',GITHUB_RUN_ATTEMPT:'1',HEAD_OID:head,RECEIPT:receipt,
        PENDING:JSON.stringify(pending),SIM:sim,RESULT:JSON.stringify(result),EXPECTED_BRANCH:'data/'+kind+'-handoff-42-1'};
      const job=spawnSync('bash',['handoff.sh',draft?'open':'request',kind],{cwd:temp,env,encoding:'utf8'});
      assert.equal(job.status,ok?0:1,kind+sim+job.stderr);
      assert.equal(existsSync(receipt),created,kind+sim+job.stderr);
      if(created)assert.equal(readFileSync(receipt,'utf8').includes('--draft'),draft);
      if(draft)assert.match(job.stdout,/ANALYTIC_PROTECTED_PUBLICATION_PENDING/);
    }
    const s=read('scripts/protected-analytic-handoff.sh');
    assert.match(s,/draft=true\ncase "\$kind" in\n  foundation\|terminal\|dcf\|world-v7-eod\|v7-shadow\|global-sources\|autonomous\|strategies\) draft=false ;;\nesac/);
    assert.ok(!s.includes('gh pr ready'));
  }finally{rmSync(temp,{recursive:true,force:true});}
});
