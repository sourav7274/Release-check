import { parseArgs } from 'node:util';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, totalmem, platform, release } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { values } = parseArgs({ options: {
  url: { type: 'string', default: 'http://127.0.0.1:3001/api/graphql' },
  concurrency: { type: 'string', default: '1,10,25,50,100,150,200,300' },
  duration: { type: 'string', default: '10' },
  timeout: { type: 'string', default: '2000' },
  label: { type: 'string', default: 'run' },
  dataset: { type: 'string', default: '1000' },
} });
const local = host => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
if (!local(new URL(values.url).hostname)) throw new Error('This runner is local-only. Hosted stress tests require separate approval and a dedicated runner configuration.');
const db = require('../server/src/db.js');
if (!local(new URL(db.databaseConfig().connectionString).hostname)) throw new Error('Benchmark database must also be local.');
const STEPS = require('../server/src/constants/steps.js');
const { getDefaultStepState } = require('../server/src/utils/computeStatus.js');
const levels = values.concurrency.split(',').map(Number);
const durationMs = Number(values.duration) * 1000, timeoutMs = Number(values.timeout), datasetSize = Number(values.dataset);
if (!levels.length || levels.some(n => !Number.isInteger(n) || n < 1 || n > 2000) || !Number.isFinite(durationMs) || durationMs < 1000 || durationMs > 120000 || !Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000 || !Number.isInteger(datasetSize) || datasetSize < 100 || datasetSize > 100000) throw new Error('Invalid benchmark options.');
if (!/^[a-zA-Z0-9_-]+$/.test(values.label)) throw new Error('Use a simple label: letters, numbers, underscore, hyphen.');

const runId = randomUUID();
const prefix = `benchmark-${runId}-`;
const stages = [];
const fields = 'id name releaseDate status additionalInfo steps { key completed }';
const list = '{ releases(limit:20) { nodes { id name releaseDate status } pageInfo { hasNextPage nextOffset } } }';
const detail = `query($id:ID!) { release(id:$id) { ${fields} } }`;
const toggle = 'mutation($id:ID!,$key:String!,$completed:Boolean!) { setReleaseStep(id:$id,key:$key,completed:$completed) { id status } }';
const notes = 'mutation($id:ID!,$info:String!) { updateReleaseInfo(id:$id,additionalInfo:$info) { id additionalInfo } }';
const create = 'mutation($input:CreateReleaseInput!) { createRelease(input:$input) { id } }';
const remove = 'mutation($id:ID!) { deleteRelease(id:$id) }';

async function send(query, variables = {}, stage, operation) {
  const start = performance.now();
  let code = 'OK', data;
  try {
    const response = await fetch(values.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(timeoutMs) });
    const body = await response.json();
    if (!response.ok) code = `HTTP_${response.status}`;
    else if (body.errors?.length) code = body.errors[0].extensions?.code || 'GRAPHQL_ERROR';
    else if (!body.data) code = 'INVALID_RESPONSE';
    data = body.data;
  } catch (error) { code = error.name === 'TimeoutError' ? 'CLIENT_TIMEOUT' : 'NETWORK_ERROR'; }
  if (stage) {
    const elapsed = performance.now() - start;
    stage.latencies.push(elapsed);
    stage.operations[operation] = (stage.operations[operation] || 0) + 1;
    stage.codes[code] = (stage.codes[code] || 0) + 1;
    if (code === 'OK') stage.successLatencies.push(elapsed);
  }
  return data;
}
function percentile(sorted, p) { return sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] * 100) / 100 : null; }

let metadata;
try {
  const max = await db.query('SHOW max_connections');
  const version = await db.query('SELECT version()');
  metadata = { runId, label: values.label, startedAt: new Date().toISOString(), url: values.url,
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), node: process.version,
    os: `${platform()} ${release()}`, cpu: cpus()[0]?.model, logicalCpus: cpus().length, totalMemoryGiB: Math.round(totalmem() / 1024 ** 3),
    postgres: version.rows[0].version, maxConnections: Number(max.rows[0].max_connections),
    datasetSize, durationSeconds: durationMs / 1000, timeoutMs,
    workload: 'Closed loop, no think time: each worker cycles 3 lists, 3 details, 2 step updates, 1 notes update, 1 create + delete pair (11 requests). Worker owns its release; no shared-row write contention.',
    healthyDefinition: 'error rate <1% AND successful-request p95 <1000ms; HTTP, GraphQL, network and client timeout failures all count as errors.', stages };
  const seeded = await db.query(`INSERT INTO releases(name,release_date,additional_info,step_state)
    SELECT $1 || n::text, now() + n * interval '1 minute', repeat('Benchmark notes. ', 20), $3::jsonb
    FROM generate_series(1, $2::int) n RETURNING id`, [prefix, datasetSize + Math.max(...levels), JSON.stringify(getDefaultStepState())]);
  const ids = seeded.rows.map(r => r.id);
  console.log(`LOCAL ${values.label}: ${datasetSize} background releases, PostgreSQL max_connections=${metadata.maxConnections}, timeout=${timeoutMs}ms`);
  console.log('Warm-up: 25 sequential list requests (excluded from results).');
  for (let i = 0; i < 25; i++) {
    if (!(await send(list))?.releases) throw new Error('API warm-up failed. Start a healthy local API before benchmarking.');
  }

  for (const concurrency of levels) {
    const stage = { concurrency, codes: {}, operations: {}, latencies: [], successLatencies: [] };
    const start = performance.now(), deadline = start + durationMs;
    await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
      const id = ids[datasetSize + worker];
      let cycle = worker % 10;
      while (performance.now() < deadline) {
        const action = cycle++ % 10;
        if (action < 3) await send(list, {}, stage, 'list');
        else if (action < 6) await send(detail, { id }, stage, 'detail');
        else if (action < 8) await send(toggle, { id, key: STEPS[cycle % 7].key, completed: cycle % 2 === 0 }, stage, 'step');
        else if (action === 8) await send(notes, { id, info: `Benchmark ${cycle}` }, stage, 'notes');
        else {
          const data = await send(create, { input: { name: `${prefix}temporary-${concurrency}-${worker}-${cycle}`, releaseDate: '2027-01-01T00:00:00Z' } }, stage, 'create');
          if (data?.createRelease?.id) await send(remove, { id: data.createRelease.id }, stage, 'delete');
        }
      }
    }));
    const elapsedSeconds = (performance.now() - start) / 1000;
    const all = stage.latencies.sort((a, b) => a - b), successful = stage.successLatencies.sort((a, b) => a - b);
    const requests = all.length, failures = requests - (stage.codes.OK || 0), errorRate = requests ? failures / requests : 1;
    const row = { concurrency, elapsedSeconds: Math.round(elapsedSeconds * 100) / 100, requests, successes: stage.codes.OK || 0, failures,
      errorPercent: Math.round(errorRate * 10000) / 100,
      successfulRequestsPerSecond: Math.round((stage.codes.OK || 0) / elapsedSeconds * 100) / 100,
      p50Ms: percentile(all, 0.5), p95Ms: percentile(all, 0.95), successfulP95Ms: percentile(successful, 0.95),
      healthy: errorRate < 0.01 && successful.length > 0 && percentile(successful, 0.95) < 1000,
      codes: stage.codes, operations: stage.operations };
    stages.push(row);
    console.log(`concurrency=${concurrency} requests=${requests} failed=${failures} errors=${row.errorPercent}% success/s=${row.successfulRequestsPerSecond} p95=${row.p95Ms}ms healthy=${row.healthy}`);
    await mkdir('benchmarks', { recursive: true });
    await writeFile(`benchmarks/${values.label}.json`, JSON.stringify(metadata, null, 2) + '\n');
    // Allow completed requests and PostgreSQL backends to drain before the next stage.
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
} finally {
  try { await db.query('DELETE FROM releases WHERE starts_with(name, $1)', [prefix]); }
  finally { await db.close(); }
}
console.log(`Saved benchmarks/${values.label}.json. Client timeouts are counted separately from server responses; they do not prove server-side drops.`);
