import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { checkConfig, readConfigFile } from '../config/load.js';
import { loadRegistry } from '../config/registry.js';
import { parseLock, sha256 } from '../install/lock.js';
import { readCommittedKeys } from '../sign/keys.js';
import { blobAt, catBlobs, lsTree, remotes, rootCommits } from '../store/git.js';
import { normalizeRemote, repoIdOf } from '../store/home.js';
import { protectionRules } from '../trust/protected.js';

// Unit 54 (54-1): everything `verifyMr` trusts, read from the integration branch's commit `base`
// as git objects, with no store: the project config, MIRAI's registry (its secret patterns and
// protected paths), the lock, the keys and revocations. The registry and the config are written to
// a private temporary folder only for the loaders that read folders, and removed at once.
// { config, registry, rules, lock, lockBytes, lockDigest, keys, keyProblems, trailer, committerEmail, integration }.
export function trustedAt({ root, env, base }) {
  const lockBytes = blobAt(root, base, '.mirai/mirai.lock', env, { maxBytes: 8 * 1024 * 1024 });
  if (!lockBytes) throw Object.assign(new Error(`the integration branch's commit ${String(base).slice(0, 12)} has no .mirai/mirai.lock`), { code: 'no-base-lock' });
  const lock = parseLock(lockBytes.toString('utf8'));
  const entries = (lsTree(root, base, '.mirai/framework/registry', env, { recursive: true }) ?? []).filter((e) => e.type === 'blob' && e.mode !== '120000');
  const cfgEntry = (lsTree(root, base, '.mirai/config.toml', env) ?? []).find((e) => e.path === '.mirai/config.toml' && e.type === 'blob');
  if (!cfgEntry) throw Object.assign(new Error('the integration branch has no .mirai/config.toml'), { code: 'no-base-config' });
  const blobs = catBlobs(root, [...entries.map((e) => e.sha), cfgEntry.sha], env, { maxBytes: 2 * 1024 * 1024, maxTotal: 64 * 1024 * 1024 });
  const dir = mkdtempSync(join(tmpdir(), 'mirai-ci-'));
  try {
    for (const e of [...entries, cfgEntry]) {
      const bytes = blobs.get(e.sha);
      if (!bytes) throw Object.assign(new Error(`${e.path} at ${String(base).slice(0, 12)} can't be read`), { code: 'base-unreadable' });
      const to = join(dir, e.path);
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, bytes, { mode: 0o600 });
    }
    const registry = loadRegistry(join(dir, '.mirai/framework/registry'));
    const config = checkConfig([{ kind: 'project', file: readConfigFile(join(dir, '.mirai/config.toml'), { trust: 'project', source: '.mirai/config.toml', within: dir }) }]).config;
    const { keys, problems } = readCommittedKeys(root, base, env);
    return {
      config,
      registry,
      rules: protectionRules(registry, config),
      lock,
      lockBytes,
      lockDigest: sha256(lockBytes),
      keys,
      keyProblems: problems,
      trailer: config.git?.trailer ?? 'Mirai-Ticket',
      integration: config.git?.integration_branch ?? null,
      patterns: Object.values(registry.secrets ?? {}).flatMap((d) => d.patterns.map((p) => ({ name: p.name, regex: p.regex }))),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The repo id as the store computes it (05a): the integration branch's root commits and origin.
export function repoIdAt({ root, env, base, remoteUrl = null }) {
  const roots = rootCommits(root, base, env);
  const url = remoteUrl ?? remotes(root, env).get('origin') ?? null;
  return repoIdOf({ roots: roots ?? [], remote: url ? normalizeRemote(url) : null });
}
