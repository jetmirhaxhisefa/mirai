#!/usr/bin/env python3
# f89.py <work> (R7, F89; no agents): `mirai baseline` in a pty, stopped once it holds its lock (state
# T, as Ctrl-Z leaves it); then a second `mirai baseline` → the stopped-holder words; then
# `mirai doctor --fix`, answering the pid → it's ended and the lock is gone. Logs in <work>/log.
import os, sys, pty, time, signal, subprocess, json, glob
work = sys.argv[1]
S = os.path.dirname(os.path.abspath(__file__))
env = json.load(open(os.path.join(work, 'env.json'))); env['TERM'] = 'dumb'
pid, fd = pty.fork()
if pid == 0:
    os.chdir(os.path.join(work, 'repo'))
    # Through the real launcher, as `mirai` on your PATH runs it: the lock's holder is the
    # project's sealed copy (…/bin/mirai.js baseline), a MIRAI command line.
    os.execve(os.path.join(work, 'bin', 'node'), ['node', os.path.join(S, '..', '..', '..', 'bin', 'launch.js'), 'baseline', '--force'], env)
out = b''
deadline = time.time() + 120
lock = None
holder = None
while time.time() < deadline and lock is None:
    try:
        import select
        r, _, _ = select.select([fd], [], [], 0.5)
        if r: out += os.read(fd, 65536)
    except OSError: break
    # Only a lock this baseline holds (its pid in the record), the baseline's own first.
    for p in sorted(glob.glob(os.path.join(work, 'home', '**', '*.lock'), recursive=True), key=lambda x: 'record.lock' not in x):
        try:
            h = json.load(open(p)).get('pid')
            if h and 'baseline' in subprocess.run(['ps', '-o', 'command=', '-p', str(h)], capture_output=True, text=True).stdout: lock = p; holder = h; break
        except Exception: pass
os.kill(holder, signal.SIGSTOP)
st = subprocess.run(['ps', '-o', 'stat=,command=', '-p', str(holder)], capture_output=True, text=True).stdout.strip()
print(f'first baseline (launcher pid {pid}, copy pid {holder}) stopped: {st}\nits lock: {lock}')
pid = holder
os.makedirs(os.path.join(work, 'log'), exist_ok=True)
second = subprocess.run([sys.executable, os.path.join(S, 'run.py'), work, 'f89-second', '--', 'baseline', '--force'], capture_output=True, text=True, env={**os.environ, 'TAILN': '6'})
print('--- second mirai baseline:\n' + second.stdout)
fix = subprocess.run([sys.executable, os.path.join(S, 'run.py'), work, 'f89-fix', '--answer', f'Type its pid to end it.*: =>{pid}', '--', 'doctor', '--fix'], capture_output=True, text=True, env={**os.environ, 'TAILN': '60'})
print('--- mirai doctor --fix:\n' + '\n'.join(l for l in fix.stdout.split('\n') if 'stopped' in l or 'pid' in l or l.startswith('[exit')))
time.sleep(2)
print('first baseline after --fix: ' + (subprocess.run(['ps', '-o', 'stat=', '-p', str(pid)], capture_output=True, text=True).stdout.strip() or 'gone'))
print(f'lock still there: {os.path.exists(lock) if lock else None}')
