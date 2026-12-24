import { push } from '../store/push.js';
import { readBuild } from '../store/attempt.js';
import { ticketFlow } from '../epic/flow.js';
import { isStartCommit, ticketStart } from '../store/branch-record.js';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { prePushCheck } from '../hooks/pre-push.js';
import { checkProofs, proofsMessage } from '../proofs/check.js';
import { renderMrDescription } from '../reports/render.js';
import { branchKeys } from '../sign/keys.js';
import { changedNames, commitOf, fetchHostIntegration, isAncestor, mergeBase, remotes } from '../store/git.js';
import { openStore } from '../store/home.js';
import { appendEvent, miraiPushes, readJournal, ticketFacts } from '../store/journal.js';
import { readTicketStatus } from '../store/tickets.js';
import { gateCheck } from '../tests/gate.js';
import { protectionRules } from '../trust/protected.js';
import { snapshot, trustedConfig, trustedRegistry } from '../trust/snapshot.js';
import { describeTicket } from './describe.js';
import { cleanTitle, hostFor } from './host.js';
import { hostWords, projectWords, wordsFor, wordsOfHost } from './words.js';

// `mirai ship <ticket>` (unit 27a; design/01 §11; Jet's decisions 1–5): MIRAI, never an agent,
// pushes a reviewed ticket's branch and opens or updates its one MR against the integration
// branch. No human step: your merge is the gate (D-34). In order, each refusal before anything
// leaves the machine:
//   1. the ticket in review; an MR MIRAI opened already that is now merged or closed → recorded
//      and refused, from any branch (the merge makes the gate check below find nothing to prove);
//      then HEAD on its branch, a clean tree;
//   2. `gate check` passes at HEAD (the review and gate proofs for this code);
//   3. the host (config + remote), its CLI and your login;
//   4. the push check (26a's `prePushCheck`, the hook's own check);
//   5. the base is on the host's integration branch (else the MR would carry your unpushed main);
//   6. the MR: merged or closed → refused, never reopened; locked (GitLab merging it) → refused,
//      try again; the host's branch at a commit MIRAI
//      didn't push → refused, never forced;
//   7. push (when the host's branch isn't at HEAD), then open or update the MR; the journal records
//      both (`pushed` with `proofs: "pass"`, `mr_opened` with its number and URL).
// Returns { ticket, outcome: 'opened' | 'updated' | 'unchanged', mr: { number, url }, head, pushed }.

const fail = (message, code, hint, exitCode = EXIT.BLOCKED) => Object.assign(new MiraiError(message, exitCode), { code, ...(hint ? { hint } : {}) });

// A merged or closed MR: recorded once in the journal (merged derives `done`), then refused.
function endedMr(store, ticket, mr, known, w) {
  if (mr?.state === 'merged') {
    const sha = (x) => (typeof x === 'string' && /^[0-9a-f]{40}$/.test(x) ? x : undefined);
    if (known !== 'merged') appendEvent(store, { type: 'mr_merged', by: 'script', ticket, target: 'integration', ...(sha(mr.head) ? { head: mr.head } : {}), ...(sha(mr.mergeSha) ? { merge_sha: mr.mergeSha } : {}) });
    throw fail(`${ticket}'s ${w.short} ${mr.url} is merged`, 'mr-merged', 'nothing to ship: it\'s done');
  }
  if (mr?.state === 'closed') {
    if (known !== 'closed') appendEvent(store, { type: 'mr_closed', by: 'script', ticket });
    throw fail(`${ticket}'s ${w.short} ${mr.url} is closed`, 'mr-closed', `closing it was your decision, and MIRAI never reopens it: drop the ticket (mirai drop ${ticket}), or reopen the ${w.long} yourself and run it again`);
  }
}

// `hostOf` (tests): the host for { config, remoteUrl, store, env, root }; hostFor by default.
export async function shipTicket({ cwd, env, ticket, now = () => new Date(), hostOf = hostFor }) {
  const store = openStore({ cwd, env });
  const status = readTicketStatus(store, ticket)?.status ?? null;
  if (!status) throw fail(`${ticket} has no status in MIRAI`, 'unknown-ticket', null, EXIT.USAGE);
  if (status.state !== 'in-review') throw fail(`${ticket} is ${status.state}, not in-review: MIRAI ships a ticket after its review passed and its proofs are minted`, 'not-reviewed', `mirai review ${ticket}, then mirai gate record ${ticket}`);
  const last = readBuild(store, ticket);
  const branch = last?.branch;
  if (typeof branch !== 'string') throw fail(`${ticket} has no branch MIRAI built`, 'no-branch', `mirai build ${ticket}`);

  // 1b. An MR MIRAI opened already: its state first, from any branch. Once you merge it, the
  // integration branch holds the code, so the gate check finds nothing to prove and would hide the
  // merge; and you are on main by then, not on the ticket's branch.
  const known = ticketFacts(readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events, ticket);
  if (known.mr === 'merged') throw fail(`${ticket}'s ${projectWords({ cwd, env, store, now }).long} is merged`, 'mr-merged', 'nothing to ship: it\'s done');
  if (known.mr === 'open') {
    const config = trustedConfig(snapshot({ cwd, env, now }));
    const host = hostOf({ config, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null, store, env, root: store.checkout });
    host.checkAuth();
    endedMr(store, ticket, host.findMr(branch), 'open', wordsOfHost(host));
  }
  let gate;
  try {
    gate = gateCheck(store.checkout, branch, store.gitEnv);
  } catch (err) {
    throw fail(err.message, err.code === 'gate-branch' ? 'wrong-branch' : 'dirty', err.hint);
  }
  const head = gate.head;

  // 2. The proofs, with the integration branch's config and keys only.
  const trust = snapshot({ cwd, env, now });
  const config = trustedConfig(trust);
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const proofs = checkProofs({ root: store.checkout, env: store.gitEnv, ticket, commit: head, integration: trust.baseSha, codePaths: config.gate?.code_paths, keys, repoId: store.repoId, rules: protectionRules(trustedRegistry(trust), config).rules, docsRoot: config.docs?.root });
  // Unit 51: a missing qa proof says so, with QA's command.
  if (proofs.outcome !== 'pass') throw fail(`${ticket}: gate check is ${proofs.outcome} at ${head.slice(0, 12)}${proofs.missing?.includes('qa') ? `: ${proofsMessage(proofs, ticket).detail}` : ''}`, proofs.outcome, proofs.missing?.includes('qa') ? proofsMessage(proofs, ticket).hint : `mint the proofs after the review: mirai gate record ${ticket}`);

  // 2b. Unit 38 (Jet's decision 6): a code MR carries no feature documents; those reach the
  // integration branch through their initiative's docs merge request. A lone ticket (no
  // initiative, such as a bug) is the exception: its own ticket file rides with its code. The docs
  // root is outside gate.code_paths, so the proof above holds either way.
  const docsRoot = config.docs?.root ?? 'docs/mirai';
  const ownFile = loneTicketFile(readJournal(store, { keys }).events, ticket, docsRoot);
  // Unit 53 (53-12, 53-13): an epic-flow ticket's changes start at its parent, the epic tip, and
  // its MR targets the epic branch.
  const flow = ticketFlow({ store, trust, config, ticket });
  const start = ticketStart({ root: store.checkout, env: store.gitEnv, ticket, head, keys, repoId: store.repoId, integration: trust.baseSha });
  const from = start.base;
  const docs = from ? changedNames(store.checkout, from, head, store.gitEnv).filter((n) => n === docsRoot || n.startsWith(`${docsRoot}/`)) : [];
  const carried = docs.filter((n) => n !== ownFile);
  const remoteUrl = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
  const pw = wordsFor({ config, remoteUrl });
  if (carried.length) throw fail(`${branch} changes ${carried.length} document${carried.length === 1 ? '' : 's'} under ${docsRoot}/ (${carried.slice(0, 10).join(', ')}): a ticket's code ${pw.long} doesn't carry documents`, 'docs-in-code-mr', `take them off ${branch}; an initiative's documents reach ${config.git.integration_branch} through its docs ${pw.long} (mirai docs publish <initiative>)${ownFile ? '' : '; only a lone ticket\'s own file rides with its code'}`);

  // 3. The host.
  const host = hostOf({ config, remoteUrl, store, env, root: store.checkout });
  const w = wordsOfHost(host);
  host.checkAuth();
  const remoteSha = host.branchTip(branch);

  // 4. The push check: the same one the hook runs (26a, decision 5).
  const zero = '0'.repeat(40);
  const check = prePushCheck({ cwd, env, remote: 'origin', updates: [{ localRef: `refs/heads/${branch}`, localSha: head, remoteRef: `refs/heads/${branch}`, remoteSha: remoteSha ?? zero }], checkHooks: false });
  const ref = check.refs[0];
  if (!check.ok) throw fail(`the push check refused ${branch}: ${ref?.outcome} (${ref?.why ?? ''})`, ref?.outcome ?? 'push-check', ref?.hint);

  // 5. The base on the host.
  const integration = flow.flow === 'epic' ? flow.branch : config.git.integration_branch;
  const base = start.base;
  const tip = host.branchTip(integration);
  if (!tip) throw fail(`the host has no ${integration} branch`, 'base-not-pushed', `push ${integration} first`);
  // Unit 58j (T1): commits this clone doesn't have yet are fetched (into MIRAI's own ref), not asked of you.
  if (!commitOf(store.checkout, tip, store.gitEnv)) fetchHostIntegration(store.checkout, host, integration, store.gitEnv);
  if (!commitOf(store.checkout, tip, store.gitEnv)) throw fail(`the host's ${integration} has commits this clone doesn't`, 'fetch-first', `git fetch origin ${integration}, then run it again`);
  if (!base || !isAncestor(store.checkout, base, tip, store.gitEnv)) throw fail(`${branch} starts from ${base ? base.slice(0, 12) : 'nothing'}, which isn't on the host's ${integration}: the ${w.long} would carry those commits`, 'base-not-pushed', `push ${integration} first: git push origin ${integration}`);

  // 6. The MR and the host's branch.
  const { events } = readJournal(store, { keys });
  const facts = ticketFacts(events, ticket);
  // F305, F308: every commit MIRAI pushed to the branch, a rebase's push included.
  const ours = miraiPushes(events, ticket, branch);
  let mr = host.findMr(branch);
  // Unit 58j: closed by your own restart (`mirai restart` closes it, and the next one replaces it).
  const closed = events.filter((e) => e.type === 'mr_closed' && e.ticket === ticket).at(-1) ?? null;
  if (mr?.state === 'closed' && closed && (closed.restart === true || events.some((e) => e.type === 'ticket_restarted' && e.ticket === ticket && e.seq > closed.seq))) mr = null;
  endedMr(store, ticket, mr, facts.mr, w);
  if (mr?.state === 'locked') throw fail(`${ticket}'s ${w.short} ${mr.url} is locked: GitLab is merging it`, 'mr-locked', 'run it again in a minute');
  let lease = null;
  if (remoteSha && remoteSha !== head) {
    const forward = commitOf(store.checkout, remoteSha, store.gitEnv) && isAncestor(store.checkout, remoteSha, head, store.gitEnv);
    if (!forward) {
      if (!ours.has(remoteSha) && !isStartCommit({ root: store.checkout, env: store.gitEnv, sha: remoteSha, branch, keys, repoId: store.repoId })) throw fail(`${branch} on the host is at ${remoteSha.slice(0, 12)}, a commit MIRAI didn't push`, 'remote-moved', 'someone pushed to the branch: look at it on the host; MIRAI never overwrites it');
      lease = remoteSha; // MIRAI's own branch, rebased since it last pushed it
    }
  }

  // 7. Push, then the MR.
  let pushed = false;
  if (remoteSha !== head) {
    const p = push({ store, host, branch, sha: head, what: 'ship', ticket, lease });
    if (!p.ok) throw fail(`the push of ${branch} was refused: ${p.why}`, 'push-refused', 'look at the branch on the host, then run it again');
    pushed = true;
  }
  if (pushed || facts.head !== head) appendEvent(store, { type: 'pushed', by: 'script', ticket, branch, sha: head, proofs: 'pass' });
  const { data, title: rawTitle } = describeTicket({ store, ticket, head, ticketPath: ticketFileOf(events, ticket, config.docs?.root ?? 'docs/mirai'), base, config });
  // Unit 53 (53-27): a landed ticket's fix round: "BKT-52 fix 1: <your note>".
  const title = cleanTitle(last?.fix_round ? `${ticket} fix ${last.fix_round.n}: ${last.fix_round.note}` : rawTitle);
  const rendered = renderMrDescription(data, { host: host.renderAs, root: store.checkout, home: env.HOME });
  const body = flow.flow === 'epic' ? `${rendered.trimEnd()}\n\n${epicMrNote(flow.branch, config.git.integration_branch, w)}\n` : rendered;
  if (!mr) {
    const made = host.openMr({ base: integration, head: branch, title, body });
    appendEvent(store, { type: 'mr_opened', by: 'script', ticket, head, target: integration, number: made.number, url: made.url });
    // 53-27: the original MR stays merged, with a comment linking the fix round's MR.
    if (last?.fix_round?.mr && host.comment) {
      try {
        host.comment(last.fix_round.mr, `${ticket} was sent back after its land: fix round ${last.fix_round.n} is ${made.url}`);
      } catch {
        // a note only
      }
    }
    return { ticket, outcome: 'opened', mr: made, head, pushed, branch, words: w, ...(flow.flow === 'epic' ? { epic: flow.branch } : {}) };
  }
  const same = (a, b) => String(a ?? '').replace(/\r\n/g, '\n').trim() === String(b ?? '').replace(/\r\n/g, '\n').trim();
  const edited = !same(mr.body, body) || !same(mr.title, title);
  if (edited) host.updateMr(mr.number, { title, body });
  if (facts.mr !== 'open' || facts.url !== mr.url) appendEvent(store, { type: 'mr_opened', by: 'script', ticket, head, target: integration, number: mr.number, url: mr.url });
  return { ticket, outcome: pushed || edited ? 'updated' : 'unchanged', mr: { number: mr.number, url: mr.url }, head, pushed, branch, words: w, ...(flow.flow === 'epic' ? { epic: flow.branch } : {}) };
}

// Where the ticket's file is (unit 51f, rehearsal): the path you approved it at, so a ticket of an
// initiative is read from <docs root>/<initiative>/tickets/; <docs root>/tickets/<KEY>.md otherwise.
// Unit 53 (53-13): what an epic ticket's MR says about who merges it.
export const epicMrNote = (epicBranch, integration, words = hostWords(null)) => `MIRAI lands it in ${epicBranch} once its checks, review and QA pass at its head; the epic's ${words.short} to ${integration} is yours.`;

export function ticketFileOf(events, ticket, docsRoot) {
  const path = events.filter((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'ticket' && e.item === ticket && e.decision !== 'rejected').at(-1)?.path;
  return typeof path === 'string' && path.startsWith(`${docsRoot}/`) && path.endsWith('.md') && !path.split('/').includes('..') ? path : `${docsRoot}/tickets/${ticket}.md`;
}

// A lone ticket's own file (unit 38, decision 6): the path you approved the ticket at, when it is
// directly in the docs root's tickets/ folder (no initiative), or null. A ticket of an initiative
// is in <docs root>/<initiative>/tickets/ and carries nothing.
export function loneTicketFile(events, ticket, docsRoot) {
  const last = events.filter((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'ticket' && e.item === ticket && e.decision !== 'rejected').at(-1);
  const path = last?.path;
  return typeof path === 'string' && path.startsWith(`${docsRoot}/tickets/`) && !path.slice(docsRoot.length + 9).includes('/') ? path : null;
}
