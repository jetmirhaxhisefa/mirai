import { hostname } from 'node:os';

import { identity } from '../agent/commit.js';
import { claimPath, makeClaim, recordText } from '../ci/records.js';
import { trustedAt } from '../ci/base.js';
import { hostFor, hostError } from '../ship/host.js';
import { wordsOfHost } from '../ship/words.js';
import { appendEvent } from '../store/journal.js';
import { openStore } from '../store/home.js';
import { commitOf, filesCommit, isAncestor, pushBranch, remotes } from '../store/git.js';
import { snapshot } from '../trust/snapshot.js';
import { loadMachineKey, publicPemOf, readCommittedKeys, REVOKE_REASONS, revocationText } from './keys.js';
import { createPublicKey } from 'node:crypto';

// Unit 54 (54-55, 54-29, 54-32, 54-31): `mirai key publish` and `mirai key revoke` by key MR.
// publish: your human key, its claim (signed by that key), and, when this laptop has one, the
// machine key and its claim, in one commit (your commit: no MIRAI trailer, not MIRAI's committer) on
// `mirai/keys-<id>`, pushed, with one key MR into the integration branch; one `key_published`
// journal line per key, sharing the MR. A key already on the integration branch is left out.

const fail = (message, code, hint) => hostError(message, code, hint);
const LABEL = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/;
const cleanLabel = (s) => String(s ?? '').replace(/[^A-Za-z0-9._ -]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 64) || 'key';

function baseAndHost({ cwd, env, hostOf }) {
  const store = openStore({ cwd, env });
  const root = store.checkout;
  const genv = store.gitEnv;
  const trust = snapshot({ cwd, env });
  const base = trust.baseSha;
  const trusted = trustedAt({ root, env: genv, base });
  const integration = trusted.config.git.integration_branch;
  const host = hostOf({ config: trusted.config, remoteUrl: remotes(root, genv).get('origin') ?? null, store, env, root });
  host.checkAuth();
  const tip = host.branchTip(integration);
  if (!tip) throw fail(`the host has no ${integration} branch`, 'base-not-pushed', `push ${integration} first`);
  if (tip !== base) {
    if (!commitOf(root, tip, genv) || isAncestor(root, base, tip, genv)) throw fail(`your ${integration} is behind the host's`, 'fetch-first', `git pull on ${integration}, then run it again`);
    throw fail(`your ${integration} has commits the host doesn't`, 'base-not-pushed', `push ${integration} first, then run it again`);
  }
  return { store, root, genv, base, trusted, integration, host };
}

function commitAndOpen({ store, root, genv, base, trusted, integration, host, env, files, branch, title, body, message }) {
  const who = identity(env, trusted.config);
  const commit = filesCommit(root, genv, { parent: base, files, message, author: who.author, committer: who.author });
  if (commit.same) return null;
  const p = pushBranch(root, host.pushUrl, branch, commit.sha, genv, { helper: host.helper, ca: host.ca ?? null });
  if (!p.ok) throw fail(`the push of ${branch} was refused: ${p.why}`, 'push-refused', 'look at the branch on the host, then run it again');
  const existing = host.findMr(branch);
  const mr = existing && existing.state === 'open' ? existing : host.openMr({ base: integration, head: branch, title, body });
  return { sha: commit.sha, mr };
}

// { outcome, branch, mr, keys: [{ keyId, kind, label }], lines }.
export async function publishKeys({ cwd, env, label = null, machine = null, passphrase = async () => null, loadHuman, hostOf = hostFor, now = () => new Date() }) {
  const ctx = baseAndHost({ cwd, env, hostOf });
  const { store, root, genv, base, integration } = ctx;
  const { keys: listed } = readCommittedKeys(root, base, genv);
  const repoId = store.repoId;
  const files = [];
  const published = [];
  const mine = publicPemOf(env);
  const humanLabel = label ?? (mine.label ? cleanLabel(mine.label) : cleanLabel(hostname().split('.')[0]));
  if (!LABEL.test(humanLabel)) throw fail('the label is a short name such as "anna"', 'bad-label');
  if (!listed.has(mine.keyId)) {
    const signer = await loadHuman(await passphrase());
    files.push({ path: `.mirai/keys/${mine.keyId}.pub`, bytes: Buffer.from(mine.publicPem) });
    files.push({ path: claimPath(mine.keyId), bytes: Buffer.from(recordText(makeClaim({ keyId: mine.keyId, label: humanLabel, kind: 'human', repoId, signer, now: now() }))) });
    published.push({ keyId: mine.keyId, kind: 'human', label: humanLabel });
  }
  const m = machine === false ? null : loadMachineKey(env);
  if (machine === true && !m) throw fail('this laptop has no machine key', 'no-machine-key', 'mirai key new --machine, then mirai key publish');
  if (m && !listed.has(m.keyId)) {
    const pem = createPublicKey(m.privateKey).export({ type: 'spki', format: 'pem' });
    const ml = cleanLabel(`${humanLabel}-machine`);
    files.push({ path: `.mirai/keys/${m.keyId}.machine.pub`, bytes: Buffer.from(pem) });
    files.push({ path: claimPath(m.keyId), bytes: Buffer.from(recordText(makeClaim({ keyId: m.keyId, label: ml, kind: 'machine', repoId, signer: m, now: now() }))) });
    published.push({ keyId: m.keyId, kind: 'machine', label: ml });
  }
  if (!published.length) return { outcome: 'listed', keys: [], lines: [`your key${m ? 's are' : ' is'} on ${integration} already: nothing to publish`] };
  const branch = `mirai/keys-${published[0].keyId}`;
  const names = published.map((k) => `${k.kind === 'machine' ? 'machine key' : 'key'} ${k.label} (${k.keyId})`).join(', ');
  const r = commitAndOpen({ ...ctx, env, files, branch, title: `MIRAI keys: ${published.map((k) => k.label).join(', ')}`, body: `Adds ${names}.\n\nBefore merging, compare each fingerprint with its owner by another channel (they run \`mirai key show\`): \`mirai review-mr --key <number>\` shows them.\n`, message: `MIRAI keys: ${names}\n` });
  for (const k of published) appendEvent(store, { type: 'key_published', by: 'script', key_id: k.keyId, kind: k.kind, mr: r.mr.number });
  return { outcome: 'opened', branch, mr: r.mr, keys: published, lines: [`pushed ${branch} and opened ${r.mr.url ?? `MR ${r.mr.number}`} into ${integration}: ${names}`, `someone with a listed key merges it: mirai review-mr --key ${r.mr.number} (they compare the fingerprints with you first)`] };
}

// 54-31: a revocation by key MR. { outcome, branch, mr, lines }.
export function revokeByMr({ cwd, env, keyId, reason, note = null, hostOf = hostFor, now = () => new Date() }) {
  if (!REVOKE_REASONS.includes(reason)) throw fail('a revocation names its reason: retired or lost', 'revoke-reason', 'mirai key revoke <id> --reason retired|lost');
  const ctx = baseAndHost({ cwd, env, hostOf });
  const { keys: listed } = readCommittedKeys(ctx.root, ctx.base, ctx.genv);
  const k = listed.get(keyId);
  if (!k) throw fail(`${keyId} isn't on ${ctx.integration}`, 'unknown-key', 'mirai doctor lists the keys');
  if (k.revokedAt !== null) throw fail(`${keyId} is revoked already`, 'revoked');
  const path = `.mirai/keys/${keyId}.revoked`;
  const branch = `mirai/revoke-${keyId}`;
  const r = commitAndOpen({ ...ctx, env, files: [{ path, bytes: Buffer.from(revocationText({ reason, note, now })) }], branch, title: `MIRAI keys: revoke ${keyId} (${reason})`, body: `Revokes ${keyId} (${reason}).${reason === 'lost' ? ` Every signature by it in an unmerged ${wordsOfHost(ctx.host).long} fails; that work is re-proven.` : ' Its signatures from before now still count.'}\n`, message: `MIRAI keys: revoke ${keyId} (${reason})\n` });
  return { outcome: 'opened', branch, mr: r.mr, lines: [`pushed ${branch} and opened ${r.mr.url ?? `MR ${r.mr.number}`} into ${ctx.integration}`, `merge it with: mirai review-mr --key ${r.mr.number}`] };
}
