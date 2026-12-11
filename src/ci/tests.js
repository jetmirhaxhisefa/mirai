import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PROOF_NAME, readProof } from '../proofs/records.js';
import { blobAt, changedNames, mergeBase } from '../store/git.js';
import { repoIdAt, trustedAt } from './base.js';

// Unit 54 (54-35, 54-36, 54-67; C16): the optional test job's runner, `mirai ci tests`. The levels
// and their commands come from the integration commit `base`'s config (read by base's MIRAI), never
// the PR's. A MIRAI ticket MR: the levels run at the head, and a failing level is green only when
// the ticket's gate proof (signed, verified with base's keys) lists known failures for that level
// (a new failure is red). A person's PR or an epic MR (no one gate proof): the levels run at the
// merge-base first, then at the head; a level that passed at the base and fails at the head is red.
// Levels the runner can't run (a compose service without Docker; QA commands and script levels)
// are listed as left out, as MIRAI's own CI does. Compared by level, not by test ID.

const GATE = /^\.mirai\/records\/([A-Z][A-Z0-9]*-[0-9]+)\/(gate-r[1-9][0-9]{0,3}-[0-9a-f]{12}\.json)$/;

// The levels the job runs: { run: [level], leftOut: [{ name, why }] }.
export function levelsFor(config, { docker }) {
  const run = [];
  const leftOut = [];
  for (const l of config.testing?.levels ?? []) {
    if (l.qa_command) leftOut.push({ name: l.name, why: 'a QA command' });
    else if (l.script) leftOut.push({ name: l.name, why: 'a script level' });
    else if (l.service && !docker) leftOut.push({ name: l.name, why: `runs in the ${l.service} service, and this runner has no Docker` });
    else run.push(l);
  }
  return { run, leftOut };
}

// The ticket's signed gate proof among the MR's files, or null: { ticket, known: { level: [..] } }.
export function gateKnown({ root, env, from, head, keys, repoId }) {
  const names = (changedNames(root, from, head, env) ?? []).filter((p) => GATE.test(p)).sort();
  for (const p of names.reverse()) {
    const [, ticket, name] = GATE.exec(p);
    if (!PROOF_NAME.test(name)) continue;
    const v = readProof(blobAt(root, head, p, env, { maxBytes: 256 * 1024 }) ?? Buffer.alloc(0), { name, ticket, keys, repoId });
    if (v.ok && v.proof.kind === 'gate') return { ticket, known: v.proof.baseline?.known_failures ?? {} };
  }
  return null;
}

// The default runner: a level's command in a work tree of `rev`, in its compose service when it
// names one. { ok }.
export function defaultRunner({ root, config }) {
  return ({ level, rev }) => {
    const dir = mkdtempSync(join(tmpdir(), 'mirai-tests-'));
    try {
      const add = spawnSync('git', ['-C', root, 'worktree', 'add', '--detach', '-q', dir, rev], { stdio: 'inherit' });
      if (add.status !== 0) return { ok: false, why: 'git worktree add failed' };
      const files = (config.compose?.files ?? []).flatMap((f) => ['-f', f]);
      const cmd = level.service
        ? ['docker', ['compose', ...files, 'run', '--rm', '-T', ...(level.workdir ? ['-w', level.workdir] : []), level.service, ...level.command]]
        : [level.command[0], level.command.slice(1)];
      const r = spawnSync(cmd[0], cmd[1], { cwd: dir, stdio: 'inherit', timeout: (level.timeout_minutes ?? level.budget_minutes ?? 30) * 60_000 });
      return { ok: r.status === 0 };
    } finally {
      spawnSync('git', ['-C', root, 'worktree', 'remove', '--force', dir], { stdio: 'ignore' });
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

export async function ciTests({ root, env, base, head, run = null, docker = null, say = () => {} }) {
  const trusted = trustedAt({ root, env, base });
  const repoId = repoIdAt({ root, env, base });
  const from = mergeBase(root, base, head, env);
  if (!from) return { ok: false, lines: ['mirai-tests: the head has no common commit with the integration branch'] };
  const hasDocker = docker ?? spawnSync('docker', ['version'], { stdio: 'ignore' }).status === 0;
  const { run: levels, leftOut } = levelsFor(trusted.config, { docker: hasDocker });
  const runner = run ?? defaultRunner({ root, config: trusted.config });
  const lines = [];
  const proof = gateKnown({ root, env, from, head, keys: trusted.keys, repoId });
  let ok = true;
  if (proof) {
    lines.push(`mirai-tests: ${proof.ticket}'s MR: each level at the head, against the known failures in its gate proof`);
    for (const l of levels) {
      say(`running ${l.name} at the head`);
      const r = await runner({ level: l, rev: head });
      const known = (proof.known[l.name] ?? []).length > 0;
      const red = !r.ok && !known;
      if (red) ok = false;
      lines.push(`  ${l.name}: ${r.ok ? 'pass' : known ? 'fail (known failures in the gate proof)' : 'fail: a new failure'}`);
    }
  } else {
    lines.push('mirai-tests: each level at the merge-base, then at the head');
    for (const l of levels) {
      say(`running ${l.name} at the merge-base`);
      const b = await runner({ level: l, rev: from });
      say(`running ${l.name} at the head`);
      const h = await runner({ level: l, rev: head });
      const red = b.ok && !h.ok;
      if (red) ok = false;
      lines.push(`  ${l.name}: base ${b.ok ? 'pass' : 'fail'}, head ${h.ok ? 'pass' : 'fail'}${red ? ': a new failure' : ''}`);
    }
  }
  for (const x of leftOut) lines.push(`  left out: ${x.name} (${x.why})`);
  lines.push(`mirai-tests: ${ok ? 'green' : 'red'}`);
  return { ok, lines, kind: proof ? 'ticket' : 'base-compare' };
}
