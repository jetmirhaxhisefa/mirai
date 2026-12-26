import { createInterface } from 'node:readline';

import { EXIT } from './exit-codes.js';
import { readStatus, readWorkerRecord, REQUEST_ID } from '../agent/requests.js';
import { openStore } from '../store/home.js';
import { MiraiError, UsageError } from './errors.js';
import { fromRunner } from './runner-proof.js';
import { escapeInvisible } from '../status/text.js';

const ANSWER_MAX = 2000;

// The real-terminal rule for human-only commands (unit 06; D-17): stdin and stdout must both be
// terminals. There is no flag to skip it. It stops headless agents and piped input, not a
// determined process that opens a terminal (the honest limit, D-17).
export function requireTty(io, what) {
  if (io.stdin?.isTTY === true && io.stdout?.isTTY === true) return;
  const err = new MiraiError(`${what} needs you, in a real terminal`, EXIT.NEEDS_HUMAN);
  err.hint = 'run it yourself in a terminal; it can\'t be piped or run by an agent';
  throw err;
}

// A command your session's `/mirai` started (unit 21f) stands in for a terminal, for the commands
// that aren't gates only (plan, build, fix, the red team's run). It proves itself through the store:
// its request is running, claimed by this process's parent (the worker), for this very command.
// Agents can't write the store or run mirai; the gates never call this.
export function requireTtyOrSession(io, what, command) {
  if (io.stdin?.isTTY === true && io.stdout?.isTTY === true) return;
  if (fromSession(io, command)) return;
  if (fromBuildRunner(io, command)) return;
  requireTty(io, what);
}

// The build runner (unit 29e) stands in for your terminal for the red team's runs only, while it
// lives: you said yes once when you started it. Its record names the commands (runner-proof.js).
export function requireTtyOrRunner(io, what, command) {
  if (io.stdin?.isTTY === true && io.stdout?.isTTY === true) return;
  if (fromBuildRunner(io, command)) return;
  requireTty(io, what);
}

export function fromBuildRunner(io, command) {
  return fromRunner({ env: io.env, command, openStore: () => openStore({ cwd: io.cwd, env: io.env }) });
}

// Where a command that isn't a gate came from (unit 28: the run stops before your key in a
// session): 'terminal' or 'session', or the terminal check's refusal.
export function viaOf(io, what, command) {
  if (io.stdin?.isTTY === true && io.stdout?.isTTY === true) return 'terminal';
  if (fromSession(io, command)) return 'session';
  requireTty(io, what);
  return 'terminal';
}

function fromSession(io, command) {
  const id = io.env?.MIRAI_SESSION_REQUEST;
  if (typeof id !== 'string' || !REQUEST_ID.test(id)) return false;
  try {
    const store = openStore({ cwd: io.cwd, env: io.env });
    const w = readWorkerRecord(store, id);
    const s = readStatus(store, id);
    return w?.pid === process.ppid && w.command === command && ['queued', 'running'].includes(s?.state);
  } catch {
    return false;
  }
}

// Asks questions one line at a time on io.stdin. Answers are trimmed; control, invisible and
// bidi characters are refused, so an answer can't carry an escape sequence or hidden text into
// the journal; a line longer than 2000 characters is refused.
// Unit 46: a command the inbox opens shares the inbox's prompter (`io.prompter`): two line
// readers on one input would each buffer lines the other needs. Its close is the inbox's to make.
export function createPrompter(io) {
  if (io.prompter) return { ask: io.prompter.ask, askHidden: io.prompter.askHidden, drop: io.prompter.drop, key: io.prompter.key ?? ((q, k, o) => readKey(io, q, k, { ...o, ask: io.prompter.ask })), close() {} };
  const rl = createInterface({ input: io.stdin, crlfDelay: Infinity, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  let ahead = null;
  const nextLine = () => {
    const line = ahead ?? lines.next();
    ahead = null;
    return line;
  };
  const self = {
    async ask(question) {
      io.stdout.write(question);
      const { value, done } = await nextLine();
      if (done) throw new MiraiError('no answer (the input closed); nothing was written', EXIT.INTERRUPTED);
      if (value.length > ANSWER_MAX) throw new MiraiError(`the answer is longer than ${ANSWER_MAX} characters; nothing was written`, EXIT.USAGE);
      const answer = value.trim();
      if (/[\u0000-\u001f]/.test(answer) || escapeInvisible(answer) !== answer) throw new MiraiError('the answer has control or invisible characters; nothing was written', EXIT.USAGE);
      return answer;
    },
    // Unit 29b: one line without echo (your passphrase). On a real terminal the input goes to raw
    // mode for that line, so nothing typed shows; backspace edits it; Ctrl-C or Ctrl-D stops.
    async askHidden(question) {
      io.stdout.write(question);
      const raw = typeof io.stdin.setRawMode === 'function';
      if (raw) io.stdin.setRawMode(true);
      let value;
      let done;
      try {
        ({ value, done } = await nextLine());
      } finally {
        if (raw) io.stdin.setRawMode(false);
        io.stdout.write('\n');
      }
      if (done) throw new MiraiError('no answer (the input closed); nothing was written', EXIT.INTERRUPTED);
      let line = '';
      for (const ch of value) {
        if (ch === '\u0003' || ch === '\u0004') throw new MiraiError('stopped; nothing was written', EXIT.INTERRUPTED);
        if (ch === '\u007f' || ch === '\b') line = line.slice(0, -1);
        else line += ch;
      }
      if (line.length > ANSWER_MAX) throw new MiraiError(`the answer is longer than ${ANSWER_MAX} characters; nothing was written`, EXIT.USAGE);
      return line;
    },
    // Unit 58j: lines typed or pasted before the question that signs are dropped (a real terminal only).
    async drop() {
      while (typeof io.stdin.setRawMode === 'function') {
        ahead ??= lines.next();
        const got = await Promise.race([ahead, new Promise((r) => setTimeout(r, 100, null))]);
        if (!got || got.done) return;
        ahead = null;
      }
    },
    // Unit 48: one key (see readKey).
    key(question, keys, options) {
      return readKey(io, question, keys, { ...options, ask: (q) => self.ask(q) });
    },
    close() {
      rl.close();
    },
  };
  return self;
}

// Unit 58j: a typing error doesn't end a screen you may have read for half an hour. Each question is asked
// again after an answer it can't take, five times in all; then, or when the input closes, that answer's
// refusal ends the command. `read(answer)`: the value, or the refusal thrown (one of a gate or the store
// isn't asked again); `ask`: how it is asked (the hidden line for a passphrase).
const TRIES = 5;
export async function askUntil(prompter, question, read, ask = (q) => prompter.ask(q)) {
  let bad = null;
  for (let n = 1; ; n += 1) {
    let answer;
    try {
      answer = await ask(bad ? `${bad.message.replace(/[;:][^;:]*nothing was written$/, '')}. Nothing is signed; the question again (Ctrl-C ends it).\n${question}` : question);
    } catch (err) {
      if (err.exitCode !== EXIT.USAGE) throw bad && /the input closed/.test(err.message) ? bad : err;
      bad = err;
    }
    if (answer !== undefined) {
      try {
        return read(answer);
      } catch (err) {
        if (![EXIT.USAGE, EXIT.FAILURE].includes(err.exitCode) && err.code !== 'bad-passphrase') throw err;
        bad = err;
      }
    }
    if (n === TRIES) throw bad;
  }
}
// One of `choices` ({ letter: value }; '' is Enter).
export function askChoice(prompter, question, choices) {
  return askUntil(prompter, question, (answer) => {
    const a = answer.toLowerCase();
    if (Object.hasOwn(choices, a)) return choices[a];
    const keys = Object.keys(choices).filter(Boolean);
    throw new UsageError(`${JSON.stringify(answer.slice(0, 10))} is not ${keys.slice(0, -1).join(', ')} or ${keys.at(-1)}; nothing was written`, 'run it again');
  });
}
// One line of yours, at most 500 characters. `needed`: why it can't be empty; else undefined for Enter.
export function askLine(prompter, question, needed = null) {
  return askUntil(prompter, question, (line) => {
    if (needed && !line) throw new UsageError(`${needed}; nothing was written`, 'run it again and give one line');
    if (line.length > 500) throw new UsageError('that is longer than 500 characters; nothing was written', 'keep it to one line');
    return line || undefined;
  });
}

// Unit 48: one key, without Enter. In a real terminal (stdin has raw mode) the key is read raw and
// echoed; any line reader on stdin (the prompter's readline) is set aside for that key and given
// back after, with anything typed past the key. Elsewhere (piped input, a test's stream) it's one
// line per key, its first character. `keys`: the keys accepted, lower case; another is ignored.
// `onKey(key)` is called for every key pressed, accepted or not (the review timer counts them).
// Ctrl-C or Ctrl-D stops. Returns the key.
export async function readKey(io, question, keys, { onKey, ask } = {}) {
  const { stdin } = io;
  if (typeof stdin?.setRawMode !== 'function' || stdin.isTTY !== true) {
    for (;;) {
      const a = await ask(question);
      const k = a.slice(0, 1).toLowerCase();
      onKey?.(k);
      if (keys.includes(k)) return k;
    }
  }
  io.stdout.write(question);
  return await new Promise((resolve, reject) => {
    const others = stdin.listeners('data');
    for (const l of others) stdin.removeListener('data', l);
    const paused = stdin.isPaused();
    stdin.setRawMode(true);
    const finish = (err, k, rest) => {
      stdin.removeListener('data', onData);
      stdin.removeListener('end', onEnd);
      stdin.setRawMode(false);
      if (rest) stdin.unshift(Buffer.from(rest, 'utf8'));
      for (const l of others) stdin.on('data', l);
      if (paused) stdin.pause();
      io.stdout.write(`${k ?? ''}\n`);
      if (err) reject(err);
      else resolve(k);
    };
    const onData = (chunk) => {
      const text = String(chunk);
      let at = 0;
      for (const ch of text) {
        at += ch.length;
        if (ch === '\u0003' || ch === '\u0004') return finish(new MiraiError('stopped', EXIT.INTERRUPTED));
        const k = ch.toLowerCase();
        onKey?.(k);
        if (keys.includes(k)) return finish(null, k, text.slice(at));
      }
      return undefined;
    };
    const onEnd = () => finish(new MiraiError('no answer (the input closed)', EXIT.INTERRUPTED));
    stdin.on('data', onData);
    stdin.on('end', onEnd);
    stdin.resume();
  });
}

// Reads one secret line without echoing it (unit 13a: the login token). On a real terminal the
// input is switched to raw mode, so nothing typed or pasted is shown (text pasted before the
// prompt appears is echoed by the terminal itself, before MIRAI runs). Ctrl-C or Ctrl-D stops
// with nothing written. Backspace works; the line ends at Enter. Raw mode is switched off before
// this returns or throws, and the stream is paused, not destroyed.
export function readHidden(io, question, { max = ANSWER_MAX } = {}) {
  io.stdout.write(question);
  const { stdin } = io;
  const raw = typeof stdin.setRawMode === 'function';
  if (raw) stdin.setRawMode(true);
  return new Promise((resolve, reject) => {
    let line = '';
    const finish = (err, value) => {
      stdin.removeListener('data', onData);
      stdin.removeListener('end', onEnd);
      if (raw) stdin.setRawMode(false);
      stdin.pause();
      io.stdout.write('\n');
      if (err) reject(err);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') return finish(null, line);
        if (ch === '\u0003' || ch === '\u0004') return finish(new MiraiError('stopped; nothing was written', EXIT.INTERRUPTED));
        if (ch === '\u007f' || ch === '\b') line = line.slice(0, -1);
        else line += ch;
        if (line.length > max) return finish(new MiraiError(`the answer is longer than ${max} characters; nothing was written`, EXIT.USAGE));
      }
      return undefined;
    };
    const onEnd = () => (line === '' ? finish(new MiraiError('no answer (the input closed); nothing was written', EXIT.INTERRUPTED)) : finish(null, line));
    stdin.on('data', onData);
    stdin.on('end', onEnd);
    stdin.resume();
  });
}
