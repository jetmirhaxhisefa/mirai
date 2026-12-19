// Unit 57's rehearsal R1 (spec A.4), stand-ins only: 0 real launches, no Claude token (a dummy one in
// each throwaway home), no network. Every part runs MIRAI's real code: the run (driveTicket), the
// recovery map, QA's step (runQa) with a stand-in Ivy, the judge, the inbox and the CLI in a pty.
//   node test/probes/rehearsal57/r1.mjs [--keep]
// Its homes are ~/.mirai-probes-u57-r1-* (parts a, b, d, e: the store fixtures live under its tmp/)
// and ~/.mirai-probes-u57-r1c-* (part c: 56d's J2 home, through the real CLI in a pty). Both are made
// through test/probes/home.mjs (57-54): results copied to ~/.mirai-probe-results/<kind>/<stamp>/
// first, the home deleted on pass and kept on failure. Writes r1-results.json.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { finish, probeHome, realHome } from '../home.mjs';

const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const keep = process.argv.includes('--keep');
const work = probeHome('u57-r1', { keep, results: ['r1-results.json'] });
const tmp = join(work, 'tmp');
mkdirSync(tmp, { recursive: true, mode: 0o700 });
// Every fixture home, repo and stand-in claude goes under the probe home.
process.env.TMPDIR = tmp;
const results = [];
const check = (part, name, ok, detail = '') => {
  results.push({ part, name, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  (${part}) ${name}${detail && !ok ? `: ${String(detail).slice(0, 400)}` : ''}`);
};
const safely = async (part, fn) => {
  try {
    await fn();
  } catch (err) {
    check(part, 'ran to its end', false, err.stack ?? err.message);
  }
};

const { STEPS, driveTicket } = await import(`${WT}/src/run/drive.js`);
const { openStore } = await import(`${WT}/src/store/home.js`);
const { readJournal } = await import(`${WT}/src/store/journal.js`);
const { readRunLog } = await import(`${WT}/src/store/run-log.js`);
const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
const { CONFIG, passed, passing, approvedTicket, tty } = await import(`${WT}/test/proofs/fixture.js`);
const { randomBytes, createHash } = await import('node:crypto');

const T = 'PMT-31';
const MACHINE = { recheck: async () => ({ ok: true, line: 'ok' }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null, caffeinate: () => ({ stop: () => {}, note: null }) };
const runLines = (store) => {
  const dir = join(store.dir, 'runs');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().flatMap((f) => readRunLog(store, f.replace(/\.jsonl$/, '')).lines) : [];
};
const disagree = [];

// ---- (a) F191: QA that never opened a screen --------------------------------------------------
const QA_CONFIG = `${CONFIG}\n[[testing.levels]]\nname = "qa-explore"\ncommand = ["node"]\nservice = "app"\nrun = "oneoff"\nscript = true\n`;
const png = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(56, n)]);
let seq = 0;
function writeRun(store, launchId, { name, shots = [] }) {
  seq += 1;
  const id = `t-20261219-${String(100000 + seq).slice(-6)}-${randomBytes(3).toString('hex')}`;
  const dir = join(store.dir, 'tests', id);
  mkdirSync(join(dir, 'out'), { recursive: true });
  const screenshots = shots.map((path, i) => {
    const bytes = png(i + 1);
    writeFileSync(join(dir, 'out', path), bytes);
    return { path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  });
  writeFileSync(join(dir, 'result.json'), `${JSON.stringify({ schema_version: 1, id, name, kind: 'level', launch_id: launchId, outcome: 'pass', output: { tail: 'ok\n', truncated: false }, ...(screenshots.length ? { screenshots } : {}) })}\n`);
  return id;
}
const ivy = (store, steps) => {
  const calls = [];
  return { calls, launch: async (o) => {
    const i = calls.length;
    calls.push(o);
    const launchId = `20261219120${String(i).padStart(3, '0')}-${randomBytes(4).toString('hex')}`;
    return { outcome: 'ok', launchId, structured: steps[i](store, launchId), line: { turns: 4, minutes: 2 }, refundable: false };
  } };
};
const level = (store, id) => writeRun(store, id, { name: 'feature' });
const noScreen = (store, id) => ({ verdict: 'inconclusive', acs: [{ ac: 'AC-PMT-31.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: level(store, id) }] }, { ac: 'AC-PMT-31.2', surface: 'screen', result: 'inconclusive', evidence: [], cause: 'unclear-ac', proposal: 'say what the page should show' }], issues: [] });
const passWithShot = (store, id) => {
  const shot = writeRun(store, id, { name: 'qa-explore', shots: ['AC-PMT-31.2-1.png'] });
  return { verdict: 'pass', acs: [{ ac: 'AC-PMT-31.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: level(store, id) }] }, { ac: 'AC-PMT-31.2', surface: 'screen', result: 'pass', evidence: [{ kind: 'screenshot', ref: `${shot}/AC-PMT-31.2-1.png` }] }], issues: [] };
};
const qaSteps = (i) => ({
  ...STEPS,
  probeUsage: async () => ({ outcome: 'ok' }),
  recordBaseline: async () => ({ baseline: { complete: true }, reused: true }),
  runQa: (o) => STEPS.runQa({ ...o, launch: i.launch, testRun: async () => ({ outcome: 'pass', id: 't-start' }) }),
  recordProofs: (o) => STEPS.recordProofs({ ...o, run: passing }),
  // The host stood in: the push and the MR as the real ship records them (no network).
  shipTicket: async ({ cwd, env, ticket }) => {
    const store = openStore({ cwd, env });
    const { buildRecordPath } = await import(`${WT}/src/agent/build.js`);
    const readBuild = (st, t) => JSON.parse(readFileSync(buildRecordPath(st, t), 'utf8'));
    const { commitOf } = await import(`${WT}/src/store/git.js`);
    const { appendEvent } = await import(`${WT}/src/store/journal.js`);
    const branch = readBuild(store, ticket)?.branch;
    const head = commitOf(store.checkout, `refs/heads/${branch}`, store.gitEnv);
    appendEvent(store, { type: 'pushed', by: 'script', ticket, branch, sha: head, proofs: 'pass' });
    appendEvent(store, { type: 'mr_opened', by: 'script', ticket, head, target: 'main', number: 1, url: 'https://github.com/acme/app/pull/1' });
    return { ticket, outcome: 'opened' };
  },
  writeRunReport: null,
});

await safely('a', async () => {
  const f = await passed({ config: QA_CONFIG });
  const store = openStore(f.io);
  const i = ivy(store, [noScreen, passWithShot]);
  const r = await driveTicket({ cwd: f.root, env: f.env, ticket: T, steps: qaSteps(i), preflight: null, ...MACHINE });
  const lines = runLines(store);
  const esc = lines.filter((l) => l.event === 'stop_escalated' && l.ticket === T);
  check('a', 'the shape: QA re-ran once by itself (stop_escalated qa-no-screen-evidence, fresh)', esc.length === 1 && esc[0].code === 'qa-no-screen-evidence' && esc[0].level === 'fresh', JSON.stringify(esc));
  check('a', 'two QA launches; the second told to open each screen criterion\'s screen', i.calls.length === 2 && /open each screen criterion's screen/.test(i.calls[1].prompt) && !/open each screen criterion's screen/.test(i.calls[0].prompt), i.calls.length);
  const qaRuns = readJournal(store).events.filter((e) => e.type === 'qa_run');
  check('a', 'the qa_run lines: inconclusive (no_screen_evidence, no park reason), then pass', JSON.stringify(qaRuns.map((e) => [e.verdict, e.reason ?? null, e.no_screen_evidence ?? false])) === JSON.stringify([['inconclusive', null, true], ['pass', null, false]]), JSON.stringify(qaRuns.map((e) => [e.verdict, e.reason, e.no_screen_evidence])));
  check('a', 'unclear-ac with no phrase of the criterion: inconclusive (its cause not kept on the line)', qaRuns[0]?.criteria?.find((c) => c.ac === 'AC-PMT-31.2')?.cause === undefined, JSON.stringify(qaRuns[0]?.criteria));
  check('a', 'never parked; on past QA to the proofs and the ship', !readJournal(store).events.some((e) => e.type === 'status_written' && e.ticket === T && e.state === 'blocked') && r.outcome !== 'stopped', JSON.stringify({ outcome: r.outcome, stop: r.stop?.code ?? null, steps: (r.steps ?? []).map((s) => `${s.step}:${s.outcome}`) }));
  disagree.push(...lines.filter((l) => l.event === 'phase_disagree'));
});

await safely('a', async () => {
  const f = await passed({ config: QA_CONFIG });
  const store = openStore(f.io);
  const i = ivy(store, [noScreen, noScreen]);
  const r = await driveTicket({ cwd: f.root, env: f.env, ticket: T, steps: qaSteps(i), preflight: null, ...MACHINE });
  const s = readTicketStatus(store, T).status;
  check('a', 'the same shape twice: parked qa-blocked, the note naming the re-run', s.state === 'blocked' && s.park_reason === 'qa-blocked' && /MIRAI re-ran QA once already \(run 1\)/.test(s.note ?? ''), JSON.stringify({ s, stop: r.stop?.code }));
  check('a', 'two QA launches only', i.calls.length === 2, i.calls.length);
  disagree.push(...runLines(store).filter((l) => l.event === 'phase_disagree'));
});

// ---- (b) F180: Ivy's written test stands for its plan only; a send-back finding on her file ----
await safely('b', async () => {
  const { e2eNext, splitFindings } = await import(`${WT}/src/agent/e2e.js`);
  const { ivyTakes } = await import(`${WT}/src/agent/fix.js`);
  const f = await approvedTicket();
  const store = openStore(f.io);
  mkdirSync(join(store.dir, 'e2e', T), { recursive: true });
  writeFileSync(join(store.dir, 'e2e', T, 'r1.json'), JSON.stringify({ schema: 1, ticket: T, e2e: 1, result: 'written', base: 'k1', commit: 'i1', plan_sha256: 'a'.repeat(64) }));
  const fm = { e2e: true };
  const same = e2eNext({ store, ticket: T, last: { outcome: 'handed-over', commit: 'k2', plan_sha256: 'a'.repeat(64) }, ticketFm: fm });
  const replanned = e2eNext({ store, ticket: T, last: { outcome: 'handed-over', commit: 'k3', plan_sha256: 'b'.repeat(64) }, ticketFm: fm });
  check('b', 'after a re-plan (another plan hash): Ivy\'s step again, why plan-changed', replanned.step === 'e2e' && replanned.why === 'plan-changed', JSON.stringify(replanned));
  check('b', 'the same plan: her test stands, the run goes on', same.go === true, JSON.stringify(same));
  const from = { review: 2, sent_back: true, findings: [{ id: 'Y-1', source: 'owner', file: 'e2e/tests/teams.spec.ts', claim: 'checks the wrong row' }] };
  const split = splitFindings(from.findings, ['e2e/tests/**']);
  check('b', 'a mirai send-back finding on her spec file: her round, Kai\'s list empty', ivyTakes(from) && split.ivy.length === 1 && split.kai.length === 0, JSON.stringify(split));
  const { STEP_PHASES, TRANSITIONS } = await import(`${WT}/src/run/phases.js`).then((m) => ({ STEP_PHASES: m.STEP_PHASES, TRANSITIONS: m.TRANSITIONS }));
  void STEP_PHASES;
  check('b', 'the phase table knows QA\'s re-run (qa → qa)', JSON.stringify(TRANSITIONS?.qa?.['no-screen-evidence'] ?? null) === JSON.stringify(['qa', 'needs-you']), JSON.stringify(TRANSITIONS?.qa));
});

// ---- (d), (e): the lone ticket's texts and the inbox (F181, F190); a control's estimate (F194) ----
// The same throwaway projects the unit tests build, in this home (TMPDIR), through the real CLI.
const nodeTest = (file, pattern) => spawnSync(process.execPath, ['--test', `--test-name-pattern=${pattern}`, join(WT, file)], { encoding: 'utf8', env: { ...process.env, TMPDIR: tmp } });
for (const [part, file, pattern, name] of [
  ['d', 'test/store/lone-docs.test.js', '57-59|51j, 57-59|refusals name the way', 'a lone ticket\'s approval Next, its hint and a refused docs command name mirai run; the inbox lists the written, checked, unapproved ticket'],
  ['d', 'test/documents/tess.test.js', '57-59', 'Tess\'s last line agrees with her result'],
  ['e', 'test/judge/judge.test.js', '57-58', 'a control with an 8-second session → 1 minute; with none → "none found", no gap flag'],
]) {
  const r = nodeTest(file, pattern);
  const pass = Number(/ℹ pass (\d+)/.exec(r.stdout)?.[1] ?? 0);
  const fail = Number(/ℹ fail (\d+)/.exec(r.stdout)?.[1] ?? 1);
  check(part, name, r.status === 0 && pass > 0 && fail === 0, `pass ${pass}, fail ${fail}; ${r.stdout.split('\n').filter((l) => /^✖/.test(l)).join(' / ')}`);
}

// ---- (c) F184: 56d's J2 ladder through the real CLI in a pty, up to the park --------------------
await safely('c', async () => {
  const prep = spawnSync(process.execPath, [join(WT, 'test/probes/rehearsal56d/j2/prep.mjs')], { encoding: 'utf8', env: { ...process.env, HOME: realHome(), TMPDIR: tmp, PROBE_KIND: 'u57-r1c' } });
  const home = prep.stdout.trim().split('\n').filter((l) => /\.mirai-probes-u57-r1c-/.test(l)).at(-1);
  check('c', 'J2\'s home made (u57-r1c, through the helper)', prep.status === 0 && home, prep.stderr.slice(-400));
  if (!home) return;
  const j2 = spawnSync(process.execPath, [join(WT, 'test/probes/rehearsal56d/j2/j2.mjs'), home, 'SAMPLE-190'], { encoding: 'utf8', env: { ...process.env, HOME: realHome() } });
  const out = JSON.parse(readFileSync(join(home, 'j2-results-SAMPLE-190.json'), 'utf8'));
  check('c', 'J2 passes (fresh, clean-rebuild, replan-clean, park; the unpark starts it again)', out.pass, out.results.filter((x) => !x.ok).map((x) => x.name).join('; ') || j2.stdout.slice(-400));
  const env = JSON.parse(readFileSync(join(home, 'env.json'), 'utf8'));
  const store = openStore({ cwd: join(home, 'repo'), env });
  const park = readJournal(store).events.filter((e) => e.type === 'status_written' && e.ticket === 'SAMPLE-190' && e.park_reason === 'repeat').at(-1);
  // One sentence, then (as every park note) the evidence it names.
  check('c', 'the repeat park\'s note is one sentence: "The same stop came back with nothing changed: build-blocked; tried: fresh, clean-rebuild, replan-clean."', park && /^The same stop came back with nothing changed: build-blocked; tried: fresh, clean-rebuild, replan-clean\.( Evidence: \S+)?$/.test(park.note ?? '') && !/after a re-plan/.test(park.note ?? ''), park?.note ?? 'no park line');
  disagree.push(...(out.phase_disagree ?? []));
  const ok = results.filter((x) => x.part === 'c').every((x) => x.ok);
  writeFileSync(join(work, 'r1c-j2-results.json'), JSON.stringify(out, null, 2));
  finish(home, { ok: ok && !keep, results: [`j2-results-SAMPLE-190.json`, 'log/commands.tsv'] });
});

// ---- (f) the shadow ---------------------------------------------------------------------------
const unexplained = disagree.filter((d) => !d.known);
check('f', 'the shadow: 0 unexplained phase_disagree across R1', unexplained.length === 0, JSON.stringify(unexplained).slice(0, 600));

const out = { at: new Date().toISOString(), launches_real: 0, results, pass: results.every((r) => r.ok) };
writeFileSync(join(work, 'r1-results.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(`R1: ${out.pass ? 'pass' : 'FAIL'} (${results.filter((r) => r.ok).length}/${results.length}); home ${work}`);
process.exitCode = out.pass ? 0 : 1;
