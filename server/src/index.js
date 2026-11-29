const app = require('./app');
const db = require('./db');

if (require.main === module) {
  db.databaseConfig();
  const server = app.listen(Number(process.env.PORT || 3001), process.env.HOST || '0.0.0.0', (error) => {
    if (error) { console.error('API could not start:', error.code); process.exitCode = 1; return; }
    console.log(`ReleaseCheck API listening on port ${process.env.PORT || 3001}`);
  });
  async function shutdown() {
    server.close(async () => { await db.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 5000).unref();
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = app;
