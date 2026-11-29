const db = require('./db');
const { getDefaultStepState } = require('./utils/computeStatus');
const STEPS = require('./constants/steps');

async function seed() {
  const demo = [
    ['Demo: Version 1.0', 7, 'All checks completed. Ready to share with the team.'],
    ['Demo: Version 1.1', 3, 'Finish demo testing before deploying to production.'],
    ['Demo: Version 2.0', 0, 'Plan the next release and record any extra tasks here.'],
  ];
  for (let i = 0; i < demo.length; i++) {
    const [name, completed, notes] = demo[i];
    const state = getDefaultStepState();
    STEPS.slice(0, completed).forEach(s => { state[s.key] = true; });
    await db.query(`INSERT INTO releases (name, release_date, additional_info, step_state)
      VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT DO NOTHING`,
    [name, new Date(Date.now() + (i + 1) * 86400000), notes, JSON.stringify(state)]);
  }
  console.log('Demo releases seeded. Existing releases were preserved.');
}

if (require.main === module) seed().catch(e => { console.error('Seed failed:', e.code || e.name); process.exitCode = 1; }).finally(() => db.close());
module.exports = { seed };
