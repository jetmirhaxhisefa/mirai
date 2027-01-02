import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';

import * as fast from './fast.js';

// Unit 58j (the state sequences): one small epic in a real repo, store and host (a bare repo), made
// once and put back before each sequence; and the agents, the tests and the host, all stand-ins.
// Everything else is MIRAI's own: its commands, queue, steps, store, signatures, git and proofs.

const { main } = await import('../../src/cli/main.js');
const { REGISTRY_DIR } = await import('../../src/cli/commands/lint.js');
const { MiraiError } = await import('../../src/cli/errors.js');
const { EXIT } = await import('../../src/cli/exit-codes.js');
const { runBuild } = await import('../../src/agent/build.js');
const { runFix } = await import('../../src/agent/fix.js');
const { runPlan, planPath } = await import('../../src/agent/plan.js');
const { runQa } = await import('../../src/agent/qa.js');
const { runReview } = await import('../../src/agent/review.js');
const { spendLaunchToken } = await import('../../src/agent/requests.js');
const { writeBaseline } = await import('../../src/baseline/store.js');
const { installHooks } = await import('../../src/hooks/install.js');
const { codeMapPaths } = await import('../../src/lint/checks.js');
const { recordProofs } = await import('../../src/proofs/record.js');
const { STEPS } = await import('../../src/run/drive.js');
const { hostWords } = await import('../../src/ship/words.js');
const { createKeyPair, createMachineKey, writePublicKeyFile } = await import('../../src/sign/keys.js');
const { contentHash } = await import('../../src/sign/sign.js');
const { loadSigner } = await import('../../src/sign/signer.js');
const { writeToken } = await import('../../src/sign/token.js');
const { openStore } = await import('../../src/store/home.js');
const { snapshot } = await import('../../src/trust/snapshot.js');
const { approveTicket } = await import('../helpers/bkt60.js');
const { installed, tempDir } = await import('../tests/run-fixture.js');

export { EXIT, planPath };
const GIT = '/usr/bin/git';
export const EPIC = 'SEQ-1';
// T-2 waits for T-1. T-3's plan has red rows (its build is two hand-overs), so an autonomous run
// approves its plan by itself.
export const TICKETS = Object.freeze(['SEQ-2', 'SEQ-3', 'SEQ-4', 'SEQ-5']);
export const AFTER = Object.freeze({ 'SEQ-3': ['SEQ-2'] });
export const RED = 'SEQ-4';
// A ticket of no epic: its change goes to the integration branch, merged by you.
export const LONE = 'SEQ-6';
export const ALL = Object.freeze([...TICKETS, LONE]);
const num = (t) => t.split('-')[1];
const TOKEN = `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`;
const CONFIG = '\n[qa]\napp = false\n\n[[testing.levels]]\nname = "unit"\ncommand = ["run-tests"]\nservice = "app"\n\n[compose]\nfiles = ["compose.yml"]\nenv_file = ".env.test"\n';

export const workFile = (t) => `src/${t}.txt`;
const SHARED = 'src/shared.txt';
const ticketFile = (t) => (t === LONE ? `docs/mirai/tickets/${t}.md` : `docs/mirai/seq/tickets/${t}.md`);
const ticketDoc = (t) => `---\nid: ${t}\ntype: story\n${t === LONE ? '' : `epic: ${EPIC}\n`}risk: normal\nsize: M\n${AFTER[t] ? `after: [${AFTER[t].join(', ')}]\n` : ''}---\n# ${t}: a slice of the work\n\n## Acceptance criteria\n\n- AC-${t}.1: the slice works\n- AC-${t}.2: it still works afterwards\n`;

const EXAMPLE = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8');
export function planText(t, version) {
  let p = EXAMPLE.replaceAll('PMT-31', t).replaceAll('TeamRenameTest', `S${num(t)}Test`).replaceAll('RenameTeamTest', `U${num(t)}Test`).replaceAll('| feature |', '| unit |')
    .replace('::test_members_stay`', `::AC-${t}.1: the members stay\``).replace('::test_old_slug_redirects`', `::AC-${t}.2: the old slug redirects\``).replace('::test_two_renames`', `::AC-${t}.2: two renames redirect\``)
    .replace('**Approach:** look', `**Approach:** (version ${version}) look`);
  if (t !== RED) p = p.replace(/\| (characterization|red) \|$/gm, '| after: not what this test is about |');
  return p;
}

// The plan's own test names, as the gate's results give them.
const planned = (t) => [`tests/Unit/U${num(t)}Test.php::AC-${t}.1: the name stays`, `tests/Feature/S${num(t)}Test.php::AC-${t}.1: the members stay`, `tests/Feature/S${num(t)}Test.php::AC-${t}.2: the old slug redirects`, `tests/Feature/S${num(t)}Test.php::AC-${t}.2: two renames redirect`];

const sha = (x) => createHash('sha256').update(x).digest('hex');
const q = (...a) => execFileSync(GIT, a, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

// ---- The template, and putting it back -----------------------------------------------------
let base = null;
const files = (dir, out = [], rel = '') => {
  for (const e of fast.raw.readdirSync(join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (rel.endsWith('/trust') || e.name === 'node_modules') {
        out.push({ p, folder: true });
        continue;
      }
      out.push({ p, dir: true });
      files(dir, out, p);
    } else out.push({ p, link: e.isSymbolicLink() });
  }
  return out;
};
function save(dir) {
  const kept = new Map();
  for (const e of files(dir)) {
    const full = join(dir, e.p);
    const s = fast.raw.lstatSync(full);
    kept.set(e.p, { ...e, mode: s.mode, size: s.size, mtimeMs: s.mtimeMs, ...(e.dir || e.folder ? {} : e.link ? { to: fast.raw.readlinkSync(full) } : { bytes: fast.raw.readFileSync(full) }) });
  }
  return { dir, kept };
}
function putBack({ dir, kept }) {
  const { raw } = fast;
  for (const e of files(dir)) if (!kept.has(e.p)) {
    if (e.folder) chmodAll(join(dir, e.p));
    raw.rmSync(join(dir, e.p), { recursive: true, force: true });
  }
  for (const [p, e] of kept) {
    const full = join(dir, p);
    let s = null;
    try {
      s = raw.lstatSync(full);
    } catch {
      s = null;
    }
    if (e.folder) continue;
    if (e.dir) {
      if (!s) raw.mkdirSync(full, { recursive: true, mode: e.mode });
      continue;
    }
    if (e.link) {
      if (!s) raw.symlinkSync(e.to, full);
      continue;
    }
    if (s && s.size === e.size && s.mtimeMs === e.mtimeMs) continue;
    if (s) raw.unlinkSync(full);
    raw.writeFileSync(full, e.bytes, { mode: e.mode & 0o777 });
    raw.chmodSync(full, e.mode & 0o777);
    raw.utimesSync(full, e.mtimeMs / 1000, e.mtimeMs / 1000);
    // A time the disk can't hold exactly: what it holds is what the next look compares with.
    e.mtimeMs = raw.lstatSync(full).mtimeMs;
  }
}
const chmodAll = (d) => {
  try {
    execFileSync('/bin/chmod', ['-R', 'u+rwX', d]);
  } catch {
    // the remove below says it
  }
};

export async function template() {
  if (base) return base;
  const docs = { [`docs/mirai/seq/epic-seq.md`]: `---\nid: ${EPIC}\ntype: epic\nbranches: epic\nrelease: per-ticket\n---\n# The sequences' epic\n`, [SHARED]: 'one\ntwo\nthree\n', 'tests/Unit/.gitkeep': '', 'tests/Feature/.gitkeep': '', [`tests/Unit/U${num(RED)}Test.php`]: '<?php\n// today\n' };
  for (const t of ALL) docs[ticketFile(t)] = ticketDoc(t);
  const f = installed({ config: CONFIG, files: docs });
  const cfg = join(f.root, '.mirai', 'config.toml');
  writeFileSync(cfg, readFileSync(cfg, 'utf8').replace(/^schema_version = 1$/m, 'schema_version = 1\nautonomous_allowed = true'));
  mkdirSync(join(f.home, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  chmodSync(join(f.home, '.config'), 0o700);
  chmodSync(join(f.home, '.config', 'mirai'), 0o700);
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  const m = createMachineKey(f.env);
  writePublicKeyFile(f.root, m.keyId, m.publicPem, { machine: true });
  writeToken(f.env, TOKEN);
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A');
  f.git('commit', '-qm', 'the epic and its tickets');
  const bareDir = tempDir('seq-host');
  const bare = join(bareDir, 'app.git');
  q('init', '-q', '--bare', '-b', 'main', bare);
  // Each object a file of its own, as fast.js reads them.
  q('--git-dir', bare, 'config', 'receive.unpackLimit', '100000');
  f.git('push', '-q', bare, 'main');
  const claude = join(bareDir, 'claude');
  writeFileSync(claude, '#!/bin/sh\necho "2.1.339 (Claude Code)"\n', { mode: 0o755 });
  const io = { cwd: f.root, env: f.env };
  const store = openStore(io);
  installHooks({ store, env: f.env, node: process.execPath, launcher: join(REGISTRY_DIR, '..', 'bin', 'launch.js') });
  const signer = loadSigner(f.env, store);
  for (const t of ALL) approveTicket(store, signer, t, ticketFile(t), readFileSync(join(f.root, ticketFile(t))));
  baselineNow(io);
  const on = await command(io, ['autonomous', 'on'], { answers: ['autonomous'] });
  if (on.code !== EXIT.OK) throw new Error(`the template: mirai autonomous on: ${on.out}${on.err}`);
  // Everything the sequences start from has been read once, so what git said of it is kept.
  snapshot(io);
  const saved = [save(f.root), save(f.home), save(bareDir)];
  base = { f, io, bare, claude, saved };
  return base;
}

// The template's folders, gone with the process that made them.
export function clear() {
  if (!base) return;
  for (const { dir } of base.saved) {
    chmodAll(dir);
    fast.raw.rmSync(dir, { recursive: true, force: true });
  }
}

export function baselineNow(io, commit = null) {
  const store = openStore(io);
  writeBaseline(store, { schema_version: 1, sha: commit ?? snapshot(io).baseSha, levels: { unit: { state: 'pass', known_failures: [], tests: { total: 3, skipped: 0 } } } }, loadSigner(io.env, store));
}

// One of MIRAI's commands, as you type it: its exit code and what it said.
export async function command(io, argv, { answers = [], tty = true, extra = {} } = {}) {
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = tty;
  const code = await main(argv, { stdin, stdout: { isTTY: tty, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: io.env, cwd: io.cwd, ...extra });
  return { code, out, err };
}

// ---- A sequence's world --------------------------------------------------------------------
// `asked(point, o)` answers each launch: the outcome the sequence chose for it (test/state/drive.js).
// `saw(event)`: what happened, for the invariants.
export async function world({ asked, saw }) {
  const { f, io, bare, claude, saved } = await template();
  fast.outside(() => saved.forEach(putBack));
  fast.newSequence();
  fast.watchCheckout(f.root);
  const store = openStore(io);
  const w = { f, io, store, bare, claude, host: null, versions: {}, launches: 0, steps: null };
  w.host = stubHost(w, saw, asked);
  w.steps = steps(w, { asked, saw });
  w.read = (p) => {
    try {
      return fast.raw.readFileSync(join(f.root, p), 'utf8');
    } catch {
      return null;
    }
  };
  // Someone else's commit on the host's integration branch.
  w.moveMain = ({ conflict = false, n }) => fast.outside(() => {
    const files = conflict ? { [SHARED]: `one\ntwo by main ${n}\nthree\n` } : { [`src/main-${n}.txt`]: `main ${n}\n` };
    commitOn(bare, 'main', files, `main ${n}`);
  });
  // Your own merge of main into a blocked epic branch, its conflict resolved, pushed by hand.
  w.mergeMain = (branch) => fast.outside(() => {
    const g = (...a) => execFileSync(GIT, ['--git-dir', bare, ...ID, ...a], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
    // Merged already (the accept died after your push): the accept again is all there is to do.
    if (g('rev-list', '--count', `${branch}..main`) === '0') return false;
    const again = /^main into .*, resolved$/.test(g('log', '-1', '--format=%s', branch));
    const tree = g('merge-tree', '--write-tree', '-X', 'ours', branch, 'main').split('\n')[0];
    g('update-ref', `refs/heads/${branch}`, g('commit-tree', tree, '-p', g('rev-parse', branch), '-p', g('rev-parse', 'main'), '-m', `main into ${branch}, resolved`));
    return again ? 'again' : true;
  });
  w.hostFile = (ref, path) => showAt(bare, ref, path);
  return w;
}

function showAt(bare, ref, path) {
  try {
    return execFileSync(GIT, ['--git-dir', bare, 'show', `${ref}:${path}`], { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  } catch {
    return null;
  }
}
const ID = ['-c', 'user.email=someone@example.com', '-c', 'user.name=Someone'];
function commitOn(bare, branch, files, message) {
  const index = join(bare, `seq-index-${sha(message + branch).slice(0, 8)}`);
  const env = { PATH: '/usr/bin:/bin', HOME: '/nonexistent', GIT_INDEX_FILE: index };
  const g = (args, input) => execFileSync(GIT, ['--git-dir', bare, ...ID, ...args], { env, ...(input !== undefined ? { input } : {}), stdio: [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'] }).toString().trim();
  g(['read-tree', branch]);
  for (const [path, body] of Object.entries(files)) g(['update-index', '--add', '--cacheinfo', `100644,${g(['hash-object', '-w', '--stdin'], body)},${path}`]);
  const commit = g(['commit-tree', g(['write-tree']), '-p', g(['rev-parse', branch]), '-m', message]);
  g(['update-ref', `refs/heads/${branch}`, commit]);
  fast.raw.rmSync(index, { force: true });
  return commit;
}

// ---- The host -------------------------------------------------------------------------------
// GitHub's behaviour as src/ship/host.js reads it: merge requests in memory, branches in the bare
// repo, a merge pinned to the head it was asked for.
function stubHost(w, saw, asked) {
  const { bare } = w;
  const prs = [];
  const git = (...a) => execFileSync(GIT, ['--git-dir', bare, ...ID, ...a], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
  const tip = (b) => {
    try {
      return git('rev-parse', '--verify', '--quiet', `refs/heads/${b}^{commit}`) || null;
    } catch {
      return null;
    }
  };
  const get = (n) => prs.find((p) => p.number === Number(n));
  const refuse = (message, code) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code });
  const act = (fn) => fast.outside(fn);
  const alive = (what = null) => {
    if (fast.isDead()) throw new fast.Crash();
    // A host that doesn't answer for a moment, twice (56c-10's code).
    if (what && asked.host(what) === 'hiccup') throw refuse(`the host failed twice with a passing fault (${what})`, 'host-transient');
  };
  return {
    name: 'github', renderAs: 'github', words: hostWords('github'), hostUrl: 'https://github.com', repo: 'acme/app', pushUrl: bare, helper: null, ca: null, prs, tip,
    checkAuth() {},
    tokenScopes: () => null,
    visibility: () => 'private',
    branchTip: (b) => tip(b),
    findMr(b) {
      const mine = prs.filter((p) => p.headRef === b);
      const p = mine.find((x) => x.state === 'open') ?? mine.at(-1);
      return p ? { number: p.number, state: p.state, url: p.url, body: p.body, title: p.title, base: p.base, head: p.state === 'open' ? tip(b) : p.head, ...(p.mergeSha ? { mergeSha: p.mergeSha } : {}) } : null;
    },
    openMr({ base, head, title, body, draft = false }) {
      alive('open');
      const p = { number: prs.length + 1, state: 'open', url: `https://github.com/acme/app/pull/${prs.length + 1}`, base, headRef: head, head: tip(head), title, body, draft };
      prs.push(p);
      saw({ type: 'mr-opened', branch: head, base, head: p.head });
      return { number: p.number, url: p.url };
    },
    updateMr(n, { title, body }) {
      alive();
      Object.assign(get(n), { title, body });
    },
    setDraft(n, on) {
      alive();
      get(n).draft = on;
    },
    retarget(n, b) {
      alive();
      get(n).base = b;
    },
    comment() {},
    closeMr(n) {
      alive();
      if (get(n).state === 'open') get(n).state = 'closed';
    },
    mrState(n) {
      const p = get(n);
      if (!p) throw refuse(`no pull request #${n}`, 'no-mr');
      const head = p.state === 'open' ? tip(p.headRef) ?? p.head : p.head;
      let clean = true;
      const ci = p.state === 'open' ? asked.host('ci') : null;
      if (p.state === 'open') {
        try {
          git('merge-tree', '--write-tree', tip(p.base), head);
        } catch {
          clean = false;
        }
      }
      return { state: p.state, head, ...(p.mergeSha ? { mergeSha: p.mergeSha } : {}), base: p.base, draft: p.draft === true, mergeable: p.state === 'open' && clean, why: clean ? null : 'it has conflicts with its base', ci: ['failed', 'pending'].includes(ci) ? { state: ci, checks: [{ name: 'ci/test', state: ci }] } : { state: 'none', checks: [] }, verify: { state: 'none', rule: null, reason: null, result: null } };
    },
    defaultBranch: () => 'main',
    mergeSettings: () => ({ ok: true, why: null, setting: null }),
    mergeMr(n, { head, base }) {
      alive();
      const said = asked.host('merge');
      const noAnswer = () => refuse('the host failed twice with a passing fault (merge)', 'host-transient');
      if (said === 'hiccup') throw noAnswer();
      const p = get(n);
      const now = tip(p.headRef);
      if (now !== head) throw refuse(`#${n}'s head isn't ${head.slice(0, 7)} any more`, 'mr-head-moved');
      if (base !== undefined && p.base !== base) throw refuse(`#${n} targets ${p.base}`, 'mr-base-mismatch');
      saw({ type: 'merging', branch: p.headRef, base: p.base, head });
      return act(() => {
        const tree = git('merge-tree', '--write-tree', tip(p.base), head).split('\n')[0];
        const mergeSha = git('commit-tree', '-p', tip(p.base), '-p', head, '-m', `Merge pull request #${n}`, tree);
        git('update-ref', `refs/heads/${p.base}`, mergeSha);
        Object.assign(p, { state: 'merged', mergeSha, head });
        saw({ type: 'merged', branch: p.headRef, base: p.base, head, mergeSha });
        // Merged, and the connection went before the answer (F372).
        if (said === 'lost') throw noAnswer();
        return { mergeSha };
      });
    },
    deleteBranch(b) {
      alive();
      act(() => {
        if (tip(b)) git('update-ref', '-d', `refs/heads/${b}`);
        for (const p of prs) if (p.headRef === b && p.state === 'open') p.state = 'closed';
      });
    },
    currentUser: () => 'tester',
    reviewRequests: () => [],
    mergedMrs: () => [],
    listComments: () => [],
  };
}

// ---- The agents and the tests ---------------------------------------------------------------
// What the developer leaves in the repo says what it is: the ticket, the plan it was built from,
// whether it's finished, and whether its tests pass. The tests read it from the tree, so a check on
// the same tree always answers the same.
export const parseWork = (text) => (text ? Object.fromEntries(text.split('\n').map((l) => /^([a-z]+): (.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]])) : null);
const workText = (o) => `ticket: ${o.ticket}\nplan: ${o.plan}\nlaunch: ${o.launch}\nstate: ${o.state}\ntests: ${o.tests}\n`;

function steps(w, { asked, saw }) {
  const launchFor = (kind) => (o) => launch(w, kind, o, { asked, saw });
  const wrap = (name, fn) => async (o) => {
    saw({ type: 'step', step: name, ticket: o.ticket });
    let r;
    try {
      r = await fn(o);
    } catch (err) {
      if (process.env.MIRAI_STATE_STACK && !err.code) process.stderr.write(`${err.stack}\n`);
      saw({ type: 'step-refused', step: name, ticket: o.ticket, code: err.code ?? null, why: String(err.message).slice(0, 200) });
      throw err;
    }
    saw({ type: 'step-done', step: name, ticket: o.ticket, outcome: r.outcome, cause: r.condition ?? null, why: r.why ?? null });
    return r;
  };
  const testRun = tests(w);
  return {
    ...STEPS,
    probeUsage: null, writeRunReport: null,
    recordBaseline: async ({ commit = null } = {}) => {
      baselineNow(w.io, commit);
      return { baseline: { complete: true } };
    },
    runPlan: wrap('plan', (o) => runPlan({ ...o, launch: launchFor('plan') })),
    runBuild: wrap('build', (o) => runBuild({ ...o, launch: launchFor('build'), testRun, install: async () => ({ installed: false }) })),
    runFix: wrap('fix', (o) => runFix({ ...o, launch: launchFor('fix'), testRun })),
    runReview: wrap('review', (o) => runReview({ ...o, launch: launchFor('review') })),
    runJudge: wrap('judge', (o) => STEPS.runJudge({ ...o, launch: launchFor('judge') })),
    runQa: wrap('qa', (o) => runQa({ ...o, launch: launchFor('qa'), testRun })),
    recordProofs: wrap('proofs', (o) => recordProofs({ ...o, run: gateRun(w, testRun, asked) })),
    shipTicket: wrap('ship', STEPS.shipTicket),
    // An older MIRAI waits for a pending CI on the real clock.
    landTicket: wrap('land', (o) => STEPS.landTicket({
      sleep: async (ms) => {
        fast.advance(ms);
        await new Promise((r) => setImmediate(r));
      },
      ...o,
    })),
    rebaseTicket: wrap('rebase', STEPS.rebaseTicket),
  };
}

// The project's one test level. A ticket's tests fail while its work file says so; a red row's test
// fails until the ticket's code is there.
function tests(w) {
  let n = 0;
  return async ({ name, test: id = null, path = null }) => {
    const tid = `t-20261224-080000-${String(++n).padStart(6, '0')}`;
    const work = ALL.map((t) => parseWork(w.read(workFile(t)))).filter(Boolean);
    if (id !== null || path !== null) {
      const t = ALL.find((x) => (id ?? path).includes(`S${num(x)}Test`) || (id ?? path).includes(`U${num(x)}Test`));
      const there = work.some((x) => x.ticket === t);
      if (path !== null || there) return { outcome: 'pass', id: tid, tests: { total: 1, passed: 1, failed: 0, errors: 0, skipped: 0 }, failing: [], case_files: [(id ?? path).split('::')[0]] };
      return { outcome: 'fail', id: tid, tests: { total: 1, passed: 0, failed: 1, errors: 0, skipped: 0 }, failing: [{ id, kind: 'assertion', message: 'Failed asserting that 0 matches expected 2.' }], case_files: [id.split('::')[0]] };
    }
    const bad = work.filter((x) => x.tests !== 'pass');
    const cases = ALL.flatMap(planned).map((c) => ({ id: c, outcome: 'pass' }));
    const text = `${JSON.stringify({ schema_version: 1, cases })}\n`;
    const dir = join(w.store.dir, 'tests', tid);
    fast.outside(() => {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(join(dir, 'cases.json'), text, { mode: 0o600 });
    });
    const base1 = { id: tid, dir, cases_sha256: sha(text), case_files: [] };
    if (!bad.length) return { outcome: 'pass', tests: { total: 3, passed: 3, failed: 0, errors: 0, skipped: 0 }, ...base1 };
    return { outcome: 'fail', tests: { total: 3, passed: 2, failed: 1, errors: 0, skipped: 0 }, failing: bad.map((x) => ({ id: `tests/Unit/U${num(x.ticket)}Test.php::${x.tests}`, name: x.tests, kind: 'assertion', message: x.tests })), ...base1, name };
  };
}

// The proof run: the same tests, and now and then one that fails for no reason (F312).
function gateRun(w, testRun, asked) {
  return async (o) => {
    const ticket = ALL.find((t) => String(o.gate?.branch).includes(`/${t}-`));
    const { choice } = await asked({ kind: 'gate', ticket });
    const r = await testRun(o);
    if (choice.startsWith('flaky')) return { ...r, outcome: 'fail', tests: { total: 3, passed: 2, failed: 1, errors: 0, skipped: 0 }, failing: [{ id: 'tests/Unit/FlakyTest.php::now and then', name: 'now and then', kind: 'assertion', message: 'it failed this time' }] };
    if (choice === 'docker') return { outcome: 'env-fault', code: 'docker-down', id: r.id, message: 'Docker stopped answering' };
    return r;
  };
}

// One launch: the checks MIRAI's own launch makes that a sequence can trip (the token, the base the
// inputs were read from, your Ctrl-C), then the answer the sequence chose.
async function launch(w, kind, o, { asked, saw }) {
  spendLaunchToken(o.launchToken);
  if (o.signal?.aborted) throw Object.assign(new MiraiError('stopped by you before it started', EXIT.INTERRUPTED), { code: 'interrupted' });
  const { cwd, env } = o;
  const base = snapshot({ cwd, env }).baseSha;
  // An older MIRAI (test/state/fixed.js --before) checks only the base.
  if (!o.still && o.expectBase && base !== o.expectBase) throw Object.assign(new MiraiError(`the integration branch moved (${o.expectBase.slice(0, 12)} → ${base.slice(0, 12)}) since this launch's inputs were read`, EXIT.BLOCKED), { code: 'base-moved', hint: 'run it again' });
  o.still?.({ base });
  const ticket = o.item;
  const red = o.jsonSchema?.properties?.status?.enum?.includes?.('red') === true;
  w.launches += 1;
  const launchId = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${String(w.launches).padStart(8, '0')}`;
  const plan = readOr(planPath(w.store, ticket));
  const planSha = plan === null ? null : contentHash(Buffer.from(plan));
  // Vera's check of a plan (58j, P4), at the plan step or before an overtaken plan's build.
  const label = red ? 'red' : kind === 'judge' ? 'judge' : o.step === 'verify' ? 'check' : kind;
  const say = (choice, more = {}) => saw({ type: 'launch', kind: label, ticket, launchId, plan: planSha, choice, ...more });
  const answer = await asked({ kind: label, ticket, launchId, signal: o.signal ?? null });
  const { choice } = answer;
  // An agent works for minutes.
  fast.advance(3 * 60_000);
  const line = { turns: 3, minutes: 3 };
  const end = (outcome, why, x = {}) => {
    say(choice, { outcome });
    return { outcome, why, launchId, structured: null, text: '', resumed: false, refundable: ['usage-limit', 'env-fault'].includes(outcome), line, ...x };
  };
  if (fast.isDead()) throw new fast.Crash();
  if (o.signal?.aborted) return end('killed', 'stopped by you');
  const ok = (structured, x) => {
    say(choice, { outcome: 'ok', ...x });
    return { outcome: 'ok', why: null, launchId, structured, text: '', resumed: false, refundable: false, line };
  };
  switch (choice) {
    case 'refused': throw refused('its launch folder is over the input cap', 'inputs-over-budget');
    // An error in MIRAI's own code (F351), not a refusal. An answer of its own: the kept sequences name theirs.
    case 'throws': throw new TypeError(PLANNED_ERROR);
    case 'refused-unknown': throw refused('something MIRAI has no name for', `odd-${kind}`);
    case 'red-team-stale': throw refused('the red team is stale (changed: claude_code)', 'redteam-stale');
    case 'timeout': return end('agent-failed', 'it ran longer than its time limit');
    case 'fault': return end('env-fault', 'Claude Code said nothing to check in time', { fault_code: 'launch' });
    case 'usage-limit': return end('usage-limit', 'the five-hour limit', { line: { ...line, limit_window: 'five_hour', resets_at: new Date(fast.nowMs() + 40 * 60_000).toISOString() } });
    case 'nothing': return ok(null);
    default:
  }
  if (label === 'check') {
    // What she opened: the ticket, the plan, and the code file the plan changes; `unread`: not the plan.
    const opened = ['/launch/input/ticket.md', ...(choice === 'unread' ? [] : ['/launch/input/plan.md']), ...codeMapPaths(plan ?? '').map((f) => join(cwd, f))];
    const fault = { problem: 'Nobody can open the new screen.', where: 'plan.md line 1', ...(choice === 'needs' ? { ticket: answer.needs } : {}) };
    const says = { no: "Don't build.", needs: "Don't build yet.", unsure: 'It looks fine.' }[choice] ?? 'Build it.';
    return { ...ok({ verdict: says, faults: /^Don't/.test(says) ? [fault] : [] }, choice === 'needs' ? { needs: answer.needs } : {}), opened };
  }
  // The judge of a disputed finding (F382); `unread`: it opened nothing.
  if (kind === 'judge') {
    const { disputes } = JSON.parse(o.inputs['disputes.json']);
    const ruling = { stands: 'stands', owner: 'owner' }[choice] ?? 'drop';
    return { ...ok({ rulings: disputes.map(({ id }) => ({ id, ruling, why: 'The code there shows it.', concerns: 'none', requirements: 'met' })) }), opened: choice === 'unread' ? [] : ['/launch/input/disputes.json', '/launch/input/ticket.md', '/launch/input/qa-report.md', '/launch/input/review.diff', ...disputes.map((x) => x.finding.file).filter(Boolean).map((p) => join(cwd, p))] };
  }
  if (kind === 'plan') {
    if (choice === 'bad-plan') return ok({ plan: '# no plan at all\n' });
    if (choice !== 'same-plan' || plan === null) w.versions[ticket] = (w.versions[ticket] ?? 0) + 1;
    return ok({ plan: planText(ticket, w.versions[ticket]) });
  }
  if (kind === 'build' || kind === 'fix') {
    const edit = (state, testsSay) => {
      const at = join(cwd, workFile(ticket));
      const put = (path, text) => {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
      };
      // One ticket changes a file every plan's Code map names: its land overtakes the plans that wait.
      // Outside the count of writes, so a crash in an older sequence still falls where it did.
      if (!red && ticket === 'SEQ-2') fast.outside(() => put(join(cwd, 'app/Queries/TeamMembers.php'), `<?php\n// ${ticket}\n`));
      if (red) put(join(cwd, `tests/Feature/S${num(ticket)}Test.php`), `<?php\n// ${ticket}: the red tests\n`);
      else put(at, workText({ ticket, plan: planSha, launch: launchId, state, tests: testsSay }));
      const shared = readOr(join(cwd, SHARED)) ?? '';
      if (/^<<<<<<<|^>>>>>>>/m.test(shared)) put(join(cwd, SHARED), `one\ntwo by ${ticket}, resolved\nthree\n`);
      else if (answer.shared && !red) put(join(cwd, SHARED), shared.replace(/^two.*$/m, `two by ${ticket}`));
    };
    if (choice === 'blocked' || choice === 'needs') {
      // It worked for a while before it stopped.
      edit('unfinished', 'pass');
      return ok({ status: 'blocked', summary: 'Stopped before the end.', blocked_reason: choice === 'needs' ? `it needs ${answer.needs}'s service first` : 'the plan doesn\'t fit the code', ...(choice === 'needs' ? { blocked_kind: 'needs-ticket', needs_ticket: answer.needs } : { blocked_kind: 'other' }) }, { state: 'unfinished', ...(choice === 'needs' ? { needs: answer.needs } : {}) });
    }
    if (red) {
      edit();
      return ok({ status: 'red', summary: 'The red tests and a stub.' });
    }
    const testsSay = choice === 'tests-fail' ? `fail-${w.launches}` : choice === 'same-tests-fail' ? 'fail-the-same' : 'pass';
    edit('done', testsSay);
    const replies = kind === 'fix' && o.jsonSchema?.properties?.replies ? findingsOf(o.inputs).map((id) => (choice === 'dispute' ? { id, outcome: 'disputed', reason: 'the plan asks for exactly this' } : choice === 'not-in-plan' ? { id, outcome: 'disputed', because: 'not-in-plan', reason: 'the plan names no permission for it' } : { id, outcome: 'fixed' })) : null;
    return ok({ status: 'done', summary: `Changed ${workFile(ticket)}.`, tests_run: ['unit: pass'], checks_run: [], ...(replies ? { replies } : {}) }, { state: testsSay === 'pass' ? 'done' : 'tests-fail', work: contentHash(Buffer.from(w.read(workFile(ticket)) ?? '')) });
  }
  const work = { work: contentHash(Buffer.from(w.read(workFile(ticket)) ?? '')), state: parseWork(w.read(workFile(ticket)))?.state ?? null, markers: /^<<<<<<<|^>>>>>>>/m.test(w.read(SHARED) ?? '') };
  if (kind === 'review') {
    if (choice === 'bad-verdict') return ok({ verdict: 'maybe' }, work);
    if (choice === 'changes') return ok({ verdict: 'changes', findings: [{ id: 'F1', severity: 'blocking', category: 'correctness', file: workFile(ticket), line: 3, symbol: `launch${w.launches}`, basis: { kind: 'ac', ref: `AC-${ticket}.1` }, claim: `The slice misses case ${w.launches}.` }] }, { ...work, verdict: 'changes' });
    return ok({ verdict: 'pass', findings: [] }, { ...work, verdict: 'pass' });
  }
  // QA: her evidence is a test run of this launch's.
  const tid = `t-20261224-090000-${String(w.launches).padStart(6, '0')}`;
  fast.outside(() => {
    const dir = join(w.store.dir, 'tests', tid);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(dir, 'result.json'), JSON.stringify({ id: tid, launch_id: launchId, kind: 'level', name: 'unit', outcome: 'pass', output: { tail: 'ok' } }), { mode: 0o600 });
  });
  const proof = [{ kind: 'test', ref: tid }];
  const acs = [1, 2].map((i) => ({ ac: `AC-${ticket}.${i}`, surface: 'internal', result: 'pass', evidence: proof }));
  if (choice === 'bad-verdict') return ok({ verdict: 'pass', acs: [], issues: [] }, work);
  if (choice === 'changes') {
    acs[1].result = 'fail';
    return ok({ verdict: 'fail', acs, issues: [{ id: 'I1', title: `Case ${w.launches} is wrong`, category: 'functional', severity: 'medium', ac: `AC-${ticket}.2`, description: 'It shows the old value.', steps: ['Open it'], evidence: proof }] }, { ...work, verdict: 'fail' });
  }
  if (choice === 'unclear') {
    Object.assign(acs[1], { result: 'inconclusive', evidence: [], cause: 'needs-command', proposal: 'add a command that seeds the data' });
    return ok({ verdict: 'inconclusive', acs, issues: [] }, { ...work, verdict: 'inconclusive' });
  }
  return ok({ verdict: 'pass', acs, issues: [] }, { ...work, verdict: 'pass' });
}
export const PLANNED_ERROR = 'a planned error in a step';
const refused = (message, code) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code });
const readOr = (p) => {
  try {
    return fast.raw.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};
const findingsOf = (inputs) => {
  try {
    return JSON.parse(inputs['findings.json']).findings.map((f) => f.id);
  } catch {
    return [];
  }
};
