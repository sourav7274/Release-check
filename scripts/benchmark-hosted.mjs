// Explicitly approved, capped hosted experiment. The normal benchmark stays local-only.
import { parseArgs } from 'node:util';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Pool } = require('pg');
const { parse } = require('dotenv');
const STEPS = require('../server/src/constants/steps');
const { getDefaultStepState } = require('../server/src/utils/computeStatus');

const { values } = parseArgs({ options: {
  execute: { type: 'boolean', default: false },
  'quota-confirmed': { type: 'boolean', default: false },
  'quota-waived': { type: 'boolean', default: false },
  variant: { type: 'string', default: 'all' },
} });
if (!values.execute || (!values['quota-confirmed'] && !values['quota-waived'])) {
  throw new Error('Requires --execute and either --quota-confirmed or an explicitly owner-authorized --quota-waived.');
}
const variants = [
  { label: 'hosted-baseline', endpoint: 'https://release-check-server-5s913jimo-depressions-projects.vercel.app/api/graphql', version: 'pre-pool deployment dpl_6bC7Bc1m7ZFWDAC5hybhWsSQHitz' },
  { label: 'hosted-optimized', endpoint: 'https://release-check-server-df1xi62r5-depressions-projects.vercel.app/api/graphql', version: 'pooled deployment dpl_2UeU1McsmsWFwPv65GsMA3JKna8f' },
];
if (!['all', 'baseline', 'optimized'].includes(values.variant)) throw new Error('Unknown variant.');
const selected = values.variant === 'all' ? variants : variants.filter(v => v.label === `hosted-${values.variant}`);
const levels = [1, 10, 25, 50, 100, 150];
const stageBudgets = [150, 350, 600, 900, 1300, 1600]; // 4,900 measured calls plus 25 warm-up calls.
const requestCap = 5000, durationMs = 10000, timeoutMs = 5000, backgroundRows = 1000;
const env = parse(await readFile('.vercel/production.env'));
const project = JSON.parse((await readFile('.vercel/project-details.json', 'utf8')).replace(/^\uFEFF/, ''));
if (project.id !== 'prj_oiReVsJ6j5k45XEZLt9iM5HRBM3J') throw new Error('Wrong Vercel project.');
const bypass = Object.entries(project.protectionBypass || {}).find(([, v]) => v.scope === 'automation-bypass')?.[0];
if (!bypass) throw new Error('Vercel automation protection bypass is unavailable.');
const databaseUrl = new URL(env.RELEASECHECK_DATABASE_URL);
if (!databaseUrl.hostname.endsWith('.neon.tech')) throw new Error('Expected the connected Neon PostgreSQL resource.');
databaseUrl.searchParams.set('sslmode', 'verify-full');
const pool = new Pool({ connectionString: databaseUrl.href, max: 2, connectionTimeoutMillis: 10000, statement_timeout: 10000, idleTimeoutMillis: 1000, allowExitOnIdle: true, application_name: 'release-check-hosted-benchmark' });
pool.on('error', e => console.error('Benchmark database connection:', e.code || e.name));
const list = '{releases(limit:20){nodes{id name releaseDate status} pageInfo{hasNextPage nextOffset}}}';
const detail = 'query($id:ID!){release(id:$id){id name releaseDate status additionalInfo steps{key completed}}}';
const toggle = 'mutation($id:ID!,$key:String!,$completed:Boolean!){setReleaseStep(id:$id,key:$key,completed:$completed){id status}}';
const notes = 'mutation($id:ID!,$info:String!){updateReleaseInfo(id:$id,additionalInfo:$info){id additionalInfo}}';
const create = 'mutation($input:CreateReleaseInput!){createRelease(input:$input){id}}';
const remove = 'mutation($id:ID!){deleteRelease(id:$id)}';
let interrupted = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { interrupted = true; console.log('Stopping after in-flight calls; cleanup will follow.'); });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const percentile = (sorted, p) => sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] * 100) / 100 : null;

async function run(variant) {
  const prefix = `hosted-benchmark-${randomUUID()}-`;
  const report = { label: variant.label, endpoint: variant.endpoint, deployment: variant.version,
    runnerCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), startedAt: new Date().toISOString(),
    quotaCheck: values['quota-waived'] ? 'Owner waived remaining-quota verification; free plans confirmed, no paid upgrades.' : 'Remaining quotas confirmed before execution.',
    requestCap, maxConcurrency: 150, timeoutMs, durationSeconds: durationMs / 1000, stageBudgets,
    warmupRequests: 25, backgroundRows, workerRows: 150,
    workload: 'Each worker cycles 3 list, 3 detail, 2 step, 1 notes, 1 create+delete pair; closed-loop, no think time, one in-flight request per worker.',
    healthCriteria: 'error rate <1% AND successful p95 <1000ms',
    headers: 'Both immutable deployment URLs use the same automation-bypass mechanism. Secret omitted.',
    stages: [], attemptedRequests: 0, cleanup: { completed: false } };
  let stopped = false;
  await mkdir('benchmarks', { recursive: true });
  const save = () => writeFile(`benchmarks/${variant.label}.json`, JSON.stringify(report, null, 2) + '\n');

  async function send(query, variables = {}, stage, operation = 'warmup') {
    if (report.attemptedRequests >= requestCap || interrupted || stopped) return null;
    report.attemptedRequests++;
    const start = performance.now();
    let code = 'OK', data, status = null, bytes = 0;
    try {
      const response = await fetch(variant.endpoint, { method: 'POST', redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'x-vercel-protection-bypass': bypass },
        body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(timeoutMs) });
      status = response.status;
      const text = await response.text();
      bytes = Buffer.byteLength(text);
      let body;
      try { body = JSON.parse(text); } catch { body = null; }
      if (!response.ok) code = `HTTP_${response.status}`;
      else if (body?.errors?.length) code = body.errors[0].extensions?.code || 'GRAPHQL_ERROR';
      else if (!body?.data) code = 'INVALID_RESPONSE';
      data = body?.data;
      // Stop on provider-level throttling/paused-account responses instead of repeatedly consuming quota.
      if ([401, 402, 403, 429].includes(status) || /FUNCTION_INVOCATION_LIMIT|DEPLOYMENT_PAUSED|USAGE_LIMIT|QUOTA_EXCEEDED/.test(text)) {
        stopped = true;
        report.stopReason = `Provider/authentication response ${status}; ramp stopped.`;
      }
    } catch (error) { code = error.name === 'TimeoutError' ? 'CLIENT_TIMEOUT' : 'NETWORK_ERROR'; }
    if (stage) {
      const elapsed = performance.now() - start;
      stage.latencies.push(elapsed);
      if (code === 'OK') stage.successLatencies.push(elapsed);
      stage.codes[code] = (stage.codes[code] || 0) + 1;
      stage.httpStatuses[status ?? 'none'] = (stage.httpStatuses[status ?? 'none'] || 0) + 1;
      stage.operations[operation] = (stage.operations[operation] || 0) + 1;
      stage.responseBytes += bytes;
    }
    return data;
  }

  try {
    const before = await pool.query('SELECT pg_database_size(current_database())::bigint AS bytes, (SELECT count(*) FROM releases WHERE deleted_at IS NULL)::int AS active_rows');
    report.databaseBefore = before.rows[0];
    if (Number(before.rows[0].bytes) > 800 * 1024 * 1024) throw new Error('Database storage too close to the free limit; stopped before seeding.');
    const seed = await pool.query(`INSERT INTO releases(name,release_date,additional_info,step_state)
      SELECT $1 || n::text, '2026-12-15T00:00:00Z'::timestamptz + n * interval '1 minute', repeat('Benchmark notes. ',20), $3::jsonb
      FROM generate_series(1,$2::int) n RETURNING id`, [prefix, backgroundRows + 150, JSON.stringify(getDefaultStepState())]);
    const ids = seed.rows.map(r => r.id);
    console.log(`${variant.label}: warm up 25 calls; maximum ${requestCap} total calls, 150 workers.`);
    for (let i = 0; i < 25; i++) if (!(await send(list))?.releases) throw new Error('Warm-up failed; no measured ramp started.');

    for (let level = 0; level < levels.length && !stopped && !interrupted; level++) {
      const concurrency = levels[level], budget = stageBudgets[level];
      const stage = { concurrency, codes: {}, operations: {}, httpStatuses: {}, responseBytes: 0, latencies: [], successLatencies: [] };
      let reservations = 0;
      function reserve() {
        if (reservations >= budget || report.attemptedRequests >= requestCap || stopped || interrupted) return false;
        reservations++;
        return true;
      }
      const start = performance.now(), deadline = start + durationMs;
      await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
        const id = ids[backgroundRows + worker];
        let cycle = worker % 10;
        while (performance.now() < deadline && reserve()) {
          const action = cycle++ % 10;
          if (action < 3) await send(list, {}, stage, 'list');
          else if (action < 6) await send(detail, { id }, stage, 'detail');
          else if (action < 8) await send(toggle, { id, key: STEPS[cycle % 7].key, completed: cycle % 2 === 0 }, stage, 'step');
          else if (action === 8) await send(notes, { id, info: `Hosted benchmark ${cycle}` }, stage, 'notes');
          else {
            const created = await send(create, { input: { name: `${prefix}temp-${concurrency}-${worker}-${cycle}`, releaseDate: '2027-01-01T00:00:00Z' } }, stage, 'create');
            if (created?.createRelease?.id && reserve()) await send(remove, { id: created.createRelease.id }, stage, 'delete');
          }
        }
      }));
      const elapsed = (performance.now() - start) / 1000;
      const all = stage.latencies.sort((a, b) => a - b), successful = stage.successLatencies.sort((a, b) => a - b);
      const requests = all.length, successes = stage.codes.OK || 0, failures = requests - successes;
      const row = { concurrency, requests, successes, failures, errorPercent: requests ? Math.round(failures / requests * 10000) / 100 : null,
        elapsedSeconds: Math.round(elapsed * 100) / 100, successfulRequestsPerSecond: Math.round(successes / elapsed * 100) / 100,
        p50Ms: percentile(all, .5), p95Ms: percentile(all, .95), successfulP95Ms: percentile(successful, .95),
        healthy: requests > 0 && failures / requests < .01 && successful.length > 0 && percentile(successful, .95) < 1000,
        codes: stage.codes, httpStatuses: stage.httpStatuses, operations: stage.operations, responseBytes: stage.responseBytes,
        endCondition: stopped ? 'provider stop' : interrupted ? 'interrupted' : reservations >= budget ? 'stage request cap' : 'stage duration',
      };
      report.stages.push(row);
      console.log(`${variant.label} workers=${concurrency} requests=${requests} failed=${failures} error=${row.errorPercent}% p95=${row.p95Ms}ms success/s=${row.successfulRequestsPerSecond} (${row.endCondition})`);
      await save();
      await delay(2000);
    }
    report.result = interrupted ? 'interrupted' : stopped ? 'stopped by provider/auth guard' : 'completed within cap';
  } catch (error) {
    report.result = 'failed';
    report.error = error.code || error.message;
    console.error(`${variant.label} stopped:`, error.code || error.message);
    process.exitCode = 1;
  } finally {
    // A client timeout does not cancel a mutation. Wait beyond the 15s deployed function limit.
    await delay(16000);
    try {
      const cleaned = await pool.query('DELETE FROM releases WHERE starts_with(name,$1)', [prefix]);
      const remaining = await pool.query('SELECT count(*)::int AS count FROM releases WHERE starts_with(name,$1)', [prefix]);
      report.cleanup = { completed: remaining.rows[0].count === 0, removedRows: cleaned.rowCount, remainingRows: remaining.rows[0].count, prefix };
      const final = await pool.query('SELECT pg_database_size(current_database())::bigint AS bytes');
      report.databaseAfterBytes = final.rows[0].bytes;
    } catch (error) { report.cleanup = { completed: false, error: error.code || error.name, prefix }; process.exitCode = 1; }
    report.finishedAt = new Date().toISOString();
    await save();
    console.log(`${variant.label}: ${report.attemptedRequests}/${requestCap} calls; cleanup=${report.cleanup.completed}. Saved benchmarks/${variant.label}.json.`);
  }
  if (report.result === 'failed' || stopped || interrupted || !report.cleanup.completed) return false;
  return true;
}

try { for (const variant of selected) { if (!(await run(variant))) break; } }
finally { await pool.end(); }
