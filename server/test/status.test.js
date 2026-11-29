const { test } = require('node:test');
const assert = require('node:assert/strict');
const { computeStatus, getDefaultStepState } = require('../src/utils/computeStatus');
const STEPS = require('../src/constants/steps');

test('status follows all 128 combinations of the seven fixed steps', () => {
  for (let mask = 0; mask < 2 ** STEPS.length; mask++) {
    const state = Object.fromEntries(STEPS.map((s, i) => [s.key, Boolean(mask & (1 << i))]));
    assert.equal(computeStatus(state), mask === 0 ? 'planned' : mask === 127 ? 'done' : 'ongoing');
  }
});
test('default step objects are independent and contain seven boolean values', () => {
  const first = getDefaultStepState(), second = getDefaultStepState();
  assert.equal(Object.keys(first).length, 7);
  first[STEPS[0].key] = true;
  assert.equal(computeStatus(second), 'planned');
});
