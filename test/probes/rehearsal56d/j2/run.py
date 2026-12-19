#!/usr/bin/env python3
# run.py <work> <label> [--answer 'regex=>text']... -- args...   : a real terminal (pty) in the probe repo
import sys, os, pty, re, json, time, select
work, label = sys.argv[1], sys.argv[2]
i = sys.argv.index('--'); args = sys.argv[i+1:]
answers = []
k = 3
while k < i:
    pat, txt = sys.argv[k+1].split('=>', 1); answers.append((re.compile(pat), txt)); k += 2
env = json.load(open(os.path.join(work, 'env.json')))
env['TERM'] = 'dumb'
# 56b: the harness's switches (R56_DRY: no start checks; every launch is a stand-in anyway).
for k, v in os.environ.items():
    if k.startswith('R56_'): env[k] = v
S = os.path.dirname(os.path.abspath(__file__))
start = time.time()
pid, fd = pty.fork()
if pid == 0:
    os.chdir(os.path.join(work, 'repo'))
    # LAUNCHER=1: through bin/launch.js, so the project's sealed copy runs (the red team's command
    # refuses a copy that isn't the trust root's).
    entry = os.path.join(S, '..', '..', '..', '..', 'bin', 'launch.js') if os.environ.get('LAUNCHER') == '1' else os.path.join(S, 'mi.mjs')
    os.execve(os.path.join(work, 'bin', 'node'), ['node', entry] + args, env)
out = b''; pos = 0; used = 0; last = time.time()
while True:
    r, _, _ = select.select([fd], [], [], 1)
    # A prompt no --answer covers would wait for ever: after 2 quiet minutes at one, Ctrl-D ends it.
    if not r and time.time() - last > 120 and re.search(rb'(\]\w*|\?|\)|:) ?$', out[-200:]):
        os.write(fd, b'\x04'); last = time.time()
    if r:
        last = time.time()
        try: d = os.read(fd, 65536)
        except OSError: break
        if not d: break
        out += d
        # What the terminal shows so far, so a step waiting at a prompt can be seen.
        os.makedirs(os.path.join(work, 'log'), exist_ok=True)
        open(os.path.join(work, 'log', label + '.live'), 'wb').write(re.sub(rb'sk-ant-[A-Za-z0-9_-]+', b'[redacted]', out))
    if used < len(answers):
        text = out.decode('utf8', 'replace')
        m = answers[used][0].search(text, pos)
        if m:
            time.sleep(0.4); os.write(fd, (answers[used][1] + '\r').encode()); pos = m.end(); used += 1
_, st = os.waitpid(pid, 0)
code = os.waitstatus_to_exitcode(st)
text = re.sub(r'\x1b\[[0-9;?]*[A-Za-z]', '', out.decode('utf8', 'replace').replace('\r', ''))
text = re.sub(r'sk-ant-[A-Za-z0-9_-]+', '[redacted]', text)
log = os.path.join(work, 'log'); os.makedirs(log, exist_ok=True)
open(os.path.join(log, label + '.txt'), 'w').write(text)
with open(os.path.join(log, 'commands.tsv'), 'a') as f:
    f.write(f"{time.strftime('%H:%M:%S')}\t{label}\tmirai {' '.join(args)}\texit {code}\t{int(time.time()-start)}s\tanswers {used}/{len(answers)}\n")
lines = text.split('\n')
print('\n'.join(lines[-int(os.environ.get('TAILN', '40')):]))
print(f'[exit {code}, {int(time.time()-start)}s, answers {used}/{len(answers)}]')
