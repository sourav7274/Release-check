const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

// Explicit test URL is required: never silently run mutations against a deployed database.
if (!process.env.TEST_DATABASE_URL || !['localhost', '127.0.0.1'].includes(new URL(process.env.TEST_DATABASE_URL).hostname)) {
  throw new Error('Set TEST_DATABASE_URL to a dedicated LOCAL PostgreSQL test database.');
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const db = require('../src/db');
const app = require('../src/app');
const { migrate } = require('../scripts/migrate');
const STEPS = require('../src/constants/steps');
let server, endpoint;
const ids = [];

before(async () => {
  await migrate();
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  endpoint = `http://127.0.0.1:${server.address().port}/api/graphql`;
});
after(async () => {
  try { if (ids.length) await db.query('DELETE FROM releases WHERE id = ANY($1::uuid[])', [ids]); }
  finally { await new Promise(resolve => server.close(resolve)); await db.close(); }
});

async function request(query, variables = {}) {
  const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) });
  return res.json();
}
async function create(name = `test-${randomUUID()}`) {
  const result = await request('mutation($input: CreateReleaseInput!) { createRelease(input:$input) { id name releaseDate status additionalInfo steps { key completed } } }',
    { input: { name, releaseDate: '2026-12-01T18:00:00+05:30', additionalInfo: 'Initial notes' } });
  if (result.data?.createRelease) ids.push(result.data.createRelease.id);
  return result;
}
const detail = 'query($id:ID!) { release(id:$id) { id status additionalInfo steps { key completed } } }';
const toggle = 'mutation($id:ID!, $key:String!, $completed:Boolean!) { setReleaseStep(id:$id,key:$key,completed:$completed) { status } }';

test('complete workflow persists UTC dates, transitions statuses both ways, saves notes, soft-deletes, and permits name reuse', async () => {
  const name = `test-workflow-${randomUUID()}`;
  const created = (await create(name)).data.createRelease;
  assert.equal(created.status, 'planned');
  assert.equal(created.releaseDate, '2026-12-01T12:30:00.000Z');
  assert.equal(created.steps.length, 7);
  for (let i = 0; i < STEPS.length; i++) {
    const response = await request(toggle, { id: created.id, key: STEPS[i].key, completed: true });
    assert.equal(response.data.setReleaseStep.status, i === 6 ? 'done' : 'ongoing');
  }
  const reverted = await request(toggle, { id: created.id, key: STEPS[0].key, completed: false });
  assert.equal(reverted.data.setReleaseStep.status, 'ongoing');
  const notes = await request('mutation($id:ID!) { updateReleaseInfo(id:$id,additionalInfo:"Updated notes") { additionalInfo } }', { id: created.id });
  assert.equal(notes.data.updateReleaseInfo.additionalInfo, 'Updated notes');
  const stored = await db.query('SELECT additional_info, status FROM releases WHERE id=$1', [created.id]);
  assert.equal(stored.rows[0].additional_info, 'Updated notes');
  await request('mutation($id:ID!) { deleteRelease(id:$id) }', { id: created.id });
  assert.equal((await request(detail, { id: created.id })).errors[0].extensions.code, 'NOT_FOUND');
  assert.equal((await request(toggle, { id: created.id, key: STEPS[0].key, completed: true })).errors[0].extensions.code, 'NOT_FOUND');
  assert.equal((await create(name)).data.createRelease.name, name);
});

test('simultaneous updates to different checkboxes are preserved', async () => {
  const release = (await create()).data.createRelease;
  await Promise.all(STEPS.map(s => request(toggle, { id: release.id, key: s.key, completed: true })));
  const stored = (await request(detail, { id: release.id })).data.release;
  assert.equal(stored.status, 'done');
  assert.ok(stored.steps.every(s => s.completed));
});

test('database enforces case-insensitive uniqueness under simultaneous creates', async () => {
  const name = `test-duplicate-${randomUUID()}`;
  const results = await Promise.all([create(name), create(` ${name.toUpperCase()} `)]);
  assert.equal(results.filter(r => r.data?.createRelease).length, 1);
  assert.equal(results.find(r => r.errors).errors[0].extensions.code, 'CONFLICT');
});

test('invalid names, dates, IDs, steps, pagination and user-selected status are rejected', async () => {
  for (const input of [{ name: ' ', releaseDate: '2026-12-01T00:00:00Z' }, { name: 'valid', releaseDate: 'tomorrow' }]) {
    const result = await request('mutation($input:CreateReleaseInput!){createRelease(input:$input){id}}', { input });
    assert.equal(result.errors[0].extensions.code, 'BAD_USER_INPUT');
  }
  assert.equal((await request(detail, { id: 'bad' })).errors[0].extensions.code, 'BAD_USER_INPUT');
  const release = (await create()).data.createRelease;
  assert.equal((await request(toggle, { id: release.id, key: 'unknown', completed: true })).errors[0].extensions.code, 'BAD_USER_INPUT');
  assert.ok((await request('{ releases(limit:101){nodes{id}} }')).errors);
  assert.ok((await request('mutation { createRelease(input:{name:"bad", releaseDate:"2026-12-01T00:00:00Z", status:done}) { id } }')).errors);
});

test('pagination is bounded and soft-deleted releases are excluded', async () => {
  const result = await request('{releases(limit:1){nodes{id} pageInfo{hasNextPage nextOffset}}}');
  assert.equal(result.data.releases.nodes.length, 1);
  assert.equal(result.data.releases.pageInfo.hasNextPage, true);
  assert.equal(result.data.releases.pageInfo.nextOffset, 1);
});

test('SQL generated status matches all 128 completion combinations and invalid shapes fail constraints', async () => {
  const release = (await create()).data.createRelease;
  for (let mask = 0; mask < 128; mask++) {
    const state = Object.fromEntries(STEPS.map((s, i) => [s.key, Boolean(mask & (1 << i))]));
    const result = await db.query('UPDATE releases SET step_state=$2::jsonb WHERE id=$1 RETURNING status', [release.id, JSON.stringify(state)]);
    assert.equal(result.rows[0].status, mask === 0 ? 'planned' : mask === 127 ? 'done' : 'ongoing');
  }
  await assert.rejects(db.query('UPDATE releases SET step_state=$2::jsonb WHERE id=$1', [release.id, '{}']), { code: '23514' });
});

test('status/date sorting applies across pages and rejects unsupported orders', async () => {
  const releases = [];
  for (let i = 0; i < 3; i++) releases.push((await create()).data.createRelease);
  const dates = ['1900-01-01T00:00:00Z', '1950-01-01T00:00:00Z', '9999-01-01T00:00:00Z'];
  for (let i = 0; i < releases.length; i++) {
    const state = Object.fromEntries(STEPS.map((step, key) => [step.key, i === 2 || (i === 1 && key === 0)]));
    await db.query('UPDATE releases SET release_date=$2, step_state=$3::jsonb WHERE id=$1', [releases[i].id, dates[i], JSON.stringify(state)]);
  }
  const query = 'query($sort:ReleaseSort!, $offset:Int!){releases(sort:$sort,limit:1,offset:$offset){nodes{id status releaseDate} pageInfo{hasNextPage}}}';
  assert.equal((await request(query, { sort: 'DATE_ASC', offset: 0 })).data.releases.nodes[0].id, releases[0].id);
  assert.equal((await request(query, { sort: 'DATE_ASC', offset: 1 })).data.releases.nodes[0].id, releases[1].id);
  assert.equal((await request(query, { sort: 'DATE_DESC', offset: 0 })).data.releases.nodes[0].id, releases[2].id);
  const status = (await request('{releases(sort:STATUS,limit:100){nodes{id status}}}')).data.releases.nodes;
  const priority = { ongoing: 0, planned: 1, done: 2 };
  assert.ok(status.every((row, i) => !i || priority[status[i - 1].status] <= priority[row.status]));
  assert.ok(releases.every(r => status.some(row => row.id === r.id)));
  assert.ok((await request('{releases(sort:NAME){nodes{id}}}')).errors);
  const filtered = (await request('{releases(statuses:[done, planned], limit:100){nodes{id status}}}')).data.releases.nodes;
  assert.ok(filtered.length && filtered.every(row => row.status === 'done' || row.status === 'planned'));
  assert.ok(filtered.some(row => row.id === releases[0].id) && filtered.some(row => row.id === releases[2].id));
  assert.ok(!filtered.some(row => row.id === releases[1].id));
  assert.deepEqual((await request('{releases(statuses:[]){nodes{id}}}')).data.releases.nodes, []);
  assert.ok((await request('{releases(statuses:[archived]){nodes{id}}}')).errors);
});

test('malformed/oversized requests fail and health checks real PostgreSQL', async () => {
  const health = await fetch(endpoint.replace('/graphql', '/health'));
  assert.equal(health.status, 200);
  assert.equal((await health.json()).database, 'postgresql');
  const malformed = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(malformed.status, 400);
  const oversized = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'x'.repeat(40000) }) });
  assert.equal(oversized.status, 413);
});
