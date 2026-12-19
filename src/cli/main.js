import { EXIT } from './exit-codes.js';
import { UsageError, MiraiError, exitCodeOf, formatError, toError } from './errors.js';
import { createRouter, parseCommandArgs } from './router.js';
import { createHelp, detail, overview } from './commands/help.js';
import { VERSION } from './commands/version.js';
import { COMMANDS } from './commands/index.js';
import { afterCommand, afterRefusal } from './next.js';
import { judgedAfter, judgedBefore } from '../judge/gate.js';

export { COMMANDS };

// Runs one CLI invocation and returns its exit code. `io` holds stdout, stderr, env and cwd,
// so nothing here touches the process directly.
export async function main(argv, io, commands = COMMANDS) {
  try {
    let router;
    const help = createHelp(() => router);
    router = createRouter([help, ...commands]);

    const [first, ...rest] = argv;
    if (first === undefined || first === '--help' || first === '-h') {
      noTrailing(rest, '--help');
      io.stdout.write(overview(router));
      return EXIT.OK;
    }
    if (first === '--version') {
      noTrailing(rest, '--version');
      // Unit 52 (52-40, F93): in a project, the launcher's version and path when they differ.
      const launcher = io.env?.MIRAI_LAUNCHER_VERSION;
      io.stdout.write(launcher && launcher !== VERSION ? `${VERSION} (this project's copy)\nlauncher ${launcher} (${io.env.MIRAI_LAUNCHER_PATH ?? 'its path not known'})\n` : `${VERSION}\n`);
      return EXIT.OK;
    }
    if (first.startsWith('-')) {
      throw new UsageError(`unknown option "${first}"`, 'see: mirai --help');
    }

    const cmd = router.get(first);
    if (!cmd) throw router.unknown(first);

    const args = parseCommandArgs(cmd, rest);
    if (args.values.help) {
      io.stdout.write(detail(cmd));
      return EXIT.OK;
    }
    // Unit 56d (56d-2): once a ticket is judged, a command about it is a touch, and a judged
    // ticket merged without your minutes is asked first (src/judge/gate.js).
    const clock = io.now ?? (() => new Date());
    const before = await judgedBefore({ name: cmd.name, args, io, argv, now: clock });
    let code;
    try {
      code = await cmd.run(args, before?.prompter ? { ...io, prompter: before.prompter } : io);
    } finally {
      judgedAfter(before, { name: cmd.name, now: clock });
    }
    // Fail closed: a command that forgets its exit code must never look like success.
    if (!Number.isInteger(code)) {
      throw new MiraiError(`command "${cmd.name}" returned no exit code`, EXIT.FAILURE);
    }
    // Unit 51f: a ticket's command ends with its one next command.
    const next = afterCommand({ argv, io });
    if (next) io.stdout.write(next);
    return code;
  } catch (thrown) {
    const err = toError(thrown);
    io.stderr.write(formatError(err, io.env));
    // Unit 51f (F58): a refusal that stops names the exact next command.
    if ([EXIT.BLOCKED, EXIT.NEEDS_HUMAN].includes(exitCodeOf(err))) {
      const next = afterRefusal({ argv, io, err });
      if (next) io.stderr.write(next);
    }
    return exitCodeOf(err);
  }
}

function noTrailing(rest, flag) {
  if (rest.length > 0) {
    throw new UsageError(`unexpected argument "${rest[0]}" after ${flag}`, 'see: mirai --help');
  }
}
