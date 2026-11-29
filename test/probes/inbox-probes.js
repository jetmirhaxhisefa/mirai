#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { runFix } from '../../src/agent/fix.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { runBuild } from '../../src/agent/build.js';
import { runPlan, planApproval } from '../../src/agent/plan.js';
import { runReview } from '../../src/agent/review.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { main } from '../../src/cli/main.js';
import { prePushCheck } from '../../src/hooks/pre-push.js';
import { installHooks } from '../../src/hooks/install.js';
import { readLoop } from '../../src/loop/guard.js';
import { recordProofs } from '../../src/proofs/record.js';
import { mergeChecks, mergeTicket } from '../../src/review/merge.js';
import { STEPS } from '../../src/run/drive.js';
import { openComments, sendBack } from '../../src/sendback/send-back.js';
import { findCli, hostFor, TOOLS_FILE } from '../../src/ship/host.js';
import { shipTicket } from '../../src/ship/ship.js';
import { branchKeys } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { handoverPath } from '../../src/store/handover-record.js';
import { openStore } from '../../src/store/home.js';
import { pushBranch } from '../../src/store/git.js';
import { allTicketFacts, readJournal, ticketFacts } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { PLAN_TEXT, approvedTicket, done, passed, passing, tty, watch } from '../proofs/fixture.js';
import { tempDir } from '../tests/run-fixture.js';

// Unit 46's probes (spec "Probes (real)"), the standing OK of unit 29d's probes (Jet 2026-11-14)
// for Jet's own sample repos only. No model: the developer and the reviewer are a stand-in claude
// (test/proofs/fixture.js), the tests a stand-in run; every host step goes to the REAL host
// (GitHub, or gitlab.com through glab's own config folder GLAB_CONFIG_DIR, `glab api --hostname
// gitlab.com` only), on a throwaway base branch `mirai-probe/base-<hex>` its MR targets. Every MR is
// closed and every probe branch deleted at the end (in `finally`).
//   p1  unpark (local): a cap park with an open review finding; mirai unpark's interview, the
//       dispute cause with one key, retry with the suggested rounds; the logged fields; the next round.
//   p2  send back (github|gitlab): a host comment, openComments, sendBack with yours + the ticked one;
//       Kai's round, Rex, the MR updated on the host; the journal names the comment, never its text.
//   p3  handover → handback --kai → merge (github|gitlab).
//   p4  handover → handback --rex-only (local): Rex, then the proofs.
//   p5  inbox batch (local): three plans approved together; one inbox_batch.
//   k2  hand merge (github): handover, the MR merged on the host; inbox and show see it, by hand.
//   node test/probes/inbox-probes.js --yes --probe p2 --host github
//   GLAB_CONFIG_DIR=~/.config/glab-personal node test/probes/inbox-probes.js --yes --probe p3 --host gitlab

const { values } = parseArgs({ options: { yes: { type: 'boolean' }, probe: { type: 'string' }, host: { type: 'string' }, repo: { type: 'string' } } });
const probe = values.probe;
const PROBES = { p1: false, p2: true, p3: true, p4: false, p5: false, k2: true };
if (!Object.hasOwn(PROBES, probe)) {
  console.log(`--probe is one of ${Object.keys(PROBES).join(', ')}`);
  process.exit(2);
}
const usesHost = PROBES[probe];
const kind = values.host ?? 'github';
if (!['github', 'gitlab'].includes(kind)) {
  console.log('--host is github or gitlab');
  process.exit(2);
}
if (probe === 'k2' && kind !== 'github') {
  console.log('k2 runs on github only');
  process.exit(2);
}
const repo = values.repo ?? (kind === 'gitlab' ? 'jettmir.h/mirai-sample-app' : 'jetmirhaxhisefa/mirai-sample-app');
const remoteUrl = `https://${kind === 'gitlab' ? 'gitlab.com' : 'github.com'}/${repo}.git`;
if (usesHost && !values.yes) {
  console.log(`This opens an MR on ${remoteUrl} against a throwaway base branch, and closes it. Run it again with --yes.`);
  process.exit(2);
}

let ok = true;
const check = (what, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${!cond && detail ? `\n      ${String(detail).split('\n').join('\n      ')}` : ''}`);
  if (!cond) ok = false;
};
const cleanups = [];
const sleep = (s) => spawnSync('/bin/sleep', [String(s)]);

// The host, as merge-probes.js: every raw call names its server; glab only `api --hostname gitlab.com`
// with its own config folder (GLAB_CONFIG_DIR), so no other GitLab's config is even read.
const HOSTNAME = kind === 'gitlab' ? 'gitlab.com' : 'github.com';
let cli = null;
let GLAB_DIR = null;
if (usesHost) {
  cli = findCli(kind === 'gitlab' ? 'glab' : 'gh', process.env, process.cwd());
  if (!cli) {
    console.log(`FAIL  no ${kind === 'gitlab' ? 'glab' : 'gh'} on your PATH`);
    process.exit(1);
  }
  GLAB_DIR = kind === 'gitlab' ? process.env.GLAB_CONFIG_DIR ?? null : null;
  if (kind === 'gitlab' && !GLAB_DIR) {
    console.log('FAIL  set GLAB_CONFIG_DIR to the folder you logged glab in to gitlab.com with, so no other GitLab config is read');
    process.exit(1);
  }
}
const raw = (...a) => {
  if (kind === 'gitlab' && a[0] !== 'api') throw new Error(`the probe runs only glab api, with --hostname ${HOSTNAME}`);
  const args = kind === 'gitlab' ? ['api', '--hostname', HOSTNAME, ...a.slice(1)] : a;
  return spawnSync(cli, args, { encoding: 'utf8', cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, ...(GLAB_DIR ? { GLAB_CONFIG_DIR: GLAB_DIR } : {}), GH_HOST: 'github.com', GITLAB_HOST: `https://${HOSTNAME}`, GH_PROMPT_DISABLED: '1', GLAB_CHECK_UPDATE: 'false', GLAB_SEND_TELEMETRY: 'false', NO_COLOR: '1' } });
};
const json = (r) => {
  try {
    return JSON.parse(r.stdout || 'null');
  } catch {
    return null;
  }
};
const projectApi = (path) => (kind === 'gitlab' ? `projects/${encodeURIComponent(repo)}/${path}` : `repos/${repo}/${path}`);
const deleteBranch = (b) => raw('api', '--method', 'DELETE', projectApi(kind === 'gitlab' ? `repository/branches/${encodeURIComponent(b)}` : `git/refs/heads/${b}`));
const closeMr = (n) => (kind === 'gitlab' ? raw('api', '--method', 'PUT', projectApi(`merge_requests/${n}?state_event=close`)) : raw('pr', 'close', String(n), '--repo', repo));

// The newest MR number on the host now: earlier runs' MRs (same branch name) are left out.
const newest = () => {
  const r = kind === 'gitlab' ? raw('api', projectApi('merge_requests?state=all&order_by=created_at&sort=desc&per_page=1')) : raw('pr', 'list', '--repo', repo, '--state', 'all', '--limit', '1', '--json', 'number');
  const list = json(r) ?? [];
  return Number(list[0]?.number ?? list[0]?.iid ?? 0);
};

const LAUNCHER = fileURLToPath(new URL('../../bin/launch.js', import.meta.url));
const INIT = '{"type":"system","subtype":"init","permissionMode":"dontAsk"}';
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] });
const noCheck = () => [];
const awake = () => ({ stop: () => {}, note: null });

// A stand-in claude answering each launch with the next of `results` after `before[n]`; it keeps
// the input files each launch was given (findings.json for a fix round), as send-back.test.js's.
function claudeWith(results, before = []) {
  const dir = realpathSync(tempDir('claude'));
  results.forEach((r, i) => {
    writeFileSync(join(dir, `r${i}.json`), `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: r })}\n`);
    writeFileSync(join(dir, `b${i}.sh`), `${before[i] ?? ':'}\n`);
  });
  writeFileSync(join(dir, 'n'), '0');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.316 (Claude Code)"; exit 0; fi
n=$(cat ${dir}/n); echo $((n+1)) > ${dir}/n
for a in "$@"; do printf '%s\\n' "$a"; done > ${dir}/args$n
inputs=$(sed -n '/^--add-dir$/{n;p;}' ${dir}/args$n)
for f in findings.json failures.json owner-work.md; do [ -f "$inputs/$f" ] && cp "$inputs/$f" ${dir}/$n-$f; done
. ${dir}/b$n.sh
echo '${INIT}'; cat ${dir}/r$n.json
`, { mode: 0o755 });
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null);
  return { path, input: (n, name) => read(`${n}-${name}`), launches: () => Number(readFileSync(join(dir, 'n'), 'utf8')) };
}

// The drive's steps with stand-in test runs; the real fix, review, proofs and ship (to the real host).
const steps = () => ({
  ...STEPS,
  probeUsage: async () => ({ outcome: 'ok' }),
  runFix: (o) => runFix({ ...o, testRun: passing, launchOptions: { ...o.launchOptions, check: noCheck } }),
  runReview: (o) => runReview({ ...o, launchOptions: { ...o.launchOptions, check: noCheck } }),
  recordProofs: (o) => recordProofs({ ...o, run: passing }),
  writeRunReport: null,
});

// A command as your terminal runs it (answers on stdin), with the probe's host when it has one.
async function cmd(f, argv, answers = [], { hostOf = null, terminal = true } = {}) {
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = terminal;
  const code = await main(argv, { stdin, stdout: { isTTY: terminal, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: f.env, cwd: f.root, testRun: passing, redTeamStatus: green, ...(hostOf ? { hostOf } : {}) });
  return { code, out, err };
}
const indent = (s) => String(s).trimEnd().split('\n').map((l) => `  | ${l}`).join('\n');
const hooksOn = (f) => installHooks({ store: f.store, env: f.env, node: process.execPath, launcher: LAUNCHER });
const keysOf = (store) => branchKeys(store.checkout, store.branch, store.gitEnv);
const events = (store) => readJournal(store, { keys: keysOf(store) }).events;
const stateOf = (store, t = 'PMT-31') => readTicketStatus(store, t)?.status?.state ?? null;

// A fixture ticket built, reviewed, proved and shipped to the REAL host, against its own base branch.
// `floor`: earlier runs' MRs (the same branch name) are older; `mapBase`: the host's answer names
// the probe's base branch as the integration branch (`main`) it stands for (K-2 compares them).
async function shippedCase(label, floor = 0, { mapBase = false } = {}) {
  const f = await passed();
  if (GLAB_DIR) f.env.GLAB_CONFIG_DIR = GLAB_DIR;
  if ((await f.record()).outcome !== 'recorded') throw new Error(`${label}: the proofs weren't recorded`);
  writeFileSync(join(f.store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, [kind]: cli }), { mode: 0o600 });
  const base = `mirai-probe/base-${randomBytes(3).toString('hex')}`;
  const real = (a) => hostFor({ ...a, config: { ...(a.config ?? {}), git: { ...(a.config?.git ?? {}), host: kind } }, remoteUrl, cliHome: process.env.HOME });
  const hostOf = (a) => {
    const h = real(a);
    return {
      ...h,
      branchTip: (b) => h.branchTip(b === 'main' ? base : b),
      openMr: (o) => h.openMr({ ...o, base }),
      findMr: (b) => {
        const m = h.findMr(b);
        if (!m || m.number <= floor) return null;
        return mapBase && m.base === base ? { ...m, base: 'main' } : m;
      },
    };
  };
  const h = real({ config: {}, store: f.store, env: f.env, root: f.root });
  h.checkAuth();
  const pb = pushBranch(f.root, h.pushUrl, base, f.git('rev-parse', 'main').trim(), f.store.gitEnv, { helper: h.helper, ca: h.ca ?? null });
  if (!pb.ok) throw new Error(`${label}: the base branch wasn't pushed: ${pb.why}`);
  cleanups.push(() => deleteBranch(base));
  const s = await shipTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf });
  const branch = f.git('branch', '--show-current').trim();
  cleanups.push(() => deleteBranch(branch));
  if (s.mr?.number) cleanups.unshift(() => closeMr(s.mr.number));
  if (s.outcome !== 'opened') throw new Error(`${label}: ship ${s.outcome}: ${s.why ?? ''}`);
  console.log(`${label}: ${s.outcome} ${s.mr.url} (${branch} → ${base})`);
  return { f, hostOf, real, base, branch, mr: s.mr, h };
}

// The host's head of the MR, once it shows `want` (a host answers a push a little later).
function mrHeadBecomes(h, number, want, tries = 15) {
  let head = null;
  for (let i = 0; i < tries; i++) {
    head = h.mrState(number).head;
    if (head === want) return head;
    sleep(2);
  }
  return head;
}

// ---- p1: unpark ---------------------------------------------------------------------------------
// The fixture's ticket built by Kai; Rex raises new findings each round (3, then 2, then 1: the
// count drops, so no L5), Kai fixes each round; the third review's finding needs a fix round the
// ticket no longer has: the loop guard parks it, `cap`, with F6 (a scope finding) still open.
const finding = (id, symbol, line, o = {}) => ({ id, severity: 'blocking', category: 'correctness', file: 'app/Team.php', line, symbol, basis: { kind: 'ac', ref: 'AC-PMT-31.1' }, claim: `${symbol}: the rename loses the members.`, ...o });
const fixed = (ids) => ({ ...done, summary: 'Fixed what Rex found.', replies: ids.map((id) => ({ id, outcome: 'fixed' })) });

async function p1() {
  const f = await passed({ reviewed: false });
  const store = f.store;
  hooksOn(f);
  const r1 = { verdict: 'changes', findings: [finding('F1', 'rename', 4), finding('F2', 'members', 4, { basis: { kind: 'ac', ref: 'AC-PMT-31.2' } }), finding('F3', 'slug', 4, { category: 'tests' })] };
  const r2 = { verdict: 'changes', findings: [finding('F4', 'cascade', 5), finding('F5', 'redirect', 5, { basis: { kind: 'ac', ref: 'AC-PMT-31.2' } })] };
  const r3 = { verdict: 'changes', findings: [finding('F6', 'team_alias', 6, { category: 'scope', claim: 'The rename also changes the team alias, which no AC asks for.' })] };
  const kai = claudeWith([r1, fixed(['F1', 'F2', 'F3']), r2, fixed(['F4', 'F5']), r3, fixed(['F6']), { verdict: 'pass', findings: [] }],
    [':', 'printf "// round 1\\n" >> app/Team.php', ':', 'printf "// round 2\\n" >> app/Team.php', ':', 'printf "// F6 as it stands\\n" >> app/Team.php', ':']);
  const lo = watch(kai);
  const review = () => runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: lo });
  const fix = () => runFix({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: () => mintLaunchToken(), launchOptions: lo, testRun: passing });
  const seen = [];
  for (const step of [review, fix, review, fix, review, fix]) {
    const r = await step();
    seen.push(r.outcome);
    if (r.outcome === 'parked') break;
  }
  console.log(`p1: the loop: ${seen.join(' → ')}`);
  const st = readTicketStatus(store, 'PMT-31').status;
  check('p1: parked by the loop guard, cap, after 2 fix rounds', st.state === 'blocked' && st.park_reason === 'cap' && readLoop(store, 'PMT-31').parked?.reason === 'cap', JSON.stringify({ seen, st, loop: readLoop(store, 'PMT-31') }));
  check('p1: the cap launched no third fix round', kai.launches() === 5, kai.launches());

  // mirai unpark, in a terminal: F6 needs you (a scope finding): C, not a decision, just fix it;
  // the cause: Enter accepts MIRAI's pick; F6: no test could have decided it, no document at fault;
  // B, retry; Enter takes the suggested rounds; the note; no missed decision; the key typed back.
  const answers = ['C', '', 'n', '', 'B', '', 'fix F6 as it stands, then review', '', 'PMT-31'];
  const u = await tty(['unpark', 'PMT-31'], f.io, answers);
  console.log(indent(u.out));
  if (u.err) console.log(indent(u.err));
  check('p1: mirai unpark exits OK', u.code === EXIT.OK, `${u.code} ${u.err}`);
  check('p1: the interview asked F6 (one decision), with a guess', /one decision needs you/.test(u.out) && /F6/.test(u.out) && /Guess: /.test(u.out));
  check('p1: the dispute cause proposed from the findings\' history', /MIRAI's pick from the findings' history: /.test(u.out));
  const sug = /MIRAI suggests: retry, (\d+) rounds?/.exec(u.out);
  check('p1: MIRAI suggests retry, 1 round (every item answered clearly)', sug?.[1] === '1', sug?.[0] ?? u.out.slice(-400));
  const loop = readLoop(store, 'PMT-31');
  const ev = events(store);
  const move = ev.filter((e) => e.type === 'status_written' && e.by === 'human' && e.ticket === 'PMT-31').at(-1);
  check('p1: in-progress again; the park cleared; 1 round granted, its proof your signed move', stateOf(store) === 'in-progress' && loop.parked === null && loop.granted === 1 && loop.grants.at(-1)?.proof === move?.seq && move?.signature, JSON.stringify({ state: stateOf(store), loop }));
  const ruling = ev.filter((e) => e.type === 'park_ruling').at(-1);
  const q = ev.filter((e) => e.type === 'park_question');
  const a = ev.filter((e) => e.type === 'park_answer');
  console.log(`p1: park_ruling ${JSON.stringify(ruling)}`);
  console.log(`p1: park_question ${JSON.stringify(q)}`);
  console.log(`p1: park_answer ${JSON.stringify(a.map(({ signature, ...x }) => ({ ...x, signed: Boolean(signature) })))}`);
  check('p1: park_ruling (1): signed; choice retry, 1 round, the note; suggestion retry, taken; park reason cap; park and move seqs',
    ruling?.by === 'human' && Boolean(ruling.signature) && ruling.choice === 'retry' && ruling.rounds === 1 && ruling.note === 'fix F6 as it stands, then review' && ruling.suggestion === 'retry' && ruling.suggested_rounds === 1 && ruling.suggestion_taken === true && ruling.park_reason === 'cap' && ruling.park_seq === st.seq && ruling.move_seq === move?.seq, JSON.stringify(ruling));
  const DISPUTE_CAUSES = ['reviewer-wrong', 'valid-not-fixed', 'fix-broke-other', 'new-finding-untouched-code', 'spec-unclear', 'scope-or-style', 'other'];
  check('p1: the dispute cause (2): accepted with one key (proposed = chosen, confirmed)', DISPUTE_CAUSES.includes(ruling?.dispute_cause) && ruling.cause_proposed === ruling.dispute_cause && ruling.cause_confirmed === true, JSON.stringify(ruling));
  const f6 = ruling?.findings?.find((x) => x.id === 'F6');
  check('p1: per open finding: first_round 3, lines_changed, ruling not-a-decision, test_could_decide no, document_at_fault none, its fingerprint',
    f6?.first_round === 3 && typeof f6.lines_changed === 'boolean' && f6.ruling === 'not-a-decision' && f6.test_could_decide === false && f6.document_at_fault === 'none' && /^[0-9a-f]{64}$/.test(f6.fingerprint ?? ''), JSON.stringify(ruling?.findings));
  check('p1: park_question (3): F6, its decision type, the rounds used, the park seq; no repeat_of (first time asked)',
    q.length === 1 && q[0].finding === 'F6' && typeof q[0].decision_type === 'string' && q[0].rounds_used === 2 && q[0].park_seq === st.seq && q[0].repeat_of === undefined && q[0].fingerprint === f6?.fingerprint, JSON.stringify(q));
  check('p1: park_answer: not-a-decision, signed by you, the same question', a.length === 1 && a[0].answer_type === 'not-a-decision' && a[0].by === 'human' && Boolean(a[0].signature) && a[0].question_id === q[0]?.question_id, JSON.stringify(a));
  check('p1: no missed_decision given, none logged', ruling?.missed_decision === undefined);

  // The granted round: Kai fixes F6 (it reaches his input), Rex passes, the proofs are recorded.
  const fx = await fix();
  check('p1: the granted round: Kai\'s fix handed over', fx.outcome === 'handed-over', JSON.stringify(fx));
  const fin = JSON.parse(kai.input(5, 'findings.json') ?? '{"findings":[]}');
  check('p1: Kai\'s input held F6', fin.findings.map((x) => x.id).join() === 'F6', JSON.stringify(fin.findings?.map((x) => x.id)));
  const rv = await review();
  check('p1: Rex passes the fix', rv.outcome === 'pass', rv.why);
  const rec = await f.record();
  check('p1: the proofs recorded at the head', rec.outcome === 'recorded' && f.check('HEAD').outcome === 'pass', rec.why);
}

// ---- p2: send back -------------------------------------------------------------------------------
const COMMENT = `p2 probe ${randomBytes(4).toString('hex')}: keep the old slug working after a rename`;

async function p2() {
  const c = await shippedCase('p2', newest());
  const { f } = c;
  const store = f.store;
  hooksOn(f);
  const pushed = c.h.mrState(c.mr.number).head;
  // One comment on the MR, on the host (GitHub: the PR conversation; GitLab: an MR note).
  const posted = kind === 'gitlab'
    ? json(raw('api', '--method', 'POST', projectApi(`merge_requests/${c.mr.number}/notes`), '-f', `body=${COMMENT}`))
    : json(raw('api', '--method', 'POST', projectApi(`issues/${c.mr.number}/comments`), '-f', `body=${COMMENT}`));
  const id = kind === 'gitlab' ? `note-${posted?.id}` : `ic-${posted?.id}`;
  const author = kind === 'gitlab' ? posted?.author?.username : posted?.user?.login;
  check('p2: a comment posted on the MR on the host', Number.isSafeInteger(posted?.id) && typeof author === 'string', JSON.stringify(posted)?.slice(0, 300));
  let listed = [];
  for (let i = 0; i < 10; i++) {
    listed = openComments({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: c.hostOf }).comments;
    if (listed.some((x) => x.id === id)) break;
    sleep(2);
  }
  const mine = listed.find((x) => x.id === id);
  check('p2: openComments lists it: its id, author and text', mine && mine.author === author && mine.body === COMMENT, JSON.stringify(listed).slice(0, 400));

  const kai = claudeWith([{ ...done, replies: [{ id: 'Y-1', outcome: 'fixed' }, { id: 'H-1', outcome: 'fixed' }] }, { verdict: 'pass', findings: [] }], ['printf "// the members stay; the old slug redirects\\n" >> app/Team.php']);
  const signer = loadSigner(f.env, store);
  const r = await sendBack({
    cwd: f.root, env: f.env, ticket: 'PMT-31', note: 'members and the slug', signer, steps: steps(), caffeinate: awake,
    findings: [{ source: 'owner', claim: 'the members list is empty after a rename', file: 'app/Team.php', line: 4 }, { source: 'host', comment: mine?.id, author: mine?.author, claim: mine?.body ?? '' }],
    launchOptions: { claude: kai.path, status: green, check: noCheck, hostOf: c.hostOf },
  });
  if (r.error) console.log(indent(`the run didn't start: ${r.error.stack}`));
  console.log(`p2: sent back, round ${r.round}; the run: ${r.run?.outcome} ${JSON.stringify(r.run?.steps ?? [])}${r.run?.stop ? ` stop ${JSON.stringify(r.run.stop)}` : ''}`);
  const stepsDone = (r.run?.steps ?? []).map((s) => `${s.step}:${s.outcome}`);
  check('p2: Kai fixed, Rex passed, the proofs, the MR updated', r.run?.outcome === 'finished' && ['fix:handed-over', 'review:pass', 'proofs:recorded', 'ship:updated'].every((x) => stepsDone.includes(x)), JSON.stringify(stepsDone));
  const input = JSON.parse(kai.input(0, 'findings.json') ?? '{"findings":[]}');
  check('p2: Kai\'s input held both findings (yours, and the host\'s marked as theirs)', JSON.stringify(input.findings.map((x) => [x.id, x.source, x.author ?? null])) === JSON.stringify([['Y-1', 'owner', null], ['H-1', 'host', author]]), JSON.stringify(input.findings));
  const branch = c.branch;
  const local = f.git('rev-parse', `refs/heads/${branch}`).trim();
  check('p2: a new head, MIRAI\'s', local !== pushed);
  const head = mrHeadBecomes(c.h, c.mr.number, local);
  check(`p2: the MR's head on the host (${kind}) moved to MIRAI's new head`, head === local, `${head} vs ${local}`);
  check('p2: the MR is still open', c.h.mrState(c.mr.number).state === 'open');
  const ev = events(store);
  const line = ev.find((e) => e.type === 'ticket_sent_back');
  console.log(`p2: ticket_sent_back ${JSON.stringify({ ...line, signature: Boolean(line?.signature) })}`);
  check('p2: ticket_sent_back signed, with the comment\'s id and author', line?.by === 'human' && Boolean(line.signature) && JSON.stringify(line.host_comments) === JSON.stringify([{ id, author, finding: 'H-1' }]) && JSON.stringify(line.findings) === JSON.stringify(['Y-1', 'H-1']), JSON.stringify(line));
  check('p2: never the comment\'s text in your signed line', !JSON.stringify(line).includes('old slug') && !JSON.stringify(line).includes(COMMENT));
  check('p2: the ticket is built again, the MR open', stateOf(store) === 'built' || ticketFacts(ev, 'PMT-31').mr === 'open', stateOf(store));
}

// ---- p3: handover → handback --kai → merge -------------------------------------------------------
async function p3() {
  const c = await shippedCase('p3', newest());
  const { f } = c;
  const store = f.store;
  hooksOn(f);
  const at = f.git('rev-parse', 'HEAD').trim();
  let r = await cmd(f, ['handover', 'PMT-31'], ['finishing AC-1 by hand', 'PMT-31'], { hostOf: c.hostOf });
  console.log(indent(r.out + r.err));
  check('p3: mirai handover exits OK, pushed', r.code === EXIT.OK && /pushed: /.test(r.out), `${r.code} ${r.err}`);
  const handSha = f.git('rev-parse', 'HEAD').trim();
  check('p3: taken-over; the handover commit on top of MIRAI\'s head', stateOf(store) === 'taken-over' && f.git('rev-parse', 'HEAD^').trim() === at);
  check(`p3: the branch on the host (${kind}) is at the handover commit`, c.h.branchTip(c.branch) === handSha, c.h.branchTip(c.branch));
  const path = handoverPath('PMT-31');
  const file = kind === 'gitlab'
    ? json(raw('api', projectApi(`repository/files/${encodeURIComponent(path)}?ref=${encodeURIComponent(c.branch)}`)))
    : json(raw('api', projectApi(`contents/${path}?ref=${encodeURIComponent(c.branch)}`)));
  let hostRecord = null;
  try {
    hostRecord = JSON.parse(Buffer.from(file?.content ?? '', 'base64').toString('utf8'));
  } catch {
    hostRecord = null;
  }
  check('p3: handover.json is on the host\'s branch: the ticket, the branch, at_sha', hostRecord?.ticket === 'PMT-31' && hostRecord?.at_sha === at && hostRecord?.branch === c.branch, JSON.stringify(hostRecord ?? file)?.slice(0, 300));

  // Your commit by hand, covering AC-PMT-31.1, no trailer; pushed. The push check (the pre-push
  // hook, and the CI check's rule) passes it as a human branch beyond at_sha.
  writeFileSync(join(f.root, 'app/Team.php'), `${readFileSync(join(f.root, 'app/Team.php'), 'utf8')}// AC-1 by hand: the members stay\n`);
  f.git('add', '-A');
  f.git('commit', '-qm', 'AC-1 by hand');
  const mine = f.git('rev-parse', 'HEAD').trim();
  const pc = prePushCheck({ cwd: f.root, env: f.env, remote: 'origin', updates: [{ localRef: `refs/heads/${c.branch}`, localSha: mine, remoteRef: `refs/heads/${c.branch}`, remoteSha: handSha }], checkHooks: false });
  check('p3: the push check passes your commit (a human branch beyond at_sha: only the secret scan)', pc.ok && /handed over to you/.test(pc.refs[0]?.why ?? ''), JSON.stringify(pc.refs));
  const pb = pushBranch(f.root, c.h.pushUrl, c.branch, mine, store.gitEnv, { helper: c.h.helper, ca: c.h.ca ?? null });
  check('p3: your commit pushed to the host', pb.ok, pb.why);

  r = await cmd(f, ['handback', 'PMT-31', '--kai'], ['1', 'members by hand; the redirect is left', 'PMT-31'], { hostOf: c.hostOf });
  console.log(indent(r.out + r.err));
  check('p3: mirai handback --kai exits OK; in-progress', r.code === EXIT.OK && stateOf(store) === 'in-progress', `${r.code} ${r.err}`);
  const back = events(store).filter((e) => e.type === 'ticket_handed_back').at(-1);
  check('p3: ticket_handed_back: kai, AC-PMT-31.1 ticked, your head, signed', back?.mode === 'kai' && JSON.stringify(back.acs) === '["AC-PMT-31.1"]' && back.head_sha === mine && Boolean(back.signature), JSON.stringify(back));

  // Kai builds the rest (his input names your AC as done), Rex reviews, the proofs, ship updates the MR.
  const kai = claudeWith([done], ['printf "// the redirect\\n" >> app/Team.php']);
  const b = await runBuild({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: watch(kai), testRun: passing });
  check('p3: Kai builds the rest: handed over', b.outcome === 'handed-over', b.why);
  check('p3: Kai\'s input: AC-PMT-31.1 done by the owner', /AC-PMT-31\.1: done by the owner/.test(kai.input(0, 'owner-work.md') ?? ''), kai.input(0, 'owner-work.md'));
  const rex = claudeWith([{ verdict: 'pass', findings: [] }]);
  const rv = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: watch(rex) });
  check('p3: Rex reviews the whole branch: pass', rv.outcome === 'pass', rv.why);
  const rec = await f.record();
  check('p3: the proofs recorded', rec.outcome === 'recorded', rec.why);
  const s = await shipTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: c.hostOf });
  check('p3: ship updates the MR', s.outcome === 'updated' && s.mr?.number === c.mr.number, JSON.stringify({ outcome: s.outcome, why: s.why, mr: s.mr }));
  const local = f.git('rev-parse', `refs/heads/${c.branch}`).trim();
  check(`p3: the MR's head on the host is MIRAI's new head`, mrHeadBecomes(c.h, c.mr.number, local) === local);

  // mirai merge's checks and merge (merge-probes.js's way: the probe's base stands for main).
  let checks;
  for (let i = 0; i < 10; i++) {
    try {
      checks = mergeChecks({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: c.hostOf });
      break;
    } catch (err) {
      if (i === 9 || !/mergeable|not-mergeable|checking|unknown/i.test(`${err.code} ${err.message}`)) throw err;
      sleep(3);
    }
  }
  f.git('branch', c.base, 'main');
  checks.integration = c.base;
  const signer = loadSigner(f.env, checks.store);
  const m = mergeTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', signer, answeredAfterS: 1, checks, hostOf: c.hostOf });
  console.log(`p3: merged as ${m.mergeSha.slice(0, 7)}; notes: ${m.notes.join(' | ') || 'none'}`);
  check(`p3: the host (${kind}) says merged`, c.h.mrState(c.mr.number).state === 'merged');
  const ev = events(store);
  check('p3: mr_merged with the reviewed head; the ticket done (through MIRAI, not by hand)', ev.some((e) => e.type === 'mr_merged' && e.head === checks.head && e.by_hand === undefined) && ticketFacts(ev, 'PMT-31').mr === 'merged');
}

// ---- p4: handover → handback --rex-only (local) --------------------------------------------------
async function p4() {
  const f = await passed();
  const store = f.store;
  if ((await f.record()).outcome !== 'recorded') throw new Error('p4: the proofs weren\'t recorded');
  hooksOn(f);
  let r = await cmd(f, ['handover', 'PMT-31'], ['', 'PMT-31']);
  console.log(indent(r.out + r.err));
  check('p4: mirai handover exits OK (no host: not pushed); taken-over', r.code === EXIT.OK && stateOf(store) === 'taken-over', `${r.code} ${r.err}`);
  writeFileSync(join(f.root, 'app/Team.php'), `${readFileSync(join(f.root, 'app/Team.php'), 'utf8')}// all of it by hand\n`);
  f.git('add', '-A');
  f.git('commit', '-qm', 'finish by hand');
  const mine = f.git('rev-parse', 'HEAD').trim();
  r = await cmd(f, ['handback', 'PMT-31', '--rex-only'], ['all done by hand', 'PMT-31']);
  console.log(indent(r.out + r.err));
  check('p4: mirai handback --rex-only exits OK; in-review', r.code === EXIT.OK && stateOf(store) === 'in-review', `${r.code} ${r.err}`);
  const back = events(store).filter((e) => e.type === 'ticket_handed_back').at(-1);
  check('p4: ticket_handed_back: rex-only, your 1 commit, signed', back?.mode === 'rex-only' && back.commits === 1 && back.head_sha === mine && Boolean(back.signature), JSON.stringify(back));
  check('p4: the proofs are for older code now (stale)', f.check('HEAD').outcome === 'stale', f.check('HEAD').outcome);
  const rex = claudeWith([{ verdict: 'pass', findings: [] }]);
  const rv = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: watch(rex) });
  check('p4: Rex reviews your commits: pass', rv.outcome === 'pass', rv.why);
  const rec = await f.record();
  check('p4: in-review → proofs recorded; gate check passes at the head', rec.outcome === 'recorded' && f.check('HEAD').outcome === 'pass', `${rec.outcome} ${rec.why ?? ''}`);
}

// ---- p5: the inbox batch (local) -----------------------------------------------------------------
const ticketDoc = (id) => `---\nid: ${id}\ntype: story\ntemplate: story@v1\nrepo: "."\nrisk: normal\nsize: M\nverify: "Rename a team on staging."\ntdd: auto\n---\n# Renaming a team hides its members (${id})\n\n## Acceptance criteria\n\n- AC-${id}.1: the members stay after a rename\n- AC-${id}.2: the old slug redirects\n`;

async function p5() {
  const extra = { 'docs/mirai/tickets/PMT-32.md': ticketDoc('PMT-32'), 'docs/mirai/tickets/PMT-33.md': ticketDoc('PMT-33') };
  const f = await approvedTicket({ extra });
  const store = openStore(f.io);
  for (const t of ['PMT-32', 'PMT-33']) {
    const a = await tty(['approve', t, '--file', `docs/mirai/tickets/${t}.md`], f.io, ['a', t]);
    check(`p5: ${t} approved`, a.code === EXIT.OK, a.err);
  }
  for (const t of ['PMT-31', 'PMT-32', 'PMT-33']) {
    const plan = PLAN_TEXT.replaceAll('PMT-31', t);
    const p = await runPlan({ cwd: f.root, env: f.env, ticket: t, launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: watch(claudeWith([{ plan }])) });
    check(`p5: ${t}'s plan waits at the gate (stand-in planner)`, p.outcome === 'waiting', JSON.stringify(p.problems ?? p.why));
  }
  const r = await cmd(f, ['inbox'], ['y', '3', 'q']);
  console.log(indent(r.out + r.err));
  check('p5: mirai inbox exits OK', r.code === EXIT.OK, `${r.code} ${r.err}`);
  check('p5: the three plans offered together', /plans ready to approve together \(3\)/.test(r.out));
  const keys = keysOf(store);
  const approvedNow = ['PMT-31', 'PMT-32', 'PMT-33'].filter((t) => planApproval(store, t, keys).ok);
  check('p5: all three plans approved', approvedNow.length === 3, approvedNow.join());
  const ev = readJournal(store, { keys }).events;
  const sigs = ev.filter((e) => e.type === 'approval' && e.kind === 'plan' && e.signature);
  check('p5: three signed plan approvals, one per plan', ['PMT-31', 'PMT-32', 'PMT-33'].every((t) => sigs.filter((e) => e.item === t).length === 1), JSON.stringify(sigs.map((e) => e.item)));
  const batch = ev.filter((e) => e.type === 'inbox_batch');
  check('p5: one inbox_batch, signed, naming the three', batch.length === 1 && Boolean(batch[0].signature) && batch[0].count === 3 && JSON.stringify([...batch[0].plans].sort()) === JSON.stringify(['PMT-31', 'PMT-32', 'PMT-33']), JSON.stringify(batch));
  check('p5: one key, one signer: the three approvals signed with the same key as the batch', new Set([...sigs, ...batch].map((e) => e.key_id ?? e.signature?.key_id ?? e.signed_by ?? 'k')).size === 1);
  const again = await cmd(f, ['inbox', '--json'], [], { terminal: false });
  check('p5: the inbox has no plan left', again.code === EXIT.OK && JSON.parse(again.out).needs.every((n) => n.kind !== 'plan'), again.out.slice(0, 300));
}

// ---- k2: a merge made on the host (github) ------------------------------------------------------
async function k2() {
  const c = await shippedCase('k2', newest(), { mapBase: true });
  const { f } = c;
  const store = f.store;
  hooksOn(f);
  let r = await cmd(f, ['handover', 'PMT-31'], ['', 'PMT-31'], { hostOf: c.hostOf });
  check('k2: mirai handover exits OK, pushed', r.code === EXIT.OK && /pushed: /.test(r.out), `${r.code} ${r.out} ${r.err}`);
  const handSha = f.git('rev-parse', 'HEAD').trim();
  check('k2: the host has the handover commit', c.h.branchTip(c.branch) === handSha);
  // You merge it on the host, by hand (the raw api, as a person's click would).
  let merged = null;
  for (let i = 0; i < 10 && !merged?.merged; i++) {
    merged = json(raw('api', '--method', 'PUT', projectApi(`pulls/${c.mr.number}/merge`), '-f', 'merge_method=merge', '-f', `sha=${handSha}`));
    if (!merged?.merged) sleep(3);
  }
  check('k2: merged on the host by hand', merged?.merged === true, JSON.stringify(merged));
  r = await cmd(f, ['inbox', '--json'], [], { hostOf: c.hostOf, terminal: false });
  check('k2: mirai inbox --json exits OK', r.code === EXIT.OK, r.err);
  let fyi = [];
  try {
    fyi = JSON.parse(r.out).fyi;
  } catch {
    fyi = [];
  }
  console.log(`k2: inbox FYI ${JSON.stringify(fyi)}`);
  check('k2: the inbox shows it merged by hand', fyi.some((x) => x.kind === 'merged-by-hand' && x.item === 'PMT-31'), r.out.slice(0, 500));
  const ev = events(store);
  const line = ev.filter((e) => e.type === 'mr_merged' && e.ticket === 'PMT-31');
  console.log(`k2: mr_merged ${JSON.stringify(line)}`);
  check('k2: one mr_merged, by_hand: true, the host\'s head and merge commit', line.length === 1 && line[0].by_hand === true && line[0].head === handSha && line[0].merge_sha === merged?.sha, JSON.stringify(line));
  check('k2: the ticket is done', allTicketFacts(ev).get('PMT-31')?.mr === 'merged');
  const show = await cmd(f, ['show', 'PMT-31'], [], { hostOf: c.hostOf, terminal: false });
  console.log(indent(show.out));
  check('k2: mirai show PMT-31: done, finished by hand', show.code === EXIT.OK && /done/.test(show.out) && /by hand/.test(show.out), show.err);
  check('k2: nothing more written by show (once merged, recorded once)', events(store).filter((e) => e.type === 'mr_merged' && e.ticket === 'PMT-31').length === 1);
}

const RUN = { p1, p2, p3, p4, p5, k2 };
const label = `${probe}${usesHost ? ` (${kind})` : ''}`;
try {
  await RUN[probe]();
} catch (err) {
  check(`stopped: ${err.message}`, false, err.stack);
} finally {
  for (const c of cleanups) {
    try {
      c();
    } catch (err) {
      console.log(`clean-up: ${err.message}`);
    }
  }
  if (usesHost) console.log('clean-up: the probe MR closed and its branches deleted on the host');
  console.log(`(${label})`);
  console.log(`${probe}: ${ok ? 'PASS' : 'FAIL'}`);
  process.exitCode = ok ? 0 : 1;
}
