#!/usr/bin/env python3
# dry.py <work> <label> <minutes> -- <mirai args>
#
# Opens one of MIRAI's approvals in a real terminal (a pty), gives no answer, and ends it with Ctrl+C at
# the first question. So Jet is called only for a screen that really opens. The last line is JSON:
#   { "question": "...", "code": n }   it reached a question
#   { "question": null, "code": n }    it ended without one: MIRAI refused (its words are in the log)
#   { "late": true }                   neither in <minutes>
# The log: <work>/log/<label>.txt, token-shaped strings redacted.
import errno, json, os, pty, re, select, sys, time

QUIET = float(os.environ.get('DRY_QUIET', '5'))
KNOWN = re.compile(r'accepted as is / edited / rejected[^\n]*\[a/e/r[^\n]*$')
ANY = re.compile(r'[^\n]*[\]?:)] ?$')

def clean(b):
    b = re.sub(rb'(sk-ant-|gho_|ghp_|github_pat_)[A-Za-z0-9_-]+', b'[redacted]', b)
    return re.sub(r'\x1b\[[0-9;?]*[A-Za-z]', '', b.decode('utf8', 'replace').replace('\r', ''))

def main():
    work, label, minutes = sys.argv[1], sys.argv[2], float(sys.argv[3])
    args = sys.argv[sys.argv.index('--') + 1:]
    env = json.load(open(os.path.join(work, 'env.json')))
    env['TERM'] = 'dumb'
    here = os.path.dirname(os.path.abspath(__file__))
    entry = os.environ.get('DRY_ENTRY') or os.path.abspath(os.path.join(here, '..', '..', '..', 'bin', 'launch.js'))
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(os.path.join(work, 'repo'))
        os.execve(os.path.join(work, 'bin', 'node'), ['node', entry] + args, env)
    out = b''; question = None; late = False; asked_at = None
    end = time.time() + minutes * 60; last = time.time()
    while True:
        r, _, _ = select.select([fd], [], [], 0.2)
        if r:
            try: d = os.read(fd, 65536)
            except OSError as e:
                if e.errno != errno.EIO: raise
                break
            if not d: break
            out += d; last = time.time()
        if asked_at is None:
            tail = clean(out).split('\n')[-1]
            if KNOWN.search(tail) or (tail.strip() and ANY.fullmatch(tail) and time.time() - last > QUIET): question = tail.strip()
            elif time.time() > end: late = True
            if question or late:
                os.write(fd, b'\x03'); asked_at = time.time()
        elif time.time() - asked_at > 20: break
    try: os.close(fd)  # one that is still there loses its terminal
    except OSError: pass
    code = None
    for _ in range(50):
        p, st = os.waitpid(pid, os.WNOHANG)
        if p: code = os.waitstatus_to_exitcode(st); break
        time.sleep(0.1)
    os.makedirs(os.path.join(work, 'log'), exist_ok=True)
    open(os.path.join(work, 'log', label + '.txt'), 'w').write(clean(out))
    print(json.dumps({'late': True} if late else {'question': question, 'code': code}))

if __name__ == '__main__':
    main()
