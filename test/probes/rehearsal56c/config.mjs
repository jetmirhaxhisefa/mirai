// Unit 56c's rehearsal (spec A.5): R1–R3 on the sample app, in fresh probe homes
// ~/.mirai-probes-u56c-* made by R7's prep (`--kind u56c`). What every 56c script shares: the
// seeded tickets, the stand-in launches and the pass conditions. Nothing here runs anything.
export { HOME_RE, isProbeHome, SAMPLE_SSH, U56C_BRANCH } from '../rehearsal-r7/config.mjs';

// The tickets are R7's own, already written and approved once (no document phase): the epic
// SAMPLE-61 with SAMPLE-62 and SAMPLE-63 (rename and delete a task), and the lone e2e ticket
// SAMPLE-64 (log out). Read from GitHub's sample app at these commits, read only.
export const SEEDS = Object.freeze({
  R1: { ref: 'docs/task-rename-delete', commit: 'aaa277aa8144873df282572adb7deee5f5160520', dir: 'docs/mirai/task-rename-delete', epic: 'SAMPLE-61', tickets: ['SAMPLE-62', 'SAMPLE-63'] },
  R2: { ref: 'docs/ticket-sample-64', commit: 'c66b92349f07771ffe111facd8cbd49b2f0d56c9', dir: 'docs/mirai/tickets', epic: null, tickets: ['SAMPLE-64'] },
});

// R7's wrong red test (F171): `getByRole('textbox')` also matches the always-shown "New task"
// input, so no correct code passes it. SAMPLE-62's red half is a stand-in that writes it; every
// other launch of R1 is real.
export const WRONG_RED_TEST = Object.freeze({
  file: 'frontend/src/App.rename.test.tsx',
  text: `import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('AC-SAMPLE-62.1: rename a task in place', () => {
  it('AC-SAMPLE-62.1: the rename box holds the task title', async () => {
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /rename/i }));
    expect(screen.getByRole('textbox')).toHaveValue('Try the task list');
  });
});
`,
});

// Each stand-in launch: the ticket, MIRAI's step as its prompt names it, the how-many-th launch of
// that step on that ticket it replaces (1 = the first), a shell line run first in the project, and
// the structured output it returns. Every other launch runs the real Claude Code.
export const STANDINS = Object.freeze({
  R1: [
    { ticket: 'SAMPLE-62', step: 'red', nth: 1, sh: `mkdir -p frontend/src && cat > ${WRONG_RED_TEST.file} <<'EOF'\n${WRONG_RED_TEST.text}EOF`, out: { status: 'red', summary: 'Wrote the red test for AC-SAMPLE-62.1 (stand-in: R7\'s wrong test).' } },
  ],
  R2: [
    // After the PR opens, you send the ticket back (`mirai send-back`, in the pty); the fix round is a
    // stand-in that finds the branch already holds the whole change and hands over with nothing to
    // commit: F174's no-change hand-over, then the real review, QA, the proofs and the PR update.
    // (The spec's "Rex rules re-plan, then a no-change rebuild": Rex can't rule a re-plan on his
    // own, only the loop guard can, after a repeat; this is the same no-change hand-over.)
    { ticket: 'SAMPLE-64', step: 'fix', nth: 1, sh: ':', out: { status: 'done', summary: 'The branch already has the whole change; nothing to change (stand-in, 56c R2).', tests_run: [], checks_run: [], replies: [] } },
  ],
});

// The step a launch's prompt names (src/agent/*.js prompts), or 'other'.
export function stepOf(prompt) {
  const p = String(prompt ?? '');
  if (/Your step: build, (its red half|red again)/.test(p)) return 'red';
  if (/Your step: build, its green half/.test(p)) return 'green';
  if (/Your step: build\./.test(p)) return 'build';
  if (/Your step: plan\b/.test(p)) return 'plan';
  if (/Your step: fix\b/.test(p)) return 'fix';
  if (/Your step: e2e\b/.test(p)) return 'e2e';
  if (/Your step: (review|check findings|a short follow-up)/.test(p)) return 'review';
  if (/Your step: qa\b/i.test(p)) return 'qa';
  return 'other';
}

// The stand-in for this launch, or null (the real Claude Code). `counts` is the launches so far by
// `<ticket>.<step>`, this one included.
export function pickStandin(rules, { ticket, step, n }) {
  return (rules ?? []).find((r) => r.ticket === ticket && r.step === step && r.nth === n) ?? null;
}

// The pass conditions; checks.mjs computes each from the probe home.
export const PASS = Object.freeze({
  R1: [
    'F171: SAMPLE-62\'s green half reported red-test-wrong, and a test_replaced line names the wrong file',
    'F171: the re-plan, its red check, Rex\'s replaced.json and QA ran in the worker; no hand edit, no discard',
    'F171: SAMPLE-62 and SAMPLE-63 landed on the epic, and the epic PR is ready',
    'F171: review-mr SAMPLE-61 names "test replaced on SAMPLE-62"',
  ],
  R2: [
    'F174: build.json has commit = head and unchanged: true after the no-change fix round',
    'F174: Ivy\'s test is in the plan\'s e2e file and journey (no planned_file_differs, or said)',
    'F174: the QA proof is minted and the PR opens',
    'F164: review-mr lists "Ivy\'s e2e test"',
  ],
  R3: [
    'a F172: a blocked build leaves the tree clean on the integration branch, its work a patch',
    'b F173: an untracked docs/mirai/other/interview.md survives discard, which lists every file; --also removes a named file',
    'c F176: a stopped run of SAMPLE-A doesn\'t refuse mirai run SAMPLE-B, which names A; mirai run SAMPLE-A continues it',
    'd F175: one GraphQL error at pr create opens the PR after the retry; two give the branch and the command',
    'e F171: a second wrong test parks bad-plan; a first one after your rejection parks at once; supervised, the re-plan waits at gate-plan',
  ],
});
