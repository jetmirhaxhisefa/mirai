import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { plain, shown } from '../../status/text.js';
import { openStore } from '../../store/home.js';
import { snapshot } from '../../trust/snapshot.js';
import { claudeConfigDir, install, otherConfigs, remove, sessionDir, startAgentAllowedIn, status } from '../../mcp/session.js';
import { sessionSettingsWarnings } from '../../store/session-settings.js';

// mirai session-server install | remove | status (unit 15b; D-53): MIRAI's MCP server in your own
// Claude Code sessions in this project (lint, log_event, run_tests, run_check). `install`
// registers it at Claude Code's local scope (yours, this project only) through Claude Code's own
// CLI, from the integration branch's trust root, and adds the tools' allow rules to your
// .claude/settings.local.json; `remove` takes both out again. `mirai render`, in a terminal,
// registers again only a registration that's behind.

const STATES = {
  current: 'registered, for the current trust root',
  stale: 'registered, but behind (an older trust root or policy, or it can\'t start); run: mirai session-server install',
  missing: 'not registered for this project folder; to use it: mirai session-server install',
  foreign: 'Claude Code has a server named mirai here that MIRAI didn\'t register; see: claude mcp get mirai',
  unknown: 'claude isn\'t on your PATH, or didn\'t answer, so MIRAI can\'t ask Claude Code',
};

// Which Claude Code config `claude mcp` used: CLAUDE_CONFIG_DIR as this terminal has it, else
// the default (P1's F3: a session started with another config, `claude-priv` say, doesn't see a
// registration made in the default one).
export function claudeConfigOf(env) {
  const dir = typeof env?.CLAUDE_CONFIG_DIR === 'string' && env.CLAUDE_CONFIG_DIR ? env.CLAUDE_CONFIG_DIR : null;
  const home = env?.HOME && dir?.startsWith(`${env.HOME}/`) ? `~${dir.slice(env.HOME.length)}` : dir;
  return dir ? `CLAUDE_CONFIG_DIR=${plain(home)}` : 'the default config (~/.claude.json; CLAUDE_CONFIG_DIR isn\'t set)';
}
const CONFIG_HINT = '  a session started with another Claude Code config (CLAUDE_CONFIG_DIR) won\'t see it; for one: CLAUDE_CONFIG_DIR=<its folder> mirai session-server install (and remove it from this one: mirai session-server remove)';

export default {
  name: 'session-server',
  summary: 'Register MIRAI\'s MCP server for your own Claude Code sessions here',
  usage: 'mirai session-server <install|remove|status>',
  positionals: { min: 1, max: 1 },
  options: {},
  run(args, io) {
    const [action] = args.positionals;
    if (!['install', 'remove', 'status'].includes(action)) throw new UsageError(`unknown action ${shown(action)}`, 'see: mirai session-server --help');
    const store = openStore({ cwd: io.cwd, env: io.env });
    if (action === 'install') {
      const trust = snapshot({ cwd: io.cwd, env: io.env });
      // Unit 51i (pilot F92): every Claude Code config MIRAI's server was registered in for this
      // folder is brought up to date, not only this terminal's (the pilot's session used another).
      const mine = claudeConfigDir(io.env);
      const others = otherConfigs(store, mine);
      const kept = [];
      let r = null;
      for (const config of [mine, ...others]) {
        const env = { ...io.env };
        if (config) env.CLAUDE_CONFIG_DIR = config;
        else delete env.CLAUDE_CONFIG_DIR;
        r = install({ store, trust, env, keep: kept });
        if (!r.done) break;
        kept.push(r.policySha256);
        io.stdout.write(`registered MIRAI's server for your sessions in this project (Claude Code, local scope, in ${claudeConfigOf(env)}), from the trust root at ${trust.baseSha.slice(0, 12)}\n`);
        if (r.note) io.stderr.write(`note: ${r.note}\n`);
      }
      if (!r.done) {
        io.stdout.write(`claude isn't on your PATH; to register MIRAI's server, run:\n  ${r.command}\n`);
        return EXIT.OK;
      }
      // Unit 51k (pilot F108): with more than one config registered, every config MIRAI knows has it.
      const hint = kept.length > 1 ? `  registered in every Claude Code config MIRAI knows for this project (${kept.length}); a config MIRAI never saw: CLAUDE_CONFIG_DIR=<its folder> mirai session-server install` : CONFIG_HINT;
      io.stdout.write(`  tools: ${Object.keys(r.policy.tools).join(', ')}\n  start a new Claude Code session (close the open ones) to use it\n${hint}\n`);
      return EXIT.OK;
    }
    if (action === 'remove') {
      const r = remove({ store, env: io.env });
      io.stdout.write(r.done ? `removed MIRAI's server from your sessions in this project (in ${claudeConfigOf(io.env)})\n`
        : r.absent ? `MIRAI's server wasn't registered for this project folder (in ${claudeConfigOf(io.env)})\n`
          : `claude isn't on your PATH; to remove MIRAI's server, run:\n  ${r.command}\n`);
      if (r.note) io.stderr.write(`note: ${r.note}\n`);
      return EXIT.OK;
    }
    const trust = snapshot({ cwd: io.cwd, env: io.env });
    const s = status({ store, env: io.env, trust });
    io.stdout.write([
      `MIRAI's server for your sessions: ${STATES[s.state]}`,
      `  Claude Code config: ${claudeConfigOf(io.env)}`,
      ...(s.base ? [`  registered from the trust root at ${s.base.slice(0, 12)}${s.behind ? `; the integration branch is now at ${trust.baseSha.slice(0, 12)}` : ''}`] : []),
      ...(s.connected === false ? ['  Claude Code can\'t start it now (see: claude mcp get mirai)'] : []),
      `  policies: ${sessionDir(store)}/`,
      ...(() => {
        const allowed = startAgentAllowedIn(store, io.env);
        return allowed.length ? allowed.map((f) => `warning: ${plain(f)} allows start_agent, so Claude Code won't ask you before a launch`) : ['  start_agent asks you before each launch (no allow rule covers it)'];
      })(),
      ...sessionSettingsWarnings(store).map((w) => `warning: ${plain(w)}`),
      '',
    ].join('\n'));
    return s.state === 'current' ? EXIT.OK : EXIT.NEEDS_HUMAN;
  },
};
