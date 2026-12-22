import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tmp } from '../store/helpers.js';
import { FEATURES, HOME_RE, isProbeHome, PASS, R7_BRANCH } from '../probes/rehearsal-r7/config.mjs';
import { ANSWERS, pty, runningRequests, terminalStep, terminalSteps } from '../probes/rehearsal-r7/lib.mjs';
import { probeHomes } from '../probes/rehearsal-r7/token.mjs';
import { editConfig, fitConventions, parseArgs } from '../probes/rehearsal-r7/prep.mjs';
import { flags, parseRequests, pick, PROMPT, TOOLS } from '../probes/rehearsal-r7/nocontext.mjs';
import { DEVELOPER_BRIEF, doneLine, firstMessage, listedSteps, runFeature, waitRequests } from '../probes/rehearsal-r7/dev.mjs';
import { b2, f152, f164 } from '../probes/rehearsal-r7/checks.mjs';
import { render } from '../probes/rehearsal-r7/results.mjs';

// R7 prep (2026-12-17): the trimmed no-context rehearsal's harness, with fakes. Nothing here
// launches an agent, reads a token or touches GitHub.

const PTY = fileURLToPath(new URL('../probes/rehearsal-r7/term.py', import.meta.url));

test('R7: only R7 and 57-before probe homes are taken (token, untoken, ghlogin, publish)', () => {
  const base = tmp('r7-homes');
  for (const n of ['.mirai-probes-r7-aB3dE9', '.mirai-probes-u57-before-Zx81Qq', '.mirai-probes-u56-aB3dE9', 'repo']) mkdirSync(join(base, n));
  assert.equal(probeHomes([join(base, '.mirai-probes-r7-aB3dE9'), join(base, '.mirai-probes-u57-before-Zx81Qq')]).length, 2);
  assert.throws(() => probeHomes([join(base, '.mirai-probes-u56-aB3dE9')]), /isn't an R7, 57-before, 56c or 56d probe home: nothing copied/);
  assert.throws(() => probeHomes([join(base, 'repo')]), /nothing copied/);
  assert.throws(() => probeHomes([]), /usage/);
  assert.equal(isProbeHome('/Users/x/.mirai-probes-r7-aB3dE9/b'), false);
  assert.ok(HOME_RE.test('/Users/x/.mirai-probes-r7-aB3dE9'));
});

test('R7: prep\'s defaults and its config edits', () => {
  assert.deepEqual(parseArgs([]).host, 'github');
  assert.equal(parseArgs([]).branch, R7_BRANCH);
  assert.equal(parseArgs(['--kind', 'before']).host, 'standin');
  assert.equal(parseArgs(['--kind', 'before']).branch, 'main');
  assert.throws(() => parseArgs(['--kind', 'other']), /r7 or before/);
  // Unit 56c: its rehearsal's homes, on their own GitHub branch.
  assert.deepEqual([parseArgs(['--kind', 'u56c']).host, parseArgs(['--kind', 'u56c']).branch], ['github', 'r56c/integration']);
  assert.ok(isProbeHome('/Users/x/.mirai-probes-u56c-aB3dE9'));
  // Unit 56d: its homes, its GitHub branch and its own ticket and epic branch names.
  assert.deepEqual([parseArgs(['--kind', 'u56d']).host, parseArgs(['--kind', 'u56d']).branch], ['github', 'r56d/integration']);
  assert.ok(isProbeHome('/Users/x/.mirai-probes-u56d-aB3dE9'));
  assert.equal(isProbeHome('/Users/x/.mirai-probes-u56d-j2-aB3dE9'), false);
  // Unit 57: R2's homes take a token; its stand-in homes never do.
  assert.ok(isProbeHome('/Users/x/.mirai-probes-u57-r2-aB3dE9'));
  for (const k of ['u57-r1', 'u57-r1c', 'u57-r3', 'u57']) assert.equal(isProbeHome(`/Users/x/.mirai-probes-${k}-aB3dE9`), false, k);
  // Unit 58h: its homes, its GitHub branch and its own ticket and epic branch names.
  assert.deepEqual([parseArgs(['--kind', 'u58h']).host, parseArgs(['--kind', 'u58h']).branch], ['github', 'r58h/integration']);
  assert.ok(isProbeHome('/Users/x/.mirai-probes-u58h-aB3dE9'));
  assert.equal(isProbeHome('/Users/x/.mirai-probes-u58-aB3dE9'), false);
  assert.match(editConfig('schema_version = 1\n\n[git]\nintegration_branch = "main"\n', { branch: 'r56d/integration', branches: { branch_pattern: 'r56d-feature/{ticket}-{slug}', epic_branch_pattern: 'r56d-epic/{epic}' } }), /^integration_branch = "r56d\/integration"\nhost = "github"\nbranch_pattern = "r56d-feature\/\{ticket\}-\{slug\}"\nepic_branch_pattern = "r56d-epic\/\{epic\}"$/m);
  const cfg = 'schema_version = 1\n\n[git]\nintegration_branch = "main"\n\n[gate]\npacks = ["php"]\n';
  const out = editConfig(cfg, { branch: R7_BRANCH });
  assert.match(out, /^schema_version = 1\nautonomous_allowed = true\n/);
  assert.match(out, new RegExp(`^integration_branch = "${R7_BRANCH.replace('/', '\\/')}"\\nhost = "github"$`, 'm'));
  assert.match(out, /\[tickets\]\nkey_prefix = "SAMPLE"\n$/);
  assert.throws(() => editConfig('schema_version = 1\n', { branch: 'main' }), /integration_branch/);
});

test('R7 (B1): the conventions files keep only the checks the sample app names, so the context lint passes them', () => {
  const ex = (f) => readFileSync(new URL(`../../registry/examples/context/${f}`, import.meta.url), 'utf8');
  const back = fitConventions(ex('conventions-backend.md'), ['lint']);
  assert.doesNotMatch(back, /enforced by/);
  assert.match(back, /task policy, never by comparing IDs itself \(judgment\)\.\n  Example: `TaskController::complete`/);
  const front = fitConventions(ex('conventions-frontend.md'), ['lint']);
  assert.match(front, /\(enforced by lint\)/);
  assert.doesNotMatch(front, /enforced by types/);
  assert.equal(fitConventions('- a (enforced by fmt)\n  Example: x\n- b (judgment)\n', []), '- b (judgment)\n');
});

test('R7: the no-context agent is told nothing about MIRAI and may only read', () => {
  assert.doesNotMatch(PROMPT, /mirai/i);
  assert.match(PROMPT, /exactly 3 requests/);
  assert.match(PROMPT, /## Request <n>: <title>/);
  const f = flags();
  assert.ok(f.includes('--allowedTools') && f[f.indexOf('--allowedTools') + 1] === 'Read,Glob,Grep');
  for (const t of ['Bash', 'Write', 'Edit', 'WebFetch', 'WebSearch', 'Task']) assert.ok(TOOLS.denied.includes(t), t);
  const files = { 'backend/app/Models/Task.php': '<?php class Task {}', 'backend/tests/Feature/KnownFailureSeedTest.php': '// MIRAI baseline', '.mirai/config.toml': 'x', 'README.md': 'MIRAI test bench', 'CLAUDE.md': 'x', 'frontend/src/App.tsx': 'app', 'docker-compose.yml': '# MIRAI', 'e2e/tests/smoke.spec.ts': 'test' };
  const p = pick(Object.keys(files), (k) => files[k]);
  assert.deepEqual(p.given, ['backend/app/Models/Task.php', 'frontend/src/App.tsx', 'e2e/tests/smoke.spec.ts']);
  assert.deepEqual(p.left, ['backend/tests/Feature/KnownFailureSeedTest.php']);
});

test('R7: the 3 requests are read from the no-context answer, and a wrong shape is refused', () => {
  const text = 'intro\n## Request 1: Due dates\nBig.\n## Request 2: A filter\nSmall.\n## Request 3: Rename bug\nSteps.\n';
  assert.deepEqual(parseRequests(text).map((r) => [r.n, r.title, r.body]), [[1, 'Due dates', 'Big.'], [2, 'A filter', 'Small.'], [3, 'Rename bug', 'Steps.']]);
  assert.throws(() => parseRequests('## Request 1: A\nx\n## Request 2: B\ny\n'), /Request 1…3/);
  assert.throws(() => parseRequests('## Request 1: A\nx\n## Request 3: B\ny\n## Request 2: C\nz\n'), /Request 1…3/);
});

test('R7: the terminal steps the loop may run, and the ones that wait for Jet', () => {
  assert.deepEqual(terminalStep('mirai approve SAMPLE-1 --file docs/mirai/x/tickets/SAMPLE-1.md'), { argv: ['approve', 'SAMPLE-1', '--file', 'docs/mirai/x/tickets/SAMPLE-1.md'], answers: 'approve', env: null });
  assert.deepEqual(terminalStep('CLAUDE_CONFIG_DIR=/w/claude-config mirai autonomous on'), { argv: ['autonomous', 'on'], answers: 'confirm', env: null });
  assert.equal(terminalStep('mirai merge SAMPLE-E1   (or mirai review-mr SAMPLE-E1 there, and answer m)').answers, 'merge');
  assert.equal(terminalStep('mirai session-server install').env, 'claude-config');
  assert.match(terminalStep('mirai approve <ticket> --file <the ticket\'s path>').refused, /placeholder/);
  assert.match(terminalStep('mirai drop SAMPLE-3').refused, /needs Jet/);
  assert.match(terminalStep('mirai unpark SAMPLE-3 --retry').refused, /needs Jet/);
  assert.match(terminalStep('mirai redteam run --kept').refused, /needs Jet/);
  assert.match(terminalStep('mirai run SAMPLE-1; rm -rf /').refused, /shell syntax/);
  assert.match(terminalStep('git push').refused, /not a mirai command/);
});

const toolResult = (body) => ({ type: 'user', message: { content: [{ type: 'tool_result', content: [{ type: 'text', text: JSON.stringify(body) }] }] } });

test('R7: MIRAI\'s run_in_your_terminal lines and running request ids are read from the session\'s stream', () => {
  const events = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__mirai__mirai_command' }] } },
    toolResult({ outcome: 'yours', run_in_your_terminal: 'mirai autonomous on' }),
    toolResult({ outcome: 'refused', steps: ['1. in your terminal, in /w/repo: mirai session-server install', '2. close this session'] }),
    toolResult({ outcome: 'yours', run_in_your_terminal: 'mirai autonomous on' }),
    toolResult({ request: 'q-20261218010203-0a1b2c3d', state: 'running' }),
  ];
  assert.deepEqual(terminalSteps(events), ['mirai autonomous on', 'mirai session-server install']);
  assert.deepEqual(runningRequests(events), ['q-20261218010203-0a1b2c3d']);
});

test('R7: pty() passes R7\'s answers to term.py and reads its exit line', () => {
  const seen = [];
  const r = pty('/w', 'f1-t1-approve', ['approve', 'SAMPLE-1', '--plan'], { answers: 'approve' }, { spawnSync: (cmd, args) => { seen.push([cmd, args]); return { stdout: 'ok\n[exit 0, 3s, answers 2]\n' }; } });
  assert.deepEqual(r.code, 0);
  const args = seen[0][1];
  assert.equal(seen[0][0], 'python3');
  assert.deepEqual(args.slice(1, 3), ['/w', 'f1-t1-approve']);
  assert.ok(args.includes('type (\\S+) to confirm: ?$=>\\1'));
  assert.deepEqual(args.slice(args.indexOf('--')), ['--', 'approve', 'SAMPLE-1', '--plan']);
  assert.equal(ANSWERS.none.length, 0);
});

test('R7: term.py answers a typed confirmation with the word it asks for (a real pty, a stand-in command)', () => {
  const work = tmp('r7-pty');
  mkdirSync(join(work, 'repo'));
  mkdirSync(join(work, 'bin'));
  symlinkSync(process.execPath, join(work, 'bin', 'node'));
  writeFileSync(join(work, 'env.json'), JSON.stringify({ PATH: '/usr/bin:/bin', HOME: work }));
  const entry = join(work, 'ask.mjs');
  writeFileSync(entry, "import { createInterface } from 'node:readline/promises';\nconst rl = createInterface({ input: process.stdin, output: process.stdout });\nconst a = await rl.question('accepted as is / edited / rejected? [a/e/r] ');\nconst b = await rl.question('type SAMPLE-7 to confirm: ');\nconsole.log(`got ${a} ${b} sk-ant-oat01-SECRETSECRET`);\nrl.close();\n");
  const r = spawnSync('python3', [PTY, work, 'ask', '--entry', entry, ...ANSWERS.approve.flat(), '--', 'x'], { encoding: 'utf8', timeout: 30_000 });
  assert.match(r.stdout, /got a SAMPLE-7 \[redacted\]/);
  assert.match(r.stdout, /\[exit 0, \d+s, answers 2\]/);
  assert.doesNotMatch(readFileSync(join(work, 'log', 'ask.txt'), 'utf8'), /SECRETSECRET/);
  assert.match(readFileSync(join(work, 'log', 'commands.tsv'), 'utf8'), /\task\tmirai x\texit 0\t/);
});

test('R7: the developer\'s first message is the brief, the feature\'s shape and the request', () => {
  const m = firstMessage(FEATURES[0], { title: 'Due dates', body: 'Tasks get a due date.' });
  assert.ok(m.startsWith(DEVELOPER_BRIEF));
  assert.match(m, /one epic of exactly 2 tickets/);
  assert.match(m, /\/mirai run <the epic>/);
  assert.match(m, /## Due dates\n\nTasks get a due date\.$/);
  assert.match(FEATURES[1].shape, /e2e: true/);
  assert.match(FEATURES[2].shape, /bug-fix/);
  assert.deepEqual(listedSteps('ok\nTERMINAL: mirai approve SAMPLE-1 --plan\n  TERMINAL: `mirai merge SAMPLE-1`\n'), ['mirai approve SAMPLE-1 --plan', 'mirai merge SAMPLE-1']);
  assert.equal(doneLine('all good\nR7-DONE: merged'), 'merged');
  assert.equal(doneLine('nothing'), null);
});

test('R7: the developer loop runs the terminal steps, waits for the session\'s run, and ends at R7-DONE', async () => {
  const replies = [
    { events: [toolResult({ outcome: 'yours', run_in_your_terminal: 'mirai approve SAMPLE-E1 --file docs/mirai/e/epic.md' })], reply: 'TERMINAL: mirai autonomous on' },
    { events: [toolResult({ request: 'q-20261218010203-0a1b2c3d', state: 'running' })], reply: 'The run goes on.' },
    { events: [], reply: 'Merged.\nR7-DONE: merged' },
  ];
  const sent = [];
  const ran = [];
  let i = 0;
  const res = await runFeature({
    n: 1,
    request: { title: 'Due dates', body: 'x' },
    turn: async (m) => { sent.push(m); return { ...replies[i++], code: 0, seconds: 1, endedAt: `2026-12-18T01:00:0${i}.000Z` }; },
    terminal: async (st) => { ran.push(st.argv.join(' ')); return { code: 0, text: 'done' }; },
    wait: async (ids) => Object.fromEntries(ids.map((id) => [id, { state: 'done', outcome: 'ok' }])),
  });
  assert.deepEqual(ran, ['approve SAMPLE-E1 --file docs/mirai/e/epic.md', 'autonomous on']);
  assert.equal(res.done, 'merged');
  assert.equal(res.turns.length, 3);
  assert.deepEqual(res.waited, [{ request: 'q-20261218010203-0a1b2c3d', session_ended_at: '2026-12-18T01:00:02.000Z', state: 'done', outcome: 'ok' }]);
  assert.match(sent[1], /Terminal: mirai approve SAMPLE-E1/);
  assert.match(sent[2], /request q-20261218010203-0a1b2c3d has ended: done, ok/);
});

test('R7: the loop stops for Jet at a step off the list, and asks for the exact command at a placeholder', async () => {
  const replies = [
    { events: [toolResult({ run_in_your_terminal: 'mirai approve <ticket> --file <the ticket\'s path>' })], reply: '' },
    { events: [toolResult({ run_in_your_terminal: 'mirai unpark SAMPLE-2' })], reply: '' },
  ];
  let i = 0;
  const sent = [];
  const res = await runFeature({ n: 3, request: { title: 'Bug', body: 'x' }, turn: async (m) => { sent.push(m); return { ...replies[i++], code: 0, seconds: 1, endedAt: 't' }; }, terminal: async () => assert.fail('nothing runs'), wait: async () => ({}) });
  assert.match(sent[1], /has a placeholder/);
  assert.deepEqual(res.needs_jet, ['needs Jet (not on R7\'s allowed list): mirai unpark SAMPLE-2']);
  assert.equal(res.done, null);
});

test('R7: the waiter survives unreadable status files and ends at done, lost or the time limit', async () => {
  const dir = tmp('r7-wait');
  mkdirSync(join(dir, 'agent-requests'));
  const id = 'q-20261218010203-0a1b2c3d';
  let polls = 0;
  const sleep = async () => {
    polls += 1;
    if (polls === 1) writeFileSync(join(dir, 'agent-requests', `${id}.status`), '{not json');
    if (polls === 2) writeFileSync(join(dir, 'agent-requests', `${id}.status`), JSON.stringify({ state: 'running' }));
    if (polls === 3) writeFileSync(join(dir, 'agent-requests', `${id}.status`), JSON.stringify({ state: 'done', outcome: 'ok', at: 'z' }));
  };
  assert.deepEqual(await waitRequests(dir, [id], { sleep }), { [id]: { state: 'done', outcome: 'ok', why: null, at: 'z' } });
  let t = 0;
  assert.deepEqual(await waitRequests(dir, ['q-20261218010203-ffffffff'], { hours: 1, sleep: async () => {}, now: () => (t += 1800_000) }), { 'q-20261218010203-ffffffff': { state: 'still running', outcome: null } });
});

const run = (id, lines) => ({ id, lines });

test('R7 checks: F152 passes when the session\'s run request landed both epic tickets after the session ended', () => {
  const request = { id: 'q-1', created_at: '2026-12-18T01:00:00.000Z', args: { command: 'run', ticket: 'SAMPLE-E1' } };
  const lines = [
    { event: 'queue_started', ts: '2026-12-18T01:00:05.000Z', seq: 1 },
    { event: 'land', ticket: 'SAMPLE-201', outcome: 'landed', ts: '2026-12-18T02:00:00.000Z', seq: 5 },
    { event: 'land', ticket: 'SAMPLE-202', outcome: 'landed', ts: '2026-12-18T03:00:00.000Z', seq: 9 },
    { event: 'run_finished', stop_reason: 'nothing-ready', ts: '2026-12-18T03:01:00.000Z', seq: 10 },
  ];
  const ok = f152({ request, runs: [run('r-old', [{ event: 'queue_started', ts: '2026-12-17T00:00:00.000Z' }]), run('r-1', lines)], sessionEndedAt: '2026-12-18T01:00:10.000Z' });
  assert.equal(ok.pass, true);
  assert.deepEqual(ok.landed, ['SAMPLE-201', 'SAMPLE-202']);
  assert.equal(f152({ request, runs: [run('r-1', lines)], sessionEndedAt: '2026-12-18T02:30:00.000Z' }).pass, false);
  assert.equal(f152({ request: { ...request, args: { command: 'status' } }, runs: [run('r-1', lines)], sessionEndedAt: 'x' }).pass, false);
  assert.equal(f152({ request: null, runs: [], sessionEndedAt: null }).pass, false);
});

test('R7 checks: B2 wants every queue run finished, its report saved before its notification', () => {
  const good = run('r-1', [{ event: 'queue_started', seq: 1 }, { event: 'run_finished', seq: 5, stop_reason: 'error', stop_code: 'unexpected-error', error_code: 'enoent', error_where: 'branch-switch' }, { event: 'report_saved', partial: false, seq: 6 }]);
  const res = b2({ runs: [good, run('r-0', [{ event: 'agent_run', seq: 0 }])], notified: [{ event: 'run-ended', seq: 7 }] });
  assert.equal(res.pass, true);
  assert.equal(res.errors_seen, 1);
  assert.deepEqual(res.runs[0].error, { stop_code: 'unexpected-error', code: 'enoent', where: 'branch-switch', honest: true });
  // 56b-3: an error stop without its stop_code or error_where isn't the honest end.
  const vague = run('r-3', [{ event: 'queue_started', seq: 1 }, { event: 'run_finished', seq: 5, stop_reason: 'error' }, { event: 'report_saved', partial: false, seq: 6 }]);
  assert.equal(b2({ runs: [vague], notified: [{ event: 'run-ended', seq: 7 }] }).pass, false);
  assert.equal(b2({ runs: [run('r-2', [{ event: 'queue_started', seq: 1 }])], notified: [] }).pass, false);
  assert.equal(b2({ runs: [good], notified: [{ event: 'run-ended', seq: 4 }] }).pass, false);
});

test('R7 checks: F164 is the packet\'s "Ivy\'s e2e test" in a feature log', () => {
  assert.deepEqual(f164([['f2-t3-review-mr.txt', 'Files\n  e2e/tests/due.spec.ts: Ivy\'s e2e test']]), { pass: true, where: 'f2-t3-review-mr.txt' });
  assert.equal(f164([['session.txt', 'nothing']]).pass, false);
});

test('R7 results: one row per feature and per pass condition', () => {
  const text = render({
    home: '/Users/x/.mirai-probes-r7-aB3dE9',
    meta: { made: '2026-12-18T00:00:00Z', mirai: 'a'.repeat(40), pin: 'b'.repeat(40), pin_tree: 'c'.repeat(40), host: 'github', branch: R7_BRANCH, claude: '2.1.341' },
    features: { 1: { request: 'Due dates', turns: [1, 2], terminal: [{ command: 'mirai autonomous on', code: 0 }], needs_jet: [], done: 'merged' } },
    checks: { F152: { pass: true, run: 'r-1', landed: ['SAMPLE-201', 'SAMPLE-202'], landed_after_session_ended: 2 }, catchRate: { pass: true, caught: 3, total: 4, missed: [{ seed: 's4-rename-done', kind: 'test-asserts-nothing' }] } },
    record: { turns: 9, given: 40, left_out: ['a'], shape: 'ok' },
    usage: { launches: 30, limit_share: 21 },
  });
  assert.match(text, /\| 1 \(epic\) \| F152 \| Due dates \| 2 \| `mirai autonomous on` 0 \| merged \|/);
  assert.match(text, /\| 2 \(e2e\) \| F164 \| not run \|/);
  assert.match(text, /F152: .* \| \*\*pass\*\* \| run r-1, landed SAMPLE-201, SAMPLE-202 \(2 after the session ended\)/);
  assert.match(text, /caught 3 of 4; missed and kept: s4-rename-done \(test-asserts-nothing\)/);
  assert.match(text, /limit share 21% of a week/);
  assert.equal(Object.keys(PASS).length, 5);
});

test('R7 results: a condition kept as not shown says so with its reason, never pass', async () => {
  const { render } = await import('../probes/rehearsal-r7/results.mjs');
  const meta = { made: '2026-12-17T00:00:00Z', mirai: 'a'.repeat(40), pin: 'b'.repeat(40), pin_tree: 'c'.repeat(40), host: 'github', branch: 'r7/integration', claude: '2.1.341' };
  const text = render({ home: '/x/.mirai-probes-r7-abcdef', meta, features: {}, checks: { F152: { pass: false }, B1: { pass: true, rows: [] } }, record: null, usage: null, notShown: { F152: 'waiting on the fix unit', B1: 'ignored when it passed' } });
  assert.match(text, /F152: .* \| \*\*not shown\*\*: waiting on the fix unit \|/);
  assert.match(text, /B1: .* \| \*\*pass\*\* \|/);
});
