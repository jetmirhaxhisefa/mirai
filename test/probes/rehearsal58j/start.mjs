// start.mjs <work> [by-hand]
//   Between Jet's last approval and the run: is everything the run needs on the integration branch, and did
//   MIRAI bring it there alone?
//   1. The set: every document MIRAI published, and every one in the initiative's folder, is on the host's
//      integration branch with the same bytes, brought by MIRAI's own docs merge and nothing else (F236).
//   2. The context files: the last approval may make or change .mirai/context/journeys.md, and a change to
//      business.md is approved with the brief. MIRAI's docs merge carries neither; it only says "commit it". Whether it should bring them there itself is an open question to Jet. Until then this
//      is a MANUAL STEP BEFORE THE START: this script says so and stops. `by-hand` does it and writes it down;
//      the verdict shows it.
//   Then results/start.json, which run.mjs asks for.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { SAMPLE_SSH, WT, openHome } from './config.mjs';
import { sshPush } from '../rehearsal-r7/lib.mjs';
import { logAction, readActions } from './proc.mjs';

// Pure. `published`, `local`: [{ path, hash }]; `there`: { path: hash } on the host; `merge`: the docs merge's
// commit, or null; `commits`: what the integration branch got since the home was made, first parents only.
export function setLands({ published, local, there, merge, commits, ours = [] }) {
  const want = new Map([...local, ...published].map((f) => [f.path, f.hash]));
  const missing = [...want.keys()].filter((p) => there[p] === undefined);
  const different = [...want].filter(([p, h]) => there[p] !== undefined && there[p] !== h).map(([p]) => p);
  const strangers = commits.filter((c) => c !== merge && !ours.includes(c));
  const problems = [
    ...(published.length ? [] : ['MIRAI published nothing']),
    ...(merge ? [] : ['MIRAI has not merged the documents']),
    ...(missing.length ? [`not on the integration branch: ${missing.join(', ')}`] : []),
    ...(different.length ? [`other bytes on the integration branch: ${different.join(', ')}`] : []),
    ...(strangers.length ? [`commits that MIRAI's docs merge didn't make: ${strangers.map((c) => c.slice(0, 12)).join(', ')}`] : []),
  ];
  return { ok: !problems.length, files: want.size, missing, different, strangers, problems };
}
// What the last approval left for a hand: `git status --porcelain` lines → paths. `other`: anything that isn't
// a context file or what MIRAI renders from one; that is never committed here.
export function leftForAHand(status) {
  const paths = status.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
  const mine = (p) => /^\.mirai\/context\//.test(p) || /^\.claude\/skills\//.test(p) || p === '.mirai/mirai.lock';
  return { context: paths.filter(mine), other: paths.filter((p) => !mine(p)) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const { work, meta } = openHome(args);
  const root = join(work, 'repo');
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const genv = { PATH: env.PATH, HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
  const raw = (a) => spawnSync('/usr/bin/git', a, { cwd: root, env: genv, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const git = (...a) => { const r = raw(a); if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout; };
  const freeze = JSON.parse(readFileSync(join(work, 'results', 'freeze.json'), 'utf8'));
  const { storeOf } = await import('./world.mjs');
  const { readLogs } = await import('./count.mjs');
  const { contentHash } = await import(`${WT}/src/sign/sign.js`);
  const { journal } = readLogs((await storeOf(work)).store.dir);
  const byHand = () => readActions(work).filter((a) => a.why === 'by hand before the start');
  const host = () => { git('fetch', '-q', 'origin', `+refs/heads/${meta.branch}:refs/remotes/origin/${meta.branch}`); return git('rev-parse', `refs/remotes/origin/${meta.branch}`).trim(); };

  // Context files that aren't on the integration branch as they are here, committed on the docs branch or not.
  const contextLeft = (tip) => {
    const here = join(root, '.mirai', 'context');
    return (existsSync(here) ? readdirSync(here) : []).filter((n) => n.endsWith('.md')).map((n) => `.mirai/context/${n}`).filter((p) => {
      const r = spawnSync('/usr/bin/git', ['cat-file', 'blob', `${tip}:${p}`], { cwd: root, env: genv, maxBuffer: 16 * 1024 * 1024 });
      return r.status !== 0 || !r.stdout.equals(readFileSync(join(root, p)));
    });
  };
  const leftNow = (tip) => { const l = leftForAHand(git('status', '--porcelain', '-uall')); return { ...l, context: [...new Set([...l.context, ...contextLeft(tip)])].sort() }; };

  if (args[1] === 'by-hand') {
    const tip = host();
    const left = leftNow(tip);
    if (!left.context.length) throw new Error('nothing is left for a hand');
    if (left.other.length) throw new Error(`other changes than the context files: ${left.other.join(', ')}; look at them first`);
    // Only what Jet approved, byte for byte: each context file has his own line in the journal.
    const bytes = Object.fromEntries(left.context.map((p) => [p, readFileSync(join(root, p))]));
    const unsigned = left.context.filter((p) => p.startsWith('.mirai/context/') && !journal.some((e) => e.type === 'approval' && e.by === 'human' && e.path === p && e.decision !== 'rejected' && e.content_hash === contentHash(bytes[p])));
    if (unsigned.length) throw new Error(`Jet never approved ${unsigned.join(', ')} as it is now: nothing committed`);
    for (const [p, b] of Object.entries(bytes)) { const keep = join(work, 'results', 'by-hand', p); mkdirSync(dirname(keep), { recursive: true }); writeFileSync(keep, b); }
    const start = new Date().toISOString();
    git('stash', 'push', '-q', '--include-untracked'); // kept by git, and the copies are in results/by-hand
    git('switch', '-q', meta.branch);
    git('merge', '-q', '--ff-only', tip);
    for (const [p, b] of Object.entries(bytes)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), b); }
    git('add', '--', ...left.context);
    git('commit', '-qm', 'The context files Jet approved with the epic');
    sshPush(work, 'HEAD', { url: SAMPLE_SSH, branch: meta.branch });
    logAction(work, { kind: 'terminal', why: 'by hand before the start', command: `git commit and push: ${left.context.join(', ')}`, commit: git('rev-parse', 'HEAD').trim(), start, end: new Date().toISOString(), code: 0 });
    console.log(`done by hand, and written down: ${left.context.join(', ')}`);
  }

  const initiative = freeze.epic_path.split('/').at(-2);
  const dir = join(root, 'docs', 'mirai', initiative);
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const tip = host();
  const pub = journal.filter((e) => e.type === 'docs_published' && e.item === initiative).sort((a, b) => a.seq - b.seq).at(-1);
  const merged = pub ? journal.find((e) => e.type === 'docs_merged' && e.item === initiative && e.number === pub.number) : null;
  const published = (pub?.files ?? []).map((f) => ({ path: f.path, hash: f.content_hash }));
  const local = existsSync(dir) ? walk(dir).map((p) => ({ path: relative(root, p), hash: contentHash(readFileSync(p)) })) : [];
  const there = {};
  for (const p of new Set([...published, ...local].map((f) => f.path))) {
    const r = spawnSync('/usr/bin/git', ['cat-file', 'blob', `${tip}:${p}`], { cwd: root, env: genv, maxBuffer: 64 * 1024 * 1024 });
    if (r.status === 0) there[p] = contentHash(r.stdout);
  }
  const from = JSON.parse(readFileSync(join(work, 'results', 'setup.json'), 'utf8')).head;
  const commits = git('rev-list', '--first-parent', `${from}..${tip}`).split('\n').filter(Boolean);
  const set = setLands({ published, local, there, merge: merged?.merge_sha ?? null, commits, ours: byHand().map((a) => a.commit) });
  const left = leftNow(tip);
  console.log(set.ok ? `ok  the whole set (${set.files} files) reached ${meta.branch} by MIRAI's own merge` : `NOT the set: ${set.problems.join('; ')}`);
  if (left.context.length) console.log(`MANUAL STEP BEFORE THE START: MIRAI left ${left.context.join(', ')} to commit and push by hand. To do it, and have it written down: node ${process.argv[1]} ${work} by-hand`);
  if (left.other.length) console.log(`NOT clean: ${left.other.join(', ')}`);
  const ok = set.ok && !left.context.length && !left.other.length;
  writeFileSync(join(work, 'results', 'start.json'), `${JSON.stringify({ ok, at: new Date().toISOString(), tip, set, left, by_hand: byHand().map((a) => a.command) }, null, 2)}\n`);
  console.log(ok ? `ready for the run${byHand().length ? `, after ${byHand().length} step(s) by hand` : ', with nothing done by hand'}` : 'not ready');
  process.exitCode = ok ? 0 : 1;
}
