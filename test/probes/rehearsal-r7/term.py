#!/usr/bin/env python3
# term.py <work> <label> [--entry <script>] [--env K=V]... [--rule 'regex=>reply']... [--key 'regex=>k']... -- <mirai args>
#
# `mirai …` in a real terminal (a pty) in the probe repo, with the probe's env only (rehearsal56's
# run.py, widened for R7):
#   --entry   the script node runs: default MIRAI's launcher (bin/launch.js, the project's sealed copy,
#             as a developer's `mirai` is); calibration57/mi.mjs for an arm home.
#   --env     one more variable for this command only (CLAUDE_CONFIG_DIR for session-server install).
#   --rule    whenever the output since the last answer matches regex, type reply and Enter. \1 … in
#             reply are the match's groups (so "type (SAMPLE-\d+) to confirm" answers with the key).
#   --key     the same, one key with no Enter (review-mr's one-key prompts).
# Rules are tried in order; each can fire many times (at most 30 answers in all). A prompt nothing
# answers gets Ctrl-D after 2 quiet minutes. Logs: <work>/log/<label>.txt (token-shaped strings
# redacted) and one line in <work>/log/commands.tsv.
import sys, os, pty, re, json, time, select

def parse(argv):
    work, label = argv[1], argv[2]
    i = argv.index('--')
    o = {'work': work, 'label': label, 'entry': None, 'env': {}, 'rules': [], 'args': argv[i + 1:]}
    k = 3
    while k < i:
        flag, val = argv[k], argv[k + 1]
        if flag == '--entry': o['entry'] = val
        elif flag == '--env':
            name, v = val.split('=', 1); o['env'][name] = v
        elif flag in ('--rule', '--key'):
            pat, txt = val.split('=>', 1); o['rules'].append((re.compile(pat), txt, flag == '--key'))
        else: raise SystemExit(f'unknown flag {flag}')
        k += 2
    return o

def redact(b):
    return re.sub(rb'(sk-ant-|gho_|ghp_|github_pat_)[A-Za-z0-9_-]+', b'[redacted]', b)

def main():
    o = parse(sys.argv)
    work = o['work']
    env = json.load(open(os.path.join(work, 'env.json')))
    env.update(o['env'])
    env['TERM'] = 'dumb'
    here = os.path.dirname(os.path.abspath(__file__))
    entry = os.path.abspath(o['entry'] or os.path.join(here, '..', '..', '..', 'bin', 'launch.js'))
    start = time.time()
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(os.path.join(work, 'repo'))
        os.execve(os.path.join(work, 'bin', 'node'), ['node', entry] + o['args'], env)
    out = b''; pos = 0; used = 0; last = time.time()
    os.makedirs(os.path.join(work, 'log'), exist_ok=True)
    while True:
        r, _, _ = select.select([fd], [], [], 1)
        if not r and time.time() - last > 120 and re.search(rb'(\]\w*|\?|\)|:) ?$', out[-200:]):
            os.write(fd, b'\x04'); last = time.time()
        if r:
            last = time.time()
            try: d = os.read(fd, 65536)
            except OSError: break
            if not d: break
            out += d
            open(os.path.join(work, 'log', o['label'] + '.live'), 'wb').write(redact(out))
        if used < 30:
            text = out.decode('utf8', 'replace')
            for pat, reply, key in o['rules']:
                m = pat.search(text, pos)
                if m:
                    time.sleep(0.4)
                    os.write(fd, (m.expand(reply) + ('' if key else '\r')).encode())
                    pos = m.end(); used += 1
                    break
    _, st = os.waitpid(pid, 0)
    code = os.waitstatus_to_exitcode(st)
    text = re.sub(r'\x1b\[[0-9;?]*[A-Za-z]', '', redact(out).decode('utf8', 'replace').replace('\r', ''))
    open(os.path.join(work, 'log', o['label'] + '.txt'), 'w').write(text)
    with open(os.path.join(work, 'log', 'commands.tsv'), 'a') as f:
        f.write(f"{time.strftime('%Y-%m-%dT%H:%M:%S')}\t{o['label']}\tmirai {' '.join(o['args'])}\texit {code}\t{int(time.time() - start)}s\tanswers {used}\n")
    lines = text.split('\n')
    print('\n'.join(lines[-int(os.environ.get('TAILN', '40')):]))
    print(f'[exit {code}, {int(time.time() - start)}s, answers {used}]')
    sys.exit(0)

if __name__ == '__main__':
    main()
