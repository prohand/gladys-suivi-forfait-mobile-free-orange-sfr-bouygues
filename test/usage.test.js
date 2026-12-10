import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRIGGERS, computeUsage, detectUsageEvents, isRenewal } from '../src/usage.js';

const NOW = new Date('2026-11-20T10:00:00Z');
const DEVICE = 'ext:test-integration:line:33612345678';

const reading = (dataUsedGb, extra = {}) =>
  computeUsage(
    {
      dataUsedGb,
      dataAllowanceGb: 100,
      outOfPlanEur: 0,
      renewalDate: '2026-12-05',
      ...extra,
    },
    NOW,
  );

test('computeUsage derives what is left, the percentage and the days before renewal', () => {
  assert.deepEqual(reading(37.5), {
    dataUsedGb: 37.5,
    dataAllowanceGb: 100,
    dataRemainingGb: 62.5,
    usedPercent: 37.5,
    outOfPlanEur: 0,
    renewalDate: '2026-12-05',
    daysUntilRenewal: 15,
    updatedAt: NOW.toISOString(),
  });
});

test('an exceeded or unlimited allowance stays within bounds', () => {
  const over = reading(120);
  assert.equal(over.dataRemainingGb, 0);
  assert.equal(over.usedPercent, 100);
  const unlimited = reading(230, { dataAllowanceGb: null, renewalDate: null });
  assert.equal(unlimited.dataRemainingGb, null);
  assert.equal(unlimited.usedPercent, null);
  assert.equal(unlimited.daysUntilRenewal, null);
});

test('the first reading fires nothing: a restart does not replay the alerts', () => {
  assert.deepEqual(detectUsageEvents(null, reading(95), DEVICE), []);
});

test('one event per threshold crossed, none while staying above', () => {
  const events = detectUsageEvents(reading(40), reading(80), DEVICE);
  assert.deepEqual(
    events.map((event) => [event.key, event.data.threshold]),
    [
      [TRIGGERS.THRESHOLD, '50'],
      [TRIGGERS.THRESHOLD, '75'],
    ],
  );
  assert.deepEqual(events[0].data, {
    device: DEVICE,
    threshold: '50',
    used_percent: 80,
    data_used_gb: 80,
    data_remaining_gb: 20,
  });
  assert.deepEqual(detectUsageEvents(reading(80), reading(85), DEVICE), []);
});

test('new out-of-plan charges fire once, with the increase', () => {
  const events = detectUsageEvents(
    reading(10, { outOfPlanEur: 1 }),
    reading(10, { outOfPlanEur: 3.5 }),
    DEVICE,
  );
  assert.deepEqual(events, [
    { key: TRIGGERS.OUT_OF_PLAN, data: { device: DEVICE, amount_eur: 3.5, increase_eur: 2.5 } },
  ]);
  assert.deepEqual(
    detectUsageEvents(
      reading(10, { outOfPlanEur: 3.5 }),
      reading(11, { outOfPlanEur: 3.5 }),
      DEVICE,
    ),
    [],
  );
});

test('a new period fires plan_renewed, and the counters start from zero', () => {
  const before = reading(95, { outOfPlanEur: 2 });
  const after = reading(55, { renewalDate: '2027-01-05' });
  assert.equal(isRenewal(before, after), true);
  const events = detectUsageEvents(before, after, DEVICE);
  assert.deepEqual(
    events.map((event) => [event.key, event.data.threshold]),
    [
      [TRIGGERS.RENEWED, undefined],
      [TRIGGERS.THRESHOLD, '50'],
    ],
  );
  assert.equal(events[0].data.data_allowance_gb, 100);
});

test('a counter going down is a renewal even when the page shows no date', () => {
  const before = reading(40, { renewalDate: null });
  const after = reading(0.2, { renewalDate: null });
  assert.equal(isRenewal(before, after), true);
  assert.equal(isRenewal(after, reading(0.2, { renewalDate: null })), false);
});
