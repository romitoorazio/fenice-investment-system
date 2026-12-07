import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('analytic writers stage and retain research-only handoff before protected push',()=>{
  for(const [file,kind] of [['fenice-autonomous-analysis','autonomous'],['global-sources','global-sources'],['financial-data-snapshot','financial-snapshot'],['europe-instrument-universe','europe-universe']]){
    const s=read('.github/workflows/'+file+'.yml');
    assert.doesNotMatch(s,/git push[^\n]*HEAD:(?:refs\/heads\/)?main|git reset --hard/);
    const stage=s.indexOf('protected-analytic-handoff.sh stage '+kind);
    const retain=s.indexOf('uses: actions/upload-artifact@v4',stage);
    const publish=s.indexOf('protected-analytic-handoff.sh publish '+kind,retain);
    assert.ok(stage>=0&&retain>stage&&publish>retain);
    assert.ok(s.includes("ref: ${{ github.sha }}"));
    assert.ok(s.includes("github.ref == 'refs/heads/main'"));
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
  assert.match(read('.github/workflows/intelligence-quality.yml'),/protected-analytic-handoff.sh open quality/);
});
