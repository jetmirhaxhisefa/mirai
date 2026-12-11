// standin.mjs <work> <ticket> <file> <line text> [--home b] [--no-land] [--start-only] [--land-only] [--commit] [--replace 'old=>new']
// (--commit: a stand-in fix round on the branch MIRAI already made, e.g. after a send-back)
// A stand-in ticket of the epic, with MIRAI's real start (epicFor: the epic branch, the other-machine
// check, the sync, the early push), its real branch and record (prepareBranch), a scripted change
// committed by MIRAI's own commit step, pushed to the stand-in host, its MR opened there through the
// real GitHub adapter (the fake `gh` on PATH), then MIRAI's real land (landTicket), with two
// stand-ins only: the proofs (no Kai/Rex/Ivy ran, so the gate, review and QA proofs are taken as a
// pass of this code from its recorded parent) and the chain's proof check (the record's parent).
// Everything else is MIRAI's: the base check, own files, the machine key, the MR state, CI, the
// tip read again, the machine-signed line, the pinned merge, mr_merged, the branch delete, the epic MR.
// `--home b`: laptop B's store and work tree (prep2.mjs), against the same host.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, ticket, file, text, ...rest] = process.argv.slice(2);
const flag = (k) => rest.includes(k);
const side = rest.includes('--home') ? rest[rest.indexOf('--home') + 1] : 'a';
const base = side === 'a' ? work : join(work, side);
const env = JSON.parse(readFileSync(join(base, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
process.env.HOME = env.HOME;
process.env.PATH = env.PATH;
const cwd = join(base, 'repo');
const { hostFor } = await import(`${WT}/src/ship/host.js`);
const hostOf = (a) => {
  const h = hostFor({ ...a, remoteUrl: 'https://github.com/acme/app.git' });
  return Object.defineProperties({ ...h, pushUrl: join(work, 'host.git') }, { ca: { get: () => h.ca } });
};
const { openStore } = await import(`${WT}/src/store/home.js`);
const { snapshot, trustedConfig } = await import(`${WT}/src/trust/snapshot.js`);
const { branchKeys } = await import(`${WT}/src/sign/keys.js`);
const { loadRecordSigner } = await import(`${WT}/src/sign/signer.js`);
const { epicFor } = await import(`${WT}/src/epic/branch.js`);
const { prepareBranch } = await import(`${WT}/src/agent/branch.js`);
const { commitStep } = await import(`${WT}/src/agent/commit.js`);
const { keepBuild, buildRecordPath } = await import(`${WT}/src/agent/build.js`);
const { pushBranch, commitOf } = await import(`${WT}/src/store/git.js`);
const { appendEvent, readJournal, ticketFacts } = await import(`${WT}/src/store/journal.js`);
const { readTicketStatus, writeTicketStatus } = await import(`${WT}/src/store/tickets.js`);
const { landTicket, landConditions } = await import(`${WT}/src/run/land.js`);
const { epicChain } = await import(`${WT}/src/epic/chain.js`);
const { ticketStart } = await import(`${WT}/src/store/branch-record.js`);
const { codeHash } = await import(`${WT}/src/proofs/hash.js`);
const store = openStore({ cwd, env });
const trust = snapshot({ cwd, env });
const config = trustedConfig(trust);
const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
const say = (s) => console.log(`[${side}] ${s}`);

if (!flag('--land-only') && !flag('--commit')) {
  const standInProven = (t, head) => ticketStart({ root: store.checkout, env: store.gitEnv, ticket: t, head, keys, repoId: store.repoId, integration: trust.baseSha }).base;
  const e = epicFor({ store, env, trust, config, keys, signer: () => loadRecordSigner(env, store), ticket, unattended: true, hostOf, proven: standInProven });
  for (const n of e.notes ?? []) say(`note: ${n}`);
  say(`${ticket} starts on ${e.branch} at ${e.tip.slice(0, 7)}`);
  const cur = readTicketStatus(store, ticket)?.status ?? null;
  if (cur?.state === 'ready-for-dev') writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: cur.seq });
  const p = prepareBranch({ store, env, trust, config, keys, signer: () => loadRecordSigner(env, store), ticket, ticketText: `# ${ticket}\n`, unattended: true, epic: { branch: e.branch, tip: e.tip } });
  say(`branch ${p.branch} (${p.created ? 'made' : 'there'}), parent ${String(p.parent?.sha).slice(0, 7)}`);
  // The early push (53-41): the ticket branch on the host while it's in flight.
  pushBranch(store.checkout, join(work, 'host.git'), p.branch, p.head, store.gitEnv, {});
  if (flag('--start-only')) {
    keepBuild(store, ticket, { branch: p.branch, head: p.head, commit: p.head, base: p.base, code_base: p.codeBase, creation_sha: p.creationSha, launch: 'standin', outcome: 'started' });
    process.exit(0);
  }
}
const readLast = () => { try { return JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8')); } catch { return {}; } };
let last = readLast();
if (!flag('--land-only') || last.outcome === 'started' || flag('--commit')) {
  const branch = last.branch ?? (await import(`${WT}/src/store/branches.js`)).ticketBranches(store, ticket).at(-1);
  // The step runs on the ticket's branch (MIRAI's drive switches there).
  const { symbolicBranch, switchBranch } = await import(`${WT}/src/store/git.js`);
  if (symbolicBranch(store.checkout, 'HEAD', store.gitEnv) !== branch) switchBranch(store.checkout, branch, null, store.gitEnv);
  const path = join(cwd, file);
  // --replace 'old=>new' (R8): an edit in place instead of the appended line (a TOML file).
  const rep = rest.includes('--replace') ? rest[rest.indexOf('--replace') + 1].split('=>') : null;
  if (rep) {
    const before = readFileSync(path, 'utf8');
    if (!before.includes(rep[0])) throw new Error(`${file} has no ${rep[0]}`);
    writeFileSync(path, before.replace(rep[0], rep[1]));
  } else if (existsSync(path)) {
    const before = readFileSync(path, 'utf8');
    writeFileSync(path, before.includes('// rehearsal 53:') ? before.replace(/\/\/ rehearsal 53:.*\n/, `// rehearsal 53: ${text}\n`) : `${before}// rehearsal 53: ${text}\n`);
  } else {
    (await import('node:fs')).mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `// rehearsal 53: ${text}\n`);
  }
  const head = commitStep({ store, env, config, ticket, what: `stand-in change: ${text}` });
  const start = ticketStart({ root: store.checkout, env: store.gitEnv, ticket, head, keys, repoId: store.repoId, integration: trust.baseSha });
  const h = hostOf({ config, store, env, root: store.checkout });
  const pushed = pushBranch(store.checkout, h.pushUrl, branch, head, store.gitEnv, {});
  if (!pushed.ok) throw new Error(`push: ${pushed.why}`);
  appendEvent(store, { type: 'pushed', by: 'script', ticket, branch, sha: head, proofs: 'pass' });
  const existing = h.findMr(branch);
  const mr = existing?.state === 'open' ? existing : h.openMr({ base: start.parent?.branch ?? 'epic/SAMPLE-E1', head: branch, title: last.fix_round ? `${ticket} fix ${last.fix_round.n}: ${last.fix_round.note}` : `${ticket}: ${text}`, body: `${ticket}\n` });
  // As ship does for a fix round (53-27): the original MR gets a comment linking this one.
  if (!existing && last.fix_round?.mr) h.comment(last.fix_round.mr, `${ticket} was sent back after its land: fix round ${last.fix_round.n} is ${mr.url}`);
  appendEvent(store, { type: 'mr_opened', by: 'script', ticket, head, target: start.parent?.branch ?? 'epic/SAMPLE-E1', number: mr.number, url: mr.url });
  let cur = readTicketStatus(store, ticket)?.status ?? null;
  if (cur?.state === 'ready-for-dev') { writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: cur.seq }); cur = readTicketStatus(store, ticket).status; }
  if (cur?.state === 'in-progress') writeTicketStatus(store, { ticket, state: 'in-review' }, { expectSeq: cur.seq });
  keepBuild(store, ticket, { ...last, branch, head, commit: head, base: trust.baseSha, code_base: start.base, outcome: 'handed-over' });
  say(`${ticket}: ${head.slice(0, 7)} pushed, MR #${mr.number} to ${start.parent?.branch}`);
  last = readLast();
}
if (flag('--no-land')) process.exit(0);
// The stand-in proofs: a pass of this code, from the parent its record names.
const standInProofs = (o) => {
  const s = ticketStart({ root: o.root, env: o.env, ticket: o.ticket, head: o.commit, keys: o.keys, repoId: o.repoId, integration: o.integration });
  const hash = codeHash({ root: o.root, env: o.env, base: s.base, head: o.commit, codePaths: o.codePaths ?? ['**'] }).hash;
  const p = (kind) => ({ codeHash: hash, path: `.mirai/records/${o.ticket}/${kind}.json`, headSha: o.commit, baseSha: s.base });
  return { outcome: 'pass', base: s.base, matched: { gate: p('gate'), review: p('review'), qa: p('qa') } };
};
const conditions = (o) => landConditions({ ...o, check: standInProofs });
const chainOf = (o) => epicChain({ ...o, proven: (t, head) => ticketStart({ root: store.checkout, env: store.gitEnv, ticket: t, head, keys, repoId: store.repoId, integration: trust.baseSha }).base });
let r = await landTicket({ cwd, env, ticket, hostOf, conditions, chainOf, sleep: async () => {} });
say(`land: ${JSON.stringify({ outcome: r.outcome, condition: r.condition, why: r.why, mergeSha: r.mergeSha, epicMr: r.epicMr?.outcome ?? r.epicMr })}`);
// --rebase-on-move: MIRAI's real rebase (53-19/20), then the stand-in checks again (in a run, the
// drive's gate step) and the land again.
if (r.outcome === 'moved' && flag('--rebase-on-move')) {
  const { rebaseTicket } = await import(`${WT}/src/run/rebase.js`);
  const rb = await rebaseTicket({ cwd, env, ticket, hostOf });
  say(`rebase: ${JSON.stringify({ outcome: rb.outcome, patchSame: rb.patchSame, from: rb.from, head: rb.head, onto: rb.onto, files: rb.files })}`);
  if (rb.outcome === 'rebased') {
    const b = readLast().branch;
    appendEvent(store, { type: 'pushed', by: 'script', ticket, branch: b, sha: rb.head, proofs: 'pass' });
    const cur = readTicketStatus(store, ticket)?.status ?? null;
    if (cur?.state === 'in-progress') writeTicketStatus(store, { ticket, state: 'in-review' }, { expectSeq: cur.seq });
    r = await landTicket({ cwd, env, ticket, hostOf, conditions, chainOf, sleep: async () => {} });
    say(`land again: ${JSON.stringify({ outcome: r.outcome, condition: r.condition, why: r.why, mergeSha: r.mergeSha })}`);
  }
}
appendFileSync(join(work, 'log', 'standin.jsonl'), `${JSON.stringify({ side, ticket, at: new Date().toISOString(), ...r })}\n`);
void dirname; void commitOf; void readJournal; void ticketFacts;
