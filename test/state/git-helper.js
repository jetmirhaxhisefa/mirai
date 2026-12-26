import { execFileSync } from 'node:child_process';
import { openSync, readSync, writeSync } from 'node:fs';

// Unit 58j: starts git for test/state/fast.js. Starting a process from a big one (the whole of MIRAI
// is loaded there) takes about 30 ms on a Mac; from this small one, about 4. One request at a time
// over two named pipes, each message its length and then its bytes.
const [, , ask, answer] = process.argv;
const input = openSync(ask, 'r');
const output = openSync(answer, 'w');
const read = (n) => {
  const b = Buffer.alloc(n);
  for (let at = 0; at < n;) {
    const got = readSync(input, b, at, n - at, null);
    if (got === 0) process.exit(0);
    at += got;
  }
  return b;
};
const write = (b) => {
  for (let at = 0; at < b.length;) at += writeSync(output, b, at, b.length - at);
};
for (;;) {
  const { file, args, opts, stdin } = JSON.parse(read(read(4).readUInt32BE()).toString());
  let head = { status: 0 };
  let out = Buffer.alloc(0);
  try {
    out = execFileSync(file, args, { ...opts, encoding: 'buffer', ...(stdin !== null ? { input: Buffer.from(stdin, 'base64') } : {}), stdio: [stdin !== null ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
  } catch (err) {
    head = { status: err.status ?? null, signal: err.signal ?? null, code: err.code ?? null, message: err.message, stderr: String(err.stderr ?? '') };
    out = err.stdout ?? out;
  }
  const h = Buffer.from(JSON.stringify(head));
  const lengths = Buffer.alloc(8);
  lengths.writeUInt32BE(h.length, 0);
  lengths.writeUInt32BE(out.length, 4);
  write(Buffer.concat([lengths, h, out]));
}
