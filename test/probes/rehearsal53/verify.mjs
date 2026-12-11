// verify.mjs <work> [a|b]: what the rehearsal checks from the outside, for one laptop: every landed
// line verifies (machine-signed, with a committed .machine.pub), each epic's chain as this laptop
// sees it, each land's parent and merge, and that every epic tip the journal names is still an
// ancestor of the host's tip (nothing on the host's epic branches was ever rewritten).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = process.argv[2];
const side = process.argv[3] ?? 'a';
const base = side === 'a' ? work : join(work, side);
const env = JSON.parse(readFileSync(join(base, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const cwd = join(base, 'repo');
const bare = join(work, 'host.git');
const hostGit = (...a) => { try { return execFileSync('/usr/bin/git', ['--git-dir', bare, ...a], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; } };
const { openStore } = await import(`${WT}/src/store/home.js`);
const { branchKeys } = await import(`${WT}/src/sign/keys.js`);
const { readJournal } = await import(`${WT}/src/store/journal.js`);
const { epicChain } = await import(`${WT}/src/epic/chain.js`);
const { ticketStart } = await import(`${WT}/src/store/branch-record.js`);
const { snapshot } = await import(`${WT}/src/trust/snapshot.js`);
const { fetchHostIntegration } = await import(`${WT}/src/store/git.js`);
const store = openStore({ cwd, env });
const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
const events = readJournal(store, { keys }).events; // throws on a line that doesn't verify
const trust = snapshot({ cwd, env });
console.log(`[${side}] journal: ${events.length} lines, all verified; machine keys on main: ${[...(keys instanceof Map ? keys : new Map(Object.entries(keys)))].filter(([, k]) => k.kind === 'machine').map(([id]) => id).join(', ')}`);
for (const l of events.filter((e) => e.type === 'landed')) {
  const m = events.find((e) => e.type === 'mr_merged' && e.ticket === l.ticket && e.head === l.head && e.target === 'epic');
  const parents = m ? hostGit('rev-list', '--parents', '-n', '1', m.merge_sha)?.split(' ').slice(1) : null;
  console.log(`[${side}] landed ${l.ticket} by ${l.by} (key ${l.signature?.key_id}): head ${l.head.slice(0, 7)} parent ${l.parent.slice(0, 7)}; merge ${m?.merge_sha?.slice(0, 7)} parents ${parents?.map((p) => p.slice(0, 7)).join(' ')} ${parents && parents[0] === l.parent && parents[1] === l.head ? 'ok' : 'MISMATCH'}`);
}
for (const epic of [...new Set(events.filter((e) => e.epic && ['landed', 'epic_synced'].includes(e.type)).map((e) => e.epic))]) {
  const branch = `epic/${epic}`;
  const tip = hostGit('rev-parse', branch);
  if (!tip) { console.log(`[${side}] ${branch}: not on the host (merged and deleted?)`); continue; }
  execFileSync('/usr/bin/git', ['-C', cwd, 'fetch', '-q', bare, `+refs/heads/${branch}:refs/remotes/origin/${branch}`], { env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' } });
  fetchHostIntegration(store.checkout, { pushUrl: bare }, store.branch, store.gitEnv);
  const proven = (t, head) => ticketStart({ root: store.checkout, env: store.gitEnv, ticket: t, head, keys, repoId: store.repoId, integration: trust.baseSha }).base;
  const c = epicChain({ store, epic, branch, keys, ref: `refs/remotes/origin/${branch}`, integration: trust.baseSha, events, proven });
  const named = events.filter((e) => e.epic === epic).flatMap((e) => [e.parent, e.merge_sha, e.from]).filter(Boolean);
  const rewritten = named.filter((s) => hostGit('cat-file', '-e', s) !== null && hostGit('merge-base', '--is-ancestor', s, tip) === null);
  console.log(`[${side}] ${branch} at ${tip.slice(0, 7)}: chain ${c.ok ? `ok (${c.checked} commits)` : `FOREIGN ${JSON.stringify(c.foreign)}`} (proofs stood in); ${named.length} tips the journal names, ${rewritten.length ? `NOT ancestors: ${rewritten.join(', ')}` : 'all ancestors of the host tip (no rewrite)'}`);
}
