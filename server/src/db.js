const { Client } = require('pg');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env.local'), quiet: true });
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

function databaseConfig() {
  const connectionString = process.env.RELEASECHECK_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString || !/^postgres(ql)?:\/\//.test(connectionString)) {
    throw new Error('Set DATABASE_URL to a PostgreSQL connection string. See .env.example.');
  }
  return { connectionString, connectionTimeoutMillis: 2000, statement_timeout: 3000, application_name: 'release-check' };
}

// Initial implementation: one connection per operation. Benchmark before pooling.
async function query(text, values) {
  const client = new Client(databaseConfig());
  try {
    await client.connect();
    return await client.query(text, values);
  } finally { await client.end(); }
}

module.exports = { query, databaseConfig, close: async () => {} };
