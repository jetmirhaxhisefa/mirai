// R7, the trimmed no-context rehearsal (unit 55's R7, run once over 55, 56 and 56b; Jet 2026-12-15
// and 2026-12-17). What every R7 script shares: the pinned sample app, the probe homes' names, the
// three features and the pass conditions. Nothing here runs anything.
import { existsSync } from 'node:fs';
import { join } from 'node:path';


// The sample app at one pinned commit: GitHub's main on 2026-12-17. Its tree is the same as the
// local checkout's e8c2277 (the commit 55's and 56's rehearsals cloned), so either source works:
// prep checks the tree, not the commit.
export const SAMPLE_REPO = 'jetmirhaxhisefa/mirai-sample-app';
export const SAMPLE_SSH = `git@github.com:${SAMPLE_REPO}.git`;
export const SAMPLE_HTTPS = `https://github.com/${SAMPLE_REPO}.git`;
export const PIN = '90767c879455bbbfc84d4b4735a76bf10ed24cb2';
export const PIN_TREE = '1c4c617ec2b0ce60be58d314241a20c54cdf2a6f';
export const LOCAL_PIN = 'e8c227752a4f31314f744ed9c9dec5efc3a11b3c';

// The R7 integration branch on GitHub (host mode "github"): a branch of its own, so the sample
// app's main is never changed by the rehearsal. Product decision D-1 in the runbook.
export const R7_BRANCH = 'r7/integration';

// The probe homes: R7's own, and unit 57's before arm (57-17's name). token.mjs and untoken.mjs
// refuse any other path.
// Unit 56c's rehearsal (test/probes/rehearsal56c) uses these scripts with its own homes (kind u56c)
// and its own GitHub integration branch, U56C_BRANCH.
// Unit 56d's rehearsal (test/probes/rehearsal56d) the same, with kind u56d, U56D_BRANCH and its own
// branch names (U56D_BRANCHES), so it never meets R7's or 56c's branches on GitHub.
// Unit 57's R2 (test/probes/rehearsal57) the same, with kind u57 (homes ~/.mirai-probes-u57-r2-*),
// U57_BRANCH and U57_BRANCHES. 57's stand-in homes (u57-r1, u57-r1c, u57-r3) never match: no token
// is ever copied into them.
// Unit 58h's rehearsal (test/probes/rehearsal58h) the same, with kind u58h (homes
// ~/.mirai-probes-u58h-*), U58H_BRANCH and U58H_BRANCHES.
// Unit 58i's rehearsal (test/probes/rehearsal58i) the same, with kind u58i (homes
// ~/.mirai-probes-u58i-*), U58I_BRANCH and U58I_BRANCHES.
// The 58j proof (test/probes/rehearsal58j) the same, with kind u58j, U58J_BRANCH and U58J_BRANCHES;
// its short trial has kind u58t, U58T_BRANCH and U58T_BRANCHES.
export const HOME_PREFIX = { r7: '.mirai-probes-r7-', before: '.mirai-probes-u57-before-', u56c: '.mirai-probes-u56c-', u56d: '.mirai-probes-u56d-', u57: '.mirai-probes-u57-r2-', u58h: '.mirai-probes-u58h-', u58i: '.mirai-probes-u58i-', u58j: '.mirai-probes-u58j-', u58t: '.mirai-probes-u58t-' };
export const HOME_RE = /\/\.mirai-probes-(r7|u57-before|u56c|u56d|u57-r2|u58h|u58i|u58j|u58t)-[A-Za-z0-9]{6}$/;
export const U56C_BRANCH = 'r56c/integration';
export const U56D_BRANCH = 'r56d/integration';
export const U56D_BRANCHES = Object.freeze({ branch_pattern: 'r56d-feature/{ticket}-{slug}', epic_branch_pattern: 'r56d-epic/{epic}' });
export const U57_BRANCH = 'r57/integration';
export const U57_BRANCHES = Object.freeze({ branch_pattern: 'r57-feature/{ticket}-{slug}', epic_branch_pattern: 'r57-epic/{epic}' });
export const U58H_BRANCH = 'r58h/integration';
export const U58H_BRANCHES = Object.freeze({ branch_pattern: 'r58h-feature/{ticket}-{slug}', epic_branch_pattern: 'r58h-epic/{epic}' });
export const U58I_BRANCH = 'r58i/integration';
export const U58I_BRANCHES = Object.freeze({ branch_pattern: 'r58i-feature/{ticket}-{slug}', epic_branch_pattern: 'r58i-epic/{epic}' });
export const U58J_BRANCH = 'r58j/integration';
export const U58J_BRANCHES = Object.freeze({ branch_pattern: 'r58j-feature/{ticket}-{slug}', epic_branch_pattern: 'r58j-epic/{epic}' });
export const U58T_BRANCH = 'r58w/integration';
export const U58T_BRANCHES = Object.freeze({ branch_pattern: 'r58w-feature/{ticket}-{slug}', epic_branch_pattern: 'r58w-epic/{epic}' });
export const isProbeHome = (path) => HOME_RE.test(String(path ?? ''));

// The conventions merged on the integration branch for B1 (56b-1): the sample app's own
// examples, already written for it (TaskController, Task::MAX_TITLE_LENGTH, the task policy).
export const CONVENTIONS = ['conventions-backend.md', 'conventions-frontend.md'];

// The exact Claude Code a home's agents run. Its updater deletes older versions by itself (F344: 2.1.339 went
// during a trial), so a copy kept outside its folder comes first. Null when neither is there.
export function claudeBinary(version, home, there = existsSync) {
  return [join(home, '.mirai-probe-results', 'claude-code', version), join(home, '.local', 'share', 'claude', 'versions', version)].find((p) => there(p)) ?? null;
}
export const CLAUDE_VERSION = '2.1.341';

// The three features (trimmed R7). `shape` is what the developer session is asked for on top of
// the request; `covers` names the finding or fix it must show live.
export const FEATURES = Object.freeze([
  {
    n: 1, key: 'epic', covers: 'F152',
    shape: 'Shape this request as one epic of exactly 2 tickets. When both tickets are approved, start the run from this session with `/mirai run <the epic>` (the unattended queue, autonomy on), then end your turn: the run goes on without you.',
    sessionRun: true,
  },
  {
    n: 2, key: 'e2e', covers: 'F164',
    shape: 'Shape this request as one lone ticket (no epic) with `e2e: true`, so Ivy writes its end-to-end test. Run it, review it with `/mirai review-mr <ticket>` and say what the packet lists under Files.',
    sessionRun: false,
  },
  {
    n: 3, key: 'bug', covers: 'bug fix',
    shape: 'Shape this request as one lone bug-fix ticket (ticket_type Bug). Run it and review it with `/mirai review-mr <ticket>`.',
    sessionRun: false,
  },
]);

// The pass conditions the runbook names; checks.mjs computes each from the probe home.
export const PASS = Object.freeze({
  F152: 'feature 1: a run started by the session\'s worker (an agent request, command run) landed both epic tickets after the session had ended, and the epic MR is ready',
  F164: 'feature 2: the review-mr packet lists the e2e spec as "Ivy\'s e2e test"',
  B1: 'context-conventions-backend.md is in the plan, build and review inputs of an R7 ticket (56b-1)',
  B2: 'every queue run ended with a run_finished line, report_saved before notified; an unexpected error, if any, is stop_reason error (56b-3)',
  catchRate: 'unit 57\'s before arm ran over the 4 seeds: "caught X of 4" recorded, misses kept',
});
