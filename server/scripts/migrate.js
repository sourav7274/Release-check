const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { databaseConfig } = require('../src/db');

async function migrate() {
  const client = new Client(databaseConfig());
  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(72742911)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const directory = path.resolve(__dirname, '../migrations');
    for (const name of readdirSync(directory).filter(n => n.endsWith('.sql')).sort()) {
      const applied = await client.query('SELECT name FROM schema_migrations WHERE name = $1', [name]);
      if (!applied.rowCount) {
        await client.query(readFileSync(path.join(directory, name), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        console.log(`Applied ${name}`);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { await client.end(); }
}

if (require.main === module) migrate().catch(e => { console.error('Migration failed:', e.code || e.name); process.exitCode = 1; });
module.exports = { migrate };
