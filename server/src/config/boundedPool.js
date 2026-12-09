const databaseError = code => Object.assign(new Error('Cơ sở dữ liệu đang bận hoặc mất kết nối. Vui lòng thử lại.'), { code });

function boundedPool(pool, { acquireTimeout = 3000, queryTimeout = 15000 } = {}) {
  const acquire = pool.getConnection.bind(pool);
  pool.getConnection = () => new Promise((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => { expired = true; reject(databaseError('DB_POOL_TIMEOUT')); }, acquireTimeout);
    acquire().then(connection => {
      clearTimeout(timer);
      if (expired) { connection.release(); return; }
      if (!connection.bounded) {
        connection.bounded = true;
        let destroyed = false;
        for (const method of ['query', 'execute']) {
          const original = connection[method].bind(connection);
          connection[method] = async (sql, values) => {
            try {
              return await original(typeof sql === 'string' ? { sql, timeout: queryTimeout } : { timeout: queryTimeout, ...sql }, values);
            } catch (error) {
              if (['PROTOCOL_SEQUENCE_TIMEOUT', 'PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT'].includes(error.code) || error.fatal) {
                destroyed = true;
                connection.destroy();
              }
              throw error;
            }
          };
        }
        const release = connection.release.bind(connection);
        connection.release = () => { if (!destroyed) release(); };
        connection.beginTransaction = () => connection.query('START TRANSACTION');
        connection.commit = () => connection.query('COMMIT');
        connection.rollback = () => destroyed ? Promise.resolve() : connection.query('ROLLBACK');
      }
      resolve(connection);
    }, error => { clearTimeout(timer); if (!expired) reject(error); });
  });
  for (const method of ['query', 'execute']) {
    pool[method] = async (...args) => {
      const connection = await pool.getConnection();
      try { return await connection[method](...args); }
      finally { connection.release(); }
    };
  }
  return pool;
}

module.exports = { boundedPool };
