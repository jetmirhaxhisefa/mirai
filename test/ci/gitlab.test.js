import { test } from 'node:test';
import assert from 'node:assert/strict';

import { epicGitlabRegex, PINS, renderGitlabJob, withGitlabInclude } from '../../src/ci/render.js';
import { GITLAB_INCLUDE_LINE } from '../../src/ci/verify.js';

// Unit 54 (54-20, 54-48, 54-58, 54-35): the GitLab job file and the include in .gitlab-ci.yml.

const job = renderGitlabJob({ integration: 'main', epicPattern: 'epic/{epic}', timeoutMinutes: 5 });

test('54-20, 54-48: the image is node:22-bookworm pinned by digest; GIT_STRATEGY none; interruptible; timeout; the job is mirai-verify', () => {
  assert.match(job, /^mirai-verify:\n/m);
  assert.match(job, new RegExp(`image: ${PINS.nodeImage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.match(PINS.nodeImage, /^node:22-bookworm@sha256:[0-9a-f]{64}$/);
  assert.match(job, /GIT_STRATEGY: none/);
  assert.match(job, /interruptible: true/);
  assert.match(job, /timeout: 5m/);
  assert.match(job, /git --version/, 'the image has git (54-48)');
});

test('54-58: the rule: merge-request pipelines into the integration branch or an epic branch, the regex anchored and its slash escaped', () => {
  assert.equal(epicGitlabRegex('epic/{epic}'), '/^epic\\/[^\\/]+$/');
  assert.equal(epicGitlabRegex('rel.{epic}'), '/^rel\\.[^\\/]+$/');
  assert.match(job, /- if: '\$CI_PIPELINE_SOURCE == "merge_request_event" && \(\$CI_MERGE_REQUEST_TARGET_BRANCH_NAME == "main" \|\| \$CI_MERGE_REQUEST_TARGET_BRANCH_NAME =~ \/\^epic\\\/\[\^\\\/\]\+\$\/\)'/);
});

test('54-20: it fetches the integration branch and the MR head with the job token in a header, takes MIRAI from the integration commit by git archive, and runs it with the gitlab marker lines; no variable, no secret', () => {
  assert.match(job, /http\.extraheader="Authorization: Basic \$\(printf 'gitlab-ci-token:%s' "\$CI_JOB_TOKEN" \| base64 -w0\)"/);
  assert.match(job, /\+refs\/merge-requests\/\$CI_MERGE_REQUEST_IID\/head:refs\/mirai\/mr-head/);
  assert.match(job, /git archive refs\/mirai\/integration \.mirai\/framework \| tar -x/);
  assert.match(job, /mirai\.js" ci verify --base "\$\(git rev-parse refs\/mirai\/integration\)" --target "\$CI_MERGE_REQUEST_TARGET_BRANCH_NAME:\$\(git rev-parse refs\/mirai\/target\)" --head "\$CI_MERGE_REQUEST_SOURCE_BRANCH_NAME:\$CI_COMMIT_SHA" --annotate gitlab/);
  assert.doesNotMatch(job, /\$CI_JOB_TOKEN@|secrets|MIRAI_TOKEN/);
  assert.doesNotMatch(job, /^mirai-tests:/m);
});

test('54-35: the test job is a second job with --tests: the same rule, the MR head checked out, no variables', () => {
  const t = renderGitlabJob({ integration: 'main', tests: true });
  assert.match(t, /^mirai-tests:\n/m);
  assert.match(t, /git checkout -q --detach "\$CI_COMMIT_SHA"/);
  assert.match(t, /ci tests --base/);
  assert.equal((t.match(/- if: /g) ?? []).length, 2);
});

test('54-58: the include: added to a missing or empty file, appended to a block list in its indentation, kept when already there; a job named mirai-verify, a string or flow include stops with the exact line', () => {
  assert.deepEqual(withGitlabInclude(null), { text: `include:\n  ${GITLAB_INCLUDE_LINE}\n` });
  const plainFile = 'stages: [test]\n\nunit:\n  script: npm test\n';
  const a = withGitlabInclude(plainFile);
  assert.ok(a.text.startsWith(`include:\n  ${GITLAB_INCLUDE_LINE}\n\n`));
  assert.ok(a.text.endsWith(plainFile), 'no other line changed');
  const listed = 'include:\n    - local: other.yml\nunit:\n  script: x\n';
  assert.equal(withGitlabInclude(listed).text, `include:\n    ${GITLAB_INCLUDE_LINE}\n    - local: other.yml\nunit:\n  script: x\n`);
  const again = withGitlabInclude(withGitlabInclude(listed).text);
  assert.equal(again.text, withGitlabInclude(listed).text);
  assert.match(withGitlabInclude('mirai-verify:\n  script: x\n').stop, /already has a job named mirai-verify/);
  assert.match(withGitlabInclude("include: 'x.yml'\n").stop, /string or a flow list/);
  assert.match(withGitlabInclude('include: [a.yml]\n').stop, /string or a flow list/);
  assert.equal(withGitlabInclude("include: 'x.yml'\n").line, GITLAB_INCLUDE_LINE);
});
