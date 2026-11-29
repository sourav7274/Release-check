import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const origin = process.argv[2] || 'https://release-check-server.vercel.app';
const endpoint = new URL('/api/graphql', origin);
const report = { origin, startedAt: new Date().toISOString(), type: 'Sequential functional smoke test, not a load test', checks: [] };
let id, deleted = false;
async function gql(query, variables = {}) {
  const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  return response.json();
}
function checked(message) { report.checks.push(message); console.log(`PASS ${message}`); }

try {
  const health = await fetch(new URL('/api/health', origin), { signal: AbortSignal.timeout(15000) });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).database, 'postgresql');
  checked('Public health endpoint reaches PostgreSQL');
  const ui = await fetch(origin);
  assert.equal(ui.status, 200);
  const html = await ui.text();
  assert.match(html, /<title>ReleaseCheck<\/title>/);
  for (const path of html.match(/\/assets\/[^"\s]+\.(?:js|css)/g) || []) {
    assert.equal((await fetch(new URL(path, origin))).status, 200);
  }
  checked('Public UI and built assets load');
  const input = { name: `Smoke ${randomUUID()}`, releaseDate: '2026-12-20T18:30:00+05:30', additionalInfo: 'Deployed smoke test' };
  const created = await gql('mutation($input:CreateReleaseInput!){createRelease(input:$input){id status releaseDate steps{key completed}}}', { input });
  assert.ok(!created.errors, JSON.stringify(created.errors));
  const release = created.data.createRelease;
  id = release.id;
  assert.equal(release.status, 'planned');
  assert.equal(release.releaseDate, '2026-12-20T13:00:00.000Z');
  assert.equal(release.steps.length, 7);
  checked('Create validates and persists UTC datetime and seven unchecked steps');
  const toggle = 'mutation($id:ID!,$key:String!,$completed:Boolean!){setReleaseStep(id:$id,key:$key,completed:$completed){status}}';
  for (let i = 0; i < release.steps.length; i++) {
    const result = await gql(toggle, { id, key: release.steps[i].key, completed: true });
    assert.equal(result.data?.setReleaseStep.status, i === 6 ? 'done' : 'ongoing');
  }
  assert.equal((await gql(toggle, { id, key: release.steps[0].key, completed: false })).data.setReleaseStep.status, 'ongoing');
  checked('Checking all steps produces done; unchecking returns ongoing');
  const saved = await gql('mutation($id:ID!){updateReleaseInfo(id:$id,additionalInfo:"Smoke verified notes"){additionalInfo}}', { id });
  assert.equal(saved.data.updateReleaseInfo.additionalInfo, 'Smoke verified notes');
  const query = 'query($id:ID!){release(id:$id){status additionalInfo steps{completed}}}';
  const fetched = await gql(query, { id });
  assert.equal(fetched.data.release.additionalInfo, 'Smoke verified notes');
  assert.equal(fetched.data.release.steps.filter(s => s.completed).length, 6);
  checked('Notes and checkbox state persist across requests');
  const deepLink = await fetch(new URL(`/releases/${id}`, origin));
  assert.equal(deepLink.status, 200);
  assert.match(await deepLink.text(), /<title>ReleaseCheck<\/title>/);
  checked('Direct detail URL returns the SPA');
  const removed = await gql('mutation($id:ID!){deleteRelease(id:$id)}', { id });
  assert.equal(removed.data.deleteRelease, true);
  deleted = true;
  const missing = await gql(query, { id });
  assert.equal(missing.errors[0].extensions.code, 'NOT_FOUND');
  checked('Deletion hides the release from detail reads');
  const list = await gql('{releases(limit:100){nodes{id}}}');
  assert.ok(!list.data.releases.nodes.some(r => r.id === id));
  checked('Deletion hides the release from the list');
  report.result = 'passed';
} catch (error) {
  report.result = 'failed';
  report.error = error.message;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (id && !deleted) {
    await gql('mutation($id:ID!){deleteRelease(id:$id)}', { id }).catch(() => {});
  }
  report.finishedAt = new Date().toISOString();
  await mkdir('benchmarks', { recursive: true });
  await writeFile('benchmarks/deployed-smoke.json', JSON.stringify(report, null, 2) + '\n');
}
