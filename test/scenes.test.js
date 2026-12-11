// -----------------------------------------------------------------------------
// The integration end to end against the SDK's fake Gladys: connection, polls,
// scene triggers fired by the tracker, scene action, Configuration action.
// The operator is a stub of fetchUsage: no network.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { ERROR_CODES, UsageError } from '../src/operators/errors.js';
import { TRIGGERS } from '../src/usage.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);
const declarationOf = (list, key) => manifest[list].find((entry) => entry.key === key);

const USER_CONFIG = {
  operator: 'free',
  phone_number: '06 12 34 56 78',
  login: '12345678',
  password: 's3cret',
  refresh_interval: 60,
};
const DEVICE = { external_id: 'ext:test-integration:line:33612345678' };
const MINUTE = 60_000;

/**
 * A connected integration whose operator answers from `answers` (a reading
 * object, or an error to throw), one per read; the clock moves with `tick`.
 */
async function start(answers, config = USER_CONFIG) {
  let time = Date.parse('2026-11-20T10:00:00Z');
  const reads = [];
  const gladys = createFakeGladys({ config });
  const app = registerHandlers(gladys, {
    now: () => new Date(time),
    fetchUsageImpl: async (cfg) => {
      reads.push(cfg);
      const answer = answers.shift();
      if (answer instanceof Error) {
        throw answer;
      }
      return {
        dataAllowanceGb: 100,
        outOfPlanEur: 0,
        renewalDate: '2026-12-05',
        ...answer,
      };
    },
  });
  await gladys.connect();
  return {
    gladys,
    app,
    reads,
    tick: (ms) => {
      time += ms;
    },
  };
}

test('the first connection publishes the line and reads it, without any event', async () => {
  const { gladys, reads } = await start([{ dataUsedGb: 95 }]);
  assert.equal(gladys.fake.discoveredDevices[0].external_id, DEVICE.external_id);
  assert.equal(reads.length, 1);
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.equal(gladys.fake.lastState(`${DEVICE.external_id}:data_remaining`), 5);
  assert.deepEqual(gladys.fake.sceneEvents, [], 'a restart does not replay the alerts');
});

test('the polls read at the refresh interval and fire the thresholds crossed', async () => {
  const { gladys, reads, tick } = await start([{ dataUsedGb: 40 }, { dataUsedGb: 92 }]);
  tick(30 * MINUTE);
  assert.deepEqual(await gladys.fake.poll(DEVICE), { success: true });
  assert.equal(reads.length, 1, 'not due yet');

  tick(30 * MINUTE);
  await gladys.fake.poll(DEVICE);
  assert.equal(reads.length, 2);
  assert.deepEqual(
    gladys.fake.sceneEvents.map((event) => [event.key, event.data.threshold]),
    [
      [TRIGGERS.THRESHOLD, '50'],
      [TRIGGERS.THRESHOLD, '75'],
      [TRIGGERS.THRESHOLD, '90'],
    ],
  );
});

test('every event carries only the keys its trigger declares', async () => {
  const { gladys, tick } = await start([
    { dataUsedGb: 98, outOfPlanEur: 0 },
    { dataUsedGb: 2, outOfPlanEur: 0, renewalDate: '2027-01-05' },
    { dataUsedGb: 60, outOfPlanEur: 4, renewalDate: '2027-01-05' },
    new UsageError(ERROR_CODES.NETWORK),
  ]);
  for (let read = 0; read < 3; read += 1) {
    tick(60 * MINUTE);
    await gladys.fake.poll(DEVICE);
  }
  const fired = new Set(gladys.fake.sceneEvents.map((event) => event.key));
  assert.deepEqual([...fired].sort(), Object.values(TRIGGERS).sort(), 'every trigger is fired');

  for (const { key, data } of gladys.fake.sceneEvents) {
    const trigger = declarationOf('scene_triggers', key);
    // The core keeps the `fields` keys (filters) and the `variables` keys:
    // any other key would be silently dropped.
    const declared = [...keysOf(trigger.fields), ...keysOf(trigger.variables)];
    for (const [dataKey, value] of Object.entries(data)) {
      assert.ok(declared.includes(dataKey), `${key}: data.${dataKey} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `${key}: data.${dataKey}`);
    }
    assert.equal(data.device, DEVICE.external_id, `${key}: the device filter`);
  }
});

test('a failure fires usage_update_failed once and reports the reason to the user', async () => {
  const { gladys, tick } = await start([
    new UsageError(ERROR_CODES.CAPTCHA),
    new UsageError(ERROR_CODES.CAPTCHA),
    { dataUsedGb: 1 },
  ]);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.fr, /captcha/);
  tick(60 * MINUTE);
  await gladys.fake.poll(DEVICE);
  const failures = gladys.fake.sceneEvents.filter((event) => event.key === TRIGGERS.FAILED);
  assert.deepEqual(
    failures.map((event) => event.data),
    [{ device: DEVICE.external_id, reason: ERROR_CODES.CAPTCHA }],
  );
  tick(60 * MINUTE);
  await gladys.fake.poll(DEVICE);
  assert.equal(gladys.fake.connectionStatus.connected, true, 'back to normal');
});

test('a failed read is not retried every minute', async () => {
  const { gladys, reads, tick } = await start([new UsageError(ERROR_CODES.NETWORK)]);
  for (let minute = 0; minute < 10; minute += 1) {
    tick(MINUTE);
    await gladys.fake.poll(DEVICE);
  }
  assert.equal(reads.length, 1);
});

test('a refused password stops the automatic reads until the config changes', async () => {
  const { gladys, reads, tick } = await start([
    new UsageError(ERROR_CODES.LOGIN_REFUSED),
    { dataUsedGb: 3 },
  ]);
  tick(24 * 60 * MINUTE);
  await gladys.fake.poll(DEVICE);
  assert.equal(reads.length, 1, 'no new login with a refused password');

  await gladys.fake.configUpdated({ ...USER_CONFIG, password: 'fixed' });
  assert.equal(reads.length, 2, 'a new password is tried at once');
  assert.equal(reads[1].password, 'fixed');
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('a login waiting for an SMS code is not retried until the code is typed', async () => {
  const { gladys, reads, tick } = await start([
    new UsageError(ERROR_CODES.SMS_CODE_NEEDED),
    { dataUsedGb: 3 },
  ]);
  tick(24 * 60 * MINUTE);
  await gladys.fake.poll(DEVICE);
  assert.equal(reads.length, 1, 'no new login, so no new SMS');

  await gladys.fake.configUpdated({ ...USER_CONFIG, sms_code: '123456' });
  assert.equal(reads.length, 2, 'the typed code is used at once');
  assert.equal(reads[1].sms_code, '123456');
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('a reconnection to Gladys does not log in to the operator again', async () => {
  const { gladys, reads } = await start([{ dataUsedGb: 1 }, { dataUsedGb: 2 }]);
  await gladys.disconnect();
  await gladys.connect();
  assert.equal(reads.length, 1);
});

test('without a configuration, nothing is read and the user is told what to fill in', async () => {
  const { gladys, reads } = await start([], {});
  assert.equal(reads.length, 0);
  assert.deepEqual(gladys.fake.discoveredDevices, []);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  const ack = await gladys.fake.sceneAction('refresh_usage', {});
  assert.equal(ack.success, false, 'the scene action fails, the scene continues');
});

test('refresh_usage returns the declared outputs and fires no event itself', async () => {
  const { gladys, tick } = await start([
    { dataUsedGb: 40 },
    { dataUsedGb: 80, outOfPlanEur: 2 },
    { dataUsedGb: 80, outOfPlanEur: 2 },
  ]);
  const ack = await gladys.fake.sceneAction('refresh_usage', {});
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, {
    data_used_gb: 80,
    data_remaining_gb: 20,
    data_allowance_gb: 100,
    used_percent: 80,
    out_of_plan_eur: 2,
    days_until_renewal: 15,
  });
  const declared = keysOf(declarationOf('scene_actions', 'refresh_usage').outputs);
  assert.deepEqual(Object.keys(ack.data.outputs).sort(), [...declared].sort());
  assert.deepEqual(gladys.fake.sceneEvents, [], 'no event out of a scene action: no loop');

  // The next automatic read compares with the previous automatic one.
  tick(60 * MINUTE);
  await gladys.fake.poll(DEVICE);
  assert.deepEqual(
    gladys.fake.sceneEvents.map((event) => event.key),
    [TRIGGERS.THRESHOLD, TRIGGERS.THRESHOLD, TRIGGERS.OUT_OF_PLAN],
  );
});

test('the Configuration action shows the figures, or why it failed', async () => {
  const { gladys } = await start([
    { dataUsedGb: 12.5 },
    { dataUsedGb: 12.5 },
    new UsageError(ERROR_CODES.LOGIN_REFUSED),
  ]);
  const ok = await gladys.fake.action('test_connection', {});
  assert.equal(ok.success, true);
  assert.equal(ok.data.message.en, '12.5 GB used of 100 GB, €0.00 out of plan.');
  assert.match(ok.data.message.fr, /^12,5 Go consommés sur 100 Go, 0,00\s€ hors forfait\.$/);
  for (const language of ['en', 'fr', 'de', 'es']) {
    assert.ok(ok.data.message[language], `message in ${language}`);
  }
  const refused = await gladys.fake.action('test_connection', {});
  assert.equal(refused.success, false);
  assert.match(refused.error, /refused/);
});

test('creating the line in Gladys re-sends the last reading', async () => {
  const { gladys } = await start([{ dataUsedGb: 7 }]);
  const before = gladys.fake.states.length;
  await gladys.fake.deviceCreated({ ...gladys.fake.discoveredDevices[0], id: 'uuid' });
  assert.ok(gladys.fake.states.length > before, 'the states are published again');
});
