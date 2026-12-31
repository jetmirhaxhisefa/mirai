import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readBuild } from '../store/attempt.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { treeId } from '../store/git.js';
import { readJournal } from '../store/journal.js';

// F348 to F350: a fixed check of MIRAI's own can refuse valid work, and then refuses it the same way every
// time. Each such refusal is kept (tickets/<T>/own-check.json: the rule, what it refused, what ran). The same
// one again is "likely MIRAI's own check": the ticket parks with that said, and after the session's one retry
// no more are spent on it until MIRAI changes or you sign. The work never passes for it.

const pathOf = (store, ticket) => join(store.dir, 'tickets', ticket, 'own-check.json');

// The MIRAI that runs here: the git tree of the framework copy on the integration branch, or null.
export function miraiBuild(store) {
  try {
    return treeId(store.checkout, `refs/heads/${store.branch}`, '.mirai/framework', store.gitEnv);
  } catch {
    return null;
  }
}

// Your last signed move on the ticket (its seq): an unpark, a restart, an approval of its changed text. A
// plan's approval isn't one: it answers no park.
export const lastSignature = (events, ticket) => events.filter((e) => e.by === 'human' && e.signature && (e.ticket === ticket ? ['status_written', 'ticket_restarted'].includes(e.type) : e.item === ticket && e.type === 'approval' && e.kind === 'ticket')).at(-1)?.seq ?? 0;

// A check's problems ({ code, path?, reason }) as one refusal, or null when they aren't a fixed check's: an
// agent that gave no result, a fresh agent's judgement of a plan.
const NOT_FIXED = Object.freeze(['no-result', 'no-verdict', 'plan-check']);
export function refusalOf(problems, ran) {
  if (!problems?.length || problems.some((p) => NOT_FIXED.includes(p.code))) return null;
  return { rule: [...new Set(problems.map((p) => String(p.code ?? 'lint')))].sort().join(','), input: problems.map((p) => `${p.path ?? ''} ${p.reason ?? ''}`.trim()).join('; ').slice(0, 1000), ran };
}

export function readOwnCheck(store, ticket) {
  try {
    return JSON.parse(readFileSync(pathOf(store, ticket), 'utf8'));
  } catch {
    return null;
  }
}

// Keeps a refusal; returns its record when the same one came before, from the same MIRAI and with no
// signature of yours in between, else null. `changed`: on other work, so it may be the work's gap after all.
export function refusedAgain(store, ticket, refusal) {
  if (!refusal) return null;
  const { events } = readJournal(store);
  const framework = miraiBuild(store);
  const last = readOwnCheck(store, ticket);
  const same = last?.rule === refusal.rule && last.input === refusal.input && last.framework === framework && last.seq >= lastSignature(events, ticket);
  const head = readBuild(store, ticket)?.head ?? null;
  const record = { schema: 1, ...refusal, framework, head, changed: same && (last.head ?? null) !== head, seq: events.at(-1)?.seq ?? 0, times: same ? last.times + 1 : 1, at: new Date().toISOString() };
  ensurePrivateDir(join(store.dir, 'tickets', ticket));
  atomicWrite(pathOf(store, ticket), `${JSON.stringify(record, null, 2)}\n`);
  return same ? record : null;
}
