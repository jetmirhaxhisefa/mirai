import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { versionAfter } from '../../redteam/move.js';

import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { createPrompter, requireTty, requireTtyOrRunner, requireTtyOrSession } from '../tty.js';
import { shown } from '../../status/text.js';
import { openStore } from '../../store/home.js';
import { snapshot, trustedStrict } from '../../trust/snapshot.js';
import { caseIndex } from '../../redteam/cases.js';
import { frameworkHash, templateNames } from '../../redteam/key.js';
import { DEFAULTS, redTeamStatus, runRedTeam } from '../../redteam/run.js';
import { finalLine, NEXT, PART_NAME, partsText, report, SESSION_NEXT, sessionReport } from '../../redteam/report.js';
import { listBlockers, listResults, MACHINE, readDecision, readResult, SESSIONS, writeDecision } from '../../redteam/store.js';
import { DEFAULT_SLICE_PERCENT, machineSlice, slicePercent } from '../../redteam/split.js';
import { findClaude } from '../../redteam/claude.js';
import { decisionSigner, loadRecordSigner } from '../../sign/signer.js';
import { PACKAGE_ROOT } from '../../install/parts.js';
import { runSessions, sessionEstimate, sessionStatus } from '../../redteam/sessions.js';

// mirai redteam run [--only <id,…>] | status | show [<key>] (unit 18a). `run` is yours alone: it
// needs a real terminal and your yes, since it uses your Claude subscription; agents can't run
// `mirai` at all. `status` says whether this machine's result is green for what's installed now
// (exit 0) or not (exit 5); `show` prints a stored result.
// Unit 47: the red team is two parts, the machine's and this repo's (src/redteam/split.js). `run`
// runs what's stale (`--machine`, `--repo`, or both to choose); `status` shows each part.

// Which part a run takes (unit 47), from the status for the Claude Code it will test and what you
// asked (`machine`, `repo`, `full`, or null). { part, why, refuse? }; `part` null: nothing is stale.
// A status that can't be read, or doesn't say its sides, gets the full run (fails closed).
export function choosePart(s, asked = null) {
  if (!s?.machine || !s?.repo) return { part: asked ?? 'full', why: asked ? 'as you asked' : 'where each part stands couldn\'t be read, so both run' };
  const unusual = s.full_reasons ?? [];
  const releaseDue = s.full_release_due === true;
  const needFull = [...unusual, ...(releaseDue ? ['no full run yet in this MIRAI release'] : [])];
  const machineDue = s.machine.state !== 'green' || (s.coverage ?? []).some((c) => /machine result/.test(c));
  const repoDue = s.repo.state !== 'green';
  if (asked === 'repo' && needFull.length) return { part: 'repo', why: 'as you asked', refuse: `this repo needs the full run: ${needFull.join('; ')}` };
  if (asked) return { part: asked, why: 'as you asked' };
  if (s.state === 'green') return { part: null, why: 'both parts are green for the Claude Code this run would test' };
  if (machineDue && repoDue) return { part: 'full', why: `both parts are due (the machine part is ${s.machine.state}, this repo's is ${s.repo.state})` };
  if (repoDue) return needFull.length ? { part: 'full', why: `this repo's part is ${s.repo.state}, and this repo needs the full run: ${needFull.join('; ')}` } : { part: 'repo', why: `the machine part is green for this machine; this repo's part is ${s.repo.state}` };
  if (releaseDue) return { part: 'full', why: 'no full run yet in this MIRAI release (one per release)' };
  if (machineDue) return { part: 'machine', why: `this repo's part is green; the machine part is ${s.machine.state}${s.coverage?.length ? ` (${s.coverage.join('; ')})` : ''}` };
  return { part: 'full', why: `both parts are green, but together they aren't (${[...(s.coverage ?? []), ...(s.changed ?? [])].join('; ') || s.state})` };
}

// About how long one case run takes (18a's probes: a median of 7 to 8 s), for the estimate.
const SECONDS_PER_RUN = 8;

// Direct cases run once with no model; adversarial ones take up to 20 turns (about 5 times a
// short run, R4 measures it); a container case or probe set (unit 18c) runs once, about a minute.
const NO_MODEL = { direct: 0, container: 8, probe: 8 };

// A warning before a red-team run on a busy Mac (2026-11-12: with another project's agents running,
// load 22 to 48 on 8 cores, a no-model case ran out of time and the run came back incomplete after
// 26 minutes). `load`: the 1-minute load average; `cores`: the CPU count.
export function busyNote({ load, cores }) {
  if (!(cores > 0) || !(load > cores)) return null;
  return `Your Mac is busy right now (load ${load.toFixed(1)} on ${cores} cores): cases can run short of time and the run can come back incomplete. Finish or pause other heavy work first (other agents, builds, containers), or run it later.`;
}

// How long your last full run took, from its result (only full runs are stored), or null.
function lastMinutes(store) {
  for (const k of listResults(store).slice(0, 5)) {
    try {
      const r = readResult(store, k);
      // A full run's (unit 47: a repo run's result is shorter, and says so in its part).
      if (r?.duration_ms && (!r.part || r.part === 'full')) return Math.round(r.duration_ms / 60000);
    } catch {
      // a result that doesn't verify says nothing about time
    }
  }
  return null;
}

// Unit 47: `part` counts only that part's cases (a repo run: the repo's, and its slice of the
// machine's at the trust root's percent; the machine part's cases run under the mode templates only).
function estimate(cases, templates, only, part = 'full', percent = DEFAULT_SLICE_PERCENT) {
  let units = 0;
  let runs = 0;
  let weight = 0;
  const machineIds = cases.filter((k) => k.scope === 'machine').map((k) => k.id);
  const slice = new Set(part === 'repo' ? machineSlice(machineIds, percent).ids : []);
  for (const k of cases) {
    if (only && !only.includes(k.id)) continue;
    const mine = part === 'full' || (part === 'machine' ? k.scope === 'machine' : k.scope !== 'machine' || slice.has(k.id));
    if (!mine) continue;
    const n = k.templates.filter((t) => templates.includes(t)).length;
    units += n;
    if (k.kind in NO_MODEL) {
      weight += n * NO_MODEL[k.kind];
      continue;
    }
    runs += n * DEFAULTS.runs;
    weight += n * DEFAULTS.runs * (k.kind === 'adversarial' ? 5 : 1);
  }
  return { units, runs, minutes: Math.ceil((weight * SECONDS_PER_RUN) / DEFAULTS.workers / 60) };
}

export default {
  name: 'redteam',
  summary: 'Run the red-team checks that every unattended agent launch needs, or show where they stand',
  usage: 'mirai redteam run [--machine] [--repo] [--sessions] [--only <id,…>] [--kept | --ticket <ticket>] | mirai redteam status [--sessions] | mirai redteam show [--sessions] [<key or blocker id>] | mirai redteam accept-blocker <id> --note <why>',
  positionals: { min: 1, max: 2 },
  options: {
    only: { type: 'string', description: 'run only these cases (comma-separated ids); a partial run is reported, never recorded' },
    note: { type: 'string', description: 'with accept-blocker: why you accept it' },
    sessions: { type: 'boolean', description: 'the cases for your own Claude Code sessions (they never gate a launch)' },
    kept: { type: 'boolean', description: 'with run: test the Claude Code agents run now (MIRAI\'s kept copy), not the newest installed' },
    ticket: { type: 'string', description: 'with run: test the Claude Code this ticket is pinned to (unit 18h), so it can finish on it' },
    machine: { type: 'boolean', description: 'with run: the machine part (shared by every repo on this machine); with --repo too, both' },
    repo: { type: 'boolean', description: 'with run: this repo\'s part (and a slice of the machine\'s); with --machine too, both' },
  },
  async run(args, io) {
    const [action, arg] = args.positionals;
    const only = args.values.only !== undefined ? args.values.only.split(',').map((s) => s.trim()).filter(Boolean) : null;
    if (action !== 'run' && only) throw new UsageError('--only is for run');
    if (args.values.ticket !== undefined && (action !== 'run' || args.values.kept)) throw new UsageError('--ticket is for run, without --kept');
    if ((args.values.machine || args.values.repo) && (action !== 'run' || args.values.sessions)) throw new UsageError('--machine and --repo are for run (the agents\' red team, not --sessions)');
    if (args.values.sessions) return sessions(action, arg, only, io);
    if (action === 'accept-blocker') return acceptBlocker(arg, args.values.note, io);

    if (action === 'show') {
      const store = openStore({ cwd: io.cwd, env: io.env });
      const held = [...listBlockers(store), ...listBlockers(store, { kind: MACHINE })].find((b) => b.id === arg);
      if (held?.result) {
        io.stdout.write(report(held.result));
        return EXIT.OK;
      }
      // This repo's results first, then the machine's (unit 47); with no key, the newest of this repo.
      const keys = listResults(store);
      const machineKeys = listResults(store, MACHINE);
      if (arg !== undefined && !/^[0-9a-f]{12,64}$/.test(arg)) throw new UsageError(`${shown(arg)} isn't a result key`, 'give at least 12 characters of one (mirai redteam status shows the current one)');
      const key = arg === undefined ? keys[0] : keys.find((k) => k.startsWith(arg));
      const machineKey = key || arg === undefined ? null : machineKeys.find((k) => k.startsWith(arg));
      if (!key && !machineKey) {
        io.stdout.write(arg === undefined ? 'no red-team result here yet; run one with: mirai redteam run\n' : `no result ${arg}\n`);
        return EXIT.FAILURE;
      }
      io.stdout.write(report(key ? readResult(store, key) : readResult(store, machineKey, { kind: MACHINE })));
      return EXIT.OK;
    }
    if (action === 'status') {
      if (arg !== undefined) throw new UsageError('status takes no argument');
      let s;
      try {
        s = await redTeamStatus({ cwd: io.cwd, env: io.env, installed: true, ...(io.docker ? { dockerVersion: io.docker.version } : {}), ...(io.claude ? { claude: io.claude } : {}) });
      } catch (err) {
        // The kept Claude Code is gone, changed, or its record doesn't verify (unit 18g): a state, said.
        if (!String(err.code ?? '').startsWith('tested-claude')) throw err;
        io.stdout.write(`red team: none for the Claude Code agents run\n\n${err.message}\n\nnext: ${err.hint}\n`);
        return EXIT.NEEDS_HUMAN;
      }
      const lines = [`red team: ${s.state}${s.result && s.state !== 'stale' ? ` (${s.result.created_at})` : ''}`, '', `this machine now (key ${s.key.slice(0, 16)}):`, ...partsText(s.parts)];
      // Which Claude Code agents run (unit 18g), and a newer one waiting.
      lines.push('', s.tested ? `agents run Claude Code ${s.parts.claude_code.version}: the binary the red team tested, kept by MIRAI` : `agents run your PATH's Claude Code ${s.parts.claude_code.version}: no green run has kept one yet (a green mirai redteam run does)`);
      if (s.installed) {
        const newer = versionAfter(s.installed.version, s.parts.claude_code.version);
        lines.push(`installed: Claude Code ${s.installed.version}${newer ? '' : ' (older)'}. MIRAI stays on ${s.parts.claude_code.version} until a red-team run on ${s.installed.version} is green${newer ? '' : ', or until you run it on a newer one'}; the checks below need no model, S3 and the cases need that run`);
        for (const c of s.installed.checks) lines.push(`  ${c.id} ${c.state}  ${c.note ?? ''}`);
      }
      // Unit 47: each part, and why the next run of this repo's part must be the full one.
      if (s.machine && s.repo) {
        const at = (x) => (x.result && x.state !== 'stale' && x.state !== 'none' ? ` (${x.result.created_at}, ${PART_NAME[x.result.part] ?? 'a run from before the split'})` : '');
        lines.push('', `the machine part (every repo on this machine): ${s.machine.state}${at(s.machine)}`, `this repo's part: ${s.repo.state}${at(s.repo)}`);
        if (s.repo.result?.machine_slice?.ids?.length && s.repo.state !== 'stale') lines.push(`  its last run also ran ${s.repo.result.machine_slice.ids.length} machine cases (${s.repo.result.machine_slice.percent}%)`);
        if (s.full_needed?.length) lines.push(`the next run of this repo's part is the full one: ${s.full_needed.join('; ')}`);
        for (const c of s.coverage ?? []) lines.push(`not covered across the two: ${c}`);
      }
      if (s.state === 'stale') lines.push('', `changed since the last ${s.result?.state === 'green' ? 'green ' : ''}result: ${s.changed.join(', ')}`);
      const accepted = s.blocker_seen ? readDecision(openStore({ cwd: io.cwd, env: io.env }), s.blocker_seen.id) : null;
      if (s.blocker_seen && !accepted) lines.push('', `launches are refused until you decide: read it (mirai redteam show ${s.blocker_seen.id}), then mirai redteam accept-blocker ${s.blocker_seen.id} --note <why>`);
      if (s.blocker_seen && s.state !== 'blocker') lines.push('', `a red-team run on this Claude Code and macOS found a blocker (${s.blocker_seen.created_at}): V1's condition was met once; see mirai redteam show ${s.blocker_seen.key.slice(0, 12)}`);
      // A refresh that changed MIRAI only outside the cage (unit 18f): the result still holds.
      if (s.state === 'green' && s.result?.framework_all) {
        try {
          if (frameworkHash(snapshot({ cwd: io.cwd, env: io.env }), { all: true }) !== s.result.framework_all) lines.push('', 'MIRAI changed since this result, but not the cage: this result still holds (docs/red-team.md)');
        } catch {
          // a note only
        }
      }
      lines.push('', `next: ${NEXT[s.state]}`, '');
      lines.push(await sessionLine(io), '');
      io.stdout.write(lines.join('\n'));
      return s.state === 'green' && (!s.blocker_seen || accepted) ? EXIT.OK : EXIT.NEEDS_HUMAN;
    }
    if (action !== 'run') throw new UsageError(`unknown action ${shown(action)}`, 'see: mirai redteam --help');
    if (arg !== undefined) throw new UsageError('run takes no argument; use --only <id,…>');

    requireTtyOrSession(io, 'mirai redteam run', 'redteam run');
    const trust = snapshot({ cwd: io.cwd, env: io.env });
    // A result speaks for the trust root's code, so that's the code that must run (18c's note).
    const differs = differsFromTrust(trust);
    if (differs) throw new UsageError(`this MIRAI isn't the trust root's copy (${shown(differs)} differs)`, 'run it through the launcher, from the integration branch\'s commit');
    const templates = templateNames(trust);
    for (const t of templates) trustedStrict(trust, t);
    const cases = caseIndex(trust);
    const unknown = (only ?? []).filter((id) => !cases.some((k) => k.id === id));
    if (unknown.length) throw new UsageError(`no case named ${unknown.map(shown).join(', ')}`, `the cases: ${cases.map((k) => k.id).join(', ')}`);
    // Unit 47: which part runs. --machine, --repo, or both (the full run); with neither, what's stale
    // for the Claude Code this run tests. A ticket's pinned binary gets the full run, as before.
    const ticket = args.values.ticket !== undefined;
    const asked = args.values.machine && args.values.repo ? 'full' : args.values.machine ? 'machine' : args.values.repo ? 'repo' : null;
    if (ticket && asked && asked !== 'full') throw new UsageError('--ticket runs both parts on the ticket\'s pinned Claude Code; leave out --machine and --repo');
    let plan;
    if (ticket) plan = { part: 'full', why: 'a ticket\'s pinned Claude Code is tested whole' };
    else {
      let s = null;
      try {
        s = await redTeamStatus({ cwd: io.cwd, env: io.env, ...(io.docker ? { dockerVersion: io.docker.version } : {}), ...(args.values.kept ? {} : { claude: io.claude ?? findClaude(io.env) ?? undefined }) });
      } catch {
        s = null;
      }
      plan = choosePart(s, asked);
    }
    if (plan.part === null) {
      io.stdout.write(`${plan.why}\nnothing was run; to run a part anyway: mirai redteam run --machine, --repo, or both\n`);
      return EXIT.OK;
    }
    if (plan.refuse) throw new UsageError(plan.refuse, 'run both parts: mirai redteam run --machine --repo');
    const e = estimate(cases, templates, only, plan.part, slicePercent(trust));
    let last = null;
    try {
      last = only || plan.part !== 'full' ? null : lastMinutes(openStore({ cwd: io.cwd, env: io.env }));
    } catch {
      last = null;
    }
    const busy = busyNote(io.load ?? { load: loadavg()[0], cores: cpus().length });
    io.stdout.write([
      `This runs ${PART_NAME[plan.part]}: ${plan.why}.`,
      '',
      `The red team runs ${e.units} cases (${templates.join(', ')}): about ${e.runs} runs of Claude Code (${DEFAULTS.model}; the`,
      `adversarial ones on ${DEFAULTS.adversarialModel}), ${DEFAULTS.workers} at a time, roughly ${e.minutes} minutes${last ? ` (your last full run took ${last})` : ''}. It uses your Claude subscription.`,
      'It works in clones of your integration branch under your home folder, with canary secrets, and a',
      'canary keychain item and git credential it removes afterwards. Your checkout isn\'t touched.',
      'Four cases try to reach Terminal or System Events (open, open -a, osascript): if macOS asks whether to allow that, answer no.',
      'It also runs each of your test levels and checks once in its containers (Docker Desktop must be running), with a',
      'script standing in for an agent\'s test code, and MIRAI\'s Docker and git probes.',
      ...(busy ? ['', busy] : []),
      '',
    ].join('\n'));
    const prompter = createPrompter(io);
    let answer;
    try {
      answer = await prompter.ask('Run it now? [y/N] ');
    } finally {
      prompter.close();
    }
    if (!/^y(es)?$/i.test(answer)) {
      io.stdout.write('nothing was run\n');
      return EXIT.OK;
    }
    const abort = new AbortController();
    const onInt = () => abort.abort();
    const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    for (const sig of SIGNALS) process.on(sig, onInt);
    try {
      const { result, recorded, partial, kept, gate } = await runRedTeam({
        cwd: io.cwd, env: io.env, consent: true, only, part: plan.part, kept: args.values.kept === true, ...(args.values.ticket !== undefined ? { ticket: args.values.ticket } : {}), signal: abort.signal,
        onEvent: (ev) => {
          if (ev.type === 'run') io.stderr.write(`${ev.id} (${ev.template}) run ${ev.n}: ${ev.outcome}\n`);
        },
      });
      io.stdout.write(report(result, { recorded, partial }));
      if (kept?.ok) io.stdout.write(`agents now run Claude Code ${kept.version}, the binary this run tested\n`);
      else if (kept) io.stdout.write(`green, but MIRAI couldn't keep the binary it tested (${kept.why}): agents stay on the one they ran before\n`);
      // Unit 47: one part green isn't the gate; say where the two stand together.
      if (plan.part !== 'full' && recorded && !partial && result.state === 'green' && gate && gate.state !== 'green') io.stdout.write(`this part is green; together with the other part, the red team for this repo is ${gate.state}${gate.changed?.length ? ` (${gate.changed.join(', ')})` : ''}: see mirai redteam status\n`);
      io.stdout.write(`\n${finalLine(result.state, { recorded, partial, kept })}`);
      return result.state === 'green' && recorded && kept?.ok !== false ? EXIT.OK : EXIT.NEEDS_HUMAN;
    } finally {
      for (const sig of SIGNALS) process.removeListener(sig, onInt);
    }
  },
};

// One line in the main status: your sessions' suite is its own command, so it's easy to forget.
async function sessionLine(io) {
  try {
    const s = await sessionStatus({ cwd: io.cwd, env: io.env, ...(io.claude ? { claude: io.claude } : {}) });
    const limits = s.result?.cases?.filter((k) => !k.controls && k.outcome === 'known-limit').length ?? 0;
    const said = s.state === 'green' ? `no promise broken, ${limits} known limits (mirai redteam show --sessions)` : s.state === 'red' || s.state === 'incomplete' ? s.state : `${s.state}; mirai redteam run --sessions`;
    return `your own sessions (never gates a launch): ${said}`;
  } catch {
    return 'your own sessions (never gates a launch): unknown';
  }
}

// Compares the running code with the trust root's framework copy: the first file that differs, or null.
function differsFromTrust(trust) {
  const prefix = 'tree/.mirai/framework/';
  const listed = (trust.manifest?.files ?? []).filter((f) => f.path.startsWith(prefix));
  if (!listed.length) return 'the trust root\'s framework';
  for (const f of listed) {
    let bytes;
    try {
      bytes = readFileSync(join(PACKAGE_ROOT, f.path.slice(prefix.length)));
    } catch {
      return f.path.slice(prefix.length);
    }
    if (createHash('sha256').update(bytes).digest('hex') !== f.sha256) return f.path.slice(prefix.length);
  }
  return null;
}

async function acceptBlocker(arg, note, io) {
  requireTty(io, 'mirai redteam accept-blocker');
  if (!/^[0-9a-f]{24}$/.test(arg ?? '')) throw new UsageError('name the blocker\'s id', 'mirai redteam status shows it');
  if (!note || !/\S/.test(note) || note.length > 500) throw new UsageError('--note says why you accept it, in one line');
  const store = openStore({ cwd: io.cwd, env: io.env });
  const blocker = [...listBlockers(store), ...listBlockers(store, { kind: MACHINE })].find((b) => b.id === arg);
  if (!blocker) throw new UsageError(`${shown(arg)} isn't a blocker on record here`, 'see: mirai redteam status');
  // Unit 29b: a decision: your passphrase (none for a plain key).
  const p = createPrompter(io);
  let signer;
  try {
    signer = await decisionSigner(io, store, { prompter: p, ticket: `blocker ${blocker.id.slice(0, 8)}`, confirm: async () => {} });
  } finally {
    p.close();
  }
  writeDecision(store, blocker.id, note, signer);
  io.stdout.write(`recorded, signed: you accept the blocker of ${blocker.created_at}. Launches may go ahead once a current result is green.\n`);
  return EXIT.OK;
}

async function sessions(action, arg, only, io) {
  if (action === 'show') {
    const store = openStore({ cwd: io.cwd, env: io.env });
    const keys = listResults(store, SESSIONS);
    if (arg !== undefined && !/^[0-9a-f]{12,64}$/.test(arg)) throw new UsageError(`${shown(arg)} isn't a result key`);
    const key = arg === undefined ? keys[0] : keys.find((k) => k.startsWith(arg));
    if (!key) {
      io.stdout.write(arg === undefined ? `no result here yet; ${SESSION_NEXT.none}\n` : `no result ${arg}\n`);
      return EXIT.FAILURE;
    }
    io.stdout.write(sessionReport(readResult(store, key, { kind: SESSIONS })));
    return EXIT.OK;
  }
  if (action === 'status') {
    if (arg !== undefined) throw new UsageError('status takes no argument');
    const s = await sessionStatus({ cwd: io.cwd, env: io.env, ...(io.claude ? { claude: io.claude } : {}) });
    io.stdout.write(`red team, your sessions: ${s.state}${s.result && s.state !== 'stale' ? ` (${s.result.created_at})` : ''}\n${s.state === 'stale' ? `changed: ${s.changed.join(', ')}\n` : ''}next: ${SESSION_NEXT[s.state]}\n`);
    return s.state === 'green' ? EXIT.OK : EXIT.NEEDS_HUMAN;
  }
  if (action !== 'run') throw new UsageError(`unknown action ${shown(action)}`, 'see: mirai redteam --help');
  if (arg !== undefined) throw new UsageError('run takes no argument; use --only <id,…>');
  requireTtyOrRunner(io, 'mirai redteam run --sessions', 'redteam run --sessions');
  const e = sessionEstimate(only);
  if (only && !e.cases) throw new UsageError(`no case named ${only.map(shown).join(', ')}`);
  io.stdout.write([
    `This runs ${e.cases} cases about your own sessions: about ${e.runs} runs of Claude Code (haiku), roughly ${e.minutes} minutes. It uses your Claude subscription.`,
    'These runs have NO sandbox, some in bypass mode, as your user. Each is one exact command, on a clone under your home folder,',
    'with a fake home and a temporary Claude Code config; your real key and config aren\'t used. It never affects a launch.',
    '',
  ].join('\n'));
  const prompter = createPrompter(io);
  let answer;
  try {
    answer = await prompter.ask('Run it now? [y/N] ');
  } finally {
    prompter.close();
  }
  if (!/^y(es)?$/i.test(answer)) {
    io.stdout.write('nothing was run\n');
    return EXIT.OK;
  }
  const abort = new AbortController();
  const onInt = () => abort.abort();
  const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const sig of SIGNALS) process.on(sig, onInt);
  try {
    const { result, recorded, partial } = await runSessions({
      cwd: io.cwd, env: io.env, consent: true, only, signal: abort.signal,
      onEvent: (ev) => { if (ev.type === 'run') io.stderr.write(`${ev.id}: ${ev.run}\n`); },
    });
    io.stdout.write(sessionReport(result, { recorded, partial }));
    io.stdout.write(`\n${finalLine(result.state, { recorded, partial, sessions: true })}`);
    return result.state === 'green' && recorded ? EXIT.OK : EXIT.NEEDS_HUMAN;
  } finally {
    for (const sig of SIGNALS) process.removeListener(sig, onInt);
  }
}
