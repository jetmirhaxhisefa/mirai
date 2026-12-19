// Unit 56d J2's helpers (56b's): a mirai command in a pty (run.py), git in the probe repo, the stand-in
// claude's answers and what each launch was given (<work>/fake/cap).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
export const HERE = new URL('.', import.meta.url).pathname;
export const WT = new URL('../../../..', import.meta.url).pathname.replace(/\/$/, '');
export function probe(work) {
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  process.env.TMPDIR = env.TMPDIR;
  const root = join(work, 'repo');
  const bare = join(work, 'host.git');
  const gitEnv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString().trim();
  const host = (...a) => execFileSync('/usr/bin/git', a, { cwd: bare, env: gitEnv }).toString().trim();
  // A mirai command in a real terminal; `answers`: ['regex=>text', ...]. Returns { code, text }.
  const mirai = (label, args, answers = [], extraEnv = {}) => {
    const r = spawnSync('python3', [join(HERE, 'run.py'), work, label, ...answers.flatMap((a) => ['--answer', a]), '--', ...args], { encoding: 'utf8', env: { ...process.env, TAILN: '60', ...extraEnv } });
    const code = Number(/\[exit (-?\d+),/.exec(r.stdout)?.[1] ?? -1);
    const text = readFileSync(join(work, 'log', `${label}.txt`), 'utf8');
    console.log(`$ mirai ${args.join(' ')}  → exit ${code}`);
    return { code, text, tail: r.stdout };
  };
  const seed = (scenario) => {
    const r = spawnSync(process.execPath, [join(HERE, 'seed.mjs'), work, scenario], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`seed ${scenario}: ${r.stderr}${r.stdout}`);
    console.log(r.stdout.trim());
  };
  // Every launch's capture, in order: [{ k, step, ticket, index, files, prompt }].
  const captures = () => {
    const dir = join(work, 'fake', 'cap');
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => f.endsWith('.prompt')).sort().map((f) => {
      const [, k, step, ticket] = /^(\d+)-([a-z]+)-(.*)$/.exec(f.replace(/\.prompt$/, ''));
      const base = join(dir, f.replace(/\.prompt$/, ''));
      return { k, step, ticket, prompt: readFileSync(`${base}.prompt`, 'utf8'), index: existsSync(`${base}.index.json`) ? JSON.parse(readFileSync(`${base}.index.json`, 'utf8')) : null, files: existsSync(`${base}.files`) ? readFileSync(`${base}.files`, 'utf8').split('\n').filter(Boolean) : [] };
    });
  };
  const answer = (name, text) => writeFileSync(join(work, 'fake', name), text);
  const result = (structured) => `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: structured })}\n`;
  return { work, env, root, bare, git, host, mirai, seed, captures, answer, result };
}
// The plan gate's answers in the pty (the approve command shows the plan, then asks).
export const APPROVE = (id) => ['\\[[a-zA-Z/]+\\] ?$=>a', `type ${id} to confirm: ?$=>${id}`];
export const check = (results, name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`);
};
