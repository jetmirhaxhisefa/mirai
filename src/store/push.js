import { pushBranch } from './git.js';
import { appendEvent } from './journal.js';

// Unit 58j (S4): every push of MIRAI's goes through here. Before the push, one `pushed` line says the
// branch, the commit and what it is for, so a crash can't lose it: "is this commit on the host ours?"
// is one lookup (miraiPushes), for a ticket's start, its ship, its rebase and a hand-over alike. A
// line whose push then fails does no harm: the commit is MIRAI's either way. It says nothing about
// proofs: ship and the hand-over write that, once the push is through (ticketFacts reads only those).
// The one push outside: your key's own branch (src/sign/publish.js, a wall file), never compared.
// `ticket` for a ticket's branch, `item` for any other. Returns pushBranch's { ok, why }.
export function push({ store, host, branch, sha, what, ticket = null, item = null, lease = null }) {
  appendEvent(store, { type: 'pushed', by: 'script', ...(ticket ? { ticket } : {}), ...(item ? { item } : {}), branch, sha, for: what });
  return pushBranch(store.checkout, host.pushUrl, branch, sha, store.gitEnv, { helper: host.helper ?? null, ca: host.ca ?? null, lease });
}
