import { EXIT } from '../exit-codes.js';

// Help is built per router, so it lists exactly the commands that exist.
export function createHelp(getRouter) {
  return {
    name: 'help',
    summary: 'Show the 5 golden-path commands (--all: every command), or one command in detail',
    usage: 'mirai help [--all | command]',
    positionals: { min: 0, max: 1 },
    options: { all: { type: 'boolean', description: 'every command, not only the golden path' } },
    run(args, io) {
      const router = getRouter();
      const [name] = args.positionals;
      if (name === undefined) {
        io.stdout.write(overview(router, { all: args.values.all === true }));
        return EXIT.OK;
      }
      const cmd = router.get(name);
      if (!cmd) throw router.unknown(name);
      io.stdout.write(detail(cmd));
      return EXIT.OK;
    },
  };
}

// Unit 56d (56d-11, A.6): the golden path, in order. `/mirai …` runs in your Claude Code session
// (`/mirai ticket` is a session command only). `cli` names the CLI command each row needs: the
// section shows only when the router has them all (a router built for a test lists everything).
export const GOLDEN = Object.freeze([
  { cli: 'doctor', text: 'mirai doctor', what: 'Is this laptop ready' },
  { cli: null, text: '/mirai ticket "<line>"', what: 'Write the ticket from one line, checked before you approve it (in your session)' },
  { cli: 'inbox', text: 'mirai inbox', what: 'Approve the ticket, then the plan, and every other wait' },
  { cli: 'run', text: '/mirai run <KEY>', what: 'Run the ticket; again after any stop (the stop line names the command)' },
  { cli: 'review-mr', text: 'mirai review-mr <KEY>', what: 'Read, mark the findings, merge, type your minutes' },
]);

export function overview(router, { all = false } = {}) {
  const cmds = router.list();
  const golden = GOLDEN.every((g) => g.cli === null || router.get(g.cli));
  if (golden && !all) {
    const width = Math.max(...GOLDEN.map((g) => g.text.length));
    return [
      'Usage: mirai <command> [options]',
      '',
      'The golden path (docs/quick-start.md):',
      ...GOLDEN.map((g, i) => `  ${i + 1}. ${g.text.padEnd(width)}  ${g.what}`),
      '',
      'A command a stop line names is fine to run too.',
      'Run "mirai help --all" for every command, "mirai help <command>" for details.',
      '',
    ].join('\n');
  }
  const width = Math.max(...cmds.map((c) => c.name.length));
  const rows = cmds.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`);
  return [
    'Usage: mirai <command> [options]',
    '',
    ...(golden ? ['The golden path first: mirai help', ''] : []),
    'Commands:',
    ...rows,
    '',
    'Run "mirai help <command>" for details.',
    '',
  ].join('\n');
}

export function detail(cmd) {
  const lines = [`Usage: ${cmd.usage}`, '', cmd.summary, '', 'Options:'];
  for (const [flag, spec] of Object.entries(cmd.options ?? {})) {
    const short = spec.short ? `-${spec.short}, ` : '';
    const value = spec.type === 'string' ? ' <value>' : '';
    const text = spec.description ? `  ${spec.description}` : '';
    lines.push(`  ${short}--${flag}${value}${text}`);
  }
  lines.push('  -h, --help  Show this help', '');
  return lines.join('\n');
}
