import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { documentsAt } from '../agent/inputs.js';
import { BRANCH_NAME } from '../store/git.js';
import { readRegistry } from '../store/branches.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { readJournal } from '../store/journal.js';
import { epicBlocked } from './sync.js';

// Unit 53 (Jet's decision 2, 2026-12-11): which flow a ticket takes.
// - `epic` (the default for a ticket of an epic): the epic gets its own branch; its tickets run one
//   after another, each from the latest epic tip; MIRAI lands each proven ticket into the epic
//   branch; your gate is one MR per epic, from the epic branch to the integration branch.
// - `direct` (unit 38: "on request, ticket branches go straight to the integration branch"): each
//   ticket's MR goes to the integration branch, merged by you, as before 53. An epic asks for it
//   with `branches: direct`; a lone ticket (no `epic`, such as a bug) is always direct.
// The flow is read from the epic file on the integration branch's commit (the trust root), and fixed
// in the epic branch record once the epic's first ticket started (src/epic/branch.js): a changed
// field after that is a lint error, and the record wins.

export const FLOWS = Object.freeze(['epic', 'direct']);
export const EPIC_PATTERN = 'epic/{epic}';

const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

// The epic branch's name (53-6): `git.epic_branch_pattern` with {epic}; never the integration
// branch, and never a name the ticket pattern could give a ticket.
export function epicBranchName(config, epic, { integration = config.git?.integration_branch ?? null } = {}) {
  const pattern = config.git?.epic_branch_pattern ?? EPIC_PATTERN;
  if (!String(pattern).includes('{epic}')) throw refuse(`the epic branch pattern ${JSON.stringify(pattern)} doesn't name the epic ({epic})`, 'bad-branch', 'fix [git] epic_branch_pattern in .mirai/config.toml');
  if (/\.\.|\.$|\.lock$/i.test(epic)) throw refuse(`${epic} can't name a git ref`, 'bad-branch');
  const name = String(pattern).replaceAll('{epic}', epic);
  if (!BRANCH_NAME.test(name)) throw refuse(`the epic branch pattern ${JSON.stringify(pattern)} gives ${JSON.stringify(name.slice(0, 80))}, which isn't a branch name MIRAI uses`, 'bad-branch', 'fix [git] epic_branch_pattern in .mirai/config.toml');
  if (integration && name === integration) throw refuse(`the epic branch pattern names the integration branch (${name})`, 'bad-branch', 'fix [git] epic_branch_pattern in .mirai/config.toml');
  if (ticketPatternMatches(config.git?.branch_pattern ?? 'feature/{ticket}-{slug}', name)) throw refuse(`the epic branch ${name} could also be a ticket's branch (${config.git?.branch_pattern ?? 'feature/{ticket}-{slug}'})`, 'bad-branch', 'make [git] epic_branch_pattern and branch_pattern start differently, such as "epic/{epic}" and "feature/{ticket}-{slug}"');
  return name;
}

// Whether the ticket pattern could produce `name` for some ticket key and slug.
export function ticketPatternMatches(pattern, name) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = String(pattern).split(/(\{ticket\}|\{slug\})/).map((p) => (p === '{ticket}' ? '[A-Za-z0-9][A-Za-z0-9._-]*' : p === '{slug}' ? '[a-z0-9-]+' : esc(p))).join('');
  return new RegExp(`^${re}$`).test(name);
}

// The epic branch records registered in the store, by epic: Map epic → { branch, flow, creation_sha, base_sha }.
export function registeredEpics(store) {
  const out = new Map();
  let entries = [];
  try {
    entries = readRegistry(store);
  } catch {
    entries = [];
  }
  for (const e of entries) if (e.kind === 'epic') out.set(e.ticket, { branch: e.branch, flow: e.flow ?? 'epic', creation_sha: e.creation_sha, base_sha: e.base_sha });
  return out;
}

// The ticket's and its epic's frontmatter at the trust root's commit: { ticket: fm|null, epic: fm|null, epicPath }.
const cache = new Map();
export function docsOf({ store, trust, config, ticket }) {
  const key = `${store.checkout}|${trust.baseSha}|${ticket}`;
  if (cache.has(key)) return cache.get(key);
  let docs = [];
  try {
    docs = documentsAt(store.checkout, trust.baseSha, config.docs?.root ?? 'docs/mirai', store.gitEnv);
  } catch {
    docs = [];
  }
  const t = docs.find((d) => d.fm && typeof d.fm.id === 'string' && d.fm.id.toLowerCase() === String(ticket).toLowerCase() && ['story', 'bug'].includes(d.fm.type)) ?? null;
  const epicId = typeof t?.fm.epic === 'string' ? t.fm.epic : null;
  const e = epicId ? docs.find((d) => d.fm && d.fm.type === 'epic' && String(d.fm.id).toLowerCase() === epicId.toLowerCase()) ?? null : null;
  const out = { ticket: t?.fm ?? null, epic: e?.fm ?? null, epicId, epicPath: e?.path ?? null };
  if (cache.size > 200) cache.clear();
  cache.set(key, out);
  return out;
}

// The ticket's flow (53-5): { flow: 'direct', epic: null|EPIC } or { flow: 'epic', epic, branch,
// release }. A registered epic branch record fixes the flow (and the branch) it was made with.
export function ticketFlow({ store, trust, config, ticket }) {
  const d = docsOf({ store, trust, config, ticket });
  if (!d.epicId) return { flow: 'direct', epic: null };
  const fixed = registeredEpics(store).get(d.epicId);
  const flow = fixed?.flow ?? (FLOWS.includes(d.epic?.branches) ? d.epic.branches : 'epic');
  if (flow === 'direct') return { flow: 'direct', epic: d.epicId };
  return { flow: 'epic', epic: d.epicId, branch: fixed?.branch ?? epicBranchName(config, d.epicId, { integration: trust.branch }), release: d.epic?.release === 'together' ? 'together' : 'per-ticket' };
}

// The tickets of an epic at the trust root's commit (their keys, sorted).
export function epicTickets({ store, trust, config, epic }) {
  let docs = [];
  try {
    docs = documentsAt(store.checkout, trust.baseSha, config.docs?.root ?? 'docs/mirai', store.gitEnv);
  } catch {
    docs = [];
  }
  return docs.filter((d) => d.fm && ['story', 'bug'].includes(d.fm.type) && typeof d.fm.epic === 'string' && d.fm.epic.toLowerCase() === String(epic).toLowerCase() && typeof d.fm.id === 'string').map((d) => ({ key: d.fm.id, title: (/^#[ \t]+(.+)$/m.exec(d.text.replace(/^---\n[^]*?\n---\n/, ''))?.[1] ?? '').trim(), after: Array.isArray(d.fm.after) ? d.fm.after : [], files: Array.isArray(d.fm.files_likely) ? d.fm.files_likely.filter((x) => typeof x === 'string') : [] })).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
}

// The epic's title (its first heading) at the trust root's commit, or null.
export function epicTitle({ store, trust, config, epic }) {
  let docs = [];
  try {
    docs = documentsAt(store.checkout, trust.baseSha, config.docs?.root ?? 'docs/mirai', store.gitEnv);
  } catch {
    docs = [];
  }
  const e = docs.find((d) => d.fm && d.fm.type === 'epic' && String(d.fm.id).toLowerCase() === String(epic).toLowerCase());
  return e ? (/^#[ \t]+(.+)$/m.exec(e.text.replace(/^---\n[^]*?\n---\n/, ''))?.[1] ?? '').trim() || null : null;
}

// The refs a run fetches besides the integration branch (53-1): an epic-flow ticket's epic branch.
// Never throws: a flow it can't read fetches nothing more, and the step's own checks say why.
export function epicFetch({ store, cwd, env, ticket }) {
  try {
    const trust = snapshot({ cwd, env, forPush: true });
    const f = ticketFlow({ store, trust, config: trustedConfig(trust), ticket });
    return f.flow === 'epic' ? [f.branch] : [];
  } catch {
    return [];
  }
}

// 53-16: an epic-flow ticket needs the machine key before anything starts (MIRAI's land is signed
// with it, never with yours). Returns the refusal's words, or null.
export function machineKeyMissing({ store, cwd, env, ticket, ready }) {
  try {
    const trust = snapshot({ cwd, env });
    const f = ticketFlow({ store, trust, config: trustedConfig(trust), ticket });
    if (f.flow !== 'epic' || ready(env, store)) return null;
    return { why: `landing into ${f.branch} needs the machine key: mirai key new --machine, then publish it: mirai key publish (it proposes the key to ${trust.branch} for review)`, branch: f.branch };
  } catch {
    return null;
  }
}

// 53-10: the flow of each epic, for the pick (`runPick`'s flowOf): the registered record's, else
// the epic file's `branches` at the trust root (epic by default). Null when there's no trust root.
export function epicFlowFn({ store, cwd, env }) {
  let trust;
  let config;
  try {
    trust = snapshot({ cwd, env });
    config = trustedConfig(trust);
  } catch {
    return null;
  }
  const fixed = registeredEpics(store);
  let docs = [];
  try {
    docs = documentsAt(store.checkout, trust.baseSha, config.docs?.root ?? 'docs/mirai', store.gitEnv);
  } catch {
    docs = [];
  }
  const files = new Map(docs.filter((d) => d.fm?.type === 'epic' && typeof d.fm.id === 'string').map((d) => [d.fm.id.toLowerCase(), d.fm]));
  let events = [];
  try {
    events = readJournal(store).events;
  } catch {
    events = [];
  }
  return (epic) => {
    const f = fixed.get(epic);
    // 53-24: a blocked epic's tickets wait.
    if (f?.flow === 'epic' && epicBlocked(events, epic)) return 'blocked';
    if (f) return f.flow;
    const fm = files.get(String(epic).toLowerCase());
    return FLOWS.includes(fm?.branches) ? fm.branches : 'epic';
  };
}
