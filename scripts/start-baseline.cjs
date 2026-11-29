// Reproduce the connection-per-query helper measured at commit ccf98f6.
// Never exposed as a production feature or a remotely selectable API mode.
const { Client } = require('pg');
const dbPath = require.resolve('../server/src/db');
const db = require(dbPath);
const connection = new URL(db.databaseConfig().connectionString);
if (process.env.VERCEL || !['127.0.0.1', 'localhost', '[::1]'].includes(connection.hostname)) {
  throw new Error('Baseline replay is restricted to a local PostgreSQL database.');
}
require.cache[dbPath].exports = {
  databaseConfig: db.databaseConfig,
  close: async () => {},
  query: async (text, values) => {
    const client = new Client(db.databaseConfig());
    try { await client.connect(); return await client.query(text, values); }
    finally { await client.end(); }
  },
};
const app = require('../server/src/app');
const server = app.listen(3002, '127.0.0.1', error => {
  if (error) { console.error(error.code); process.exitCode = 1; return; }
  console.log('LOCAL baseline replay on http://127.0.0.1:3002/api/graphql (one PostgreSQL connection per operation)');
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit()));
