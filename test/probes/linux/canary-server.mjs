// Canary servers for the Linux probes (units P02/P03), in their own process: the Docker harness
// calls Docker with spawnSync, so a server in the harness's own process couldn't answer then.
// One JSON argument: { body, hitsFile, tcp: [host], unix: [path], abstract: [name] }. Each
// connection writes one line to hitsFile and gets `body` (an HTTP answer on TCP, the plain body
// on Unix sockets). Prints { tcp: [port] } once everything listens; ends when stdin closes.
import { appendFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';

const spec = JSON.parse(process.argv[2]);
const servers = [];
const answer = (http) => (socket) => {
  appendFileSync(spec.hitsFile, `${new Date().toISOString()} ${http ? 'tcp' : 'unix'}\n`);
  socket.on('error', () => {});
  if (http) {
    socket.once('data', () => socket.end(`HTTP/1.0 200 OK\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(spec.body)}\r\n\r\n${spec.body}`));
  } else {
    socket.end(`${spec.body}\n`);
  }
};
const listen = (server, ...args) => new Promise((done, fail) => {
  server.once('error', fail);
  server.listen(...args, () => done(server));
});

const ports = [];
for (const host of spec.tcp ?? []) {
  const s = await listen(createServer(answer(true)), 0, host);
  servers.push(s);
  ports.push(s.address().port);
}
for (const path of spec.unix ?? []) {
  rmSync(path, { force: true });
  servers.push(await listen(createServer(answer(false)), path));
}
// An abstract socket: a name with a leading NUL, no file (Linux only).
for (const name of spec.abstract ?? []) servers.push(await listen(createServer(answer(false)), `\0${name}`));
process.stdout.write(`${JSON.stringify({ tcp: ports })}\n`);
process.stdin.on('end', () => {
  for (const s of servers) s.close();
  for (const path of spec.unix ?? []) rmSync(path, { force: true });
  process.exit(0);
});
process.stdin.resume();
