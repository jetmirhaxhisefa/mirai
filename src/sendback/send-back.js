import { readFileSync } from 'node:fs';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { buildRecordPath } from '../agent/build.js';
import { grantRounds } from '../loop/guard.js';
import { driveTicket } from '../run/drive.js';
import { hostFor } from '../ship/host.js';
import { projectWords, wordsOfHost } from '../ship/words.js';
import { branchKeys } from '../sign/keys.js';
import { deriveTicketState } from '../status/derive.js';
import { commitOf, remotes, symbolicBranch, switchBranch, workTreeChanges } from '../store/git.js';
import { openStore } from '../store/home.js';
import { appendEvent, readJournal, ticketFacts } from '../store/journal.js';
import { readTicketStatus, signHumanMove } from '../store/tickets.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { normalizeFindings, sentBacksOf, writeSentBack } from './record.js';

// Send back (unit 46, Scope 4; Jet's decision 5): a built ticket whose MR is open goes back to the
// developer agent with findings: yours, the host comments you ticked (someone else's words, marked
// so), or (unit 48) the reviewer's findings you agreed with. One signed move, `built → in-progress`
// with your note (machines.js); one fix round granted, its proof that move's seq (grantRounds);
// the findings kept for the fix round (record.js); a signed `ticket_sent_back` line. Then the same
// drive as `mirai run`: the fix round, the reviewer again, the proofs, the push and the MR updated.

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });
const NOTE = /^[^\n\r]{1,500}$/;

function readBuild(store, ticket) {
  try {
    return JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
  } catch {
    return null;
  }
}

// What a send-back of `ticket` would start from, checked, without writing anything: { store,
// status, facts, branch, head, last }. Refused unless the ticket is built with its MR open, your
// copy of its branch is MIRAI's last push, and the work tree is clean.
export function sendBackCheck({ cwd, env, ticket }) {
  const store = openStore({ cwd, env });
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const { events } = readJournal(store, { keys });
  const status = readTicketStatus(store, ticket, { events })?.status ?? null;
  const facts = ticketFacts(events, ticket);
  const { state } = deriveTicketState(status, facts);
  const words = projectWords({ cwd, env, store });
  if (state !== 'built') throw fail(`${ticket} is ${state}, not built: only a built ticket's ${words.long} is sent back`, 'not-built', `mirai show ${ticket}`);
  if (facts.mr !== 'open') throw fail(`${ticket}'s ${words.long} is ${facts.mr}, not open: a send-back updates an open one`, 'mr-not-open', `reopen it on the host first, or drop the ticket: mirai drop ${ticket}`);
  const last = readBuild(store, ticket);
  const branch = last?.branch;
  if (typeof branch !== 'string') throw fail(`${ticket} has no branch MIRAI built`, 'no-branch', `mirai show ${ticket}`);
  const head = commitOf(store.checkout, `refs/heads/${branch}`, store.gitEnv);
  if (!head || head !== facts.head) throw fail(`your copy of ${branch} isn't MIRAI's last push (${String(facts.head ?? '?').slice(0, 12)})`, 'head-moved', `look at the branch (git log ${branch}); a commit of yours after MIRAI's push isn't sent back`);
  if (workTreeChanges(store.checkout, store.gitEnv).length) throw fail('the work tree has uncommitted changes', 'dirty-tree', 'commit or stash them first');
  return { store, status, facts, branch, head, last };
}

// The signed part, for the review screen, `mirai send-back` and the inbox (46), and unit 48 (the
// reviewer's agreed findings: `{ source: 'reviewer', id, kind, category?, file?, line?, claim }`).
// `findings`: [{ source: 'owner', claim, file?, line? } | { source: 'host', comment, author, claim,
// file?, line? } | the reviewer's], as given; `note`: your one line; `signer`: your key (mirai's
// decisionSigner). Returns { ticket, round, seq, branch, head, findings } (the findings with ids).
export function sendBackMove({ cwd, env, ticket, findings, note, signer, now = () => new Date() }) {
  if (!signer) throw new TypeError('a send-back is signed with your key');
  if (typeof note !== 'string' || !NOTE.test(note) || !/\S/.test(note)) throw fail('the note is one line of 1 to 500 characters: why it goes back; nothing was written', 'bad-note');
  const sent = normalizeFindings(findings);
  const { store, status, facts, branch, head, last } = sendBackCheck({ cwd, env, ticket });
  // The fix round runs on the ticket's branch.
  if (symbolicBranch(store.checkout, 'HEAD', store.gitEnv) !== branch) switchBranch(store.checkout, branch, null, store.gitEnv);
  const seq = signHumanMove(store, signer, { ticket, state: 'in-progress', note, ...(status?.replans !== undefined ? { replans: status.replans } : {}) }, { expectSeq: status?.seq ?? null, move: { note } });
  grantRounds(store, ticket, { rounds: 1, note, proof: seq, now });
  const round = (sentBacksOf(store, ticket).at(-1)?.n ?? 0) + 1;
  writeSentBack(store, ticket, round, { ticket, round, at: now().toISOString(), status_seq: seq, key_id: signer.keyId, branch, commit: head, launch: last.launch ?? null, mr: facts.number ?? null, note, findings: sent });
  const host = sent.filter((x) => x.source === 'host');
  const reviewer = sent.filter((x) => x.source === 'reviewer');
  appendEvent(store, {
    type: 'ticket_sent_back',
    by: 'human',
    ticket,
    status_seq: seq,
    round,
    findings: sent.map((x) => x.id),
    ...(host.length ? { host_comments: host.map((x) => ({ id: x.comment, author: x.author, finding: x.id })) } : {}),
    ...(reviewer.length ? { reviewer: reviewer.map((x) => x.id) } : {}),
  }, { signer });
  return { ticket, round, seq, branch, head, findings: sent };
}

// The whole send-back: the signed move, then the drive (fix, review, proofs, push, MR updated).
// Returns the move's result with `run` (driveTicket's), or `error` when the run didn't start (the
// ticket is in-progress then, and `mirai run <ticket>` goes on from it).
// `preflight` (unit 47): doctor's check before the run, as driveTicket takes it (null skips it).
// Unit 48: `afterMove(moved, signer)`, called once the signed move is made and before the run (the
// review screen signs your marks there); what it throws is returned as `afterMoveError`, never the
// send-back's.
export async function sendBack({ cwd, env, ticket, findings, note, signer, now = () => new Date(), drive = driveTicket, launchOptions = {}, steps, onEvent, caffeinate, sleep, preflight, afterMove = null }) {
  const moved = sendBackMove({ cwd, env, ticket, findings, note, signer, now });
  let afterMoveError = null;
  if (afterMove) {
    try {
      afterMove(moved, signer);
    } catch (err) {
      afterMoveError = err;
    }
  }
  const extra = afterMoveError ? { afterMoveError } : {};
  try {
    const run = await drive({ cwd, env, ticket, via: 'terminal', launchOptions, now, ...(steps ? { steps } : {}), ...(onEvent ? { onEvent } : {}), ...(caffeinate ? { caffeinate } : {}), ...(sleep ? { sleep } : {}), ...(preflight !== undefined ? { preflight } : {}) });
    return { ...moved, ...extra, run };
  } catch (err) {
    return { ...moved, ...extra, run: null, error: err };
  }
}

// The MR's open comments, from the host: { comments, words }. A host that can't be read is an
// error for the caller to show; your own findings don't need it.
export function openComments({ cwd, env, ticket, hostOf = hostFor }) {
  const store = openStore({ cwd, env });
  const facts = ticketFacts(readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events, ticket);
  if (!facts.number) return { comments: [], words: null };
  const config = trustedConfig(snapshot({ cwd, env }));
  const h = hostOf({ config, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null, store, env, root: store.checkout });
  h.checkAuth();
  return { comments: h.listComments(facts.number), words: wordsOfHost(h) };
}
