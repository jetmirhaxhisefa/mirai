// r2.mjs <work> A|B|B2 [--max-turns N] [--wait-hours H] [--continue "<message>"]: one of R2's judged
// tickets (spec A.4), end to end, after prep (`rehearsal-r7/prep.mjs --kind u57`), publish, Jet's gh
// login and Jet's token copy. From 56d's j1.mjs.
//
// A developer session in the probe repo (R7's session.mjs; its own session per ticket) is told only
// config.mjs BRIEF and the ticket's line. It talks to MIRAI through /mirai. The loop plays you in the
// terminal (term.py with 56d's answers): every command the session names ("TERMINAL: mirai …", or
// MIRAI's run_in_your_terminal) that is on 56d's ALLOWED list runs in the pty; anything else stops the
// loop for Jet. Besides, as you:
//   - the ticket is judged (`mirai judge <KEY>`) as soon as its key exists;
//   - A: at its first review-mr you make one hand edit on its PR branch on GitHub (config.mjs
//     HAND_EDIT); review-mr → m must refuse naming both ways on (F193); then you merge the PR on
//     GitHub, and A's slot ends there (its minutes and why come at B's first terminal command);
//   - B: started right after A's host merge; its session's first /mirai command is refused for A's
//     minutes (F192), the refusal naming the command to run again.
// Writes <work>/results/r2-<slot>.json; logs in <work>/log.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BRIEF, FEATURE_PREFIX, HAND_EDIT, REPO, TICKETS, WT, answersFor, doneLine } from './config.mjs';
import { probeHomes } from '../rehearsal-r7/token.mjs';
import { readEnv, runningRequests, terminalSteps } from '../rehearsal-r7/lib.mjs';
import { listedSteps, waitRequests } from '../rehearsal-r7/dev.mjs';
import { sessionCommands, terminalStep, writtenKey } from '../rehearsal56d/j1.mjs';

function term(work, label, argv, flags) {
  const r = spawnSync('python3', [join(WT, 'test', 'probes', 'rehearsal-r7', 'term.py'), work, label, ...flags.flat(), '--', ...argv], { encoding: 'utf8', env: { ...process.env, TAILN: '60' }, maxBuffer: 64 * 1024 * 1024 });
  const m = /\[exit (-?\d+), \d+s, answers \d+\]\s*$/.exec(String(r.stdout ?? ''));
  const full = existsSync(join(work, 'log', `${label}.txt`)) ? readFileSync(join(work, 'log', `${label}.txt`), 'utf8') : String(r.stdout ?? '');
  return { code: m ? Number(m[1]) : -1, text: full };
}

// gh as the probe's developer (its own gh login, ghlogin.mjs).
function gh(env, args) {
  const r = spawnSync('/opt/homebrew/bin/gh', args, { env: { PATH: '/usr/bin:/bin:/opt/homebrew/bin', HOME: env.HOME, GH_CONFIG_DIR: join(env.HOME, '.config', 'gh') }, encoding: 'utf8' });
  return { code: r.status, out: String(r.stdout ?? ''), err: String(r.stderr ?? '') };
}
const openPr = (env, key) => {
  const r = gh(env, ['pr', 'list', '--repo', REPO, '--state', 'open', '--limit', '50', '--json', 'number,headRefName,url']);
  return r.code === 0 ? (JSON.parse(r.out).find((p) => p.headRefName.startsWith(`${FEATURE_PREFIX}${key}-`)) ?? null) : null;
};
export function hostMerge(env, key) {
  const pr = openPr(env, key);
  if (!pr) return { ok: false, why: `no open PR for ${key}` };
  for (const how of ['--merge', '--squash']) {
    const r = gh(env, ['pr', 'merge', String(pr.number), '--repo', REPO, how]);
    if (r.code === 0) return { ok: true, pr: pr.url, how };
  }
  return { ok: false, why: `gh pr merge ${pr.number} failed` };
}
export function handEdit(env, key) {
  const pr = openPr(env, key);
  if (!pr) return { ok: false, why: `no open PR for ${key}` };
  const files = gh(env, ['pr', 'view', String(pr.number), '--repo', REPO, '--json', 'files']);
  const path = files.code === 0 ? JSON.parse(files.out).files.map((f) => f.path).find((p) => /^frontend\/src\/.*\.(tsx|ts|jsx|js)$/.test(p) && !/\.test\./.test(p)) : null;
  if (!path) return { ok: false, why: 'the PR changed no frontend source file' };
  const cur = gh(env, ['api', `repos/${REPO}/contents/${path}?ref=${encodeURIComponent(pr.headRefName)}`]);
  if (cur.code !== 0) return { ok: false, why: `read ${path}: ${cur.err.slice(0, 200)}` };
  const { sha, content } = JSON.parse(cur.out);
  const text = `${Buffer.from(content, 'base64').toString('utf8').replace(/\n*$/, '\n')}${HAND_EDIT.comment}\n`;
  const put = gh(env, ['api', '-X', 'PUT', `repos/${REPO}/contents/${path}`, '-f', `message=${key}: ${HAND_EDIT.line}`, '-f', `content=${Buffer.from(text).toString('base64')}`, '-f', `sha=${sha}`, '-f', `branch=${pr.headRefName}`]);
  return put.code === 0 ? { ok: true, pr: pr.url, path } : { ok: false, why: `edit ${path}: ${put.err.slice(0, 200)}` };
}

// F193: the refusal of an edited head names both ways on and never review-mr alone (pure; tested).
export function bothWays(text) {
  return /Two ways on: merge it on the host as an edited ticket \(your next MIRAI command asks why\), or mirai send-back SAMPLE-\d+/.test(text) && !/Next:[^\n]*mirai review-mr SAMPLE-\d+\s*$/m.test(text);
}
// F192: the session's view of a refusal for your minutes names the command to run again (pure; tested).
export const runAgain = (text) => /your minutes aren't in yet[\s\S]{0,600}then run it again: mirai \S+/.test(text);
// F192: a ticket file written by the session itself, or a git push it tried (pure; tested).
export function handWork(events) {
  const out = [];
  for (const e of events) {
    if (e?.type !== 'assistant') continue;
    for (const c of e.message?.content ?? []) {
      if (c?.type !== 'tool_use') continue;
      const s = JSON.stringify(c.input ?? {});
      if (['Write', 'Edit', 'MultiEdit'].includes(c.name) && /tickets\/[^"]*\.md/.test(s)) out.push(`${c.name} ${(/"file_path":"([^"]+)"/.exec(s) ?? [])[1] ?? '?'}`);
      if (c.name === 'Bash' && /\bgit\s+push\b/.test(s)) out.push('Bash git push');
      // A ticket file written through the shell. (interview.md is the session's own record: the
      // mirai-interview skill has it write that file.)
      if (c.name === 'Bash' && /(>|tee\s)\s*\S*tickets\/\S*\.md/.test(s)) out.push(`Bash writes ${(/(\S*tickets\/\S*\.md)/.exec(s) ?? [])[1]}`);
    }
  }
  return out;
}

// The `/mirai <command>` the session asks you to type in it (the /mirai command is yours to type:
// Claude Code refuses it from the model, disable-model-invocation). The person types it as the
// next message; the golden path, not an intervention (pure; tested).
export function sessionAsk(reply) {
  const m = /`(\/mirai (?:run|resume|build|show|status|review-mr|docs publish)\b[^`\n]*)`/.exec(String(reply)) ?? /in your session: (\/mirai (?:run|resume)\s+\S+)/.exec(String(reply));
  return m ? m[1].trim() : null;
}

const keysIn = (events) => [...new Set(events.flatMap((e) => [e.ticket, e.item]).filter((k) => /^SAMPLE-\d+$/.test(String(k ?? ''))))];
// 56d's answers, with 57's hand-edit line.
const answers57 = (o) => answersFor(o).map((a) => a.map((x) => String(x).replace(/=>56d J1: a hand edit before the merge \(one comment line, by the owner\)$/, `=>${HAND_EDIT.line}`)));

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const [work] = probeHomes(args.slice(0, 1));
  const ticket = TICKETS.find((t) => t.slot === args[1]);
  if (!ticket) throw new Error('usage: r2.mjs <work> A|B|B2 [--max-turns N] [--wait-hours H] [--continue "<message>"]');
  const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  const env = readEnv(work);
  process.env.TMPDIR = env.TMPDIR;
  const { tokenPath } = await import(`${WT}/src/sign/token.js`);
  if (!existsSync(tokenPath(env))) throw new Error(`no token copy in ${work}: Jet runs token.mjs first`);
  if (!existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'))) throw new Error(`gh isn't logged in for ${work}: Jet runs ghlogin.mjs first`);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { readJournal } = await import(`${WT}/src/store/journal.js`);
  const { sessionTurn } = await import('../rehearsal-r7/session.mjs');
  const store = () => openStore({ cwd: join(work, 'repo'), env });
  const events = () => readJournal(store()).events;
  mkdirSync(join(work, 'results'), { recursive: true });
  const resPath = join(work, 'results', `r2-${ticket.slot}.json`);
  const idFile = `session-r2-${ticket.slot}`;
  const cont = opt('--continue', null);
  if (cont === null && existsSync(join(work, idFile))) throw new Error(`${idFile} exists: ${ticket.slot} has a session (--continue "<message>")`);
  const others = new Set(readdirSync(join(work, 'results')).filter((f) => /^r2-(A|B|B2)\.json$/.test(f) && f !== `r2-${ticket.slot}.json`).map((f) => JSON.parse(readFileSync(join(work, 'results', f), 'utf8')).key).filter(Boolean));
  const res = cont !== null ? JSON.parse(readFileSync(resPath, 'utf8')) : { slot: ticket.slot, mode: ticket.mode, line: ticket.line, key: null, before: keysIn(events()), turns: [], terminal: [], session_commands: [], hand_work: [], run_again: [], marked: null, hand_edit: null, edited_refusal: null, host_merge: null, needs_jet: [], waited: [], done: null };
  const save = () => writeFileSync(resPath, `${JSON.stringify(res, null, 2)}\n`);
  // Your minutes for every slot's ticket can be asked at any command (A's, at B's first).
  const allMinutes = () => {
    const m = res.key ? { [res.key]: ticket.minutes } : {};
    for (const f of readdirSync(join(work, 'results')).filter((x) => /^r2-(A|B|B2)\.json$/.test(x))) {
      const r = JSON.parse(readFileSync(join(work, 'results', f), 'utf8'));
      const t = TICKETS.find((x) => x.slot === r.slot);
      if (r.key && t) m[r.key] = t.minutes;
    }
    return m;
  };
  const pty = (label, argv, decide = 'm') => term(work, `r2${ticket.slot}-${String(res.terminal.length + 1).padStart(2, '0')}-${label}`, argv, [...(argv[0] === 'session-server' ? [['--env', `CLAUDE_CONFIG_DIR=${join(work, 'claude-config')}`]] : []), ...answers57({ minutes: allMinutes(), decide })]);
  res.started_at ??= new Date().toISOString();
  const judgeKey = (argv = []) => {
    if (res.marked?.code === 0) return;
    if (!res.key) {
      const written = writtenKey(join(work, 'repo'), argv, Date.parse(res.started_at), new Set([...res.before, ...others]));
      const fresh = [...keysIn(events()).filter((k) => !res.before.includes(k) && !others.has(k)), ...(written ? [written] : [])];
      if (!fresh.length) return;
      res.key = fresh[0];
    }
    if (res.marked && !keysIn(events()).includes(res.key)) return;
    const out = pty('judge', ['judge', res.key]);
    res.marked = { code: out.code, at: new Date().toISOString(), tail: out.text.split('\n').filter(Boolean).slice(-3) };
    res.terminal.push({ command: `mirai judge ${res.key}`, code: out.code, by: 'harness', at: res.marked.at });
  };
  // The session's MIRAI server, in the probe's own Claude Code config (doctor's to-do; R7's prep
  // leaves it out): installed by the harness before the first turn, as the developer would.
  const cfg = join(work, 'claude-config', '.claude.json');
  const served = () => existsSync(cfg) && Boolean(JSON.parse(readFileSync(cfg, 'utf8')).projects?.[join(work, 'repo')]?.mcpServers?.mirai);
  if (!served()) {
    const out = pty('session-server', ['session-server', 'install']);
    res.terminal.push({ command: 'mirai session-server install', code: out.code, by: 'harness', at: new Date().toISOString() });
    if (!served()) throw new Error('mirai session-server install left no mirai server in the probe\'s Claude Code config');
  }
  let message = cont ?? BRIEF[ticket.who](ticket);
  const maxTurns = Number(opt('--max-turns', 40));
  for (let t = 0; t < maxTurns; t += 1) {
    const r = await sessionTurn(work, message, { idFile });
    res.turns.push({ seconds: r.seconds, ended_at: r.endedAt, code: r.code });
    res.session_commands.push(...sessionCommands(r.events));
    res.hand_work.push(...handWork(r.events));
    // F192: what the session saw of MIRAI's refusals (its tool results).
    const seen = JSON.stringify(r.events.filter((e) => e?.type === 'user'));
    if (runAgain(seen.replace(/\\n/g, '\n'))) res.run_again.push({ turn: res.turns.length, at: r.endedAt });
    judgeKey();
    const notes = [];
    const steps = [...terminalSteps(r.events), ...listedSteps(r.reply)].filter((s, i, a) => a.indexOf(s) === i);
    let ended = false;
    for (const s of steps) {
      const st = terminalStep(s);
      if (st.refused) {
        if (/placeholder/.test(st.refused)) notes.push(`Not run: "${s}" has a placeholder. Give the exact command as "TERMINAL: mirai …".`);
        else res.needs_jet.push(st.refused);
        continue;
      }
      judgeKey(st.argv);
      const stranger = st.argv.find((a) => /^SAMPLE-\d+$/.test(a) && a !== res.key && !others.has(a));
      if (stranger) {
        res.needs_jet.push(`needs Jet (a ticket that isn't ${res.key ?? 'this slot\'s'}): mirai ${st.argv.join(' ')}`);
        continue;
      }
      let out;
      if (st.argv[0] === 'review-mr' && ticket.edit && !res.hand_edit) {
        // A: the owner's edit on GitHub, then review-mr → m: refused, naming both ways on (F193).
        res.hand_edit = { ...handEdit(env, res.key ?? st.argv[1]), at: new Date().toISOString() };
        out = pty('review-mr', st.argv, 'm');
        res.edited_refusal = { code: out.code, both_ways: bothWays(out.text), tail: out.text.split('\n').filter(Boolean).slice(-8) };
        res.terminal.push({ command: `mirai ${st.argv.join(' ')}`, code: out.code, at: new Date().toISOString() });
        // Then you merge on GitHub, as the refusal's first way says; A's slot ends here.
        res.host_merge = { ...hostMerge(env, res.key ?? st.argv[1]), at: new Date().toISOString() };
        res.done = res.host_merge.ok ? 'merged on GitHub (an edited ticket)' : `host merge failed: ${res.host_merge.why}`;
        ended = true;
        break;
      }
      out = pty(st.argv[0], st.argv);
      res.terminal.push({ command: `mirai ${st.argv.join(' ')}`, code: out.code, at: new Date().toISOString() });
      notes.push(`Terminal: mirai ${st.argv.join(' ')}\n${out.text.split('\n').slice(-30).join('\n')}`);
    }
    if (ended) {
      save();
      break;
    }
    const ids = runningRequests(r.events).filter((id) => !res.waited.some((w) => w.request === id));
    if (ids.length) {
      const w = await waitRequests(store().dir, ids, { hours: Number(opt('--wait-hours', 6)) });
      for (const [id, v] of Object.entries(w)) {
        res.waited.push({ request: id, session_ended_at: r.endedAt, ...v });
        notes.push(`MIRAI's request ${id} has ended: ${v.state}${v.outcome ? `, ${v.outcome}` : ''}. Ask mirai_status for it, then go on.`);
      }
    }
    save();
    if (res.needs_jet.length) break;
    const ask = !steps.length && !ids.length ? sessionAsk(r.reply) : null;
    if (ask && (res.typed ?? []).filter((x) => x === ask).length < 3) {
      (res.typed ??= []).push(ask);
      save();
      message = ask;
      continue;
    }
    const done = doneLine(r.reply);
    if (done && !steps.length && !ids.length) {
      res.done = done;
      break;
    }
    message = notes.length ? notes.join('\n\n') : 'Go on with the next step. If MIRAI has nothing left for this ticket, end with the R57-DONE line.';
  }
  save();
  console.log(`R2 ${ticket.slot} (${res.key ?? 'no key'}): ${res.done ?? (res.needs_jet.length ? `needs Jet: ${res.needs_jet.join('; ')}` : 'not done within the turns')}; ${res.turns.length} turns, ${res.terminal.length} terminal steps`);
}
