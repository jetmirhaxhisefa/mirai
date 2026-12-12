import { GITLAB_INCLUDE_LINE, GITLAB_JOB_FILE, LAUNCHER, TESTS_WORKFLOW } from './verify.js';

// Unit 54: the CI files `mirai ci setup` writes (and `mirai init --refresh` writes again when the
// template changes). Nothing here holds MIRAI's logic: the launcher and the job run the integration
// branch's own framework copy (`.mirai/framework/bin/mirai.js ci verify`) on the MR, read as data.
// Every action is pinned to a full commit SHA, the image to a digest; no secret, no cache, no
// event field in a `run:` line (they go through `env:`, quoted).

// Pinned as in MIRAI's own CI (.github/workflows/ci.yml), checked 2026-12-11.
export const PINS = Object.freeze({
  checkout: { sha: '3d3c42e5aac5ba805825da76410c181273ba90b1', tag: 'v7.0.1' },
  setupNode: { sha: '949feb2413d6458794dcd2491c4babbbce0c15c1', tag: 'v7.1.0' },
  // node:22-bookworm (Debian, with git: 54-48), its index digest on Docker Hub, 2026-12-11.
  nodeImage: 'node:22-bookworm@sha256:a9d1a8d55c021ed343f07bf360b214da01a663c00e1ea1ab925e64b296611a31',
});

const yamlString = (s) => `'${String(s).replace(/'/g, "''")}'`;
// The epic pattern as a GitHub branch filter (a glob): "epic/{epic}" → "epic/*".
export const epicGlob = (pattern = 'epic/{epic}') => String(pattern).replaceAll('{epic}', '*');
// 54-58: as a GitLab (RE2) regex, anchored, "/" written "\/": "epic/{epic}" → /^epic\/[^\/]+$/.
export function epicGitlabRegex(pattern = 'epic/{epic}') {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\//g, '\\/');
  return `/^${String(pattern).split('{epic}').map(esc).join('[^\\/]+')}$/`;
}

// 54-15, 54-16, 54-17, 54-47: the launcher on the default branch (GitHub).
export function renderLauncher({ integration, epicPattern = 'epic/{epic}', timeoutMinutes = 5 }) {
  return `# MIRAI's launcher (unit 54; docs/ci.md), written by \`mirai ci setup\`. Its hash is in
# ${integration}'s .mirai/mirai.lock: a launcher that differs makes the check red. It holds no
# MIRAI logic: it runs ${integration}'s own MIRAI (.mirai/framework) on the PR, read as data.
# Nothing from the PR is checked out or run; no secret is used; the job's token reads only.
name: mirai-verify

on:
  pull_request_target:
    types: [opened, synchronize, reopened, edited, ready_for_review]
    branches: [${yamlString(integration)}, ${yamlString(epicGlob(epicPattern))}]

permissions:
  contents: read

concurrency:
  group: mirai-verify-\${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  mirai-verify:
    runs-on: ubuntu-latest
    timeout-minutes: ${Number(timeoutMinutes)}
    steps:
      - uses: actions/checkout@${PINS.checkout.sha} # ${PINS.checkout.tag}
        with:
          ref: ${yamlString(integration)}
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@${PINS.setupNode.sha} # ${PINS.setupNode.tag}
        with:
          node-version: 22
      - name: fetch the PR as data
        env:
          GH_TOKEN: \${{ github.token }}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          DEFAULT_BRANCH: \${{ github.event.repository.default_branch }}
          TARGET_BRANCH: \${{ github.event.pull_request.base.ref }}
        run: |
          auth="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)"
          git -c http.extraheader="$auth" fetch --no-tags origin "+refs/pull/$PR_NUMBER/head:refs/mirai/pr-head" "+refs/heads/$DEFAULT_BRANCH:refs/mirai/default" "+refs/heads/$TARGET_BRANCH:refs/mirai/target"
      - name: mirai-verify
        env:
          HEAD_SHA: \${{ github.event.pull_request.head.sha }}
          HEAD_BRANCH: \${{ github.event.pull_request.head.ref }}
          TARGET_BRANCH: \${{ github.event.pull_request.base.ref }}
        run: |
          node .mirai/framework/bin/mirai.js ci verify --base "$(git rev-parse HEAD)" --target "$TARGET_BRANCH:$(git rev-parse refs/mirai/target)" --head "$HEAD_BRANCH:$HEAD_SHA" --launcher-at refs/mirai/default --annotate github --summary "$GITHUB_STEP_SUMMARY"
`;
}

// 54-35: the optional test job (GitHub): the PR's own workflow (pull_request), read-only, the PR head.
export function renderTestsWorkflow({ integration, epicPattern = 'epic/{epic}', timeoutMinutes = 30 }) {
  return `# MIRAI's optional test job (unit 54, 54-35; docs/ci.md), written by \`mirai ci setup --tests\`.
# It runs the PR's code (pull_request), so it holds no secret and its token reads only. The
# commands come from ${integration}'s config, read by ${integration}'s MIRAI, never the PR's.
name: mirai-tests

on:
  pull_request:
    branches: [${yamlString(integration)}, ${yamlString(epicGlob(epicPattern))}]

permissions:
  contents: read

concurrency:
  group: mirai-tests-\${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  mirai-tests:
    runs-on: ubuntu-latest
    timeout-minutes: ${Number(timeoutMinutes)}
    steps:
      - uses: actions/checkout@${PINS.checkout.sha} # ${PINS.checkout.tag}
        with:
          ref: \${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@${PINS.setupNode.sha} # ${PINS.setupNode.tag}
        with:
          node-version: 22
      - name: the integration branch's MIRAI
        env:
          BASE_BRANCH: ${yamlString(integration)}
        run: |
          git fetch --no-tags origin "+refs/heads/$BASE_BRANCH:refs/mirai/integration"
          mkdir -p "$RUNNER_TEMP/mirai" && git archive refs/mirai/integration .mirai/framework | tar -x -C "$RUNNER_TEMP/mirai"
      - name: mirai-tests
        env:
          HEAD_SHA: \${{ github.event.pull_request.head.sha }}
        run: |
          node "$RUNNER_TEMP/mirai/.mirai/framework/bin/mirai.js" ci tests --base "$(git rev-parse refs/mirai/integration)" --head "$HEAD_SHA"
`;
}

// 54-20, 54-48, 54-58: the GitLab job file (and, with `tests`, the test job, 54-35).
export function renderGitlabJob({ integration, epicPattern = 'epic/{epic}', timeoutMinutes = 5, tests = false }) {
  const rule = `$CI_PIPELINE_SOURCE == "merge_request_event" && ($CI_MERGE_REQUEST_TARGET_BRANCH_NAME == ${JSON.stringify(integration)} || $CI_MERGE_REQUEST_TARGET_BRANCH_NAME =~ ${epicGitlabRegex(epicPattern)})`;
  const fetch = (extra) => `      git -c http.extraheader="Authorization: Basic $(printf 'gitlab-ci-token:%s' "$CI_JOB_TOKEN" | base64 -w0)" fetch --no-tags origin "+refs/heads/$MIRAI_INTEGRATION:refs/mirai/integration" "+refs/merge-requests/$CI_MERGE_REQUEST_IID/head:refs/mirai/mr-head" "+refs/heads/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME:refs/mirai/target"${extra}`;
  const job = `# MIRAI's merge-request check (unit 54; docs/ci.md), written by \`mirai ci setup\`; included from
# .gitlab-ci.yml. Its hash is in ${integration}'s .mirai/mirai.lock. GIT_STRATEGY none: the runner
# checks out nothing of the MR. The job fetches ${integration} and the MR's head as objects, takes
# MIRAI from the ${integration} commit (git archive) and runs it; it needs no variable.
mirai-verify:
  image: ${PINS.nodeImage}
  rules:
    - if: '${rule.replace(/'/g, "''")}'
  variables:
    GIT_STRATEGY: none
    MIRAI_INTEGRATION: ${yamlString(integration)}
  interruptible: true
  timeout: ${Number(timeoutMinutes)}m
  script:
    - git --version && node --version
    - git init -q "$CI_PROJECT_DIR/mirai-repo" && cd "$CI_PROJECT_DIR/mirai-repo" && git remote add origin "$CI_PROJECT_URL.git"
    - |
${fetch('')}
    - mkdir -p "$CI_PROJECT_DIR/mirai-fw" && git archive refs/mirai/integration .mirai/framework | tar -x -C "$CI_PROJECT_DIR/mirai-fw"
    - node "$CI_PROJECT_DIR/mirai-fw/.mirai/framework/bin/mirai.js" ci verify --base "$(git rev-parse refs/mirai/integration)" --target "$CI_MERGE_REQUEST_TARGET_BRANCH_NAME:$(git rev-parse refs/mirai/target)" --head "$CI_MERGE_REQUEST_SOURCE_BRANCH_NAME:$CI_COMMIT_SHA" --annotate gitlab
`;
  if (!tests) return job;
  return `${job}
# The optional test job (54-35): the MR head's code, the integration branch's commands; no variable.
mirai-tests:
  image: ${PINS.nodeImage}
  rules:
    - if: '${rule.replace(/'/g, "''")}'
  variables:
    GIT_STRATEGY: none
    MIRAI_INTEGRATION: ${yamlString(integration)}
  interruptible: true
  script:
    - git init -q "$CI_PROJECT_DIR/mirai-repo" && cd "$CI_PROJECT_DIR/mirai-repo" && git remote add origin "$CI_PROJECT_URL.git"
    - |
${fetch('')}
    - git checkout -q --detach "$CI_COMMIT_SHA"
    - mkdir -p "$CI_PROJECT_DIR/mirai-fw" && git archive refs/mirai/integration .mirai/framework | tar -x -C "$CI_PROJECT_DIR/mirai-fw"
    - node "$CI_PROJECT_DIR/mirai-fw/.mirai/framework/bin/mirai.js" ci tests --base "$(git rev-parse refs/mirai/integration)" --head "$CI_COMMIT_SHA"
`;
}

// 54-58: `.gitlab-ci.yml` with MIRAI's include, changing no other line. { text } or { stop: why, line }.
export function withGitlabInclude(existing) {
  const line = GITLAB_INCLUDE_LINE;
  if (existing === null || existing === undefined || existing.trim() === '') return { text: `include:\n  ${line}\n` };
  const text = String(existing);
  if (/^mirai-verify\s*:/m.test(text)) return { stop: 'it already has a job named mirai-verify', line };
  if (text.split('\n').some((l) => l.trim() === line || l.trim() === `local: ${GITLAB_JOB_FILE}`)) return { text };
  if (/[&*]\w/.test(text.split('\n').filter((l) => /^include[ \t]*:/.test(l)).join('\n')) || /^include[ \t]*:[ \t]*[^\s#[]/m.test(text) || /^include[ \t]*:[ \t]*\[/m.test(text)) return { stop: 'its include: is a string or a flow list, which MIRAI doesn\'t edit', line };
  const lines = text.split('\n');
  const at = lines.findIndex((l) => /^include\s*:\s*(#.*)?$/.test(l));
  if (at === -1) return { text: `include:\n  ${line}\n\n${text}` };
  // The list's indentation, from its first entry.
  const next = lines.slice(at + 1).find((l) => l.trim() !== '' && !l.trim().startsWith('#'));
  const indent = next && /^\s+-/.test(next) ? next.match(/^(\s*)/)[1] : '  ';
  if (next && !/^\s*-/.test(next) && /^\s/.test(next)) return { stop: 'its include: is a map, which MIRAI doesn\'t edit', line };
  lines.splice(at + 1, 0, `${indent}${line}`);
  return { text: lines.join('\n') };
}

export const CI_PATHS = Object.freeze({ launcher: LAUNCHER, tests: TESTS_WORKFLOW, gitlab: GITLAB_JOB_FILE });

// The CI files MIRAI owns for a host, rendered: [{ path, bytes }] (`mirai ci setup` and init's refresh).
export function ciFilesFor({ host, integration, epicPattern, timeoutMinutes, tests }) {
  if (host === 'gitlab') return [{ path: GITLAB_JOB_FILE, bytes: Buffer.from(renderGitlabJob({ integration, epicPattern, timeoutMinutes, tests })) }];
  const files = [{ path: LAUNCHER, bytes: Buffer.from(renderLauncher({ integration, epicPattern, timeoutMinutes })) }];
  if (tests) files.push({ path: TESTS_WORKFLOW, bytes: Buffer.from(renderTestsWorkflow({ integration, epicPattern })) });
  return files;
}
