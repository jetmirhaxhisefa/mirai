import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { progressPrinter } from '../progress.js';
import { checkTicketArg, confirmByTyping } from '../human-move.js';
import { createPrompter, requireTty, requireTtyOrSession } from '../tty.js';
import { plain } from '../../status/text.js';
import { mintLaunchToken } from '../../agent/requests.js';
import { agentNamer, fullName } from '../../agent/names.js';
import { requireHooks } from '../../hooks/install.js';
import { openStore } from '../../store/home.js';
import { decisionSigner } from '../../sign/signer.js';
import { RESEARCH_AGENT } from '../../design/research.js';
import { VERIFY_AGENT } from '../../verify/gate.js';
import { fixFinding, INVESTIGATION_AGENT, runInvestigation } from '../../investigate/run.js';
import { appendTalkLog, chooseDocument, chooseNothing, chooseTicket, CHOICES, decisionText, findingState, followUpTypes, talkBrief } from '../../investigate/decide.js';

// mirai investigate <KEY> (unit 42b; Jet's decisions 1–5 and "A", 2026-11-28): runs an investigation
// ticket in the background (a web launch when the ticket says web: true, seeing only the ticket;
// then the code launch: your code read only, run_tests, finding.md), writes the finding into the
// ticket and commits it on your branch. It signs nothing, so it runs from your session too
// (/mirai investigate <KEY>). `mirai run <KEY>` on an investigation does the same.
//
// mirai investigate <KEY> --decide: the finding and your four choices. Choices 1–3 are signed, in a
// real terminal; in your session it shows the finding and the commands. --talk gives your session
// the conversation's brief (choice 4); --talk-log <file> puts its log in the ticket's Notes.

const NAMES = Object.fromEntries(Object.entries(CHOICES).map(([n, c]) => [c, n]));

export function createInvestigateCommand({ launch = null, verify = null, tess = null } = {}) {
  return {
    name: 'investigate',
    summary: 'Run an investigation ticket (its question answered from the code, the tests and, when it asks, the web), or choose what its finding leads to',
    usage: 'mirai investigate <KEY> [--decide [--choice <1|2|3|4>] [--type <ticket type>] [--note "<why>"] | --talk | --talk-log <file>]',
    positionals: { min: 1, max: 1 },
    options: {
      decide: { type: 'boolean', description: 'show the finding and choose what it leads to: 1 a document, 2 a ticket, 3 nothing, 4 talk it through (1–3 signed, in a real terminal)' },
      choice: { type: 'string', description: 'with --decide: your choice without the menu (1–4, or document, ticket, nothing, talk)' },
      type: { type: 'string', description: 'with --decide and choice 2: the new ticket\'s type' },
      note: { type: 'string', description: 'with --decide: why, in one line' },
      talk: { type: 'boolean', description: 'in your session: the brief for talking the finding through (choice 4)' },
      'talk-log': { type: 'string', description: 'the conversation\'s Q → A log (a file), put in the ticket\'s Notes and committed' },
    },
    async run(args, io, { now = () => new Date() } = {}) {
      const [key] = args.positionals;
      checkTicketArg(key);
      const v = args.values;
      const modes = ['decide', 'talk', 'talk-log'].filter((k) => v[k] !== undefined && v[k] !== false);
      if (modes.length > 1) throw new UsageError(`--${modes[0]} goes alone (not with --${modes[1]})`);
      if (!v.decide && (v.choice !== undefined || v.type !== undefined || v.note !== undefined)) throw new UsageError('--choice, --type and --note go with --decide');
      if (v.note !== undefined && !/^[^\u0000-\u001f\u007f]{1,500}$/.test(v.note)) throw new UsageError('--note is one line of up to 500 characters');
      const store = openStore({ cwd: io.cwd, env: io.env });
      const who = agentNamer();

      if (v.talk) {
        io.stdout.write(`${talkBrief(findingState({ store, cwd: io.cwd, env: io.env, key }))}\n`);
        return EXIT.OK;
      }
      if (v['talk-log'] !== undefined) {
        const st = findingState({ store, cwd: io.cwd, env: io.env, key });
        const commit = appendTalkLog(st, { env: io.env, log: readFileSync(resolve(io.cwd, v['talk-log']), 'utf8') });
        io.stdout.write(`the conversation's log is in ${plain(st.ticket.path)}'s Notes; committed on your branch: ${commit.slice(0, 12)}\nnext: choose 1–3 in your terminal: mirai investigate ${plain(key)} --decide\n`);
        return EXIT.OK;
      }

      if (v.decide) {
        const st = findingState({ store, cwd: io.cwd, env: io.env, key });
        io.stdout.write(decisionText(st));
        const terminal = Boolean(io.stdin?.isTTY);
        const types = followUpTypes(st.config).map((t) => t.name);
        const fromSession = () => {
          io.stdout.write(`in your session: 4 is here (/mirai investigate ${plain(key)} --talk); 1–3 are signed, so in your terminal: mirai investigate ${plain(key)} --decide\n`);
          return EXIT.NEEDS_HUMAN;
        };
        if (st.state !== 'in-review') {
          io.stdout.write(`nothing to choose: ${plain(key)} is ${st.state}\n`);
          return EXIT.BLOCKED;
        }
        let choice = v.choice !== undefined ? (CHOICES[v.choice] ?? (NAMES[v.choice] ? v.choice : null)) : null;
        if (v.choice !== undefined && !choice) throw new UsageError(`--choice is 1–4, or one of: ${Object.values(CHOICES).join(', ')}`);
        if (choice === 'talk') {
          io.stdout.write(`talk it through in your session: /mirai investigate ${plain(key)} --talk; then choose 1–3 here\n`);
          return EXIT.OK;
        }
        if (!terminal) return fromSession();
        requireTty(io, 'mirai investigate --decide');
        const prompter = createPrompter(io);
        try {
          if (!choice) {
            const a = (await prompter.ask('your choice [1/2/3/4]: ')).trim();
            choice = CHOICES[a] ?? null;
            if (!choice) throw new UsageError(`${JSON.stringify(a.slice(0, 10))} is not 1, 2, 3 or 4; nothing was written`, 'run it again');
          }
          if (choice === 'talk') {
            io.stdout.write(`talk it through in your session: /mirai investigate ${plain(key)} --talk; then choose 1–3 here\n`);
            return EXIT.OK;
          }
          let type = v.type;
          if (choice === 'ticket' && !type) {
            if (!types.length) throw new UsageError('the project has no ticket type that runs as a change or a bug', 'add one in .mirai/config.toml ([[tickets.types]])');
            const a = (await prompter.ask(`its type [${types.join('/')}]: `)).trim();
            type = types.find((t) => t.toLowerCase() === a.toLowerCase()) ?? null;
            if (!type) throw new UsageError(`${JSON.stringify(a.slice(0, 40))} isn't one of: ${types.join(', ')}; nothing was written`, 'run it again');
          }
          const signer = await decisionSigner(io, store, { prompter, ticket: key, confirm: confirmByTyping });
          if (choice === 'nothing') {
            const r = chooseNothing(st, { env: io.env, signer, note: v.note });
            io.stdout.write(`closed without a follow-up: ${plain(key)} is dropped, its finding kept and marked not reviewed (signed with ${signer.keyId}, seq ${r.seq}; committed on your branch: ${r.commit.slice(0, 12)})\n`);
            return EXIT.OK;
          }
          prompter.close();
          requireHooks({ store, env: io.env });
          const progress = progressPrinter(io, io.progressTiming ?? {});
          const launchOptions = { who, onProgress: progress.onProgress, onCheck: progress.onCheck, ...(io.claude ? { claude: io.claude } : {}), ...(io.redTeamStatus ? { status: io.redTeamStatus } : {}) };
          try {
            if (choice === 'document') {
              const fix = ({ findings }) => fixFinding({ cwd: io.cwd, env: io.env, key, findings, nextToken: mintLaunchToken, launchOptions, now, ...(launch ? { launch } : {}) });
              const r = await chooseDocument(st, { cwd: io.cwd, env: io.env, signer, note: v.note, nextToken: mintLaunchToken, fix, launchOptions, ...(verify ? { verify } : {}) });
              progress.stop();
              for (const x of r.vera) io.stdout.write(`${who(VERIFY_AGENT)}, round ${x.round}: ${x.must_fix} must-fix\n`);
              io.stdout.write(`recorded: make it a document (signed with ${signer.keyId}, seq ${r.seq})\nnext: ${plain(r.next)}\n`);
              return EXIT.OK;
            }
            const r = await chooseTicket(st, { cwd: io.cwd, env: io.env, signer, note: v.note, type, nextToken: mintLaunchToken, launchOptions, ...(tess ? { tess } : {}), ...(launch ? { launch } : {}) });
            progress.stop();
            if (!r.newTicket) {
              io.stdout.write(`recorded: make a ticket (${plain(type)}; signed with ${signer.keyId}); ${fullName('mirai-ticket-planner')} ended ${plain(r.tess?.state ?? 'without a ticket')}${r.tess?.why ? `: ${plain(r.tess.why)}` : ''}\n`);
              return EXIT.FAILURE;
            }
            io.stdout.write(`recorded: make a ticket: ${plain(r.newTicket)} (${plain(type)}), written from the finding; each links the other (signed with ${signer.keyId}, seq ${r.seq}; committed: ${r.commit.slice(0, 12)})\nnext: ${plain(r.next)}; ${plain(key)} is done once you approve it\n`);
            return EXIT.OK;
          } finally {
            progress.stop();
          }
        } finally {
          prompter.close();
        }
      }

      // The run itself: in the background, from your terminal or your session.
      requireTtyOrSession(io, 'mirai investigate', 'investigate');
      requireHooks({ store, env: io.env });
      const abort = new AbortController();
      const hard = new AbortController();
      const onInt = () => (abort.signal.aborted ? hard.abort() : abort.abort());
      const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
      for (const sig of SIGNALS) process.on(sig, onInt);
      const progress = progressPrinter(io, io.progressTiming ?? {});
      try {
        const launchOptions = { who, signal: abort.signal, hardSignal: hard.signal, onProgress: progress.onProgress, onCheck: progress.onCheck, ...(io.claude ? { claude: io.claude } : {}), ...(io.redTeamStatus ? { status: io.redTeamStatus } : {}) };
        const say = (line) => {
          progress.stop();
          io.stdout.write(`${line}\n`);
        };
        const onStep = (e) => {
          const agent = /web/.test(e.step ?? '') || e.what === 'research' ? RESEARCH_AGENT : INVESTIGATION_AGENT;
          if (e.kind === 'launch') say(`${who(agent)}: ${e.step} (round ${e.round}): ${e.outcome === 'ok' ? 'handed over' : e.outcome}`);
          else if (e.kind === 'lint') say(`lint, ${e.what === 'research' ? 'research.md' : 'the finding'}: ${e.problems ? `${e.problems} problem${e.problems === 1 ? '' : 's'}` : 'clean'}`);
        };
        const r = await runInvestigation({ cwd: io.cwd, env: io.env, key, nextToken: () => mintLaunchToken(), launchOptions, onStep, now, ...(launch ? { launch } : {}) });
        progress.stop();
        const out = [`${plain(key)}: ${r.state}${r.why ? `: ${plain(r.why)}` : ''}${r.web ? ` (web: ${r.searches} search${r.searches === 1 ? '' : 'es'}, ${r.fetches} page${r.fetches === 1 ? '' : 's'} read)` : ''}`];
        if (r.commit) out.push(`committed on your branch: ${r.commit.slice(0, 12)} (MIRAI's commit, you as author): ${plain(r.path)}${r.research ? `, ${plain(r.research)}` : ''}`);
        out.push(r.state === 'done' ? `next: read the finding, then choose what it leads to: mirai investigate ${plain(key)} --decide` : `next: look at why, then run it again: mirai investigate ${plain(key)}`);
        io.stdout.write(`${out.join('\n')}\n`);
        return r.state === 'done' ? EXIT.OK : EXIT.FAILURE;
      } finally {
        progress.stop();
        for (const sig of SIGNALS) process.removeListener(sig, onInt);
      }
    },
  };
}

export default createInvestigateCommand();
