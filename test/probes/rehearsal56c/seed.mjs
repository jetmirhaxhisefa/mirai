// seed.mjs <work> R1|R2: R7's own documents for the scenario (config.mjs SEEDS), read from GitHub's
// sample app at their pinned commits (a shallow fetch into a throw-away repo, read only), committed
// on the probe's integration branch, and approved in a pty as written, upstream first (Vera's pass
// stood in, as 55's and 53's rehearsals do). No launch, no token. Run before publish.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SAMPLE_SSH, SEEDS } from './config.mjs';
import { probeHomes } from '../rehearsal-r7/token.mjs';

const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const R7 = join(HERE, '..', 'rehearsal-r7');

// The approval order (pure; tested): brief, PRD, tech note, epic, then tickets; an interview isn't
// approved (it is the brief's source). `docs`: [{ path, id, type }].
export function approvalOrder(docs) {
  const rank = { brief: 0, prd: 1, 'tech-note': 2, epic: 3, story: 4, bug: 4, task: 4, spike: 4 };
  return docs.filter((d) => d.id && Object.hasOwn(rank, d.type)).sort((a, b) => rank[a.type] - rank[b.type] || a.path.localeCompare(b.path));
}
export const frontField = (text, key) => new RegExp(`^${key}:\\s*"?([^"\\n]+?)"?\\s*$`, 'm').exec(String(text).split(/^---\s*$/m)[1] ?? '')?.[1] ?? null;

if (import.meta.url === `file://${process.argv[1]}`) {
  const [work] = probeHomes(process.argv.slice(2, 3));
  const scenario = process.argv[3];
  const seed = SEEDS[scenario];
  if (!seed) throw new Error('usage: seed.mjs <work> R1|R2');
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const root = join(work, 'repo');
  const gitEnv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString().trim();
  // R7's documents, read only: a shallow fetch with your own SSH agent into a throw-away repo.
  const tmp = mkdtempSync(join(env.TMPDIR, 'seed-'));
  try {
    execFileSync('/usr/bin/git', ['init', '-q', tmp]);
    execFileSync('/usr/bin/git', ['-C', tmp, 'fetch', '-q', '--depth', '1', SAMPLE_SSH, seed.ref], { env: process.env });
    const at = execFileSync('/usr/bin/git', ['-C', tmp, 'rev-parse', 'FETCH_HEAD']).toString().trim();
    if (at !== seed.commit) throw new Error(`${seed.ref} is at ${at}, not the pinned ${seed.commit}: ask before seeding from another commit`);
    const wanted = seed.epic ? [seed.dir] : seed.tickets.map((t) => `${seed.dir}/${t}.md`);
    const files = execFileSync('/usr/bin/git', ['-C', tmp, 'ls-tree', '-r', '--name-only', 'FETCH_HEAD', '--', ...wanted]).toString().split('\n').filter(Boolean);
    // A lone ticket's upstream interview comes with it (its `upstream`).
    if (!seed.epic) {
      for (const t of seed.tickets) {
        const text = execFileSync('/usr/bin/git', ['-C', tmp, 'show', `FETCH_HEAD:${seed.dir}/${t}.md`]).toString();
        for (const up of (frontField(text, 'upstream') ?? '').replace(/[[\]]/g, '').split(',').map((x) => x.trim()).filter(Boolean)) {
          const slug = up.replace(/-interview$/, '');
          const p = `docs/mirai/${slug}/interview.md`;
          if (execFileSync('/usr/bin/git', ['-C', tmp, 'ls-tree', '--name-only', 'FETCH_HEAD', '--', p]).toString().trim()) files.push(p);
        }
      }
    }
    for (const f of files) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), execFileSync('/usr/bin/git', ['-C', tmp, 'show', `FETCH_HEAD:${f}`]));
    }
    git('add', '--', ...files);
    if (git('diff', '--cached', '--name-only')) git('commit', '-qm', `rehearsal (56c ${scenario}): R7's documents from ${seed.ref} at ${seed.commit.slice(0, 7)}`);
    const docs = files.map((path) => {
      const text = readFileSync(join(root, path), 'utf8');
      return { path, id: frontField(text, 'id'), type: frontField(text, 'type') === 'story' && frontField(text, 'ticket_type') === 'Bug' ? 'bug' : frontField(text, 'type') };
    });
    const { passVera } = await import('../../helpers/vera.js');
    const { passReader } = await import('../../helpers/reader.js');
    const { tokenPath } = await import('../../../src/sign/token.js');
    for (const d of approvalOrder(docs)) {
      // Vera's pass stands in for every document she checks (a ticket in an epic is left to approval);
      // the reader test's too, for a summary (brief, PRD, tech note: a fake reader, no model). Its
      // stand-in token is removed at once: the real copy is Jet's (token.mjs).
      if (['brief', 'prd', 'tech-note', 'epic'].includes(d.type)) {
        const had = existsSync(tokenPath(env));
        try {
          await passReader({ root, env }, d.path);
        } catch (err) {
          if (!/summary|reader/i.test(String(err.message))) console.log(`note: no reader test for ${d.path}: ${String(err.message).slice(0, 160)}`);
        } finally {
          if (!had && existsSync(tokenPath(env))) rmSync(tokenPath(env));
        }
      }
      try {
        passVera({ root, env }, d.path);
      } catch {
        // a document she doesn't check
      }
      const r = spawnSync('python3', [join(R7, 'term.py'), work, `approve-${d.id}`, '--rule', '\\[a/e/r(/t)?\\] ?$=>a', '--rule', 'approved / rejected\\? \\[a/r\\] ?$=>a', '--rule', 'reason \\(optional, one line\\): ?$=>', '--rule', 'type (\\S+) to confirm: ?$=>\\1', '--rule', 'now\\? \\[y/N\\] ?$=>n', '--rule', 'now\\? \\[Y/n\\] ?$=>n', '--', 'approve', d.id, '--file', d.path], { encoding: 'utf8', env: { ...process.env, TAILN: '4' } });
      if (!/\[exit 0,/.test(r.stdout ?? '')) throw new Error(`approve ${d.id}: ${String(r.stdout ?? '').slice(-800)}`);
      console.log(`approved ${d.id} (${d.path})`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
