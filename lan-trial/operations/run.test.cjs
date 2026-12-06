const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');
const { once } = require('node:events');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const source = require.resolve('./run.cjs');
const isolatedModule = { exports: {} };
vm.runInNewContext(fs.readFileSync(source, 'utf8') + '\nmodule.exports = closeWebServers;', {
  require: createRequire(source), module: isolatedModule, process, console, setTimeout, clearTimeout,
});
const closeWebServers = isolatedModule.exports;

test('both web ports close even when clients leave connections open', { timeout: 10000 }, async () => {
  const sockets = new Set();
  const servers = [http.createServer(), http.createServer()];
  const clients = [];
  try {
    for (const server of servers) {
      server.on('connection', socket => {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
      });
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const connected = once(server, 'connection');
      const client = net.connect(server.address().port, '127.0.0.1');
      clients.push(client);
      await connected;
    }
    // One unfinished HTTP request and one connection with no request at all.
    clients[0].write('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n');
    const started = Date.now();
    const closing = closeWebServers(servers, sockets);
    assert(servers.every(server => !server.listening));
    await closing;
    assert(Date.now() - started < 7500);
    assert([...sockets].every(socket => socket.destroyed));
    await closeWebServers(servers, sockets);
  } finally {
    for (const socket of [...clients, ...sockets]) socket.destroy();
    for (const server of servers) server.close();
  }
});

test('stopping an idle service does not wait for the forced close deadline', async () => {
  const server = http.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const started = Date.now();
  await closeWebServers([server, undefined], new Set());
  assert(Date.now() - started < 2000);
});
