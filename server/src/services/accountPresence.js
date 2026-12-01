const timeoutMs = 65000;
const connections = new Map();

const accountKey = (source, id, version) => source + ':' + id + ':' + version;

function prune() {
  const now = Date.now();
  for (const [key, connection] of connections) {
    if (connection.expiresAt <= now) connections.delete(key);
  }
}

setInterval(prune, timeoutMs).unref();

function presence(req, res) {
  const { tab } = req.params;
  if (!/^[a-f0-9]{32}$/.test(tab)) return res.status(400).end();

  const { source, userId, authVersion } = req.user;
  const account = accountKey(source, userId, authVersion);
  const key = account + ':' + tab;
  if (req.method === 'DELETE') connections.delete(key);
  else connections.set(key, { account, expiresAt: Date.now() + timeoutMs });
  res.status(204).end();
}

function onlineAccounts() {
  prune();
  return new Set([...connections.values()].map(connection => connection.account));
}

module.exports = { presence, accountKey, onlineAccounts };
