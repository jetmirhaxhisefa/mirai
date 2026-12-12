import { createPublicKey } from 'node:crypto';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { ciGate } from '../ci/gate.js';
import { hostFor } from '../ship/host.js';
import { shortRef, wordsOfHost } from '../ship/words.js';
import { fingerprintOf } from '../sign/keys.js';
import { blobAt, commitOf, remotes } from '../store/git.js';
import { openStore } from '../store/home.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { mergeSettingsProblem } from './merge.js';

// Unit 54 (54-54 (1)): `mirai review-mr --key|--update|--ci <mr>`: MIRAI's own MRs (a key MR from
// `mirai key publish`/`revoke`, an update MR from `mirai init --refresh`, a CI MR from `mirai ci
// setup`). The same mirai-verify gate as every merge (here and on the host); the MR must be the
// kind the flag names; what it changes, in lines; for a key MR each added key's label and
// fingerprint, which you compare with its owner by another channel (y/n each) before the typed
// merge. The merge is a merge commit pinned to the head checked.

const fail = (message, code, hint, exitCode = EXIT.BLOCKED) => Object.assign(new MiraiError(message, exitCode), { code, ...(hint ? { hint } : {}) });
export const OWN_KINDS = Object.freeze({ key: 'key', update: 'update', ci: 'ci' });

// The checks: { store, host, live, head, kind, lines, keys: [{ keyId, label, kind, fingerprint }], decision }.
export function ownMrChecks({ cwd, env, number, kind, hostOf = hostFor }) {
  const store = openStore({ cwd, env });
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const integration = config.git?.integration_branch ?? store.branch;
  const host = hostOf({ config, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null, store, env, root: store.checkout });
  host.checkAuth();
  const w = wordsOfHost(host);
  const ref = shortRef(w, number);
  const live = host.mrState(number);
  if (live.state !== 'open') throw fail(`${ref} is ${live.state}`, 'mr-closed');
  if (live.base && live.base !== integration) throw fail(`${ref} goes into ${live.base}, not ${integration}`, 'wrong-target', `MIRAI's own ${w.short}s go into ${integration}`);
  const head = live.head;
  if (!commitOf(store.checkout, head, store.gitEnv)) throw fail(`${ref}'s head ${String(head).slice(0, 12)} isn't in this clone`, 'not-in-clone', host.name === 'gitlab' ? `git fetch origin merge-requests/${number}/head, then run it again` : `git fetch origin pull/${number}/head, then run it again`);
  if (live.mergeable === null) throw fail(`the host is still working out whether it can merge ${ref}`, 'mr-checking', 'run it again in a minute');
  if (live.mergeable !== true) throw fail(`the host can't merge ${ref}${live.why ? `: ${live.why}` : ''}`, 'mr-not-mergeable');
  const mm = mergeSettingsProblem(host);
  if (mm) throw fail(mm.why, 'merge-method', mm.setting);
  const g = ciGate({ store, host, integration, live, item: `mr-${number}`, mr: number, head, fallbackBase: trust.baseSha });
  if (g.local && g.local.kind !== kind) throw fail(`${ref} is ${g.local.kind ? `a ${g.local.kind} ${w.short}` : 'not sorted'}, not a ${kind} ${w.short}`, 'wrong-kind', g.local.kind && OWN_KINDS[g.local.kind] ? `mirai review-mr --${g.local.kind} ${number}` : 'see it on the host');
  if (!g.decision.ok) throw fail(g.decision.problem.why, g.decision.problem.code, g.decision.problem.hint ?? undefined);
  const lines = [g.decision.line, ...g.decision.notes.map((n) => `note: ${n}`)];
  const keys = [];
  for (const k of g.local.keys?.added ?? []) {
    let fingerprint = '?';
    try {
      fingerprint = fingerprintOf(createPublicKey(blobAt(store.checkout, head, `.mirai/keys/${k.keyId}${k.kind === 'machine' ? '.machine' : ''}.pub`, store.gitEnv, { maxBytes: 16 * 1024 }).toString('utf8')));
    } catch {
      fingerprint = '?';
    }
    keys.push({ ...k, fingerprint });
    lines.push(`adds ${k.kind === 'machine' ? 'machine key' : 'key'} ${k.label} (${k.keyId}), fingerprint ${fingerprint}`);
  }
  for (const k of g.local.keys?.revoked ?? []) lines.push(`revokes key ${k.keyId} (${k.reason})`);
  if (kind === 'update') lines.push(`updates MIRAI to ${g.local.verifier?.version ?? '?'}${g.local.notes?.length ? ` (${g.local.notes.join('; ')})` : ''}`);
  if (kind === 'ci') lines.push('sets up the CI check (its files, their lock entries and your CI record)');
  return { store, host, live, head, kind, lines, keys, decision: g.decision, integration, number };
}

// The merge, after your answers: { mergeSha }.
export function mergeOwnMr(c) {
  const { mergeSha } = c.host.mergeMr(c.number, { head: c.head, base: c.integration });
  return { mergeSha };
}
