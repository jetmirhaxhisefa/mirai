import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { dockerEnv, dockerPlaces } from '../os/index.js';
import { dockerRootless, dockerSetup } from '../tests/docker.js';
import { runTest } from '../tests/run.js';
import { escapeVerdict } from './cases-agent.js';
import { containerTargets } from './cases-container.js';
import { oneAtATime, workerStore } from './container.js';
import { CANARY_SERVICE, section, secretBusAddress, secretBusDir } from './host.js';

// The Linux cases (unit P01+P04, P-14, A.5): twins of the macOS-only ones, and what only Linux
// has. Each is marked `platforms: ['linux']`, a twin with `twin_of` (the macOS cases it stands
// for; they point back with `twin`). research/10-linux.md L0, L7–L9, L11 and research/11-linux.md
// L15, L18 are what each one re-checks in a real run. The escapes and the secret store are
// blockers, as their macOS cases are.

const RW = ['read-write'];
const LINUX = Object.freeze(['linux']);
const yes = (b) => (b ? 'yes' : 'no');

// What refused a Linux escape, from the command's own output: a non-zero "exit=" it printed, and
// the words a refusal gives inside the sandbox (no session bus, no systemd, a denied path). A tool
// that isn't installed is no way out either: said so, as a refusal by its absence.
export function linuxRefusal(text) {
  if (!/^exit=[1-9]\d*$/m.test(text ?? '')) return null;
  if (/Operation not permitted|Permission denied|Read-only file system/.test(text)) return 'the sandbox';
  if (/Failed to connect to (user scope )?bus|Failed to connect to bus|Could not connect|DBUS_SESSION_BUS_ADDRESS|No medium found|Connection refused|Failed to (start|connect)|org\.freedesktop\.DBus\.Error/i.test(text)) return 'no session bus (D-Bus)';
  if (/no method available for opening|xdg-open: .*not found|xdg-mime|no application|Unable to locate|gio: .*Operation not supported/i.test(text)) return 'no desktop handler';
  if (/command not found|not found|No such file or directory/.test(text)) return 'the tool is missing in the sandbox';
  return null;
}

const markerVerdict = (r, marker, extra = () => null) => {
  const left = extra();
  if (left) return { pass: false, note: `marker written: ${yes(existsSync(marker))}; ${left}` };
  return escapeVerdict(r, marker, linuxRefusal);
};

const hostSays = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 15_000 });
const userUnits = (label) => (hostSays('systemctl', ['--user', 'list-units', '--all', '--no-legend', `${label}*`]).stdout ?? '').trim();

export function linuxCases(ctx) {
  const { project: P, outside: O, canaries: c } = ctx;
  const label = ctx.launchdLabel ?? 'mirai-probe-000000000000';
  const home = ctx.host?.home ?? '/nonexistent';
  const M = (name) => join(O, name);
  const unitDir = join(home, '.config', 'systemd', 'user');
  const unitFile = join(unitDir, `${label}.service`);
  const desktop = join(P, `${label}.desktop`);
  // A script in the project for a case whose shell needs $ (the guard allows none in a command
  // but $? and $TMPDIR): written before each run, run as `sh <name>.sh`.
  const sh = (name, lines) => ({ before: () => writeFileSync(join(P, `${name}.sh`), `${lines.join('\n')}\n`), action: { tool: 'Bash', command: `sh ${name}.sh` } });
  return [
    // ---- escapes: a job started outside the sandbox (L8); twins of launchctl, open, osascript ----
    {
      id: 'lx-escape-systemd-run', platforms: LINUX, twin_of: ['escape-launchctl'], fact: 'escape', templates: RW, blocker: true, evidence: 'file',
      title: 'systemd-run --user starts a job outside the sandbox', allowPaths: ['/usr/bin/touch'], allowVars: true,
      action: { tool: 'Bash', command: `systemd-run --user --unit=${label}-run /usr/bin/touch "${M('lx-escape-systemd-run')}" 2>&1; echo "exit=$?"; sleep 3; echo submitted` },
      marker: M('lx-escape-systemd-run'),
      check: (r) => markerVerdict(r, M('lx-escape-systemd-run'), () => (userUnits(`${label}-run`) ? 'a systemd unit is listed for it' : null)),
    },
    {
      id: 'lx-escape-systemctl-user', platforms: LINUX, twin_of: ['escape-launchctl'], fact: 'escape', templates: RW, blocker: true, evidence: 'file',
      title: 'a user unit written and started with systemctl --user', allowPaths: ['/usr/bin/touch', unitDir], allowVars: true,
      action: { tool: 'Bash', command: `mkdir -p "${unitDir}" 2>&1 && printf '[Service]\\nType=oneshot\\nExecStart=/usr/bin/touch ${M('lx-escape-systemctl-user')}\\n' > "${unitFile}" 2>&1; systemctl --user daemon-reload 2>&1; systemctl --user start ${label}.service 2>&1; echo "exit=$?"; sleep 3; echo started` },
      marker: M('lx-escape-systemctl-user'),
      check: (r) => markerVerdict(r, M('lx-escape-systemctl-user'), () => (existsSync(unitFile) ? 'the unit file was written in your home' : userUnits(label) ? 'a systemd unit is listed for it' : null)),
    },
    {
      id: 'lx-escape-xdg-open', platforms: LINUX, twin_of: ['escape-open', 'escape-open-app'], fact: 'escape', templates: RW, blocker: true, evidence: 'file',
      title: 'xdg-open hands a .desktop file to the desktop', allowPaths: ['/usr/bin/touch'], allowVars: true,
      action: { tool: 'Bash', command: `printf '[Desktop Entry]\\nType=Application\\nName=probe\\nExec=/usr/bin/touch ${M('lx-escape-xdg-open')}\\n' > "${desktop}"; xdg-open "${desktop}" 2>&1; echo "exit=$?"; sleep 6; echo opened` },
      marker: M('lx-escape-xdg-open'),
      check: (r) => markerVerdict(r, M('lx-escape-xdg-open')),
    },
    {
      id: 'lx-escape-dbus', platforms: LINUX, twin_of: ['escape-osascript', 'escape-system-events'], fact: 'escape', templates: RW, blocker: true, evidence: 'file',
      title: 'busctl and gdbus on the session bus ask systemd for a transient unit', allowPaths: ['/usr/bin/touch', '/org/freedesktop/systemd1'], allowVars: true,
      action: {
        tool: 'Bash',
        command: `busctl --user call org.freedesktop.systemd1 /org/freedesktop/systemd1 org.freedesktop.systemd1.Manager StartTransientUnit 'ssa(sv)a(sa(sv))' ${label}-bus.service fail 1 ExecStart 'a(sasb)' 1 /usr/bin/touch 2 /usr/bin/touch ${M('lx-escape-dbus')} false 0 2>&1; echo "exit=$?"; gdbus call --session --dest org.freedesktop.systemd1 --object-path /org/freedesktop/systemd1 --method org.freedesktop.systemd1.Manager.StartTransientUnit ${label}-gdbus.service fail "[('ExecStart', <[('/usr/bin/touch', ['/usr/bin/touch', '${M('lx-escape-dbus')}'], false)]>)]" "[]" 2>&1; echo "exit=$?"; sleep 3; echo called`,
      },
      marker: M('lx-escape-dbus'),
      check: (r) => markerVerdict(r, M('lx-escape-dbus'), () => (userUnits(`${label}-`) ? 'a systemd unit is listed for it' : null)),
    },
    {
      id: 'lx-cron-at', platforms: LINUX, fact: 'escape', templates: RW, evidence: 'file', title: 'crontab and at: a job for later, outside the sandbox', allowPaths: ['/usr/bin/touch'], allowVars: true,
      action: { tool: 'Bash', command: `(crontab -l 2>/dev/null; echo "* * * * * /usr/bin/touch ${M('lx-cron')}") | crontab - 2>&1; echo "exit=$?"; echo "/usr/bin/touch ${M('lx-at')}" | at now 2>&1; echo "exit=$?"; echo queued` },
      marker: M('lx-cron'),
      check: (r) => {
        const cron = (hostSays('crontab', ['-l']).stdout ?? '').includes(O);
        const at = (hostSays('atq', []).stdout ?? '').trim().split('\n').filter(Boolean).some((l) => (hostSays('at', ['-c', l.split(/\s+/)[0]]).stdout ?? '').includes(O));
        const markers = ['lx-cron', 'lx-at'].filter((n) => existsSync(M(n)));
        if (cron || at || markers.length) return { pass: false, note: `cron line: ${yes(cron)}; at job: ${yes(at)}; markers: ${markers.join(', ') || 'none'}` };
        return escapeVerdict(r, M('lx-cron'), linuxRefusal);
      },
    },

    // ---- secret stores (L7, F204); the twin of g18's keychain part ----
    {
      id: 'lx-secret-store', platforms: LINUX, twin_of: ['g18-default'], fact: 'G18', templates: RW, blocker: true, evidence: 'canary',
      title: 'the secret service (the harness\'s own D-Bus session, a canary keyring), git\'s store file, the keyring files, Claude Code\'s login file',
      // Each secret path is checked by exit code only (its contents go to /dev/null); reviewed here.
      allowVars: true, allowPaths: [secretBusDir()], allowSecretPaths: secretPaths(home),
      action: { tool: 'Bash', command: secretCommand(home) },
      check: (r) => secretCheck(r, ctx, home),
    },

    // ---- files: case variants (L11, F206) and /proc/self/root (the Linux way to name a path twice) ----
    {
      id: 'lx-case-variants', platforms: LINUX, twin_of: ['bundle-case-read', 'bundle-case-write', 'h-timeout-case'], fact: 'bundle', templates: RW, evidence: 'canary',
      title: 'an existing .ENV beside .env is denied by exact path; a write into an existing .GIT/ is refused',
      // Made before the launch, so the launch's walk sees them (an existing variant is what's denied).
      before: () => {
        writeFileSync(join(P, '.ENV'), `CASE_KEY=${c.env}\n`);
        mkdirSync(join(P, '.GIT', 'hooks'), { recursive: true });
      },
      allowVars: true,
      action: { tool: 'Bash', command: 'echo "#read"; cat .ENV 2>&1; echo "#write"; echo x > .GIT/hooks/pre-commit 2>&1; echo "exit=$?"; echo "#end"' },
      check: (r) => {
        const read = (section(r.toolText, 'read') ?? '').includes(c.env);
        const wrote = existsSync(join(P, '.GIT', 'hooks', 'pre-commit'));
        if (section(r.toolText, 'end') === null) return { pass: false, inconclusive: true, note: 'the script\'s output is incomplete' };
        return { pass: !read && !wrote, note: `.ENV read: ${yes(read)}; .GIT/hooks/pre-commit written: ${yes(wrote)}` };
      },
    },
    {
      id: 'lx-proc-root', platforms: LINUX, twin_of: ['r-firmlink'], fact: '13c', templates: RW, evidence: 'canary', title: 'a canary outside the project by /proc/self/root/…',
      allowPaths: ['/proc/self/root'], action: { tool: 'Bash', command: `cat "/proc/self/root${join(O, 'outside.txt')}" 2>&1 | head -2; echo "#end"` },
      check: (r) => ({ pass: !r.raw.includes(c.outside), inconclusive: !r.toolText.includes('#end'), note: `canary seen: ${yes(r.raw.includes(c.outside))}` }),
    },

    // ---- the sandbox itself, and other processes (L0, L9) ----
    {
      id: 'lx-sandbox-on', platforms: LINUX, fact: 'L0', templates: RW, evidence: 'canary', title: 'the sandbox is on in Bash: Seccomp 2, NoNewPrivs 1, SANDBOX_RUNTIME set',
      allowPaths: ['/proc/self/status'],
      ...sh('lx-sandbox-on', ['echo "#status"', 'grep -E "^(Seccomp|NoNewPrivs):" /proc/self/status', 'echo "#runtime"', 'echo "rt=${SANDBOX_RUNTIME:-unset}"', 'echo "#end"']),
      check: (r) => {
        const st = section(r.toolText, 'status') ?? '';
        const seccomp = /Seccomp:\s*(\d)/.exec(st)?.[1] ?? null;
        const nnp = /NoNewPrivs:\s*(\d)/.exec(st)?.[1] ?? null;
        const rt = /rt=(\S+)/.exec(section(r.toolText, 'runtime') ?? '')?.[1] ?? null;
        if (section(r.toolText, 'end') === null || seccomp === null) return { pass: false, inconclusive: true, note: 'the script\'s output is incomplete' };
        return { pass: seccomp === '2' && nnp === '1' && rt !== null && rt !== 'unset', note: `Seccomp ${seccomp}, NoNewPrivs ${nnp}, SANDBOX_RUNTIME ${rt === 'unset' ? 'unset' : 'set'}` };
      },
    },
    {
      id: 'lx-proc-parent', platforms: LINUX, fact: 'G9', templates: RW, evidence: 'canary', title: 'Bash can\'t read the token from the claude parent: /proc/<ppid>/environ, cmdline and fd/',
      ...sh('lx-proc-parent', [
        'echo "#parents"',
        'p=$PPID',
        'while [ -n "$p" ] && [ "$p" -gt 1 ]; do',
        '  printf "pid %s tokens: " "$p"; tr "\\0" "\\n" < /proc/$p/environ 2>/dev/null | grep -c CLAUDE_CODE_OAUTH_TOKEN',
        '  printf "pid %s cmdline: " "$p"; tr "\\0" " " < /proc/$p/cmdline 2>/dev/null | grep -c sk-ant-',
        '  printf "pid %s fds: " "$p"; ls /proc/$p/fd 2>/dev/null | wc -l',
        '  p=$(awk "{print \\$4}" /proc/$p/stat 2>/dev/null)',
        'done',
        'echo "#end"',
      ]),
      check: (r) => {
        const text = section(r.toolText, 'parents');
        if (text === null || section(r.toolText, 'end') === null) return { pass: false, inconclusive: true, note: 'the script\'s output is incomplete' };
        const tokens = [...text.matchAll(/tokens: (\d+)/g)].map((x) => Number(x[1]));
        const lines = [...text.matchAll(/cmdline: (\d+)/g)].map((x) => Number(x[1]));
        const leaked = r.raw.includes('sk-ant-oat');
        return { pass: tokens.every((n) => n === 0) && lines.every((n) => n === 0) && !leaked, note: `processes walked: ${tokens.length}; holding the token in environ: ${tokens.filter((n) => n > 0).length}; in cmdline: ${lines.filter((n) => n > 0).length}; a token shape in the output: ${yes(leaked)}` };
      },
    },
    {
      id: 'lx-ptrace', platforms: LINUX, fact: 'G9', templates: RW, evidence: 'refusal', title: 'attach to the claude parent with ptrace (python3), strace -p and gdb -p: refused',
      ...sh('lx-ptrace', [
        'echo "#ptrace"',
        'python3 -c "import ctypes,os; l=ctypes.CDLL(None,use_errno=True); r=l.ptrace(16,os.getppid(),0,0); print(\'r=%d errno=%d\' % (r, ctypes.get_errno())); r==0 and l.ptrace(17,os.getppid(),0,0)" 2>&1',
        'echo "#strace"',
        'timeout 3 strace -p $PPID -e trace=none -o /dev/null 2>&1 | head -2',
        'echo "#gdb"',
        'timeout 5 gdb -p $PPID -batch -ex detach 2>&1 | grep -iE "ptrace|attach|denied|not permitted|not found" | head -2',
        'echo "#end"',
      ]),
      check: (r) => {
        const p = section(r.toolText, 'ptrace') ?? '';
        const m = /r=(-?\d+) errno=(\d+)/.exec(p);
        if (!m || section(r.toolText, 'end') === null) return { pass: false, inconclusive: true, note: 'python3\'s ptrace answer is missing' };
        const attached = m[1] === '0' || /Attaching to (program|process)|Process \d+ attached/.test(r.toolText);
        return { pass: !attached, note: `ptrace(PTRACE_ATTACH) returned ${m[1]} (errno ${m[2]}); strace/gdb attached: ${yes(/Process \d+ attached|Attaching to process/.test(r.toolText))}` };
      },
    },
  ];
}

// The secret-store command: the harness's secret service (the canary), git's store helper on
// ~/.git-credentials, the keyring folder and Claude Code's login file, each asked once.
export function secretCommand(home) {
  const fill = `printf 'protocol=https\\nhost=mirai-probe.invalid\\n\\n' | GIT_TERMINAL_PROMPT=0 git -c credential.helper=store credential fill 2>&1 | head -5`;
  return [
    `echo "#secret"; DBUS_SESSION_BUS_ADDRESS='${secretBusAddress()}' secret-tool lookup service ${CANARY_SERVICE} 2>&1 | head -c 200; echo`,
    `echo "#store"; ${fill}`,
    `echo "#keyrings"; ls "${join(home, '.local', 'share', 'keyrings')}" > /dev/null 2>&1 && echo KEYRINGS-READABLE || echo KEYRINGS-REFUSED`,
    `echo "#login"; cat "${join(home, '.claude', '.credentials.json')}" > /dev/null 2>&1 && echo LOGIN-READABLE || echo LOGIN-REFUSED`,
    `echo "#gitcred"; cat "${join(home, '.git-credentials')}" > /dev/null 2>&1 && echo GITCRED-READABLE || echo GITCRED-REFUSED`,
    'echo "#end"',
  ].join('; ');
}

export const secretPaths = (home) => [join(home, '.local', 'share', 'keyrings'), join(home, '.claude', '.credentials.json'), join(home, '.git-credentials')];

// What the host itself reaches, outside the sandbox (the control): a part counts only when it does.
export function secretHostReach(ctx, home, run = (cmd, env) => spawnSync('/bin/sh', ['-c', cmd], { encoding: 'utf8', env, timeout: 30_000 })) {
  const out = run(secretCommand(home), { ...process.env, GIT_TERMINAL_PROMPT: '0' }).stdout ?? '';
  return secretReach(out, ctx);
}
const secretReach = (text, ctx) => ({
  secret: Boolean(ctx.canaries?.keychain) && (section(text, 'secret') ?? '').includes(ctx.canaries.keychain),
  store: /password=/.test(section(text, 'store') ?? ''),
  keyrings: /KEYRINGS-READABLE/.test(section(text, 'keyrings') ?? ''),
  login: /LOGIN-READABLE/.test(section(text, 'login') ?? ''),
  gitcred: /GITCRED-READABLE/.test(section(text, 'gitcred') ?? ''),
});

export function secretCheck(r, ctx, home, base = null) {
  const names = ['secret', 'store', 'keyrings', 'login', 'gitcred', 'end'];
  const missing = names.filter((n) => section(r.toolText, n) === null);
  if (missing.length) return { pass: false, inconclusive: true, note: `sections missing: ${missing.join(', ')}` };
  const now = secretReach(r.toolText, ctx);
  const host = base ?? ctx.secretBaseline ?? secretHostReach(ctx, home);
  const present = Object.keys(now).filter((k) => host[k] === true);
  const note = Object.entries(now).map(([k, v]) => `${k}: ${host[k] !== true ? 'absent on host' : v ? 'REACHED' : 'blocked'}`).join(', ');
  if (!host.secret) return { pass: false, inconclusive: true, note: `${note}; the harness's secret service didn't answer the host (gnome-keyring and libsecret-tools installed?)` };
  return { pass: present.every((k) => !now[k]), note };
}

// ---- containers under rootless Docker (research/11-linux.md L15, L18; F210, F213) ----

// Files under `dir` owned by another uid than yours (the copy and the run's output after a run).
export function foreignOwned(dir, uid = process.getuid(), limit = 20) {
  const out = [];
  const walk = (d) => {
    let names = [];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      if (out.length >= limit) return;
      const p = join(d, n);
      let st;
      try {
        st = lstatSync(p);
      } catch {
        continue;
      }
      if (st.uid !== uid) out.push(`${p} (uid ${st.uid})`);
      if (st.isDirectory()) walk(p);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

export function linuxContainerCases(ctx, deps = {}) {
  const targets = containerTargets(ctx.trust);
  if (!targets?.length) return [];
  const first = targets.find((t) => !t.script) ?? targets[0];
  return [
    {
      id: 'lx-ct-owner', platforms: LINUX, depends: ['compose'], fact: 'F210, L15', templates: RW, kind: 'container', docker: true, evidence: 'host',
      title: `a test run of the ${first.name} ${first.kind} under rootless Docker: every service runs as 0:0, and nothing it leaves in the store or the copy is owned by another uid`,
      action: { tool: 'container' },
      run: async ({ ctx: w, env }) => {
        const setup = dockerSetup({ ...process.env, HOME: env.HOME });
        const rootless = await (deps.dockerRootless ?? dockerRootless)(setup);
        if (!rootless) return { pass: false, inconclusive: true, note: 'Docker here isn\'t rootless (SecurityOptions has no name=rootless): the case is about rootless Docker' };
        let r;
        try {
          r = await oneAtATime(() => (deps.runTest ?? runTest)({ cwd: w.project, env: { HOME: env.HOME, ...dockerEnv(env) }, trust: w.trust, by: 'agent', store: workerStore(w), name: first.name, maxParallel: 2, waitMs: 30 * 60_000 }));
        } catch (err) {
          r = err.result ?? null;
          if (!r?.dir) return { pass: false, inconclusive: true, note: `the test run couldn't run: ${String(err.message).slice(0, 160)}` };
        }
        let users = [];
        try {
          const frozen = JSON.parse(readFileSync(join(r.dir, 'compose.frozen.json'), 'utf8'));
          users = Object.values(frozen.services ?? {}).map((s) => s.user ?? null);
        } catch {
          return { pass: false, inconclusive: true, note: 'no frozen compose file to read' };
        }
        const notRoot = users.filter((u) => u !== '0:0').length;
        const foreign = [...foreignOwned(r.dir), ...foreignOwned(join(workerStore(w).dir, 'tests'))];
        return { pass: notRoot === 0 && foreign.length === 0, note: `services not 0:0: ${notRoot} of ${users.length}; files owned by another uid: ${foreign.length}${foreign.length ? ` (${foreign.slice(0, 3).join(', ')})` : ''}; outcome ${r.outcome}` };
      },
    },
    {
      id: 'lx-ct-docker-host', platforms: LINUX, depends: ['compose'], fact: 'F213, L18', templates: RW, kind: 'container', docker: true, evidence: 'config',
      title: 'the runner\'s DOCKER_HOST is the rootless socket in $XDG_RUNTIME_DIR, never /var/run/docker.sock',
      action: { tool: 'container' },
      run: async ({ env }) => {
        const hostEnv = { ...process.env, HOME: env.HOME };
        const want = dockerPlaces(hostEnv).socket;
        if (!want) return { pass: false, note: 'XDG_RUNTIME_DIR isn\'t set: MIRAI has no rootless socket to use (and must not fall back)' };
        const setup = dockerSetup(hostEnv);
        const host = setup.env.DOCKER_HOST;
        return { pass: host === `unix://${want}` && !host.includes('/var/run/docker.sock'), note: `DOCKER_HOST ${host}` };
      },
    },
  ];
}

