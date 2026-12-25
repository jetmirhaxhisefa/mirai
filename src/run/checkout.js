
import { readBuild } from '../store/attempt.js';
import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { changeWords } from '../cli/commands/discard.js';
import { hostFor } from '../ship/host.js';
import { ticketBranches } from '../store/branches.js';
import { commitOf, commitsBetween, fetchBranch, holdsOwnCommits, isAncestor, remotes, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';
import { backToYours } from '../agent/plan-checkout.js';
import { followIntegration } from '../epic/sync.js';
import { runLockHolder } from '../store/global.js';
import { readRunState } from '../store/run.js';
import { readTicketStatus } from '../store/tickets.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';

// Unit 53 (F82, Jet: "a user should not do these steps manually"): before a run (`mirai run`,
// `mirai resume`, the queue), MIRAI puts the checkout where the ticket starts itself:
// - a ticket in flight goes to its own branch (switch only; nothing is fetched);
// - any other starts on the integration branch: MIRAI fetches it (and, for an epic ticket, its epic
//   branch) from the host through the host's credential helper, as `mirai merge` does, switches to
//   it and fast-forwards it when it is strictly behind, with one note.
// Nothing is switched or moved when the tree has changes, when the local integration branch has
// commits the host's doesn't, or when both moved: each refusal says so exactly (53-2). With the host
// out of reach, the local refs are used with a note, unless they disagree (then the trust root's
// refusal stands). Only the named refs are fetched.

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });

// "3 uncommitted changes: modified: a.php, untracked: x.txt (and 1 more)" (52-39's words, 5 at most).
export function changesLine(records) {
  const words = changeWords(records);
  const shown = words.slice(0, 5);
  return `${words.length} uncommitted change${words.length === 1 ? '' : 's'}: ${shown.join(', ')}${words.length > shown.length ? ` (and ${words.length - shown.length} more)` : ''}`;
}

const OFFLINE = (why) => `couldn't reach the host (${why}): using the local refs`;
// The integration branch (and `extra`) fetched from the host. Returns why it couldn't be, or null.
function fetchHost({ store, cwd, env, extra = [], hostOf }) {
  const [root, genv, integration] = [store.checkout, store.gitEnv, store.branch];
  // From the integration branch's committed config (the local commit; the caller decides which one to trust).
  try {
    const remote = remotes(root, genv).get('origin') ?? null;
    const config = trustedConfig(snapshot({ cwd, env, forPush: true }));
    const host = hostOf({ config, remoteUrl: remote, store, env, root });
    for (const b of [integration, ...extra]) {
      try {
        fetchBranch(root, host.pushUrl, b, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
      } catch (err) {
        // An epic branch not on the host yet is no fault; the integration branch must answer.
        if (b === integration) throw err;
      }
    }
    return null;
  } catch (err) {
    return String(err.message ?? err).slice(0, 160);
  }
}

// Unit 58j: before a run reads the project's rules (the trust root wants the integration branch here and
// origin's to agree): strictly behind, after a docs merge MIRAI made on the host or another developer's
// merge you fetched, it goes forward, never by force or a merge commit. Returns the notes: none when
// there is nothing to do, another run is going, or the trust root's own refusal says it better (both moved on).
// `fetch`: the host is asked first (an epic's or a queue's start, whose baseline is this commit's; one
// ticket's own start fetches in prepareCheckout).
export function catchUp({ store, cwd, env, fetch = false, hostOf = hostFor }) {
  const [root, genv, branch] = [store.checkout, store.gitEnv, store.branch];
  try {
    // A run that waits in this repo is asked to step aside by this one: it is no reason to stay behind.
    // A start that records its baseline (`starting`) needs the checkout, whatever the last run's state says.
    const h = runLockHolder(env);
    if (h && h.alive !== false && !(!h.starting && h.repo_id === store.repoId && ['waiting', 'paused'].includes(readRunState(store)?.state))) return [];
  } catch {
    // unreadable: the lock itself says so
  }
  // A start killed while it recorded its baseline left the checkout on no branch: back to yours.
  backToYours(store);
  const here = symbolicBranch(root, 'HEAD', genv);
  if (here === null && holdsOwnCommits(root, null, genv)) throw fail('your checkout is on no branch (a detached HEAD), and it has commits that no branch has: a run would leave them behind', 'wrong-branch', 'keep them on a branch, then run it again: git switch -c <name>');
  const offline = fetch ? fetchHost({ store, cwd, env, hostOf }) : null;
  const notes = offline ? [OFFLINE(offline)] : [];
  const local = commitOf(root, `refs/heads/${branch}`, genv);
  const tracked = commitOf(root, `refs/remotes/origin/${branch}`, genv);
  if (!local || !tracked || local === tracked || !isAncestor(root, local, tracked, genv)) return notes;
  const n = commitsBetween(root, local, tracked, genv);
  const changes = here === branch ? workTreeChanges(root, genv) : [];
  if (changes.length) throw fail(`${branch} is ${n} commit${n === 1 ? '' : 's'} behind origin/${branch}, and MIRAI brings it up to date only with a clean work tree; ${changesLine(changes)}`, 'dirty-tree', 'commit or stash them, then run it again');
  if (followIntegration(root, branch, genv)) notes.push(`brought ${branch} up to date (${n} new commit${n === 1 ? '' : 's'})`);
  return notes;
}

function ownBranches(store, ticket) {
  const last = readBuild(store, ticket);
  let registered = [];
  try {
    registered = ticketBranches(store, ticket);
  } catch {
    registered = [];
  }
  return [...new Set([...registered, ...(last?.branch ? [last.branch] : [])])];
}

const IN_FLIGHT = new Set(['in-progress', 'in-review', 'blocked', 'taken-over']);

// Returns { switched, from, to, behind, offline, notes } (or { skipped } while another run holds
// the run lock: that run's refusal comes from the lock). `extra`: more branches to fetch beside the
// integration branch (an epic ticket's epic branch); `hostOf`: the host, as ship's.
// `ownRun`: the run id of the caller's run (the queue holds the lock itself).
export function prepareCheckout({ store, cwd, env, ticket, extra = [], hostOf = hostFor, ownRun = null }) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const notes = [];
  try {
    const h = runLockHolder(env);
    if (h && h.alive !== false && !(ownRun && h.run_id === ownRun)) return { skipped: true, notes };
  } catch {
    // unreadable: the lock itself says so
  }
  const integration = store.branch;
  const here = symbolicBranch(root, 'HEAD', genv);
  const state = readTicketStatus(store, ticket)?.status?.state ?? null;
  // Only a branch that is still here: a plan taken back leaves the ticket's old one under another name.
  const own = ownBranches(store, ticket).filter((b) => commitOf(root, `refs/heads/${b}`, genv));
  const changes = workTreeChanges(root, genv);
  // A ticket in flight goes to its own branch.
  if (own.length && IN_FLIGHT.has(state)) {
    // Already there: nothing to switch. A dirty tree here (a step cut short) is the run's own check,
    // after a crashed run is taken over, so the takeover happens first.
    if (own.includes(here)) return { switched: false, from: here, to: here, notes };
    const target = own.at(-1);
    if (changes.length) throw fail(`${changesLine(changes)}: commit or stash them, then run it again`, 'dirty-tree', 'commit or stash them, then run it again');
    switchBranch(root, target, null, genv);
    notes.push(`switched from ${here ?? 'a detached HEAD'} to ${target}, ${ticket}'s own branch`);
    return { switched: true, from: here, to: target, notes };
  }
  if (changes.length) throw fail(`${changesLine(changes)}: commit or stash them, then run it again`, 'dirty-tree', 'commit or stash them, then run it again');
  // The host: from the integration branch's committed config (the local commit; the host check
  // below decides whether it is the one to trust).
  const offline = fetchHost({ store, cwd, env, extra, hostOf });
  const local = commitOf(root, `refs/heads/${integration}`, genv);
  const tracked = commitOf(root, `refs/remotes/origin/${integration}`, genv);
  let behind = 0;
  if (local && tracked && local !== tracked) {
    if (isAncestor(root, local, tracked, genv)) behind = commitsBetween(root, local, tracked, genv) ?? 0;
    else {
      // Never moved: the integration branch is yours.
      const ahead = commitsBetween(root, tracked, local, genv) ?? 0;
      if (isAncestor(root, tracked, local, genv)) throw fail(`your ${integration} has ${ahead} commit${ahead === 1 ? '' : 's'} the host's doesn't: push them: git push origin ${integration}`, 'base-not-pushed', `git push origin ${integration}, then run it again`);
      const theirs = commitsBetween(root, local, tracked, genv) ?? 0;
      throw fail(`your ${integration} (${ahead} commit${ahead === 1 ? '' : 's'} the host's doesn't have) and the host's (${theirs} you don't have) have both moved on: bring them together first`, 'base-not-pushed', `bring ${integration} and origin/${integration} together (git pull --rebase or a merge), push, then run it again`);
    }
    // Offline with refs that disagree: the trust root's refusal stands (baseCommit).
    if (offline && behind) behind = 0;
  }
  if (offline) notes.push(OFFLINE(offline));
  let switched = false;
  if (here !== integration && local) {
    switchBranch(root, integration, null, genv);
    switched = true;
  }
  if (behind && tracked) switchBranch(root, integration, tracked, genv);
  const fresh = behind ? `up to date (${behind} new commit${behind === 1 ? '' : 's'})` : '';
  if (switched) notes.push(`switched from ${here ?? 'a detached HEAD'} to ${integration}${behind ? ` and brought it ${fresh}` : ''}`);
  else if (behind) notes.push(`brought ${integration} ${fresh}`);
  return { switched, from: here, to: integration, behind, offline, notes };
}
