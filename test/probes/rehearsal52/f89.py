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
    os.execve(os.path.join(work, 'bin', 'node'), ['node', os.path.join(S, 'mi.mjs'), 'baseline'], env)
out = b''
deadline = time.time() + 120
lock = None
while time.time() < deadline and lock is None:
    try:
        import select
        r, _, _ = select.select([fd], [], [], 0.5)
        if r: out += os.read(fd, 65536)
    except OSError: break
    for p in glob.glob(os.path.join(work, 'home', '**', '*.lock'), recursive=True):
        try:
            if json.load(open(p)).get('pid') == pid or 'baseline' in open(p).read(): lock = p
        except Exception: pass
time.sleep(1)
os.kill(pid, signal.SIGSTOP)
st = subprocess.run(['ps', '-o', 'stat=,command=', '-p', str(pid)], capture_output=True, text=True).stdout.strip()
print(f'first baseline pid {pid} stopped: {st}\nits lock: {lock}')
os.makedirs(os.path.join(work, 'log'), exist_ok=True)
second = subprocess.run([sys.executable, os.path.join(S, 'run.py'), work, 'f89-second', '--', 'baseline'], capture_output=True, text=True, env={**os.environ, 'TAILN': '6'})
print('--- second mirai baseline:\n' + second.stdout)
fix = subprocess.run([sys.executable, os.path.join(S, 'run.py'), work, 'f89-fix', '--answer', f'Type its pid to end it.*: =>{pid}', '--', 'doctor', '--fix'], capture_output=True, text=True, env={**os.environ, 'TAILN': '60'})
print('--- mirai doctor --fix:\n' + '\n'.join(l for l in fix.stdout.split('\n') if 'stopped' in l or 'pid' in l or l.startswith('[exit')))
try:
    w = os.waitpid(pid, os.WNOHANG)
    print(f'first baseline after --fix: {w}')
except ChildProcessError:
    print('first baseline after --fix: gone')
print(f'lock still there: {os.path.exists(lock) if lock else None}')
