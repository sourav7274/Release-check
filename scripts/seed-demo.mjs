// Seed demo releases through the public GraphQL API.
// Usage: node scripts/seed-demo.mjs [graphqlUrl]
// Safe to re-run: names that already exist are skipped (CONFLICT), nothing is deleted.
const endpoint = process.argv[2] || 'http://localhost:3001/api/graphql';
const STEPS = ['github_prs_merged', 'changelog_updated', 'all_tests_passing', 'release_created', 'deployed_in_demo', 'tested_in_demo', 'deployed_in_production'];

const day = 86400000;
const at = (offsetDays, hour = 10) => {
  const d = new Date(Date.now() + offsetDays * day);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};

// done = number of steps completed (0 planned, 1-6 ongoing, 7 done)
const releases = [
  { name: 'v1.4.0 – Billing revamp', date: at(-45), done: 7, info: 'Stripe migration, new invoices page.' },
  { name: 'v1.4.1 – Invoice hotfix', date: at(-38, 15), done: 7, info: 'Fix rounding on multi-currency invoices.' },
  { name: 'v1.5.0 – Team workspaces', date: at(-21), done: 7, info: 'Shared workspaces, role-based access.' },
  { name: 'v1.5.1 – Permissions patch', date: at(-12, 14), done: 7 },
  { name: 'v1.6.0 – Search overhaul', date: at(-3), done: 6, info: 'Waiting on production deploy window.' },
  { name: 'Mobile app 2.0', date: at(-1, 9), done: 4, info: 'iOS review pending; Android build ready.' },
  { name: 'v1.6.1 – Search perf fixes', date: at(2, 11), done: 2 },
  { name: 'API v2 beta', date: at(5), done: 3, info: 'Public beta for partners. Docs at /docs/v2.' },
  { name: 'v1.7.0 – Notifications center', date: at(9, 13), done: 1, info: 'Email + in-app digest.' },
  { name: 'Dark mode', date: at(14), done: 0 },
  { name: 'v1.8.0 – Audit log', date: at(21, 16), done: 0, info: 'Compliance request from enterprise customers.' },
  { name: 'v2.0.0 – Platform rewrite', date: at(60), done: 0, info: 'Major version. Coordinate with marketing launch.' },
  { name: 'Q1 security patch', date: at(30, 8), done: 0 },
  { name: 'Localization: German & French', date: at(35), done: 0 },
];

async function gql(query, variables) {
  const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) });
  return res.json();
}

let created = 0, skipped = 0;
for (const r of releases) {
  const res = await gql('mutation($input: CreateReleaseInput!){ createRelease(input:$input){ id } }',
    { input: { name: r.name, releaseDate: r.date, additionalInfo: r.info ?? null } });
  if (res.errors) {
    if (res.errors[0].extensions?.code === 'CONFLICT') { skipped++; console.log(`skip  ${r.name} (exists)`); continue; }
    throw new Error(`${r.name}: ${res.errors[0].message}`);
  }
  const { id } = res.data.createRelease;
  for (const key of STEPS.slice(0, r.done)) {
    const step = await gql('mutation($id:ID!,$key:String!){ setReleaseStep(id:$id,key:$key,completed:true){ status } }', { id, key });
    if (step.errors) throw new Error(`${r.name}/${key}: ${step.errors[0].message}`);
  }
  created++;
  console.log(`added ${r.name} (${r.done}/7 steps)`);
}
console.log(`\n${created} created, ${skipped} skipped -> ${endpoint}`);
