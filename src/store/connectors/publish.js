import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';

import { push } from '../push.js';
import { MiraiError } from '../../cli/errors.js';
import { REGISTRY_DIR } from '../../cli/commands/lint.js';
import { EXIT } from '../../cli/exit-codes.js';
import { identity } from '../../agent/commit.js';
import { docsPushScan } from '../../hooks/pre-push.js';
import { loadRegistry } from '../../config/registry.js';
import { lintPaths, projectOf } from '../../lint/lint.js';
import { cleanTitle, hostFor } from '../../ship/host.js';
import { hostWords, wordsOfHost } from '../../ship/words.js';
import { contentHash } from '../../sign/sign.js';
import { plain } from '../../status/text.js';
import { projectOverlays } from '../../trust/overlays.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';
import { catBlobs, changedNames, commitOf, docsCommit, fetchHostIntegration, filesCommit, HOST_INTEGRATION_REF, isAncestor, lsTree, mergeBase, remotes, setDocsBranch } from '../git.js';
import { openStore } from '../home.js';
import { appendEvent, readJournal } from '../journal.js';
import { checkInitiative, readUnder } from './common.js';
import { openDocsStore } from './index.js';
import { approvalGaps, documentRows, signedWithSet } from './state.js';
import { checkedContextPaths, CONTEXT_PATHS, contextFilesFor, settleContext, signedHash } from './context-files.js';
import { LONE_KEY, approvedFiles, landCheckout, loneBranchOf, loneGaps, loneSet } from './lone.js';
import { readFrontmatter } from '../../lint/frontmatter.js';
import { adrSettings, indexPathOf, initiativeAdrPaths, listAdrs, renderIndex, treeReader, workTreeReader } from '../../adr/adr.js';

// The docs merge request (unit 38, Scope 4; Jet's decisions 1 and 3). One per initiative:
// - `mirai docs publish <initiative>` commits the initiative's folder under the docs root on
//   `docs/<initiative>` (made from the integration branch on its first publish), without touching
//   your work tree or current branch, pushes it, and opens the merge request through the host
//   (GitHub or GitLab, 27a/27b). A later publish updates the same branch and merge request. Its
//   description names each document with its approval state.
// - Documents only: a diff that touches anything outside the initiative's folder is refused before
//   the push, listing the paths. Two exact files may go along, under Jet's permission: context-files.js.
// - `mirai docs merge <initiative>` merges it, pinned to its head, once every document in it has
//   your signed approval matching its file at that head, the lint is clean, and the epic's signed
//   approval covers the ticket set. Your signed approvals are the gate; there is no second question.
//   The host still waiting (checks running, a reviewer) leaves it open, with what it waits for.
// The journal gets `docs_published` and `docs_merged`. Unit 45's ticket-set approval calls
// docsMerge too.

const DOC_MAX = 1024 * 1024;
const FILES_MAX = 500;
const fail = (message, code, hint, exitCode = EXIT.BLOCKED) => Object.assign(new MiraiError(message, exitCode), { code, ...(hint ? { hint } : {}) });
export const docsBranchOf = (initiative) => `docs/${initiative}`;

// What both commands start from: the store (repo only), the trust root's config, the host.
function setup({ cwd, env, initiative, hostOf, now }) {
  // Unit 51j: a lone ticket's key in place of an initiative's name.
  if (LONE_KEY.test(String(initiative))) return setupLone({ cwd, env, key: initiative, hostOf, now });
  checkInitiative(initiative);
  const store = openStore({ cwd, env });
  const trust = snapshot({ cwd, env, now });
  const config = trustedConfig(trust);
  const conn = openDocsStore({ store, config });
  if (conn.kind !== 'repo') return { local: true, conn, store, config };
  const remoteUrl = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
  const host = hostOf({ config, remoteUrl, store, env, root: store.checkout });
  return { store, trust, config, conn, host, remoteUrl, folder: `${conn.docsRoot}/${initiative}`, branch: docsBranchOf(initiative), integration: config.git.integration_branch };
}

// Unit 51j: a lone ticket's docs merge request: its set (the ticket and the interview its approval
// binds), the tickets folder, and its own branch.
function setupLone({ cwd, env, key, hostOf, now }) {
  const store = openStore({ cwd, env });
  const trust = snapshot({ cwd, env, now });
  const config = trustedConfig(trust);
  const conn = openDocsStore({ store, config });
  if (conn.kind !== 'repo') return { local: true, conn, store, config };
  const integration = config.git.integration_branch;
  const set = loneSet({ events: readJournal(store).events, key, docsRoot: conn.docsRoot, integration });
  const remoteUrl = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
  const host = hostOf({ config, remoteUrl, store, env, root: store.checkout });
  return { store, trust, config, conn, host, remoteUrl, folder: `${conn.docsRoot}/tickets`, branch: loneBranchOf(key), integration, set };
}

// The initiative's files in the work tree: [{ path (repo path), bytes }]. Every entry must be a
// regular file (a link or a folder other than tickets/ is refused: documents are real files).
function folderFiles(conn, initiative) {
  const dir = conn.dir(initiative);
  let info;
  try {
    info = lstatSync(dir);
  } catch {
    throw fail(`there is no initiative ${initiative}: ${conn.docsRoot}/${initiative}/ doesn't exist`, 'unknown-initiative', `an initiative is a folder under the docs root (${conn.docsRoot}/)`, EXIT.USAGE);
  }
  if (info.isSymbolicLink() || !info.isDirectory()) throw fail(`${conn.docsRoot}/${initiative} isn't a real folder`, 'not-folder', 'documents are real files in a real folder, not links');
  const out = [];
  const walk = (abs) => {
    for (const name of readdirSorted(abs)) {
      const p = join(abs, name);
      const st = lstatSync(p);
      const rel = conn.relOf(p);
      if (st.isSymbolicLink()) throw fail(`${rel} is a symbolic link; nothing was published`, 'link-in-folder', 'documents are real files: replace the link with the file');
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) {
        if (st.size > DOC_MAX) throw fail(`${rel} is larger than 1 MB; nothing was published`, 'too-large');
        out.push({ path: rel, bytes: readUnder(conn.base, p) });
      }
      if (out.length > FILES_MAX) throw fail(`${conn.docsRoot}/${initiative}/ holds more than ${FILES_MAX} files`, 'too-many');
    }
  };
  walk(dir);
  return out;
}
// The initiative's files your approval of its ticket set signs too, [] on the local store (F236).
export const setFiles = (conn, initiative) => (conn?.kind === 'repo' ? signedWithSet(folderFiles(conn, initiative)) : []);
const readdirSorted = (d) => readdirSync(d).filter((n) => !n.startsWith('.')).sort();

// The docs-only rule (the roadmap's done-when): every path the docs branch changes against its
// base on the integration branch is inside the initiative's folder.
export function outsideFolder(names, folder, allowed = []) {
  const also = new Set(allowed);
  return names.filter((n) => !n.startsWith(`${folder}/`) && !also.has(n));
}

// Unit 61 (45's re-check, Jet's "A"): the ADR folder's files the initiative's docs merge request
// carries: its ADRs, the ones they superseded (from your signed lines), and the index as it is with
// them, on top of the integration branch's folder. { folder, files: [{ path, bytes }] }; no files
// when the initiative has no ADR.
function adrFilesFor({ store, config, initiative, tip, events }) {
  const s = adrSettings(config);
  const work = workTreeReader(store.checkout);
  const paths = initiativeAdrPaths(listAdrs(work, s), events, initiative);
  const files = paths.map((path) => ({ path, bytes: work.read(path) })).filter((f) => f.bytes);
  if (!files.length) return { folder: s.folder, files: [] };
  const atTip = treeReader({ lsTree, catBlobs }, store.checkout, tip, store.gitEnv, files);
  files.push({ path: indexPathOf(atTip, s), bytes: Buffer.from(renderIndex(listAdrs(atTip, s))) });
  return { folder: s.folder, files };
}

// The ADR folder's paths a docs merge request may change at `head`: the initiative's ADRs as they
// are there, the ones their signed lines superseded, and the index.
function adrPathsAt({ store, config, initiative, head, events }) {
  const s = adrSettings(config);
  const atHead = treeReader({ lsTree, catBlobs }, store.checkout, head, store.gitEnv);
  const paths = initiativeAdrPaths(listAdrs(atHead, s), events, initiative);
  return { s, reader: atHead, index: indexPathOf(atHead, s), paths: [...paths, indexPathOf(atHead, s)] };
}

// The merge request's description: each document with its approval state, from the journal.
function describe({ store, conn, initiative, files }) {
  const rows = documentRows({ store, conn, initiative });
  const byRel = new Map(rows.map((r) => [r.rel, r]));
  const lines = [`Documents of the initiative **${initiative}**, published by MIRAI (unit 38). Documents only: no code.`, '', '| Document | Type | Id | State |', '| --- | --- | --- | --- |'];
  for (const f of files) {
    const r = byRel.get(f.path) ?? (f.path.includes('/tickets/') ? { type: 'ticket', id: null, state: 'with its epic' } : CONTEXT_PATHS.includes(f.path) ? { type: 'context', id: null, state: 'approved' } : { type: '—', id: null, state: '—' });
    lines.push(`| \`${f.path.replace(/[|`]/g, '')}\` | ${String(r.type ?? '—').replace(/[|`]/g, '')} | ${String(r.id ?? '—').replace(/[|`]/g, '')} | ${r.state} |`);
  }
  lines.push('', 'MIRAI merges this after your signed approvals: every document as it is here, and the epic approved with its tickets (`mirai docs merge`). Please don\'t push to this branch.');
  return lines.join('\n');
}

// Unit 51j: a lone ticket's merge request description.
function describeLone({ set, files, source }) {
  const lines = [`The lone ticket **${set.key}** and its interview, as you approved them, published by MIRAI (unit 51j, read from ${source}). Documents only: no code.`, '', '| Document | State |', '| --- | --- |'];
  for (const f of files) lines.push(`| \`${f.path.replace(/[|`]/g, '')}\` | ${f.path === set.ticket ? 'your signed approval' : set.bound ? 'bound by the ticket\'s approval' : 'not bound yet: approve the ticket again'} |`);
  lines.push('', `MIRAI merges this after your signed approval matches every file here (\`mirai docs merge ${set.key}\`). Please don't push to this branch.`);
  return lines.join('\n');
}

// Unit 51j: an initiative folder that holds only a ticket's interview (for: ticket) is a lone
// ticket's: refused, naming the key from the approval that binds it.
function loneInterviewFolder({ store, conn, initiative, files }) {
  const md = files.filter((f) => /\.md$/i.test(f.path));
  if (md.length !== 1 || !md[0].path.endsWith('/interview.md')) return;
  let fm = null;
  try {
    fm = readFrontmatter(md[0].bytes)?.value ?? null;
  } catch {
    fm = null;
  }
  if (fm?.for !== 'ticket') return;
  const key = readJournal(store).events.filter((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'ticket' && e.decision !== 'rejected' && (e.files ?? []).some((f) => f.path === md[0].path)).at(-1)?.item ?? null;
  throw fail(`${conn.docsRoot}/${initiative}/ holds a ticket's interview (for: ticket), not an initiative's documents: its ticket's own docs ${hostWords(null).long} carries it`, 'lone-ticket-interview', key ? `mirai docs publish ${key}` : `approve its ticket first (mirai approve <KEY> --file ${conn.docsRoot}/tickets/<KEY>.md), then mirai docs publish <KEY>`, EXIT.USAGE);
}

// `mirai docs publish <initiative>`. Returns { outcome: 'opened' | 'updated' | 'unchanged' |
// 'local', branch, head, mr: { number, url }, files: [{ path, state }], pushed }.
export async function docsPublish({ cwd, env, initiative, hostOf = hostFor, now = () => new Date() }) {
  const s = setup({ cwd, env, initiative, hostOf, now });
  if (s.local) return { outcome: 'local', initiative, message: `the local store keeps ${initiative}'s documents on this Mac only: publish does nothing (no branch, no ${hostWords(null).long}), and teammates can't see them` };
  const { store, config, conn, host, folder, branch, integration, set } = s;
  const w = wordsOfHost(host);
  // Unit 51j: a lone ticket's set, read as you approved it (the work tree, or the branch that has it).
  const got = set ? approvedFiles({ store, base: conn.base, set }) : null;
  const files = set ? got.files.filter((f) => f.path === set.ticket) : folderFiles(conn, initiative);
  if (!set) loneInterviewFolder({ store, conn, initiative, files });
  if (!files.some((f) => /\.md$/i.test(f.path))) throw fail(`${folder}/ has no documents to publish`, 'nothing-to-publish', 'write the initiative\'s documents first (mirai-write)');
  // F236: once you signed the ticket set (the epic is as you signed it), a file of it that changed, or one
  // that came in since, doesn't leave this machine. Before that, and for a document with an approval of
  // its own, a publish carries drafts, and the merge refuses them.
  const { events } = readJournal(store);
  if (!set && files.some((f) => events.some((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'epic' && e.decision !== 'rejected' && e.path === f.path && e.content_hash === contentHash(f.bytes)))) {
    const gaps = approvalGaps({ store, docs: files.map((f) => ({ rel: f.path, bytes: f.bytes })), events, words: w }).filter((g) => g.set);
    if (gaps.length) throw Object.assign(fail(`${gaps.length} file${gaps.length === 1 ? '' : 's'} of ${initiative} ${gaps.length === 1 ? 'isn\'t' : 'aren\'t'} as you signed the ticket set: ${gaps.slice(0, 5).map((g) => `${g.path} (${g.gap})`).join('; ')}; nothing was pushed`, 'set-not-approved', gaps[0].hint), { gaps });
  }
  host.checkAuth();

  // The base: the host's integration branch, which this clone must have.
  const tip = host.branchTip(integration);
  if (!tip) throw fail(`the host has no ${integration} branch`, 'base-not-pushed', `push ${integration} first`);
  if (!commitOf(store.checkout, tip, store.gitEnv)) fetchHostIntegration(store.checkout, host, integration, store.gitEnv);
  if (!commitOf(store.checkout, tip, store.gitEnv)) throw fail(`the host's ${integration} has commits this clone doesn't`, 'fetch-first', `git fetch origin ${integration}, then run it again`);

  // The docs branch: MIRAI's own, here and on the host; a commit someone else pushed is never
  // overwritten.
  const local = commitOf(store.checkout, `refs/heads/${branch}`, store.gitEnv);
  const remote = host.branchTip(branch);
  if (remote && remote !== local && !(local && commitOf(store.checkout, remote, store.gitEnv) && isAncestor(store.checkout, remote, local, store.gitEnv))) {
    throw fail(`${branch} on the host is at ${remote.slice(0, 12)}, a commit MIRAI didn't push`, 'remote-moved', 'someone pushed to the docs branch: look at it on the host; MIRAI never overwrites it');
  }
  const parent = local ?? tip;
  const who = identity(env, config);
  const message = set ? `Docs: ticket ${initiative}\n\nThe lone ticket ${initiative} and its interview, as you approved them, published by MIRAI (mirai docs publish).\n` : `Docs: ${initiative}\n\nThe documents of ${initiative}, published by MIRAI (mirai docs publish).\n`;
  // A lone ticket: its file joins the tickets folder (the others stay), its interview its own folder.
  const interview = set ? got.files.find((f) => f.path !== set.ticket) ?? null : null;
  const adr = set ? { folder: interview ? dirname(interview.path) : null, files: interview ? [interview] : [] } : adrFilesFor({ store, config, initiative, tip, events });
  const made = docsCommit(store.checkout, store.gitEnv, { parent, folder, files, message, ...who, ...(adr.files.length ? { extra: adr } : {}), ...(set ? { keep: true } : {}) });
  // 58j: journeys.md and business.md, when you signed them with this initiative (context-files.js).
  const context = set ? [] : contextFilesFor({ store, events, folder, tip });
  const head = context.length ? filesCommit(store.checkout, store.gitEnv, { parent: made.sha, files: context, message: `Context: ${initiative}\n\n${context.map((f) => f.path).join(' and ')}, as you approved with ${initiative}, published by MIRAI (mirai docs publish).\n`, ...who }).sha : made.sha;

  // Documents only, checked on the commit about to be pushed: nothing has left the machine yet.
  const base = mergeBase(store.checkout, tip, head, store.gitEnv);
  const names = base ? changedNames(store.checkout, base, head, store.gitEnv) : [];
  const outside = set ? names.filter((n) => n !== set.ticket && !adr.files.some((f) => f.path === n)) : outsideFolder(names, folder, [...adr.files.map((f) => f.path), ...(base ? checkedContextPaths({ store, events, folder, names, head, base, tip }) : [])]);
  if (!base || outside.length) {
    throw Object.assign(fail(`a docs ${w.long} carries documents only, and ${branch} changes ${outside.length ? `${outside.length} path${outside.length === 1 ? '' : 's'} outside ${folder}/: ${outside.slice(0, 20).join(', ')}` : `no history shared with ${integration}`}; nothing was pushed`, 'not-docs-only', `take those changes off ${branch} (they belong on a code branch), then publish again`), { paths: outside });
  }
  // 26a's push check: the same secret scan a code push gets, over what this push adds. A hit names
  // the pattern and the file, never the secret; nothing is pushed and the docs branch doesn't move.
  if (remote !== head) {
    const scan = docsPushScan({ cwd, env, head, remoteSha: remote });
    if (scan.outcome !== 'pass') {
      throw Object.assign(fail(`the push check refused ${branch}: ${scan.why}; nothing was pushed`, scan.outcome === 'secret' ? 'secret' : scan.outcome, scan.outcome === 'secret' ? 'take it out of the document (and replace it if it was real), then publish again' : 'publish fewer or smaller files at a time'), { findings: scan.findings });
    }
  }
  // A first publish whose documents are on the integration branch already (nothing new: the docs
  // commit is the tip itself) still makes the local docs branch, so the next publish knows the head
  // it pushed (45's P1 dry run: otherwise it refused its own push as "a commit MIRAI didn't push").
  if (head !== parent || local !== head) setDocsBranch(store.checkout, branch, head, local, store.gitEnv);

  let pushed = false;
  if (remote !== head) {
    const p = push({ store, host, branch, sha: head, what: 'docs', item: initiative });
    if (!p.ok) throw fail(`the push of ${branch} was refused: ${p.why}`, 'push-refused', 'look at the branch on the host, then run it again');
    pushed = true;
  }

  const title = cleanTitle(set ? `Docs: ticket ${initiative}` : `Docs: ${initiative}`);
  const body = set ? describeLone({ set, files: [...files, ...adr.files], source: got.source }) : describe({ store, conn, initiative, files: [...files, ...adr.files, ...context] });
  const mr = host.findMr(branch);
  if (mr?.state === 'closed') throw fail(`the docs ${w.long} for ${initiative} (${mr.url}) is closed`, 'mr-closed', 'closing it was your decision, and MIRAI never reopens it: reopen it on the host, then publish again');
  if (mr?.state === 'locked') throw fail(`the docs ${w.long} ${mr.url} is locked: GitLab is merging it`, 'mr-locked', 'run it again in a minute');
  let outcome;
  let number;
  let url;
  if (mr?.state === 'merged' && !names.length) {
    // Published again as it was merged: no second, empty request.
    const there = new Map(pathsAt(store, tip, files.map((f) => f.path)).map((f) => [f.rel, f.bytes]));
    const theirs = files.filter((f) => !there.get(f.path)?.equals(f.bytes)).map((f) => f.path);
    if (theirs.length) throw fail(`${theirs.slice(0, 5).join(', ')} changed on the host's ${integration} after MIRAI merged ${theirs.length === 1 ? 'it' : 'them'}; nothing was published. Run git pull, look at the change, then approve again`, 'docs-changed-there');
    ({ number, url } = mr);
    outcome = 'unchanged';
  } else if (!mr || mr.state === 'merged') {
    const opened = host.openMr({ base: integration, head: branch, title, body });
    ({ number, url } = opened);
    outcome = 'opened';
  } else {
    ({ number, url } = mr);
    const same = (a, b) => String(a ?? '').replace(/\r\n/g, '\n').trim() === String(b ?? '').replace(/\r\n/g, '\n').trim();
    const edited = !same(mr.body, body) || !same(mr.title, title);
    if (edited) host.updateMr(number, { title, body });
    outcome = pushed || edited ? 'updated' : 'unchanged';
  }
  const fileHashes = [...files, ...adr.files, ...context].map((f) => ({ path: f.path, content_hash: contentHash(f.bytes) }));
  appendEvent(store, { type: 'docs_published', by: 'script', item: initiative, branch, head, number, ...(url ? { url } : {}), files: fileHashes });
  if (set) return { outcome, branch, head, pushed, mr: { number, url }, files: [...files, ...adr.files].map((f) => ({ path: f.path, abs: join(conn.base, f.path), state: f.path === set.ticket ? 'approved' : set.bound ? 'bound by its approval' : 'not bound yet' })), folder: join(conn.base, folder), config, store, remoteUrl: s.remoteUrl, words: w, source: got.source, lone: true };
  const rows = new Map(documentRows({ store, conn, initiative }).map((r) => [r.rel, r.state]));
  return { outcome, branch, head, pushed, mr: { number, url }, files: files.map((f) => ({ path: f.path, abs: join(conn.base, f.path), state: rows.get(f.path) ?? (f.path.includes('/tickets/') ? 'with its epic' : '—') })), folder: conn.dir(initiative), config, store, remoteUrl: s.remoteUrl, words: w };
}

// The initiative's files at a commit: [{ rel, bytes }].
function filesAt(store, head, folder) {
  const entries = (lsTree(store.checkout, head, folder, store.gitEnv, { recursive: true, sizes: true }) ?? []).filter((e) => e.type === 'blob');
  if (entries.some((e) => e.mode === '120000')) throw fail(`the docs branch has a symbolic link in ${folder}/`, 'link-in-folder');
  const total = entries.reduce((n, e) => n + (e.size ?? 0), 0);
  const blobs = catBlobs(store.checkout, entries.map((e) => e.sha), store.gitEnv, { maxBytes: DOC_MAX, maxTotal: total + 1024 });
  return entries.map((e) => ({ rel: e.path, bytes: blobs.get(e.sha) ?? Buffer.alloc(0) }));
}

// Unit 51j: named files at a commit: [{ rel, bytes }] (a lone ticket's request).
function pathsAt(store, head, paths) {
  const entries = paths.flatMap((p) => (lsTree(store.checkout, head, p, store.gitEnv, { sizes: true }) ?? []).filter((e) => e.type === 'blob' && e.path === p));
  if (entries.some((e) => e.mode === '120000')) throw fail('the docs branch has a symbolic link where a document should be', 'link-in-folder');
  const total = entries.reduce((n, e) => n + (e.size ?? 0), 0);
  const blobs = catBlobs(store.checkout, entries.map((e) => e.sha), store.gitEnv, { maxBytes: DOC_MAX, maxTotal: total + 1024 });
  return entries.map((e) => ({ rel: e.path, bytes: blobs.get(e.sha) ?? Buffer.alloc(0) }));
}

// Whether a path is at a commit, for the lint's links (lintPaths' `there`): { path, read? } or null.
function atCommit(store, ref) {
  const known = new Map();
  const blob = (e) => catBlobs(store.checkout, [e.sha], store.gitEnv, { maxBytes: DOC_MAX, maxTotal: DOC_MAX + 1024 }).get(e.sha);
  const find = (rel) => {
    const e = (lsTree(store.checkout, ref, rel, store.gitEnv, { sizes: true }) ?? []).find((x) => x.path === rel);
    return e ? { path: rel, ...(e.type === 'blob' && e.mode !== '120000' && e.size <= DOC_MAX ? { read: () => blob(e) } : {}) } : null;
  };
  return (rel) => {
    if (!known.has(rel)) known.set(rel, find(rel));
    return known.get(rel);
  };
}

// F368: what a link leads to once an initiative's request is merged, for the check before your signature and
// the one at the merge: a path the request carries is as the request has it (`carried`), and every other one
// as it is on the integration branch (`tip`), which may have gone on since the docs branch was made.
function afterMerge(store, { tip, paths, carried }) {
  const onTip = atCommit(store, tip);
  return (rel) => {
    if (rel === '' || rel === '.') return { path: '.' };
    if (paths.includes(rel)) return carried(rel) || null;
    return paths.some((p) => p.startsWith(`${rel}/`) && carried(p)) ? { path: rel } : onTip(rel);
  };
}

const LINK_HINT = 'a link\'s file has to be merged already or go along with these documents: merge that one first (another initiative\'s documents: mirai docs merge <its name>; merged on the host already: git fetch origin), or take the link out';

// The links in an initiative's documents (all, or `only` these) that its docs merge would refuse, asked
// before your signature: [{ path, errors }]. The request carries what publish would: the folder, the
// initiative's ADRs with their index, the context files you signed for it, and those this approval adds
// (`adds`: { path: bytes }). `waits` on an error: the other initiative whose documents have the file (or the
// heading) here but aren't merged yet, which is no fault while both are being planned. With no remote there is no such merge: none.
export function unmergedLinks({ store, config, conn, registry, project, folder, only = null, adds = {} }) {
  if (conn?.kind !== 'repo' || !remotes(store.checkout, store.gitEnv).get('origin')) return [];
  const branch = config.git.integration_branch;
  const known = [`refs/remotes/origin/${branch}`, HOST_INTEGRATION_REF(branch)].map((r) => commitOf(store.checkout, r, store.gitEnv)).filter(Boolean);
  const tip = known.length === 2 && isAncestor(store.checkout, known[0], known[1], store.gitEnv) ? known[1] : known[0] ?? commitOf(store.checkout, `refs/heads/${branch}`, store.gitEnv);
  if (!tip) return [];
  const { events } = readJournal(store);
  const s = adrSettings(config);
  const work = workTreeReader(store.checkout);
  const adrs = initiativeAdrPaths(listAdrs(work, s), events, posix.basename(folder));
  const index = adrs.length ? indexPathOf(work, s) : null;
  const paths = [
    ...folderFiles(conn, posix.basename(folder)).map((f) => f.path),
    // A file the folder no longer has goes from the branch with the request.
    ...(lsTree(store.checkout, tip, folder, store.gitEnv, { recursive: true }) ?? []).map((e) => e.path),
    ...adrs, ...(index ? [index] : []), ...CONTEXT_PATHS.filter((p) => signedHash(events, p, folder) !== null), ...Object.keys(adds),
  ];
  const carried = (rel) => (adds[rel] ? { path: rel, read: () => adds[rel] } : existsSync(join(store.checkout, rel)) || (rel === index ? { path: rel } : null));
  const broken = (o) => lintPaths({ root: conn.base, paths: (only ?? [folder]).map((p) => join(conn.base, p)), files: null, registry, docsRoot: conn.docsRoot, project, repo: store.checkout, ...o }).problems.filter((p) => ['missing-file', 'missing-anchor'].includes(p.code));
  const found = broken({ there: afterMerge(store, { tip, paths, carried }) });
  if (!found.length) return [];
  const here = new Set(broken({}).map((p) => `${p.file}:${p.line}:${p.column}`));
  const ownerOf = (rel = '') => (rel.startsWith(`${conn.docsRoot}/`) ? rel.slice(conn.docsRoot.length + 1).split('/')[0] : listAdrs(work, s).find((a) => a.path === rel)?.initiative) ?? null;
  return found.map(({ target, ...p }) => {
    const owner = here.has(`${p.file}:${p.line}:${p.column}`) ? null : ownerOf(target);
    const waits = owner && owner !== posix.basename(folder) ? owner : null;
    const again = /\/prd\.md$/.test(p.file) ? ' and approve the PRD again' : /\/(?:epic-[^/]*|tickets\/[^/]*)$/.test(p.file) ? '' : ' and approve that document again';
    return { path: p.file, errors: [{
      ...p,
      ...(p.code === 'missing-file' ? { reason: `a link points to a file that won't be on ${branch} after the merge`, hint: LINK_HINT } : {}),
      ...(waits ? { waits, target, hint: `merge the documents of ${waits} first (mirai docs merge ${waits}; merged on the host already: git fetch origin), or take the link out${again}` } : {}),
    }] };
  });
}

// The lint, as `mirai lint` runs it, on the files at the head: they are written to a private
// temporary folder and linted there with the project's approved overlays (unit 37), any skipped
// overlay reported. Returns { errors: [{ file, line, reason }], skipped: [lines] }.
// `beside`: files the documents are rendered from, copied and not linted (the ADRs, F236). A link's file is
// asked of `there` (F368: another initiative, a code file, the README).
function lintAt({ cwd, env, store, config, conn, files, there, beside = [] }) {
  const own = projectOverlays({ cwd, env, registry: loadRegistry(REGISTRY_DIR), checkout: store.checkout });
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-docs-lint-')));
  try {
    for (const f of [...beside, ...files]) {
      mkdirSync(join(tmp, dirname(f.rel)), { recursive: true });
      writeFileSync(join(tmp, f.rel), f.bytes);
    }
    // The documents' cited code (a technical note's, an HLD's) is checked in your checkout: the copy holds the docs only.
    const r = lintPaths({ root: tmp, paths: [join(tmp, conn.docsRoot)], files: null, registry: own.registry, docsRoot: conn.docsRoot, project: projectOf(config), repo: store.checkout, there });
    const linted = new Set(files.map((f) => f.rel));
    // F379: a change you signed is in business.md already, and a later one may have changed those lines again.
    return { errors: r.problems.filter((p) => p.severity === 'error' && linted.has(p.file) && p.code !== 'business-change-stale'), skipped: [...(own.note ? [own.note] : []), ...own.skipped.map((x) => x.line)] };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// `mirai docs merge <initiative>`. Returns { outcome: 'merged' | 'already-merged' | 'waiting' |
// 'local', … }; every refusal throws, naming the gap, with nothing merged.
export async function docsMerge({ cwd, env, initiative, hostOf = hostFor, now = () => new Date(), log = () => {} }) {
  const s = setup({ cwd, env, initiative, hostOf, now });
  if (s.local) return { outcome: 'local', message: `the local store keeps ${initiative}'s documents on this Mac only: there is no docs ${hostWords(null).long} to merge` };
  const { store, config, conn, host, folder, branch, integration, set } = s;
  const w = wordsOfHost(host);
  const { events } = readJournal(store);
  const published = events.filter((e) => e.type === 'docs_published' && e.item === initiative).at(-1);
  if (!published) throw fail(`${initiative} has no docs ${w.long} yet`, 'not-published', `run: mirai docs publish ${initiative}`);
  host.checkAuth();
  const live = host.mrState(published.number);
  if (live.state === 'merged') {
    // Published again after its merge: recorded again, so the last approval counts as merged (F368).
    if (!events.some((e) => e.type === 'docs_merged' && e.item === initiative && e.number === published.number && e.seq > published.seq)) {
      const sha = (x) => (typeof x === 'string' && /^[0-9a-f]{40}$/.test(x) ? x : null);
      const mr = host.findMr(branch);
      if (sha(mr?.mergeSha)) appendEvent(store, { type: 'docs_merged', by: 'script', item: initiative, number: published.number, head: live.head, merge_sha: mr.mergeSha });
    }
    // Unit 51j: a lone ticket's merged request still brings your checkout up to it.
    const last = readJournal(store).events;
    const done = last.findLast((e) => e.type === 'docs_merged' && e.item === initiative && e.number === published.number);
    const notes = set ? landCheckout({ store, host, integration }) : done ? settleContext({ store, events: last, host, integration, published, mergeSha: done.merge_sha }) : [];
    return { outcome: 'already-merged', mr: { number: published.number, url: published.url }, store, config, conn, remoteUrl: s.remoteUrl, files: [], words: w, notes, ...(set ? { lone: true, integration } : {}) };
  }
  if (live.state !== 'open') throw fail(`the docs ${w.long} ${published.url ?? w.ref(published.number)} is ${live.state}`, 'mr-closed', 'closing it was your decision: reopen it on the host, then run it again');
  // The head MIRAI checks is the one it published; anything else moved after MIRAI's check.
  if (live.head !== published.head) throw fail(`the docs ${w.long}'s head moved since MIRAI published it (${published.head.slice(0, 12)} → ${live.head.slice(0, 12)}); nothing was merged`, 'mr-head-moved', `someone pushed to ${branch}: look at it on the host; to publish the documents as they are here again: mirai docs publish ${initiative}`);
  if (!commitOf(store.checkout, live.head, store.gitEnv)) throw fail(`this clone doesn't have the docs ${w.long}'s head ${live.head.slice(0, 12)}`, 'fetch-first', `mirai docs publish ${initiative}`);

  // Documents only, again, at the head.
  const tip = host.branchTip(integration);
  // A teammate's commits this clone doesn't have yet: MIRAI gets them, since the links are checked there (F368).
  if (tip && !commitOf(store.checkout, tip, store.gitEnv)) fetchHostIntegration(store.checkout, host, integration, store.gitEnv);
  if (!tip || !commitOf(store.checkout, tip, store.gitEnv)) throw fail(`this clone doesn't have the host's ${integration}, and MIRAI couldn't fetch it; nothing was merged`, 'fetch-first', `git fetch origin ${integration}, then run it again`);
  const base = mergeBase(store.checkout, tip, live.head, store.gitEnv);
  const adrAt = set ? null : adrPathsAt({ store, config, initiative, head: live.head, events });
  // Unit 51j: a lone ticket's request may change only what MIRAI published for it.
  const publishedPaths = (published.files ?? []).map((f) => f.path);
  const changed = base ? changedNames(store.checkout, base, live.head, store.gitEnv) : null;
  const outside = !changed ? ['(no shared history)'] : set ? changed.filter((n) => !publishedPaths.includes(n)) : outsideFolder(changed, folder, [...adrAt.paths, ...checkedContextPaths({ store, events, folder, names: changed, head: live.head, base, tip })]);
  if (outside.length) throw fail(`the docs ${w.long} changes ${outside.length} path${outside.length === 1 ? '' : 's'} outside ${folder}/: ${outside.slice(0, 20).join(', ')}; nothing was merged`, 'not-docs-only', `a docs ${w.long} carries documents only`);

  // Your signed approvals against the files at the head, and the lint.
  const files = set ? pathsAt(store, live.head, publishedPaths) : filesAt(store, live.head, folder);
  const adrDocs = set ? [] : adrAt.paths.filter((p) => p !== adrAt.index).map((p) => ({ rel: p, bytes: adrAt.reader.read(p) })).filter((d) => d.bytes);
  const gaps = set ? loneGaps({ set, docs: files, words: w }) : approvalGaps({ store, docs: [...files, ...adrDocs], events, words: w });
  // The index at the head is the index of the ADRs there.
  if (adrDocs.length) {
    const index = adrAt.reader.read(adrAt.index);
    if (!index || index.toString('utf8') !== renderIndex(listAdrs(adrAt.reader, adrAt.s))) gaps.push({ path: adrAt.index, gap: 'the ADR index isn\'t the index of the ADRs at the head', hint: `mirai docs publish ${initiative} renders it again` });
  }
  const adrs = adrSettings(config);
  const atHead = adrAt?.reader ?? treeReader({ lsTree, catBlobs }, store.checkout, live.head, store.gitEnv);
  const lint = lintAt({ cwd, env, store, config, conn, files, there: afterMerge(store, { tip, paths: changed, carried: atCommit(store, live.head) }), beside: listAdrs(atHead, adrs).map((a) => ({ rel: a.path, bytes: a.bytes })) });
  for (const line of lint.skipped) log(line);
  for (const p of lint.errors.slice(0, 20)) gaps.push({ path: `${p.file}:${p.line}`, gap: `a lint error: ${p.reason}`, hint: p.code === 'missing-file' ? `${LINK_HINT}, approve again, then publish again` : 'fix it, run mirai lint, approve again if it changed an approved file, then publish again' });
  if (gaps.length) {
    throw Object.assign(fail(`the docs ${w.long} for ${initiative} can't be merged yet: ${gaps.length} gap${gaps.length === 1 ? '' : 's'}; nothing was merged`, 'docs-gaps', 'each gap is listed above, with what closes it; then run mirai docs merge again'), { gaps });
  }

  // The host: checks failed refuses; still running, or a rule the host holds it by, waits.
  if (live.ci?.state === 'failed') throw fail(`the docs ${w.long}'s checks failed (${live.ci.checks.filter((c) => c.state === 'failed').map((c) => c.name).slice(0, 5).join(', ')}); nothing was merged`, 'ci-failed', `see the ${w.long} on the host`);
  const waitingFor = live.ci?.state === 'pending' ? `its checks are still running (${live.ci.checks.filter((c) => c.state === 'pending').map((c) => c.name).slice(0, 5).join(', ')})` : live.mergeable === null ? 'the host is still working out whether it can merge it' : live.mergeable !== true ? (live.why ?? 'the host can\'t merge it yet') : null;
  if (waitingFor) return { outcome: 'waiting', waitingFor, mr: { number: published.number, url: published.url }, head: live.head, words: w };

  let merged;
  try {
    merged = host.mergeMr(published.number, { head: live.head });
  } catch (err) {
    if (err.code === 'mr-head-moved') throw fail(`the docs ${w.long}'s head moved while MIRAI was merging it; nothing was merged`, 'mr-head-moved', `look at ${branch} on the host; then mirai docs publish ${initiative} and merge again`);
    throw err;
  }
  appendEvent(store, { type: 'docs_merged', by: 'script', item: initiative, number: published.number, head: live.head, merge_sha: merged.mergeSha });
  // Unit 51j: a lone ticket is built from the integration branch: your checkout goes there, as after mirai merge.
  const notes = set ? landCheckout({ store, host, integration }) : settleContext({ store, events: readJournal(store).events, host, integration, published, mergeSha: merged.mergeSha });
  if (set) return { outcome: 'merged', mr: { number: published.number, url: published.url }, head: live.head, mergeSha: merged.mergeSha, files: files.map((f) => ({ path: f.rel, abs: join(conn.base, f.rel), bytes: f.bytes })), folder: join(conn.base, folder), store, config, conn, remoteUrl: s.remoteUrl, integration, words: w, notes, lone: true, key: set.key };
  return { outcome: 'merged', mr: { number: published.number, url: published.url }, head: live.head, mergeSha: merged.mergeSha, files: files.map((f) => ({ path: f.rel, abs: join(conn.base, f.rel), bytes: f.bytes })), folder: conn.dir(initiative), store, config, conn, remoteUrl: s.remoteUrl, integration, words: w, notes };
}
