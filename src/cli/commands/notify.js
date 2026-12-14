import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { shown } from '../../status/text.js';
import { personalNotify } from '../../config/load.js';
import { openStore } from '../../store/home.js';
import { sendNotification } from '../../run/notify.js';
import { TEST_LINE } from '../../run/notify-text.js';
import { clickOpensNothing } from '../../os/notify.js';

// mirai notify test (unit 55, 55-23): one "MIRAI: test" to each notification channel set in your
// global config ([notify] desktop, default on; phone, an https link, off unless set), so you know a
// run's notifications reach you before you walk away. Each try is a `notified` journal line.

export default {
  name: 'notify',
  summary: 'Send a test notification to each channel you set',
  usage: 'mirai notify test',
  positionals: { min: 1, max: 1 },
  options: {},
  async run(args, io, deps = {}) {
    const [action] = args.positionals;
    if (action !== 'test') throw new UsageError(`unknown action ${shown(action)}`, 'mirai notify test');
    const settings = personalNotify(io.env?.HOME);
    let store = null;
    try {
      store = openStore({ cwd: io.cwd, env: io.env });
    } catch {
      store = null; // outside a project: sent, not recorded
    }
    if (settings.desktop === false && !settings.phone) {
      io.stdout.write('no channel is on: [notify] desktop = false and no phone link in ~/.config/mirai/config.toml\n  set one: [notify] desktop = true, or phone = "https://ntfy.sh/<topic>"\n');
      return EXIT.FAILURE;
    }
    const r = await sendNotification({ store, env: io.env, event: 'test', line: TEST_LINE, settings, deps: io.notifyDeps ?? deps });
    for (const s of r.sent) io.stdout.write(`${s.channel}: ${s.ok ? 'sent' : `not sent (${s.why})`}\n`);
    if (settings.desktop !== false && !io.notifyDeps && clickOpensNothing(io.env ?? {})) io.stdout.write('  a click on it opens nothing unless terminal-notifier is installed (optional; brew install terminal-notifier)\n');
    return r.sent.length && r.sent.every((s) => s.ok) ? EXIT.OK : EXIT.FAILURE;
  },
};
