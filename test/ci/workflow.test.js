import { test } from 'node:test';
import assert from 'node:assert/strict';

import { epicGlob, renderLauncher, renderTestsWorkflow, PINS } from '../../src/ci/render.js';
import { ciFilesFor } from '../../src/ci/setup.js';

// Unit 54 (54-15, 54-16, 54-17, 54-47, 54-35): the GitHub launcher and test workflow, as text
// (zero dependencies: the checks read lines; the YAML is MIRAI's own fixed template).

const launcher = renderLauncher({ integration: 'main', epicPattern: 'epic/{epic}', timeoutMinutes: 5 });
const runLines = (text) => {
  // Every line of every `run:` block.
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(- )?run: ?(\|)?(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (!m[3]) {
      out.push(m[4]);
      continue;
    }
    const indent = (m[1] + (m[2] ?? '')).length;
    for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || lines[j].search(/\S/) > indent); j++) out.push(lines[j]);
  }
  return out;
};

test('54-15: the trigger is pull_request_target with edited, on the integration branch and the epic glob', () => {
  assert.match(launcher, /^on:\n {2}pull_request_target:\n {4}types: \[opened, synchronize, reopened, edited, ready_for_review\]\n {4}branches: \['main', 'epic\/\*'\]$/m);
  assert.doesNotMatch(launcher, /^\s+pull_request:/m);
  assert.equal(epicGlob('epic/{epic}'), 'epic/*');
  assert.equal(epicGlob('feature/{epic}/integration'), 'feature/*/integration');
});

test('54-15, 54-47: contents: read only (P1: no statuses: write), concurrency per PR, the timeout from [ci] timeout_minutes', () => {
  assert.match(launcher, /^permissions:\n {2}contents: read\n\n/m);
  assert.doesNotMatch(launcher, /statuses:|write/);
  assert.match(launcher, /group: mirai-verify-\$\{\{ github\.event\.pull_request\.number \}\}\n {2}cancel-in-progress: true/);
  assert.match(renderLauncher({ integration: 'main', timeoutMinutes: 9 }), /timeout-minutes: 9/);
  assert.match(launcher, /^ {4}timeout-minutes: 5$/m);
  assert.match(launcher, /^ {2}mirai-verify:$/m, 'the job is named mirai-verify');
});

test('54-15: every uses: is pinned to a 40-char SHA; checkout of the integration branch, fetch-depth 0, persist-credentials false; no cache, no secret, no npm', () => {
  const uses = [...launcher.matchAll(/uses: ([^\s]+)/g)].map((m) => m[1]);
  assert.equal(uses.length, 2);
  for (const u of uses) assert.match(u, /^actions\/[a-z-]+@[0-9a-f]{40}$/);
  assert.match(launcher, new RegExp(`actions/checkout@${PINS.checkout.sha}[^\\n]*\\n {8}with:\\n {10}ref: 'main'\\n {10}fetch-depth: 0\\n {10}persist-credentials: false`));
  assert.doesNotMatch(launcher, /cache/);
  assert.doesNotMatch(launcher, /secrets\./);
  assert.doesNotMatch(launcher, /npm /);
});

test('54-15, 54-47: no event field inside a run: line; they go through env:, quoted; one fetch with the job token in a header, never in the URL', () => {
  const runs = runLines(launcher);
  assert.ok(runs.length >= 3);
  for (const l of runs) assert.doesNotMatch(l, /\$\{\{/, l);
  assert.match(launcher, /PR_NUMBER: \$\{\{ github\.event\.pull_request\.number \}\}/);
  assert.match(launcher, /HEAD_BRANCH: \$\{\{ github\.event\.pull_request\.head\.ref \}\}/);
  const fetches = runs.filter((l) => /git .*fetch/.test(l));
  assert.equal(fetches.length, 1);
  assert.match(fetches[0], /http\.extraheader="\$auth"/);
  assert.match(fetches[0], /"\+refs\/pull\/\$PR_NUMBER\/head:refs\/mirai\/pr-head"/);
  assert.match(fetches[0], /refs\/mirai\/default/);
  assert.doesNotMatch(fetches[0], /https:\/\/[^ ]*@/);
  for (const v of ['$HEAD_BRANCH', '$HEAD_SHA', '$TARGET_BRANCH', '$PR_NUMBER', '$DEFAULT_BRANCH']) for (const l of runs.filter((x) => x.includes(v))) assert.ok(l.includes(`"`), `${v} quoted in: ${l}`);
});

test('54-16, 54-2: it runs the integration branch\'s framework copy on the PR, read as data, with the launcher check and the github annotations', () => {
  const run = runLines(launcher).find((l) => l.includes('ci verify'));
  assert.match(run, /node \.mirai\/framework\/bin\/mirai\.js ci verify --base "\$\(git rev-parse HEAD\)" --target "\$TARGET_BRANCH:\$\(git rev-parse refs\/mirai\/target\)" --head "\$HEAD_BRANCH:\$HEAD_SHA" --launcher-at refs\/mirai\/default --annotate github --summary "\$GITHUB_STEP_SUMMARY"/);
  assert.doesNotMatch(launcher, /checkout[\s\S]*ref: .*head/);
});

test('54-35: the test workflow is absent by default and present with --tests: pull_request, contents: read, the PR head sha, no cache, no secret, the integration branch\'s MIRAI', () => {
  assert.deepEqual(ciFilesFor({ host: 'github', integration: 'main', tests: false }).map((f) => f.path), ['.github/workflows/mirai-verify.yml']);
  const files = ciFilesFor({ host: 'github', integration: 'main', tests: true });
  assert.deepEqual(files.map((f) => f.path), ['.github/workflows/mirai-verify.yml', '.github/workflows/mirai-tests.yml']);
  const t = renderTestsWorkflow({ integration: 'main' });
  assert.match(t, /^on:\n {2}pull_request:\n/m);
  assert.doesNotMatch(t, /pull_request_target/);
  assert.match(t, /^permissions:\n {2}contents: read\n\n/m);
  assert.match(t, /ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(t, /persist-credentials: false/);
  assert.doesNotMatch(t, /cache|secrets\./);
  for (const l of runLines(t)) assert.doesNotMatch(l, /\$\{\{/);
  assert.match(t, /git archive refs\/mirai\/integration \.mirai\/framework/);
  assert.match(t, /ci tests --base/);
});
