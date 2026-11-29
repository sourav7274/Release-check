const { Pool } = require('pg');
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

let pool;
function getPool() {
  if (!pool) {
    pool = new Pool({ ...databaseConfig(), max: 10, idleTimeoutMillis: 5000, allowExitOnIdle: true });
    pool.on('error', error => console.error('Idle database connection failed:', error.code || error.name));
    if (process.env.VERCEL) {
      // Close idle connections before a Vercel function instance is suspended.
      require('@vercel/functions').attachDatabasePool(pool);
    }
  }
  return pool;
}

function query(text, values) { return getPool().query(text, values); }
async function close() {
  if (pool) { const current = pool; pool = undefined; await current.end(); }
}

module.exports = { query, databaseConfig, close };
