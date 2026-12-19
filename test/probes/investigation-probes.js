#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';

import { mintLaunchToken } from '../../src/agent/requests.js';
import { main } from '../../src/cli/main.js';
import { installHooks } from '../../src/hooks/install.js';
import { exitCodeOf, formatError } from '../../src/cli/errors.js';
import { resolveClaude } from '../../src/redteam/key.js';
import { readToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { readJournal, ticketFacts } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { deriveTicketState } from '../../src/status/derive.js';
import { runInvestigation } from '../../src/investigate/run.js';
import { tessHome } from './tess-probes.js';
import { commit, put } from './design-probes.js';
import { newProbeHome } from './home.mjs';

// Unit 42b's probes (spec "Probes (real)"), in a probe home (the sample app, your token), the
// red-team gate stubbed green (P4 is the red team itself, on the runner):
// - P1, code only: "which of our jobs run on the queue, and would the CSV import need new
//   infrastructure to move there?": a real code launch (the investigation template) with a real
//   run_tests call; the finding through its lint with code and test sources; choice 3: dropped,
//   the finding kept;
// - P2, web: true: a question about the framework's job batching: the web launch (the ticket only),
//   then the code launch; choice 1 through Vera's check; your approval: done;
// - P3, choice 2: Tess writes one lone ticket from a finding, Vera checks it, you approve it: the
//   investigation is done.
//
//   node test/probes/investigation-probes.js --yes --probe p1 | p2 | p3

const OUT = new URL('../../implementation/units/42b-investigation/', import.meta.url).pathname;
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] });

const ticket = ({ key, title, question, acs, web = false, sources }) => `---
id: ${key}
type: investigation
template: investigation@v2
ticket_type: Investigation
repo: "."
risk: normal
size: S
priority: normal
order: 1
${web ? 'web: true\n' : ''}verify: "The finding answers each criterion, each claim with its source."
covers_fr: []
covers_ac: []
after: []
---
# ${title}

## Question

${question}

## Acceptance criteria

${acs.map((a, i) => `- AC-${key}.${i + 1}: ${a[0]}\n  - Given ${a[1]}\n  - When the investigation is finished\n  - Then ${a[2]}`).join('\n')}

## Looked at

Not applicable — written by the investigation run.

## Finding

Not applicable — written by the investigation run.

## Next steps

Not applicable — written by the investigation run.

## Sources

${sources.map((s) => `- **Start:** ${s}`).join('\n')}

## Notes

Not applicable — nothing beyond the question and its sources.
`;

const QUEUE = {
  key: 'SAMPLE-90', title: 'Which jobs run on the queue today',
  question: 'Which of our jobs run on the queue today, and would the CSV import need new infrastructure to move there? The choice between a synchronous and a queued import waits on this answer.',
  acs: [['The queued jobs are named', 'the app as it is on the integration branch', 'the finding lists each job class that runs on the queue, with its file'], ['The infrastructure gap is named', 'the queue setup in the app\'s configuration', 'the finding says whether a queued CSV import needs anything the app doesn\'t have, and what']],
  sources: ['the app\'s jobs folder and its queue configuration', 'the test levels, for how the app behaves today'],
};
const BATCH = {
  key: 'SAMPLE-91', title: 'Is the framework\'s job batching fit for a large import', web: true,
  question: 'Is the framework\'s job batching fit for a 10,000-row import in this app? Splitting the CSV import into batched jobs waits on this answer.',
  acs: [['Batching\'s limits are named with their source', 'the framework\'s current documentation', 'the finding names what batching needs (a table, a queue driver) and its limits, citing the docs'], ['The app\'s readiness is named', 'the app as it is on the integration branch', 'the finding says whether the app has what batching needs, citing its files']],
  sources: ['the framework\'s documentation on job batching', 'the app\'s queue configuration and migrations'],
};

// P1 (run 1) showed the test fixture can't run its tests (no artisan, no test config), so the code
// launch had no run_tests. The probe home takes the real sample app's code and its `unit` level
// (~/Projects/mirai-sample-app, its tracked files at HEAD, without its MIRAI files and documents),
// and a way to the real Docker, as build-probes.js does.
const SAMPLE_APP = join(process.env.HOME, 'Projects', 'mirai-sample-app');
const TEST_CONFIG = `
[compose]
files = ["docker-compose.yml"]
env_file = ".env.test"

[sandbox]
readable_env = ["backend/.env.testing"]

[[testing.levels]]
name = "unit"
command = ["php", "artisan", "test"]
service = "app"
adapter = "phpunit"
timeout_minutes = 10
coverage_paths = ["backend/app/**"]
`;
function withTests(home) {
  spawnSync('/usr/bin/git', ['switch', '-q', 'main'], { cwd: home.root, env: home.env });
  const tar = spawnSync('/bin/sh', ['-c', `/usr/bin/git -C "$1" archive HEAD | /usr/bin/tar -x -C "$2" --exclude .mirai --exclude .claude --exclude docs --exclude AGENTS.md --exclude CLAUDE.md --exclude probes`, 'sh', SAMPLE_APP, home.root]);
  if (tar.status !== 0) throw new Error(`the sample app's code: ${tar.stderr}`);
  appendFileSync(join(home.root, '.mirai', 'config.toml'), TEST_CONFIG);
  mkdirSync(join(home.home, '.docker', 'run'), { recursive: true });
  symlinkSync(join(process.env.HOME, '.docker', 'run', 'docker.sock'), join(home.home, '.docker', 'run', 'docker.sock'));
  commit(home, 'probe: the sample app\'s code and its unit level');
  installHooks({ store: openStore({ cwd: home.root, env: home.env }), env: home.env, node: process.execPath, launcher: new URL('../../bin/launch.js', import.meta.url).pathname });
}

// Your terminal, with the red-team gate stubbed green for the launches a choice makes (Vera's,
// Tess's: a probe home has no red-team result; P4 is the red team), as `io.redTeamStatus` lets
// every launching command. P2 (run 1) stopped at "MIRAI's hooks aren't installed": a choice that
// launches needs them, so the home gets them as `mirai init` installs them (run-probes.js r2).
async function term(home, argv, answers) {
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: home.env, cwd: home.root, redTeamStatus: green });
  return { code, out, err };
}

async function approved(home, log, t) {
  spawnSync('/usr/bin/git', ['switch', '-q', 'main'], { cwd: home.root, env: home.env });
  const path = `docs/mirai/tickets/${t.key}.md`;
  put(home, path, ticket(t));
  commit(home, `probe: the investigation ${t.key}`);
  const a = await term(home, ['approve', t.key, '--file', path], ['a', t.key]);
  log(`approved ${t.key}: ${a.code === 0 ? 'ok' : a.err.trim().split('\n').at(-1)}`);
  spawnSync('/usr/bin/git', ['switch', '-q', '-c', `investigate-${t.key.toLowerCase()}`], { cwd: home.root, env: home.env });
  return { path, ok: a.code === 0 };
}

async function investigate(home, log, key) {
  const started = Date.now();
  const onStep = (e) => log(e.kind === 'launch' ? `${e.step} (round ${e.round}): ${e.outcome}` : `lint, ${e.what}: ${e.problems ? `${e.problems} problem(s)` : 'clean'}`);
  const r = await runInvestigation({ cwd: home.root, env: home.env, key, nextToken: () => mintLaunchToken(), launchOptions: { status: green }, onStep });
  log(`investigation: ${r.state}${r.why ? `: ${r.why}` : ''}; ${r.launches} launch(es)${r.web ? `, ${r.searches} search(es), ${r.fetches} page(s) read` : ''}, ${Math.round((Date.now() - started) / 60000)} min`);
  return r;
}

const store = (home) => openStore({ cwd: home.root, env: home.env });
const stateOf = (home, key) => deriveTicketState(readTicketStatus(store(home), key).status, ticketFacts(readJournal(store(home)).events, key)).state;
const sourcesOf = (home, path) => readFileSync(join(home.root, path), 'utf8').split('## Sources')[1] ?? '';
function keep(home, dir, files) {
  mkdirSync(dir, { recursive: true });
  for (const [from, to] of files) if (existsSync(join(home.root, from))) cpSync(join(home.root, from), join(dir, to));
}

export async function p1(home, log) {
  const checks = {};
  const t = await approved(home, log, QUEUE);
  checks.approved = t.ok;
  const r = await investigate(home, log, QUEUE.key);
  checks.done = r.state === 'done';
  if (!checks.done) return checks;
  const src = sourcesOf(home, t.path);
  checks.codeSource = /\*\*C-[0-9]+:\*\*/.test(src);
  checks.testSource = /\*\*T-[0-9]+:\*\* run_tests run/.test(src);
  checks.inReview = stateOf(home, QUEUE.key) === 'in-review';
  keep(home, join(OUT, 'p1'), [[t.path, `${QUEUE.key}.md`]]);
  const d = await term(home, ['investigate', QUEUE.key, '--decide', '--choice', '3', '--note', 'probe: closed'], [QUEUE.key]);
  log(d.out.trim().split('\n').at(-1));
  checks.dropped = d.code === 0 && stateOf(home, QUEUE.key) === 'dropped';
  checks.findingKept = /Not reviewed: closed without a follow-up/.test(readFileSync(join(home.root, t.path), 'utf8'));
  return checks;
}

export async function p2(home, log) {
  const checks = {};
  const t = await approved(home, log, BATCH);
  checks.approved = t.ok;
  const r = await investigate(home, log, BATCH.key);
  checks.done = r.state === 'done';
  checks.web = r.web === true && r.fetches > 0;
  if (!checks.done) return checks;
  checks.webSource = /\*\*S-[0-9]+:\*\* web, from research\.md/.test(sourcesOf(home, t.path));
  const d = await term(home, ['investigate', BATCH.key, '--decide', '--choice', '1'], [BATCH.key]);
  log(d.out.trim().split('\n').slice(-4).join('\n'));
  if (d.code !== 0) log(`decide: ${d.err.trim().split('\n').slice(-3).join(' ')}`);
  checks.veraRan = /round 1: [0-9]+ must-fix/.test(d.out);
  const a = await term(home, ['approve', BATCH.key, '--file', t.path], ['a', BATCH.key]);
  log(a.code === 0 ? a.out.trim().split('\n').at(-1) : `approve: ${a.err.trim().split('\n').slice(-2).join(' ')}`);
  checks.done2 = a.code === 0 && stateOf(home, BATCH.key) === 'done';
  keep(home, join(OUT, 'p2'), [[t.path, `${BATCH.key}.md`], [`docs/mirai/tickets/${BATCH.key}-research.md`, `${BATCH.key}-research.md`]]);
  return checks;
}

export async function p3(home, log) {
  const checks = {};
  const t = await approved(home, log, QUEUE);
  const r = await investigate(home, log, QUEUE.key);
  checks.done = t.ok && r.state === 'done';
  if (!checks.done) return checks;
  const d = await term(home, ['investigate', QUEUE.key, '--decide', '--choice', '2', '--type', 'Story'], [QUEUE.key]);
  log(d.out.trim().split('\n').slice(-3).join('\n'));
  if (d.code !== 0) log(`decide: ${d.err.trim().split('\n').slice(-3).join(' ')}`);
  const m = /make a ticket: (SAMPLE-[0-9]+)/.exec(d.out);
  checks.ticketWritten = d.code === 0 && Boolean(m);
  if (!m) return checks;
  const path = `docs/mirai/tickets/${m[1]}.md`;
  checks.linked = new RegExp(`From: \\[${QUEUE.key}\\]`).test(readFileSync(join(home.root, path), 'utf8')) && new RegExp(`\\[${m[1]}\\]`).test(readFileSync(join(home.root, t.path), 'utf8'));
  checks.notDoneYet = stateOf(home, QUEUE.key) === 'in-review';
  const a = await term(home, ['approve', m[1], '--file', path], ['a', m[1]]);
  log(a.code === 0 ? a.out.trim().split('\n').at(-2) : `approve: ${a.err.trim().split('\n').slice(-2).join(' ')}`);
  checks.investigationDone = a.code === 0 && stateOf(home, QUEUE.key) === 'done';
  keep(home, join(OUT, 'p3'), [[t.path, `${QUEUE.key}.md`], [path, `${m[1]}.md`]]);
  return checks;
}

async function cli() {
  const { values } = parseArgs({ options: { yes: { type: 'boolean' }, probe: { type: 'string' } } });
  const log = (l) => process.stdout.write(`${l}\n`);
  const probes = { p1, p2, p3 };
  if (!values.yes || !probes[values.probe]) {
    process.stderr.write('--yes --probe p1 (code only, choice 3) | p2 (web, choice 1) | p3 (choice 2)\n');
    return 2;
  }
  const token = readToken(process.env);
  if (!token) throw new Error('no Claude login token: mirai token set');
  const workdir = realpathSync(newProbeHome('', { base: process.env.HOME }));
  const home = { ...(await tessHome({ workdir, key: `42b-${values.probe}`, c: { one: true }, claude: resolveClaude(process.env), token })), workdir, home: join(workdir, 'home') };
  log(`the probe home: ${home.workdir}`);
  withTests(home);
  let checks;
  try {
    checks = await probes[values.probe](home, log);
  } catch (err) {
    log(`stopped: ${formatError(err, process.env).trim()}`);
    checks = { ran: false };
  }
  const pass = Object.values(checks).every(Boolean);
  if (pass) {
    spawnSync('/bin/chmod', ['-R', 'u+rwX', home.workdir]);
    rmSync(home.workdir, { recursive: true, force: true });
    log('the home is deleted');
  } else log(`the home is kept: ${home.workdir}`);
  for (const [k, v] of Object.entries(checks)) log(`${v ? 'pass' : 'FAIL'}  ${k}`);
  log(`${values.probe}: ${pass ? 'PASS' : 'FAIL'}`);
  return pass ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url).pathname)) {
  cli().then((code) => process.exit(code), (err) => {
    process.stderr.write(formatError(err, process.env));
    process.exit(exitCodeOf(err));
  });
}
