// start.mjs <work> [anyway "<what was done by hand>"]
//   Between Jet's last approval and the run: is everything the run needs on the integration branch, and did
//   MIRAI bring it there alone?
//   1. The set: every document MIRAI published, and every one in the initiative's folder, is on the host's
//      integration branch with the same bytes, brought by MIRAI's own docs merge and nothing else (F236).
//   2. The context files Jet approved with this epic (journeys.md, business.md) are there as he signed them:
//      MIRAI publishes and merges those two itself (58j).
//   3. Nothing is left uncommitted in the checkout.
//   4. The integration branch here is one the run starts from: as the host's, or strictly behind it (the run
//      brings it up to date itself, and records its baseline, from whichever branch the checkout is on).
//   Anything else is a finding: write it down before you touch it. Then results/start.json, which run.mjs asks
//   for. `anyway`, only in the trial: goes on after a hand helped, and the verdict names what it did.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { WT, mode, openHome } from './config.mjs';
import { logAction, readActions } from './proc.mjs';

// Pure. `published`, `local`: [{ path, hash }]; `there`: { path: hash } on the host; `merge`: the docs merge's
// commit, or null; `commits`: what the integration branch got since the home was made, first parents only.
export function setLands({ published, local, there, merge, commits }) {
  const want = new Map([...local, ...published].map((f) => [f.path, f.hash]));
  const missing = [...want.keys()].filter((p) => there[p] === undefined);
  const different = [...want].filter(([p, h]) => there[p] !== undefined && there[p] !== h).map(([p]) => p);
  const strangers = commits.filter((c) => c !== merge);
  const problems = [
    ...(published.length ? [] : ['MIRAI published nothing']),
    ...(merge ? [] : ['MIRAI has not merged the documents']),
    ...(missing.length ? [`not on the integration branch: ${missing.join(', ')}`] : []),
    ...(different.length ? [`other bytes on the integration branch: ${different.join(', ')}`] : []),
    ...(strangers.length ? [`commits that MIRAI's docs merge didn't make: ${strangers.map((c) => c.slice(0, 12)).join(', ')}`] : []),
  ];
  return { ok: !problems.length, files: want.size, missing, different, strangers, problems };
}
// Pure. The integration branch here against the host's: `ahead` and `behind`, commits; null: no such branch.
export function localStart({ branch, ahead, behind }) {
  if (ahead === null || behind === null) return { ok: false, words: `there is no ${branch} in the checkout` };
  if (ahead) return { ok: false, words: `${branch} in the checkout has ${ahead} commit(s) the host doesn't${behind ? `, and is ${behind} behind` : ''}: the run refuses that` };
  return { ok: true, words: behind ? `${branch} in the checkout is ${behind} commit(s) behind: the run brings it up to date itself` : `${branch} in the checkout is the host's` };
}
// The context files Jet signed with a document of `folder`: [{ path, hash }], the last line per path.
export function signedContext(events, folder) {
  const last = new Map();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) if (e.type === 'approval' && e.by === 'human' && e.kind === 'context' && typeof e.proposal === 'string') last.set(e.path, e);
  return [...last.values()].filter((e) => e.decision !== 'rejected' && dirname(e.proposal) === folder).map((e) => ({ path: e.path, hash: e.content_hash }));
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
  const host = () => { git('fetch', '-q', 'origin', `+refs/heads/${meta.branch}:refs/remotes/origin/${meta.branch}`); return git('rev-parse', `refs/remotes/origin/${meta.branch}`).trim(); };

  const initiative = freeze.epic_path.split('/').at(-2);
  const dir = join(root, 'docs', 'mirai', initiative);
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const tip = host();
  const pub = journal.filter((e) => e.type === 'docs_published' && e.item === initiative).sort((a, b) => a.seq - b.seq).at(-1);
  const merged = pub ? journal.find((e) => e.type === 'docs_merged' && e.item === initiative && e.number === pub.number) : null;
  const context = signedContext(journal, `docs/mirai/${initiative}`);
  const published = (pub?.files ?? []).map((f) => ({ path: f.path, hash: f.content_hash }));
  const local = existsSync(dir) ? walk(dir).map((p) => ({ path: relative(root, p), hash: contentHash(readFileSync(p)) })) : [];
  const there = {};
  for (const p of new Set([...published, ...local, ...context].map((f) => f.path))) {
    const r = spawnSync('/usr/bin/git', ['cat-file', 'blob', `${tip}:${p}`], { cwd: root, env: genv, maxBuffer: 64 * 1024 * 1024 });
    if (r.status === 0) there[p] = contentHash(r.stdout);
  }
  const from = JSON.parse(readFileSync(join(work, 'results', 'setup.json'), 'utf8')).head;
  const commits = git('rev-list', '--first-parent', `${from}..${tip}`).split('\n').filter(Boolean);
  const set = setLands({ published, local: [...local, ...context], there, merge: merged?.merge_sha ?? null, commits });
  const left = git('status', '--porcelain', '-uall').split('\n').filter(Boolean);
  console.log(set.ok ? `ok  the whole set (${set.files} files${context.length ? `, with ${context.map((c) => c.path).join(' and ')}` : ''}) reached ${meta.branch} by MIRAI's own merge` : `NOT the set: ${set.problems.join('; ')}`);
  console.log(left.length ? `NOT clean: ${left.join(', ')}` : 'ok  nothing is left uncommitted');
  const count = (range) => { const r = raw(['rev-list', '--count', range]); return r.status === 0 ? Number(r.stdout) : null; };
  const mine = `refs/heads/${meta.branch}`;
  const here = localStart({ branch: meta.branch, ahead: count(`${tip}..${mine}`), behind: count(`${mine}..${tip}`) });
  console.log(`${here.ok ? 'ok ' : 'NOT startable:'} ${here.words}`);
  const hand = args[1] === 'anyway' ? args[2] : null;
  if (args[1] === 'anyway' && (mode().name !== 'trial' || !hand)) throw new Error('anyway "<what was done by hand>" is for the trial only');
  if (hand) logAction(work, { kind: 'by-hand', what: hand, at: new Date().toISOString() });
  const by_hand = readActions(work).filter((a) => a.kind === 'by-hand').map((a) => a.what);
  const ok = (set.ok && !left.length && here.ok) || Boolean(hand);
  writeFileSync(join(work, 'results', 'start.json'), `${JSON.stringify({ ok, at: new Date().toISOString(), tip, set, local: here, context: context.map((c) => c.path), left, by_hand }, null, 2)}\n`);
  console.log(!ok ? 'not ready: this is a finding. Write it down before you touch anything' : by_hand.length ? `ready, but a hand helped: ${by_hand.join('; ')}` : 'ready for the run, with nothing done by hand');
  process.exitCode = ok ? 0 : 1;
}
