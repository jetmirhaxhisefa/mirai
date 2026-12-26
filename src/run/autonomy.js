import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { readConfigFile } from '../config/load.js';
import { parseToml } from '../config/toml.js';
import { canonical } from '../sign/canonical.js';
import { branchKeys, integrationRef, publicPemOf } from '../sign/keys.js';
import { verifySigned } from '../sign/sign.js';
import { fileAt } from '../store/git.js';
import { journalContext, readJournal } from '../store/journal.js';

// Autonomy (unit 55, 55-11; Jet, Q-4 B): a personal setting the project allows. On for a developer
// in a project when all three hold:
// (1) the project allows it: `autonomous_allowed = true` in .mirai/config.toml on the integration
//     branch's commit (the trust root's branch; a protected path) and `gates.plan` not "human";
// (2) the developer's personal setting: `[autonomy] on = true` in ~/.config/mirai/config.toml (the
//     cage denies that folder);
// (3) the latest `autonomy_set` line of this project's journal is `on`, signed by the developer's own
//     key as a decision, that key listed on the integration branch and not revoked (`revokedAt ===
//     null`, whatever the reason or the line's ts: verifySigned alone passes a line signed before a
//     `retired` or `lost` revocation).
// `autonomyOf` is the only place that answers. Nothing here reads the clock (55-38).

export const PROJECT_CONFIG_PATH = '.mirai/config.toml';

// SHA-256 of an opt-in line (canonical JSON of the line as written, signature included).
export const optInHash = (line) => `sha256:${createHash('sha256').update(canonical(line)).digest('hex')}`;

// The project's raw config on the integration branch: { allowed, gatesHuman }.
export function projectAutonomy(store) {
  const ref = integrationRef(store.checkout, store.branch, store.gitEnv);
  const text = ref ? fileAt(store.checkout, ref, PROJECT_CONFIG_PATH, store.gitEnv) : null;
  let value = null;
  try {
    value = text === null ? null : parseToml(text, { source: PROJECT_CONFIG_PATH });
  } catch {
    value = null;
  }
  return { allowed: value?.autonomous_allowed === true, gatesHuman: value?.gates?.plan === 'human', ref };
}

// 55-54: the commit and author that set `autonomous_allowed = true` on the integration branch (the
// latest commit touching the config whose diff names the key), read-only. Null when not found.
export function whoAllowed(store) {
  const ref = integrationRef(store.checkout, store.branch, store.gitEnv);
  if (!ref) return null;
  try {
    const out = execFileSync('/usr/bin/git', ['log', '-1', '-G', '^[[:space:]]*autonomous_allowed[[:space:]]*=', '--format=%H%x00%an%x00%aI', ref, '--', PROJECT_CONFIG_PATH], { cwd: store.checkout, env: store.gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1024 * 1024 }).trim();
    if (!out) return null;
    const [commit, author, date] = out.split('\0');
    return { commit, author: String(author).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 100), date: String(date).slice(0, 10) };
  } catch {
    return null;
  }
}

// The developer's personal switch: `[autonomy] on` in the global config. A file that doesn't read is off.
export function personalAutonomy(env) {
  const home = env?.HOME;
  if (!home) return false;
  try {
    const file = readConfigFile(join(home, '.config', 'mirai', 'config.toml'), { trust: 'personal', source: '~/.config/mirai/config.toml', optional: true });
    return file?.value?.autonomy?.on === true;
  } catch {
    return false;
  }
}

// The developer's own key id (the public half; no passphrase needed), or null.
export function ownKeyId(env) {
  try {
    return publicPemOf(env).keyId;
  } catch {
    return null;
  }
}

// The latest `autonomy_set` line and whether it makes autonomy on: { line, ok, why }.
export function latestOptIn(events) {
  // A line with an epic is a start signature (58j-T2, src/run/start-signature.js), never the opt-in.
  return events.filter((e) => e.type === 'autonomy_set' && e.epic === undefined).at(-1) ?? null;
}

// Whether an opt-in line counts: on, a decision signed by a listed key that isn't revoked and, when
// `own` is given, that key is the developer's own (A's line copied into B's journal isn't B's).
export function optInOk(line, { keys, store, own = null }) {
  if (!line) return { ok: false, code: 'opt-in', why: 'you haven\'t opted in here: mirai autonomous on (your terminal, your key)' };
  if (line.on !== true) return { ok: false, code: 'opt-in', why: 'your last choice here was mirai autonomous off' };
  if (line.by !== 'human') return { ok: false, code: 'opt-in', why: 'the opt-in isn\'t a signed decision of yours: mirai autonomous on again' };
  const v = verifySigned(line, keys, { context: `mirai/journal/${line.schema_version}:${store.repoId}`, decision: true });
  if (!v.ok) return { ok: false, code: 'opt-in', why: `your opt-in doesn't verify (${v.reason}): mirai autonomous on again` };
  const key = keys.get(line.signature.key_id);
  if (!key || key.revokedAt !== null) return { ok: false, code: 'opt-in-revoked', why: 'your opt-in was signed by a revoked key: mirai autonomous on again' };
  if (line.key_id !== line.signature.key_id) return { ok: false, code: 'opt-in', why: 'the opt-in names another key than the one that signed it: mirai autonomous on again' };
  if (own !== null && line.signature.key_id !== own) return { ok: false, code: 'opt-in-other', why: `the opt-in here was signed by key ${line.signature.key_id}, not yours: another developer's opt-in never makes yours (mirai autonomous on)` };
  return { ok: true, keyId: line.signature.key_id };
}

// 55-11: { on, missing: null | 'project' | 'personal' | 'opt-in', why, optIn: { line, seq, sha256,
// keyId } | null, allowed }. `events`, `keys` may be passed in (read once by the caller).
export function autonomyOf({ store, env, keys = null, events = null, own = undefined }) {
  const k = keys ?? branchKeys(store.checkout, store.branch, store.gitEnv);
  const project = projectAutonomy(store);
  const personal = personalAutonomy(env);
  let evs = events;
  if (!evs) {
    try {
      evs = readJournal(store, { keys: k }).events;
    } catch {
      evs = [];
    }
  }
  const line = latestOptIn(evs);
  const check = optInOk(line, { keys: k, store, own: own === undefined ? ownKeyId(env) : own });
  const base = { allowed: project.allowed && !project.gatesHuman, optIn: check.ok ? { line, seq: line.seq, sha256: optInHash(line), keyId: check.keyId, ts: line.ts } : null };
  if (!project.allowed) return { ...base, on: false, missing: 'project', why: 'the project doesn\'t allow it: autonomous_allowed = true in .mirai/config.toml on the integration branch (a protected path)' };
  if (project.gatesHuman) return { ...base, on: false, missing: 'project', why: 'the project sets gates.plan = "human", which turns automatic plan approval off' };
  if (!personal) return { ...base, on: false, missing: 'personal', why: 'your personal setting is off: mirai autonomous on (your terminal)' };
  if (!check.ok) return { ...base, on: false, missing: 'opt-in', code: check.code, why: check.why };
  return { ...base, on: true, missing: null, why: 'autonomous (yours; the project allows it)' };
}

// 55-14: the effective preset, `autonomous` only when autonomy is on.
export function effectivePresetOf({ store, env, keys = null, events = null }) {
  try {
    return autonomyOf({ store, env, keys, events }).on ? 'autonomous' : 'supervised';
  } catch {
    return 'supervised';
  }
}

// The words of the effective preset for `mirai status` and the end words.
export function presetWords(a) {
  return a.on ? 'autonomous (yours; the project allows it)' : `supervised (${a.why})`;
}

export { journalContext };

// Unit 55 (55-21): the latest plan approval of a ticket, when it was automatic: { at, onBehalfOf,
// optIn: { seq, ts } } or null (no approval, or yours came last).
export function autoApprovalOf(events, ticket) {
  const key = String(ticket).toLowerCase();
  const auto = events.filter((e) => e.type === 'plan_auto_approved' && String(e.ticket).toLowerCase() === key).at(-1) ?? null;
  if (!auto) return null;
  const human = events.filter((e) => e.type === 'approval' && e.kind === 'plan' && String(e.item).toLowerCase() === key).at(-1) ?? null;
  if (human && human.seq > auto.seq) return null;
  const opt = events.find((e) => e.type === 'autonomy_set' && e.seq === auto.opt_in?.seq) ?? null;
  return { at: auto.ts, onBehalfOf: auto.on_behalf_of, optIn: { seq: auto.opt_in?.seq ?? null, ts: opt?.ts ?? null }, machineKey: auto.signature?.key_id ?? null };
}

// "plan approved automatically for <label> (standing opt-in of <date>, key k-…) at <time>".
export function autoApprovalWords(a, { label = null } = {}) {
  if (!a) return null;
  const who = label ?? 'its developer';
  return `plan approved automatically for ${who} (standing opt-in of ${String(a.optIn.ts ?? '?').slice(0, 10)}, key ${a.onBehalfOf}) at ${String(a.at).replace('T', ' ').slice(0, 16)} UTC: no one read this plan`;
}
