function healthcheck(pool) {
  return async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await pool.query({ sql: 'SELECT 1', timeout: 2000 });
      res.status(200).json({ status: 'ok', app: 'up', database: 'up' });
    } catch {
      res.status(503).json({ status: 'unavailable', app: 'up', database: 'unavailable' });
    }
  };
}
module.exports = { healthcheck };
