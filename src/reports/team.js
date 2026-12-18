import { blobAt, changedNames, commitOf, fetchBranch, HOST_INTEGRATION_REF, isAncestor, mergeBase, rangeCommits, remoteHeads, remotes } from '../store/git.js';
import { personLabel } from '../ci/records.js';
import { epicRecordPath, recordPath, verifyBranchRecord, verifyEpicAt, verifyEpicRecord } from '../store/branch-record.js';
import { readRegistry } from '../store/branches.js';
import { readTicketStatus } from '../store/tickets.js';
import { openStore } from '../store/home.js';
import { branchKeys, integrationRef, loadMachineKey, publicPemOf } from '../sign/keys.js';
import { hostFor } from '../ship/host.js';
import { EPIC_PATTERN } from '../epic/flow.js';
import { hostWords } from '../ship/words.js';

// Unit 56 (56-31..56-34): the report's team section. Everything else in the report is this
// laptop's store (your runs, Jet's Q-4 C); this section adds, from the host and the records
// committed on the integration branch:
//   (1) other developers' epics that touch yours: an open epic branch on the host whose epic record
//       is signed by another laptop's key, whose changed files (merge-base..tip, names only) overlap
//       the files of your open epics or in-flight tickets; named with the signer's owner label (the
//       label in its key's claim, unit 54's `.mirai/keys/<id>.claim.json`);
//   (2) MRs waiting for your review: open MRs in which the host asks this login for a review;
//   (3) team totals for the week: MIRAI MRs merged into the integration branch by anyone, tickets
//       landed (into an epic branch) and merged (into the integration branch), epics merged.
// Unit 56 (56-32): totals only. Per-developer rows (MRs merged, tickets landed, by owner label)
// only with the committed project setting `[report] team_per_person = true`. Never a personal
// metric (review time, usage): those exist only in each laptop's store.
// Unit 56 (56-33): every host read has a 10 s timeout and runs once per report; one that fails or
// times out makes the section `unreadable` with one line why, and the rest of the report is
// unchanged. Read-only towards the host: nothing is written there. Locally, another developer's
// epic branch is fetched into a private ref (refs/mirai/team/<branch>) so its files can be read.
// Unit 56 (56-34, C9): no roles: the section never says who may approve what.
//
// Returns plain JSON: { state: 'ok' | 'unreadable', why?, epics_touching: [{ epic, owner,
// files_count, files }], reviews: [{ number, url, title }], totals: { mrs_merged, tickets_landed,
// tickets_merged, epics_merged } | null, per_person: null | [{ owner, mrs_merged, tickets_landed }] }.

const IN_FLIGHT = new Set(['in-progress', 'in-review', 'blocked', 'waiting', 'taken-over']);
const KEY = '[A-Za-z0-9][A-Za-z0-9._-]{0,63}';
const WEEK_MS = 7 * 24 * 3600 * 1000;
const TEAM_REF = (branch) => `refs/mirai/team/${branch}`;

class HostRead extends Error {}

const safe = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

// One line, no URL, no control characters (56-33's "(<reason>)").
export function whyLine(text) {
  return String(text ?? '')
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, 'the host')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160) || 'no reason given';
}

// A title as plain text: no control characters, one line, at most 120 characters.
const plainTitle = (t) => {
  const s = String(t ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > 120 ? `${s.slice(0, 119)}…` : s;
};
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>\\]{1,500}$/.test(u) ? u : null);

const toDate = (v, fallback) => {
  const d = v instanceof Date ? v : v ? new Date(v) : null;
  return d && Number.isFinite(d.getTime()) ? d : fallback;
};

// The epic branch pattern as a regex with the epic key captured (53-6: `epic/{epic}` by default).
function epicBranchRe(config) {
  const pattern = String(config?.git?.epic_branch_pattern ?? EPIC_PATTERN);
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${pattern.split('{epic}').map(esc).join(`(${KEY})`)}$`);
}

// The keys of this laptop (your key and its machine key): an epic they signed is yours.
function myKeyIds(env) {
  const out = new Set();
  const a = safe(() => publicPemOf(env).keyId, null);
  if (a) out.add(a);
  const m = safe(() => loadMachineKey(env)?.keyId, null);
  if (m) out.add(m);
  return out;
}

// Unit 54 (54-29, 54-33): a key's owner label is its claim's (`.mirai/keys/<id>.claim.json` on the
// integration branch), else "no label", as doctor's key list shows it.
function labeller(root, ref, env) {
  const cache = new Map();
  return (keyId) => {
    if (!keyId) return 'unknown';
    if (cache.has(keyId)) return cache.get(keyId);
    let label = 'no label';
    const claim = ref && /^k-[0-9a-f]{16}$/.test(keyId) ? safe(() => blobAt(root, ref, `.mirai/keys/${keyId}.claim.json`, env, { maxBytes: 16 * 1024 }), null) : null;
    if (claim) {
      const c = safe(() => JSON.parse(claim.toString('utf8')), null);
      if (c?.key_id === keyId && typeof c.label === 'string' && /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/.test(c.label)) label = personLabel(c);
    }
    cache.set(keyId, label);
    return label;
  };
}

const workFiles = (names) => (names ?? []).filter((f) => !f.startsWith('.mirai/'));

// The files of your open epics (registered here, not yet in the integration branch) and of your
// in-flight tickets, from where each left the integration branch. Local reads only.
function myFiles({ store, integ }) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const files = new Set();
  const epicBranches = new Set();
  const entries = safe(() => readRegistry(store), []);
  for (const e of entries) if (e.kind === 'epic') epicBranches.add(e.branch);
  for (const e of entries) {
    const tip = safe(() => commitOf(root, `refs/heads/${e.branch}`, genv) ?? commitOf(root, `refs/remotes/origin/${e.branch}`, genv), null);
    if (!tip) continue;
    if (integ && safe(() => isAncestor(root, tip, integ, genv), false)) continue;
    if (e.kind !== 'epic') {
      const state = safe(() => readTicketStatus(store, e.ticket)?.status?.state, null);
      if (!IN_FLIGHT.has(state)) continue;
    }
    const base = (integ && safe(() => mergeBase(root, integ, tip, genv), null)) ?? e.base_sha;
    for (const f of workFiles(safe(() => changedNames(root, base, tip, genv), []))) files.add(f);
  }
  return { files, epicBranches };
}

// The ticket keys a range's commit messages name in the trailer (`Mirai-Ticket: <KEY>`).
function ticketsIn(commits, trailer) {
  const re = new RegExp(`^${trailer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: (${KEY})\\s*$`, 'gm');
  const out = new Set();
  for (const c of commits ?? []) for (const m of String(c.message ?? '').matchAll(re)) out.add(m[1]);
  return out;
}

// `window`: { from, to } (Dates or ISO times); the week up to now when not given (mine).
// `hostOf`: the host builder (hostFor by default; a stand-in in tests). `config`: the trusted config.
export async function teamSection({ store = null, cwd = null, env = process.env, config = {}, hostOf = null, timeoutMs = 10_000, window = null, now = () => new Date() } = {}) {
  store ??= openStore({ cwd, env });
  const st = store;
  const root = st.checkout;
  const genv = st.gitEnv;
  const integBranch = st.branch ?? config?.git?.integration_branch ?? 'main';
  const to = toDate(window?.to, now());
  const from = toDate(window?.from, new Date(to.getTime() - WEEK_MS));
  const perPerson = config?.report?.team_per_person === true;
  const trailer = config?.git?.trailer ?? 'Mirai-Ticket';
  const epicRe = epicBranchRe(config);
  const secs = timeoutMs / 1000;

  const unreadable = (why) => ({ state: 'unreadable', why: whyLine(why), epics_touching: [], reviews: [], totals: null, per_person: null });

  // Each host read once, under its own timeout; a stand-in may answer with a promise.
  const read = async (what, fn) => {
    let timer = null;
    try {
      return await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`the host didn't answer in ${secs} s`)), timeoutMs);
        }),
      ]);
    } catch (err) {
      throw new HostRead(`${what}: ${whyLine(err?.message)}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  const need = (h, name, words) => {
    if (typeof h?.[name] !== 'function') throw new HostRead(`this host can't list ${words}`);
    return h[name].bind(h);
  };

  let host;
  try {
    const remoteUrl = remotes(root, genv).get('origin') ?? null;
    host = (hostOf ?? hostFor)({ config, remoteUrl, store: st, env, root });
    if (!host) throw new Error('the host isn\'t set up here');
  } catch (err) {
    return unreadable(`the host isn't set up here: ${err?.message ?? 'no host'}`);
  }
  const gitOpts = { helper: host.helper ?? null, ca: safe(() => host.ca ?? null, null), timeout: timeoutMs };

  const iref = safe(() => integrationRef(root, integBranch, genv), null);
  // The keys committed on the integration branch (the store's branch: 53-8's guard).
  const keys = safe(() => branchKeys(root, store.branch, genv), new Map());
  const labelOf = labeller(root, iref, genv);
  const mine = myKeyIds(env);

  try {
    // (2) MRs waiting for your review (56-31): the host's own review requests for this login.
    const user = await read('who you are on the host', () => need(host, 'currentUser', 'who you are')({ timeout: timeoutMs }));
    const asked = user ? await read('the review requests', () => need(host, 'reviewRequests', 'review requests')({ user, timeout: timeoutMs })) : [];
    const reviews = (Array.isArray(asked) ? asked : [])
      .filter((r) => Number.isSafeInteger(r?.number))
      .map((r) => ({ number: r.number, url: safeUrl(r.url), title: plainTitle(r.title) }))
      .sort((a, b) => a.number - b.number);

    // (1) Other developers' epics that touch yours (56-31).
    let integ = iref ? safe(() => commitOf(root, iref, genv), null) : null;
    const { files: minesFiles, epicBranches } = myFiles({ store: st, integ });
    const heads = await read('the host\'s branches', () => {
      if (typeof host.pushUrl !== 'string') throw new Error('the host has no push address');
      return remoteHeads(root, host.pushUrl, genv, gitOpts);
    });
    const epicsTouching = [];
    const epicTips = new Map();
    for (const [name, sha] of heads) {
      const m = epicRe.exec(name);
      if (!m || epicBranches.has(name)) continue;
      let tip = safe(() => commitOf(root, sha, genv), null);
      if (!tip) tip = await read(`${name} from the host`, () => fetchBranch(root, host.pushUrl, name, genv, { ...gitOpts, into: TEAM_REF(name) }));
      if (!tip) continue;
      epicTips.set(name, tip);
      const v = safe(() => verifyEpicAt({ root, env: genv, branch: name, epic: m[1], keys, repoId: st.repoId, ref: tip }), { ok: false });
      if (!v.ok || mine.has(v.keyId)) continue; // not a MIRAI epic, or this laptop's
      if (integ && safe(() => isAncestor(root, tip, integ, genv), false)) continue; // already merged
      const base = (integ && safe(() => mergeBase(root, integ, tip, genv), null)) ?? v.record.base_sha;
      const theirs = workFiles(safe(() => changedNames(root, base, tip, genv), []));
      const overlap = theirs.filter((f) => minesFiles.has(f)).sort();
      if (!overlap.length) continue;
      epicsTouching.push({ epic: m[1], owner: labelOf(v.keyId), files_count: overlap.length, files: overlap.slice(0, 5) });
    }
    epicsTouching.sort((a, b) => a.epic.localeCompare(b.epic));

    // (3) Team totals for the week (56-31): merged MRs from the host, what each holds from the
    // records committed with it (its trailers, its signed epic or branch record).
    const merged = await read(`the merged ${hostWords(null).short}s`, () => need(host, 'mergedMrs', `merged ${hostWords(null).short}s`)({ since: from.toISOString(), timeout: timeoutMs }));
    let integFetched = false;
    const totals = { mrs_merged: 0, tickets_landed: 0, tickets_merged: 0, epics_merged: 0 };
    const landed = new Set();
    const mergedTickets = new Set();
    const people = new Map();
    const person = (owner) => {
      if (!people.has(owner)) people.set(owner, { owner, mrs_merged: 0, tickets_landed: 0 });
      return people.get(owner);
    };
    const ownerOfTicket = (sha, ticket, branch) => {
      const bytes = safe(() => blobAt(root, sha, recordPath(ticket), genv, { maxBytes: 64 * 1024 }), null);
      const v = bytes && branch ? safe(() => verifyBranchRecord(bytes, { branch, keys, repoId: st.repoId }), { ok: false }) : { ok: false };
      return v.ok ? labelOf(v.keyId) : 'unknown';
    };
    for (const mr of Array.isArray(merged) ? merged : []) {
      const at = Date.parse(mr?.mergedAt ?? '');
      if (!Number.isFinite(at) || at < from.getTime() || at >= to.getTime()) continue;
      if (typeof mr.mergeSha !== 'string' || !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(mr.mergeSha)) continue;
      const intoInteg = mr.base === integBranch;
      const intoEpic = typeof mr.base === 'string' && epicRe.test(mr.base);
      if (!intoInteg && !intoEpic) continue;
      // A merge not here yet (another laptop's): the integration branch is fetched once, which
      // also holds the lands of the epics merged into it.
      if (!safe(() => commitOf(root, mr.mergeSha, genv), null) && !integFetched) {
        integFetched = true;
        const got = await read('the integration branch from the host', () => fetchBranch(root, host.pushUrl, integBranch, genv, { ...gitOpts, into: HOST_INTEGRATION_REF(integBranch) }));
        if (got && !integ) integ = got;
      }
      if (!safe(() => commitOf(root, mr.mergeSha, genv), null)) continue; // its commits aren't here: not counted (mine)
      const side = safe(() => rangeCommits(root, `${mr.mergeSha}^1..${mr.mergeSha}`, genv, { max: 5000 }), null) ?? [];
      const tickets = ticketsIn(side, trailer);
      const em = typeof mr.head === 'string' ? epicRe.exec(mr.head) : null;
      let epicSigner = null;
      if (intoInteg && em) {
        const bytes = safe(() => blobAt(root, mr.mergeSha, epicRecordPath(em[1]), genv, { maxBytes: 64 * 1024 }), null);
        const v = bytes ? safe(() => verifyEpicRecord(bytes, { branch: mr.head, keys, repoId: st.repoId }), { ok: false }) : { ok: false };
        if (v.ok && v.record.epic === em[1]) epicSigner = v.keyId;
      }
      if (!tickets.size && !epicSigner) continue; // not a MIRAI MR
      if (intoInteg) {
        totals.mrs_merged += 1;
        if (epicSigner) totals.epics_merged += 1;
        for (const t of tickets) mergedTickets.add(t);
        const owner = epicSigner ? labelOf(epicSigner) : ownerOfTicket(mr.mergeSha, [...tickets][0], mr.head);
        if (perPerson) person(owner).mrs_merged += 1;
      } else {
        for (const t of tickets) {
          if (landed.has(t)) continue;
          landed.add(t);
          if (perPerson) person(ownerOfTicket(mr.mergeSha, t, mr.head)).tickets_landed += 1;
        }
      }
    }
    totals.tickets_landed = landed.size;
    totals.tickets_merged = mergedTickets.size;
    const per_person = perPerson ? [...people.values()].sort((a, b) => a.owner.localeCompare(b.owner)) : null;
    return { state: 'ok', epics_touching: epicsTouching, reviews, totals, per_person };
  } catch (err) {
    if (err instanceof HostRead) return unreadable(err.message);
    return unreadable(`the team section couldn't be read: ${err?.message ?? 'unknown'}`);
  }
}
