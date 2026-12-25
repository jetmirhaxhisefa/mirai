import { EXIT } from '../exit-codes.js';
import { MiraiError } from '../errors.js';
import { logLine } from '../../run/drive.js';
import { runLockHolder } from '../../store/global.js';
import { openStore } from '../../store/home.js';
import { readRunState, requestStop } from '../../store/run.js';

// Unit 58j (T5, F280): `mirai stop`, and `/mirai stop` in your session: this repo's run ends at its next
// safe point (after the step it is at; within 30 seconds when it waits or is paused), resumable, with
// its report, as Ctrl-C in its terminal would end it. `--now` ends the running launch too. No key:
// stopping approves nothing. A run started from a session had no way to be stopped but a signal.
export default {
  name: 'stop',
  summary: 'Stop the run that is going here after its step (or at once: --now); mirai resume continues it',
  usage: 'mirai stop [--now]',
  positionals: { min: 0, max: 0 },
  options: { now: { type: 'boolean', description: 'end the agent that is working too, not only the run after its step' } },
  async run(args, io) {
    const store = openStore({ cwd: io.cwd, env: io.env });
    const holder = runLockHolder(io.env);
    const s = readRunState(store);
    // A start that is recording its baseline: no run yet, so nothing to resume.
    if (holder?.starting && holder.alive !== false && holder.repo_id === store.repoId) {
      (io.kill ?? process.kill)(holder.pid, 'SIGINT');
      io.stdout.write('asked: the start that is recording its baseline ends now; nothing was started\nnext: mirai run … starts it again\n');
      return EXIT.OK;
    }
    const mine = holder && holder.alive !== false && holder.repo_id === store.repoId && s?.run_id === holder.run_id;
    if (!mine) {
      const other = holder && holder.alive !== false && holder.repo_id !== store.repoId ? '; the run that is going is another project\'s: stop it there' : '';
      throw Object.assign(new MiraiError(`no run is going here${other}`, EXIT.BLOCKED), { code: 'no-run', hint: 'mirai status' });
    }
    const now = args.values.now === true;
    requestStop(store, s.run_id);
    logLine(store, s.run_id, { item: s.ticket ?? 'run', event: 'run_stop_asked', now });
    // The run's own handler: its first signal ends the launch and closes the run, as Ctrl-C does.
    if (now) (io.kill ?? process.kill)(holder.pid, 'SIGINT');
    const idle = ['waiting', 'paused'].includes(s.state);
    const when = now ? 'now, with the agent that is working' : idle ? 'within 30 seconds' : `after the step it is at${s.ticket ? ` (${s.ticket}${s.step ? `, ${s.step}` : ''})` : ''}`;
    io.stdout.write(`asked: run ${s.run_id} stops ${when}\n${now || idle ? '' : '  at once instead, with the agent that is working: mirai stop --now\n'}next: mirai resume continues it\n`);
    return EXIT.OK;
  },
};
