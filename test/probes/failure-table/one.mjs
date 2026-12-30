// one.mjs '<json>': one HLD run in a fresh home, started by compare.mjs from the code of one side
// (its own src/ and registry/). { name, id, out, mode, tally, stop, deadline, dry, tokenHome }
//
// The home is the planning probes' own: setupHome (reader-probes.js), the checks before the PRD's
// approval seeded and the PRD approved through `mirai approve` with the key this home just made
// (tess-probes.js: seedPrdChecks, autoApprove); a business change and, before the tickets, the design the
// same way. No key and no signature of the owner's is used. MIRAI's own runDesign and runTess do the rest.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { mintLaunchToken } from '../../../src/agent/requests.js';
import { launchInRun } from '../../../src/agent/run.js';
import { main } from '../../../src/cli/main.js';
import { designAnswers, recordAnswer } from '../../../src/design/answers.js';
import { runDesign } from '../../../src/design/run.js';
import { decisionsForYou } from '../../../src/design/sitting.js';
import { render } from '../../../src/install/render.js';
import { parseDocument } from '../../../src/lint/lint.js';
import { parseStream, runClaude } from '../../../src/redteam/claude.js';
import { resolveClaude } from '../../../src/redteam/key.js';
import { readToken } from '../../../src/sign/token.js';
import { openStore } from '../../../src/store/home.js';
import { readRunLog } from '../../../src/store/run-log.js';
import { runTess } from '../../../src/tess/run.js';
import { runVerify } from '../../../src/verify/run.js';
import { runReaderTest } from '../../../src/write/reader.js';
import { FAKE_CLAUDE, FAKE_TOKEN, fakeReader } from '../../helpers/reader.js';
import { newProbeHome } from '../home.mjs';
import { setupHome } from '../reader-probes.js';
import { autoAnswer, autoApprove, seedPrdChecks } from '../tess-probes.js';
import { CASES, CLAUDE } from './cases.mjs';
import { guardToken, holdHome } from './token-file.mjs';

const o = JSON.parse(process.argv[2]);
const short = o.mode === 'short';
const log = (l) => console.log(`[${o.id}] ${l}`);
const REAL = process.env.HOME;
const started = Date.now();
mkdirSync(o.out, { recursive: true });

// ---- the home ---------------------------------------------------------------------------------
const workdir = realpathSync(newProbeHome('failure-table', { base: o.dry ? tmpdir() : REAL }));
holdHome(workdir);
log(`home: ${workdir}`);
writeFileSync(join(o.out, 'home.txt'), workdir); // compare.mjs drops the token there too, whatever happens here
const ended = new AbortController(); // time is up, or a signal: the running agent is ended
guardToken(workdir, { stop: () => ended.abort() });
setTimeout(() => { log('time is up'); ended.abort(); }, Math.max(0, o.deadline - Date.now())).unref();
const token = o.dry ? FAKE_TOKEN : readToken(o.tokenHome ? JSON.parse(readFileSync(join(o.tokenHome, 'env.json'), 'utf8')) : process.env);
if (!token) throw new Error('no Claude login token');
const home = { ...(await setupHome({ workdir, tier: 'standard', claude: o.dry ? null : resolveClaude(process.env, join(REAL, CLAUDE)), token })), workdir };
const genv = { PATH: '/usr/bin:/bin', HOME: home.env.HOME, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: home.root, env: genv, encoding: 'utf8' });
const commit = (m) => { git('add', '-A'); if (git('status', '--porcelain').trim()) git('commit', '-qm', m, '--no-verify'); };

const c = CASES[o.name];
const unpack = (rev, paths) => execFileSync('/usr/bin/tar', ['-xf', '-', '-C', home.root], { input: execFileSync('/usr/bin/git', ['-C', join(REAL, c.repo), 'archive', rev, '--', ...paths], { env: genv, maxBuffer: 1 << 28 }) });
const OWN = ['.mirai/framework', '.mirai/keys', '.mirai/records', '.mirai/mirai.lock', '.claude', 'AGENTS.md', 'CLAUDE.md']; // this home's MIRAI, not the trial's
const initiative = o.name;
unpack(c.base, ['.', ...OWN.map((p) => `:(exclude)${p}`)]);
if (c.business) unpack(c.business.before, ['.mirai/context/business.md']);
if (c.extra.length) unpack(c.trial, c.extra.map((f) => `docs/mirai/${initiative}/${f}`));
const D = `docs/mirai/${initiative}`;
const at = (rel) => join(home.root, rel);
const sha = createHash('sha256').update(readFileSync(at(`${D}/prd.md`))).digest('hex');
if (sha !== c.prd) throw new Error(`${D}/prd.md isn't the frozen one`);
const cfg = at('.mirai/config.toml');
// The home's one branch, and no host: nothing here can be pushed. `short`: Vera once, no fix rounds, no reader test.
writeFileSync(cfg, `${readFileSync(cfg, 'utf8').replace(/^integration_branch = .*$/m, 'integration_branch = "main"').replace(/^host = .*\n/m, '')}${short ? '\n[docs]\nverify_fix_rounds = 0\nreader_test = false\n' : ''}`);
mkdirSync(join(home.env.HOME, '.config', 'mirai'), { recursive: true });
writeFileSync(join(home.env.HOME, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Probe Author"\nauthor_email = "probe@example.invalid"\n', { mode: 0o600 });
render({ cwd: home.root, env: home.env });
commit('the app and the approved PRD');
const approve = async (argv, lines) => {
  const stdin = Readable.from([`${lines.join('\n')}\n`]);
  stdin.isTTY = true;
  let said = '';
  const io = { isTTY: true, write: (x) => (said += x) };
  const code = await main(['approve', ...argv], { stdin, stdout: io, stderr: io, env: home.env, cwd: home.root });
  return code === 0 ? null : `the approval of ${argv.at(-1)} was refused (exit ${code}): ${said.trim().slice(-600)}`;
};
// A proposal for business.md is decided before its PRD, as the owner did: business.md starts as it was
// before, and the approval must give the file the trial had.
if (c.business) {
  const file = `${D}/business-change.md`;
  const refused = await approve(['--file', file], ['a', `${initiative}-business-change`]);
  if (refused) throw new Error(refused);
  const now = createHash('sha256').update(readFileSync(at('.mirai/context/business.md'))).digest('hex');
  if (now !== c.business.after) throw new Error('business.md isn\'t the one the trial had');
  log(`approved ${file} with the probe key`);
  commit('the approved business change');
}
await seedPrdChecks(home, `${D}/prd.md`);
if (!short) await runReaderTest({ cwd: home.root, env: home.env, file: `${D}/brief.md`, launch: fakeReader().launch, claude: FAKE_CLAUDE }); // on full, the brief's too
await autoApprove(home, { initiative }, log);
commit('the approval');
git('switch', '-q', '-c', 'design');
const store = openStore({ cwd: home.root, env: home.env });
const adrFolder = 'docs/decisions';
const adrs = () => (existsSync(at(adrFolder)) ? readdirSync(at(adrFolder)).filter((n) => /^ADR-/.test(n)) : []);
const adrsBefore = adrs();
// Nothing of this feature's own design may be there.
const leaks = [...['hld.md', 'lld.md', 'tickets', `epic-${initiative}.md`, 'design-notes.md', 'tech-note.md'].filter((n) => existsSync(at(`${D}/${n}`))), ...adrsBefore.filter((n) => readFileSync(at(`${adrFolder}/${n}`), 'utf8').includes(`initiative: ${initiative}\n`))];
if (leaks.length) throw new Error(`already designed here: ${leaks.join(', ')}`);

// ---- the run ----------------------------------------------------------------------------------
// The dry run's stand-ins: the architect and Tess "write" the trial's own documents, Vera finds nothing.
const written = (extra) => ({ outcome: 'written', summary: 'Dry run.', template_gaps: [], ...extra });
const fake = async (l) => {
  if (process.env.FT_DRY_FAIL === `${o.id}:${l.agent}`) return { outcome: 'agent-failed', why: 'the dry run was told to fail here' };
  let structured = l.agent === 'mirai-verifier' ? { findings: [] } : { points: [] }; // the epic's plain reader lists points
  if (l.agent === 'mirai-architect') {
    unpack(c.trial, l.step === 'lld' ? [`${D}/lld.md`] : [`${D}/hld.md`, adrFolder, `:(exclude)${adrFolder}/README.md`]);
    const own = adrs().filter((n) => !adrsBefore.includes(n)).map((n) => `${adrFolder}/${n}`);
    // The trial's are signed already; his are proposals.
    if (l.step !== 'lld') for (const n of own) writeFileSync(at(n), readFileSync(at(n), 'utf8').replace(/^status: accepted$/m, 'status: proposed'));
    structured = written({ adrs: l.step === 'lld' ? [] : own });
  } else if (l.agent === 'mirai-ticket-planner') {
    unpack(c.tickets, [`${D}/tickets`, `${D}/epic-${initiative}.md`]);
    // Written before F367: a journey now cites this PRD's own source row too.
    const epic = at(`${D}/epic-${initiative}.md`);
    writeFileSync(epic, readFileSync(epic, 'utf8').replace(/^(Why critical: .*)\(S-1\)\.$/gm, '$1(S-1, S-2).'));
    structured = written({ documents: [] });
  }
  return { outcome: 'ok', why: null, launchId: `20261230000000-0000000${launches % 10}`, line: { model: 'none', tier: 'deep' }, structured, opened: [...Object.keys(l.inputs ?? {}).map((n) => `/input/${n}`), at('README.md')] };
};
// The template MIRAI's agents get in this home: which side this is, for the record.
const template = /^template: (\S+)$/m.exec(readFileSync(at('.mirai/framework/registry/templates/hld.md'), 'utf8'))[1];
log(`template: ${template}`);
const keep = (name, value) => writeFileSync(join(o.out, name), typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
const questions = []; // every one the owner would get: pauses, and "Decisions for you" as they came up
const vera = []; // her checks in order, each round with its findings
// The HLD and its ADRs as they are now, into `folder`.
const keepHld = (folder) => {
  const text = readFileSync(at(`${D}/hld.md`), 'utf8');
  mkdirSync(join(o.out, folder, 'decisions'), { recursive: true });
  keep(join(folder, 'hld.md'), text);
  for (const n of adrs().filter((x) => !adrsBefore.includes(x))) cpSync(at(`${adrFolder}/${n}`), join(o.out, folder, 'decisions', n));
  return text;
};
// The first draft: the HLD as the architect hands it over, its lint clean, before Vera's first look at it or its ADRs.
let drafted = false;
const draft = () => {
  if (drafted || !existsSync(at(`${D}/hld.md`))) return;
  keepHld('first-draft');
  drafted = true;
  log('first draft kept');
};
const asked = (when) => {
  if (!existsSync(at(`${D}/hld.md`))) return;
  let list = [];
  try { list = decisionsForYou(parseDocument(readFileSync(at(`${D}/hld.md`), 'utf8'), 'hld.md')); } catch { /* a half-written draft: the next one is read */ }
  for (const d of list) if (!questions.some((q) => q.question === d.question)) questions.push({ kind: 'Decisions for you', when, ...d });
};
// A login, a usage limit or the set-up, not something this run's text did: compare.mjs stops for it.
let fault = null;
const FAULTS = ['usage-limit', 'env-fault', 'killed'];
// The network gone is a fault too. Claude Code started without it leaves its extra folders out of its init
// event, which MIRAI refuses; gone later, it ends with an API error (2026-12-30: both happened).
const OFFLINE = /extra folders are none, expected|API Error|ENOTFOUND/;
const online = async () => {
  for (let said = false; !o.dry && Date.now() < o.deadline && !ended.signal.aborted; said = true) {
    try { await lookup('api.anthropic.com'); return; } catch { if (!said) log('no network: waiting for it'); }
    await new Promise((ok) => setTimeout(ok, 10_000));
  }
};
let launches = 0;
// One place in the count that all runs share: a numbered file, made only when it isn't there yet.
const claim = (what) => {
  if (Date.now() >= o.deadline || ended.signal.aborted) return (fault = 'the test\'s time is up');
  for (let n = 1; n <= o.stop; n += 1) {
    try {
      writeFileSync(join(o.tally, String(n)), `${o.id}: ${what}\n`, { flag: 'wx' });
      launches += 1;
      log(`launch ${launches} (${n} of at most ${o.stop} in all): ${what}`);
      return null;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  return (fault = `the test's limit of ${o.stop} launches`);
};
let hldDone = false; // the LLD's launch comes after every check of the HLD
const counted = async (l) => {
  if (l.step === 'lld') hldDone = true;
  if (l.step === 'lld' && o.mode !== 'tickets') return { outcome: 'ended', why: 'this run ends after the HLD' };
  await online();
  const why = claim(`${l.agent}, step ${l.step}`);
  if (why) return { outcome: 'ended', why };
  const done = await (o.dry ? fake : launchInRun)(l).catch((err) => { fault = err.message; throw err; });
  if (FAULTS.includes(done.outcome) || (done.outcome !== 'ok' && OFFLINE.test(`${done.why} ${done.text ?? ''}`))) fault = `${done.outcome}: ${done.why}${done.outcome === 'env-fault' ? '' : ` ${String(done.text ?? '').slice(0, 200)}`}`;
  if (l.agent === 'mirai-architect') asked(`launch ${launches}`);
  return done;
};
const readerLaunch = async (bin, opts, x) => {
  await online();
  const why = claim('the reader test');
  if (why) throw new Error(why);
  const raw = await (o.dry ? fakeReader().launch : runClaude)(bin, opts, { ...x, signal: ended.signal });
  const seen = parseStream(raw.stdout ?? '');
  if (!o.dry && (!seen.init || seen.result?.is_error)) fault = 'the reader test got no answer from Claude';
  return raw;
};
const verify = async (v) => {
  draft();
  if (short && v.file.startsWith(at(adrFolder))) return { entry: { round: 1, must_fix: 0, findings: [] }, reused: true };
  const got = await runVerify({ ...v, launch: counted });
  if (got.entry && !got.reused) vera.push({ file: v.file.slice(home.root.length + 1), round: got.entry.round, must_fix: got.entry.must_fix, findings: got.entry.findings });
  return got;
};
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] }); // as every planning probe
const launchOptions = { status: green, signal: ended.signal, hardSignal: ended.signal };
const runIds = [];
let r;
let answered = 0;
for (;;) {
  r = await runDesign({ cwd: home.root, env: home.env, initiative, nextToken: () => mintLaunchToken(), launch: counted, verify, readerLaunch, ...(o.dry ? { readerClaude: FAKE_CLAUDE } : {}), launchOptions, onStep: (e) => log(`${e.kind} ${e.step ?? e.file ?? ''}: ${e.outcome ?? e.result ?? (e.errors !== undefined ? `${e.errors} errors` : `${e.must_fix} must-fix`)}`) }).catch((err) => ({ state: 'failed', why: err.message })); // time up or a signal: keep what there is
  if (r.run_id) runIds.push(r.run_id);
  if (r.state !== 'paused') break;
  questions.push({ kind: r.hard ? 'pause: a choice that is hard to reverse' : 'pause: a gap in the PRD', id: r.question_id, question: r.question });
  // The first kind gets the architect's own guess, as unit 65's probe did. The second needs a changed PRD: the run ends.
  if (!r.hard || answered >= 3) break;
  autoAnswer(home, { initiative }, r.question_id);
  answered += 1;
  commit(`${r.question_id} answered with the architect's guess`);
}

// ---- the tickets ------------------------------------------------------------------------------
// Every answer as the design is written for it, recorded and signed as a session and `mirai approve` do.
let tickets = null;
const cutTickets = async () => {
  const design = { cwd: home.root, env: home.env, initiative };
  for (const q of designAnswers(design).questions) recordAnswer({ ...design, question: q.id, pick: q.writtenFor });
  const { id } = parseDocument(readFileSync(at(`${D}/hld.md`), 'utf8'), 'hld.md').value;
  const refused = await approve([id, '--file', `${D}/hld.md`], ['a', id, 'n']);
  if (refused) return { state: 'not started', why: refused };
  log(`approved ${id} with the probe key`);
  commit('the approved design');
  const t = await runTess({ ...design, nextToken: () => mintLaunchToken(), launch: counted, verify, launchOptions, onStep: (e) => log(`tickets, ${e.kind}: ${e.outcome ?? e.problem ?? (e.errors !== undefined ? `${e.errors} errors` : e.must_fix !== undefined ? `${e.must_fix} must-fix` : 'ok')}`) });
  runIds.push(t.run_id);
  return { state: t.state, why: t.why ?? t.question ?? null, open: t.open ?? null };
};
if (o.mode === 'tickets' && r.state === 'done') {
  // A fault here must not cost the finished HLD.
  tickets = await cutTickets().catch((err) => ({ state: 'failed', why: err.message }));
  log(`tickets: ${tickets.state}${tickets.why ? `: ${tickets.why}` : ''}`);
}

// ---- what is kept -----------------------------------------------------------------------------
const hldPath = at(`${D}/hld.md`);
const finished = hldDone || (r.written ?? []).includes('hld');
const complete = finished && (o.mode !== 'tickets' || tickets?.state === 'done');
let words = null;
if (existsSync(hldPath)) {
  const text = keepHld('.');
  words = text.split(/\s+/).filter(Boolean).length;
  asked('final');
  draft(); // Vera never got it: the draft as it was left
}
cpSync(at(`${D}/prd.md`), join(o.out, 'prd.md'));
for (const n of ['lld.md', `epic-${initiative}.md`, 'tickets']) if (existsSync(at(`${D}/${n}`))) cpSync(at(`${D}/${n}`), join(o.out, n), { recursive: true });
keep('vera.json', vera);
keep('questions.json', questions);
const ran = runIds.flatMap((id) => { try { return readRunLog(store, id).lines; } catch { return []; } }).filter((l) => l.event === 'agent_run').map((l) => ({ step: l.step, model: l.model_used ?? l.model, claude_code: l.claude_code, minutes: l.minutes, cost_usd: l.cost_usd, outcome: l.outcome }));
keep('result.json', { id: o.id, name: o.name, mode: o.mode, template, finished, complete, fault, first_draft: drafted, state: r.state, why: r.why ?? null, tickets, words, launches, ran, minutes: Math.round((Date.now() - started) / 6000) / 10, prd: sha });
log(`${finished ? 'finished' : 'NOT finished'}: ${words ?? 0} words, ${launches} launches${finished ? '' : `; ${r.state}: ${r.why ?? r.question ?? ''}`}`);
process.exit(complete ? 0 : 1); // a home whose run finished is deleted, any other is kept (home.mjs)
