import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { createPrompter, requireTty } from '../tty.js';
import { confirmByTyping } from '../human-move.js';
import { verifyMr } from '../../ci/verify.js';
import { repoIdAt, trustedAt } from '../../ci/base.js';
import { ciSetup } from '../../ci/setup.js';
import { ciTests } from '../../ci/tests.js';
import { PACKAGE_ROOT } from '../../install/parts.js';
import { sha256 } from '../../install/lock.js';
import { decisionSigner } from '../../sign/signer.js';
import { openStore } from '../../store/home.js';
import { remotes, topLevel } from '../../store/git.js';
import { plain } from '../../status/text.js';
import { hostWords, wordsFor } from '../../ship/words.js';

// mirai ci verify | setup | tests (unit 54; docs/ci.md).
// - `verify` (54-2): the CI check, run by the launcher (GitHub) or the job (GitLab) from the
//   integration branch's framework copy: `--base <sha> --target <branch>:<sha> --head [<branch>:]<sha>`.
//   Exit 0 green, 1 red, 2 a usage or setup error (the host shows it as a host error, 54-51). One line
//   per finding (the rule, the commit or file, the hint); `--json` for scripts; `--annotate github`
//   or `gitlab` adds the lines the host's reader takes (54-51, 54-57). It refuses to run when the
//   running framework copy isn't the one `base`'s lock lists. Reads git objects only.
// - `setup` (54-19, 54-54): writes the launcher or the GitLab job, its lock entry and your signed CI
//   record on a branch, pushes it and opens an MR into the integration branch (never a direct push).
//   In your terminal (your key signs).
// - `tests` (54-35, 54-36): the optional test job's runner.
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,250}$/;

function refArg(value, name, { branchRequired }) {
  if (typeof value !== 'string') throw new UsageError(`--${name} is required`, 'see: mirai ci --help');
  const i = value.lastIndexOf(':');
  const branch = i === -1 ? null : value.slice(0, i);
  const sha = i === -1 ? value : value.slice(i + 1);
  if (!SHA.test(sha) || (branchRequired && !branch) || (branch !== null && !BRANCH.test(branch))) throw new UsageError(`--${name} is ${branchRequired ? '<branch>:<sha>' : '[<branch>:]<sha>'}`, 'see: mirai ci --help');
  return { branch, sha };
}

// 54-2: the running framework copy must be the one `base`'s lock lists, file by file.
export function frameworkProblem(lock, packageRoot = PACKAGE_ROOT) {
  const bad = [];
  for (const [path, e] of lock.files) {
    if (e.mark !== 'framework' || !path.startsWith('.mirai/framework/')) continue;
    let bytes = null;
    try {
      bytes = readFileSync(join(packageRoot, path.slice('.mirai/framework/'.length)));
    } catch {
      bytes = null;
    }
    if (!bytes || sha256(bytes) !== e.sha256) bad.push(path);
  }
  return bad.length ? `the running MIRAI isn't the framework copy the integration branch's lock lists (${bad.slice(0, 3).join(', ')}${bad.length > 3 ? `, ${bad.length - 3} more` : ''})` : null;
}

const oneLine = (s) => plain(String(s ?? '')).replace(/[\r\n]+/g, ' ').slice(0, 400);
const ghEscape = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

export function resultLines(r) {
  const lines = [];
  lines.push(`mirai-verify: ${r.outcome} (${r.kind ?? 'not sorted'}) base ${String(r.base).slice(0, 12)}, head ${String(r.head).slice(0, 12)}, MIRAI ${r.verifier?.version ?? '?'} lock ${r.verifier?.lock ?? '?'}`);
  for (const f of r.findings) lines.push(`  red ${f.rule}: ${oneLine(f.why)}${f.file ? ` [${f.file}]` : ''}${f.hint ? `\n      ${oneLine(f.hint)}` : ''}`);
  for (const w of r.warnings ?? []) lines.push(`  warning ${w.rule}: ${oneLine(w.why)}`);
  for (const k of r.keys?.added ?? []) lines.push(`  adds ${k.kind === 'machine' ? 'machine key' : 'key'} ${oneLine(k.label)} (${k.keyId})`);
  for (const k of r.keys?.revoked ?? []) lines.push(`  revokes key ${k.keyId} (${k.reason})`);
  for (const t of r.tickets ?? []) lines.push(`  ${t.ticket}: ${t.outcome}`);
  if (r.protected?.length) lines.push(`  protected paths the tickets changed: ${r.protected.slice(0, 10).join(', ')}`);
  for (const n of r.notes ?? []) lines.push(`  ${oneLine(n)}`);
  return lines;
}

export default {
  name: 'ci',
  summary: 'The CI check (mirai-verify), its setup on GitHub or GitLab, and the optional test job',
  usage: 'mirai ci verify --base <sha> --target <branch>:<sha> --head [<branch>:]<sha> [--json] | mirai ci setup [--tests] | mirai ci tests --base <sha> --head <sha>',
  positionals: { min: 1, max: 1 },
  options: {
    base: { type: 'string', description: 'verify, tests: the integration branch\'s commit (everything trusted comes from it)' },
    target: { type: 'string', description: 'verify: the target branch and its commit, <branch>:<sha>' },
    head: { type: 'string', description: 'verify, tests: the head commit, [<branch>:]<sha>' },
    json: { type: 'boolean', description: 'verify: the result as JSON' },
    'launcher-at': { type: 'string', description: 'verify: the default branch\'s ref, to check the launcher there (GitHub)' },
    annotate: { type: 'string', description: 'verify: github or gitlab: the lines the host\'s reader takes' },
    summary: { type: 'string', description: 'verify: a file to append the job summary to (GitHub\'s step summary)' },
    'remote-url': { type: 'string', description: 'verify: the repo\'s URL, when origin isn\'t it (the repo id)' },
    tests: { type: 'boolean', description: 'setup: the optional test job too (54-35)' },
  },
  async run(args, io) {
    const [action] = args.positionals;
    const v = args.values;
    if (action === 'verify') {
      if (v.annotate !== undefined && !['github', 'gitlab'].includes(v.annotate)) throw new UsageError('--annotate is github or gitlab', 'see: mirai ci --help');
      const base = v.base;
      if (!SHA.test(base ?? '')) throw new UsageError('--base is the integration branch\'s commit (a full sha)', 'see: mirai ci --help');
      const target = refArg(v.target, 'target', { branchRequired: true });
      const head = refArg(v.head, 'head', { branchRequired: false });
      const root = topLevel(io.cwd);
      if (!root) throw new UsageError('run it inside the repo', 'the job runs it in its clone');
      const env = Object.freeze({ PATH: io.env.PATH, HOME: io.env.HOME });
      let trusted;
      try {
        trusted = trustedAt({ root, env, base });
      } catch (err) {
        io.stderr.write(`mirai-verify can't run: ${oneLine(err.message)}\n`);
        return 2;
      }
      const fw = frameworkProblem(trusted.lock, io.packageRoot ?? PACKAGE_ROOT);
      if (fw) {
        io.stderr.write(`mirai-verify can't run: ${fw}\n`);
        return 2;
      }
      const repoId = repoIdAt({ root, env, base, remoteUrl: v['remote-url'] ?? null });
      const started = process.hrtime.bigint();
      let r;
      try {
        // The host's word in the findings (unit 38b): --annotate names the host, else the remote.
        const words = v.annotate ? hostWords(v.annotate) : wordsFor({ config: trusted.config, remoteUrl: v['remote-url'] ?? remotes(root, env).get('origin') ?? null });
        r = verifyMr({ root, env, repoId, base, target, head, trusted, launcherAt: v['launcher-at'] ?? null, words });
      } catch (err) {
        io.stderr.write(`mirai-verify can't run: ${oneLine(err.message)}\n`);
        return 2;
      }
      r.ms = Number((process.hrtime.bigint() - started) / 1_000_000n);
      if (v.json) io.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
      else io.stdout.write(`${resultLines(r).join('\n')}\n`);
      const result = JSON.stringify({ base: r.base, head: r.head, verifier: `${r.verifier.version} ${r.verifier.lock}` });
      if (v.annotate === 'github') {
        if (!r.ok) io.stdout.write(`::error title=mirai-verify red::${ghEscape(`${r.findings[0].rule} ${oneLine(r.findings[0].why)}`)}\n`);
        io.stdout.write(`::notice title=mirai-verify result::${ghEscape(result)}\n`);
      }
      if (v.annotate === 'gitlab') {
        if (!r.ok) io.stdout.write(`mirai-verify: red ${r.findings[0].rule} ${oneLine(r.findings[0].why)}\n`);
        io.stdout.write(`mirai-verify result: ${result}\n`);
      }
      if (typeof v.summary === 'string' && v.summary) {
        try {
          appendFileSync(v.summary, `### mirai-verify: ${r.outcome}\n\n\`\`\`\n${resultLines(r).join('\n').replace(/```/g, "'''")}\n\`\`\`\n`);
        } catch {
          // the summary is a courtesy
        }
      }
      return r.ok ? EXIT.OK : 1;
    }
    if (action === 'setup') {
      requireTty(io, 'mirai ci setup');
      const store = openStore({ cwd: io.cwd, env: io.env });
      const prompter = createPrompter(io);
      try {
        const r = await ciSetup({
          cwd: io.cwd, env: io.env, tests: Boolean(v.tests), hostOf: io.hostOf,
          signer: () => decisionSigner(io, store, { prompter, ticket: 'ci', confirm: confirmByTyping }),
          say: (line) => io.stdout.write(`${line}\n`),
        });
        io.stdout.write(`${r.lines.join('\n')}\n`);
        return EXIT.OK;
      } finally {
        prompter.close();
      }
    }
    if (action === 'tests') {
      if (!SHA.test(v.base ?? '')) throw new UsageError('--base is the integration branch\'s commit', 'see: mirai ci --help');
      const head = refArg(v.head, 'head', { branchRequired: false });
      const root = topLevel(io.cwd);
      const env = Object.freeze({ PATH: io.env.PATH, HOME: io.env.HOME });
      const r = await ciTests({ root, env, base: v.base, head: head.sha, say: (l) => io.stdout.write(`${l}\n`) });
      for (const l of r.lines) io.stdout.write(`${l}\n`);
      return r.ok ? EXIT.OK : 1;
    }
    throw new UsageError(`unknown action ${JSON.stringify(String(action)).slice(0, 40)}`, 'see: mirai ci --help');
  },
};
