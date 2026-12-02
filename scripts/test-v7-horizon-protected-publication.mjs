import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classifyWorkflowText} from './audit-github-main-writers.mjs';
const workflow=readFileSync(new URL('../.github/workflows/v7-horizon-split.yml',import.meta.url),'utf8');
assert.equal(classifyWorkflowText(workflow).directMainPush.length,0);
assert.match(workflow,/permissions:\n  contents: read/);
assert.match(workflow,/collect:\n[\s\S]*?permissions:\n      contents: write\n      pull-requests: write/);
assert.match(workflow,/branch="data\/v7-horizon-\$GITHUB_RUN_ID-\$GITHUB_RUN_ATTEMPT"/);
assert.match(workflow,/git push origin "HEAD:refs\/heads\/\$branch"/);
assert.match(workflow,/git diff --cached --name-only/);
assert.match(workflow,/git diff-tree --no-commit-id --name-only -r HEAD/);
assert.match(workflow,/gh pr create --repo "\$GITHUB_REPOSITORY" --base main --head "\$branch"/);
// Allow exactly one push command with the expected destination and no extra flags.
function assertPublicationPolicy(source){
  assert.doesNotMatch(source,/\bgh\s+pr\s+merge\b/);
  const pushes=source.split(/\r?\n/).map(line=>line.trim()).filter(line=>
    !line.startsWith('#')&&/\bgit(?:[ \t]+-[^\r\n]*?)?[ \t]+push\b/.test(line));
  assert.deepEqual(pushes,['git push origin "HEAD:refs/heads/$branch"']);
  const archive=source.indexOf('- name: Retain recovery copy before protected publication');
  const push=source.indexOf('git push origin "HEAD:refs/heads/$branch"');
  assert.ok(archive>=0&&push>archive,'recovery step must exist before push');
}
assertPublicationPolicy(workflow);
for(const replacement of ['git push -f origin "HEAD:refs/heads/$branch"',
  'git push --force-with-lease origin "HEAD:refs/heads/$branch"',
  'git -c advice.detachedHead=false push -f origin "HEAD:refs/heads/$branch"',
  'git push origin "+HEAD:refs/heads/$branch"']){
  assert.throws(()=>assertPublicationPolicy(workflow.replace('git push origin "HEAD:refs/heads/$branch"',replacement)));
}
assert.throws(()=>assertPublicationPolicy(workflow.replace('- name: Retain recovery copy before protected publication','- name: Removed archive')));
assert.match(workflow,/Approve any waiting Actions runs before merging/);
assert.match(workflow,/V7_HORIZON_CI_APPROVAL_REQUIRED/);
assert.match(workflow,/V7_HORIZON_PROTECTED_PUBLICATION_PENDING/);
assert.match(workflow,/test "\$\(git ls-remote origin refs\/heads\/main \| cut -f1\)" = "\$GITHUB_SHA"/);
console.log('V7 Horizon protected publication policy: PASS');
