const net = require('node:net');
const { once } = require('node:events');

async function processLock(port, handler) {
  const server = handler ? require('node:http').createServer(handler) : net.createServer(socket => socket.destroy());
  server.listen(port, '127.0.0.1');
  try { await once(server, 'listening'); }
  catch (error) {
    server.close();
    if (error.code === 'EADDRINUSE') throw Object.assign(new Error('Một tiến trình Giao ban đã giữ khóa/cổng vận hành.'), { code: 'GIAOBAN_ALREADY_RUNNING' });
    throw error;
  }
  return server;
}
module.exports = { processLock };
