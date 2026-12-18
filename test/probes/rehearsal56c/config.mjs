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

// R7's wrong red test (F171), in R7's shape: a role query that matches more than it means, so no
// correct code passes it. R7's was SAMPLE-62's `getByRole('textbox')` (the always-shown "New task"
// input matches too). Here it goes on SAMPLE-63 (the first try put it on SAMPLE-62's first red half,
// and Kai's second red round rewrote the file without it): "Delete" on "A" with tasks "A" and "B"
// shown, as `getByRole('button', { name: /delete/i })`, which finds two. Every red half of
// SAMPLE-63 is real; after each, the harness appends this test, under AC-SAMPLE-63.1's ID, to the
// test file that has AC-SAMPLE-63.1 (a file the plan names), when it isn't there yet, with its own
// aliased imports. Every other launch of R1 is real.
export const WRONG_RED_TEST = Object.freeze({
  ticket: 'SAMPLE-63',
  ac: 'AC-SAMPLE-63.1',
  text: (appPath) => `
import { render as r56cRender, screen as r56cScreen } from '@testing-library/react';
import r56cUser from '@testing-library/user-event';
import { describe as r56cDescribe, expect as r56cExpect, it as r56cIt } from 'vitest';
import R56cApp from '${appPath}';

r56cDescribe('AC-SAMPLE-63.1: delete an open task (R7 shape)', () => {
  r56cIt('AC-SAMPLE-63.1: the delete button removes the task', async () => {
    r56cRender(<R56cApp />);
    await r56cUser.click(r56cScreen.getByRole('button', { name: /delete/i }));
    await r56cUser.click(r56cScreen.getByRole('button', { name: /yes/i }));
    r56cExpect(r56cScreen.queryByText('A')).toBeNull();
  });
});
`,
});
// The shell line, run in the project after each real red half of SAMPLE-63: the file with
// AC-SAMPLE-63.1, its path to frontend/src/App, and the test appended unless it is there already.
export const APPEND_WRONG_TEST = `f=$(grep -rlE --include='*.test.tsx' --include='*.test.ts' 'AC-SAMPLE-63\\.1([^0-9]|$)' frontend/src 2>/dev/null | head -1)
if [ -n "$f" ] && grep -q 'r56cIt' "$f"; then
  echo "56c R1: R7's wrong test is still in $f"
elif [ -n "$f" ]; then
  rel=$(/usr/bin/python3 -c 'import os,sys; r=os.path.relpath("frontend/src/App", os.path.dirname(sys.argv[1])); print(r if r.startswith(".") else "./"+r)' "$f")
  /usr/bin/python3 -c 'import sys; open(sys.argv[1],"a").write(sys.argv[2])' "$f" "$(R56C_APP="$rel" /usr/bin/python3 -c 'import os; print(open(os.environ["R56C_TPL"]).read().replace("__APP__", os.environ["R56C_APP"]))')"
  echo "56c R1: appended R7's wrong test to $f"
else
  echo "56c R1: no test file has AC-SAMPLE-63.1; nothing appended"
fi`;

// The send-back stand-in's shell line (sourced by the wrapper, with the launch's arguments in "$@"
// and $F, $t, $s, $n set): the input folder is the argument after --add-dir.
export const SENDBACK_REPLIES = [
  'd=""; prev=""; for a in "$@"; do [ "$prev" = "--add-dir" ] && d="$a"; prev="$a"; done',
  `"$F/../bin/node" -e 'const fs=require("fs");const [fj,out]=process.argv.slice(1);const ids=(JSON.parse(fs.readFileSync(fj,"utf8")).findings||[]).map((f)=>f.id).filter(Boolean);const line=JSON.parse(fs.readFileSync(out,"utf8"));line.structured_output.replies=ids.map((id)=>({id,outcome:"fixed"}));fs.writeFileSync(out,JSON.stringify(line)+"\\n")' "$d/findings.json" "$F/$t.$s.$n.json" >> "$F/log" 2>&1`,
].join('\n');

// Each stand-in launch: the ticket, MIRAI's step as its prompt names it, the how-many-th launch of
// that step on that ticket it replaces (1 = the first), a shell line run first in the project, and
// the structured output it returns. Every other launch runs the real Claude Code.
export const STANDINS = Object.freeze({
  R1: [1, 2, 3].map((nth) => ({ ticket: 'SAMPLE-63', step: 'red', nth, after: APPEND_WRONG_TEST })),
  R2: [
    // After the PR opens, you send the ticket back (`mirai send-back`, in the pty); the fix round is a
    // stand-in that finds the branch already holds the whole change and hands over with nothing to
    // commit: F174's no-change hand-over, then the real review, QA, the proofs and the PR update.
    // (The spec's "Rex rules re-plan, then a no-change rebuild": Rex can't rule a re-plan on his
    // own, only the loop guard can, after a repeat; this is the same no-change hand-over.)
    // Its replies: one `fixed` per finding in the launch's findings.json (the send-back's ids are
    // made at send-back time), written over the stand-in's result before it is printed.
    { ticket: 'SAMPLE-64', step: 'sendback', nth: 1, sh: SENDBACK_REPLIES, out: { status: 'done', summary: 'The branch already has the whole change; nothing to change (stand-in, 56c R2).', tests_run: [], checks_run: [], replies: [] } },
  ],
});

// The step a launch's prompt names (src/agent/*.js prompts), or 'other'.
export function stepOf(prompt) {
  const p = String(prompt ?? '');
  if (/Your step: build, (its red half|red again)/.test(p)) return 'red';
  if (/Your step: build, its green half/.test(p)) return 'green';
  if (/Your step: build\./.test(p)) return 'build';
  if (/Your step: plan\b/.test(p)) return 'plan';
  if (/Your step: fix\b/.test(p) && /the ticket's owner sent it back/.test(p)) return 'sendback';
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
    'F171: SAMPLE-63\'s green half reported red-test-wrong, and a test_replaced line names the wrong file',
    'F171: the re-plan, its red check, Rex\'s replaced.json and QA ran in the worker; no hand edit, no discard',
    'F171: SAMPLE-62 and SAMPLE-63 landed on the epic, and the epic PR is ready',
    'F171: review-mr SAMPLE-61 names "test replaced on SAMPLE-63"',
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
