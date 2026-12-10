import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { buildDiscoveredDevices, isLineDevice } from '../src/devices/index.js';
import { buildStates, deviceName } from '../src/devices/mobileLine.js';
import { normalizeConfig } from '../src/config.js';
import { computeUsage } from '../src/usage.js';

const gladys = createFakeGladys();
const config = normalizeConfig({
  operator: 'free',
  phone_number: '06 12 34 56 78',
  login: '12345678',
  password: 's3cret',
});

test('nothing is published before the configuration names a line', () => {
  assert.deepEqual(buildDiscoveredDevices(gladys, normalizeConfig()), []);
});

test('the line is published under an id built on its phone number', () => {
  const [device] = buildDiscoveredDevices(gladys, config);
  assert.equal(device.external_id, 'ext:test-integration:line:33612345678');
  assert.equal(device.name, 'Free Mobile 06 12 34 56 78');
  assert.equal(deviceName({ ...config, line_name: 'Téléphone de Marie' }), 'Téléphone de Marie');
  // Another way of typing the same number is the same device.
  const same = normalizeConfig({ ...config, phone_number: '+33612345678' });
  assert.equal(buildDiscoveredDevices(gladys, same)[0].external_id, device.external_id);
  assert.equal(isLineDevice(gladys, config, device), true);
  assert.equal(isLineDevice(gladys, config, { external_id: 'other' }), false);
});

test('Gladys accepts the discovery payload', async () => {
  // The SDK fake checks the payload like the host API does: external_id
  // prefix, known category/type/unit, poll_frequency, feature columns.
  const fresh = createFakeGladys();
  await fresh.publishDiscoveredDevices(buildDiscoveredDevices(fresh, config));
  assert.equal(fresh.fake.discoveredDevices.length, 1);
});

test('every feature carries the columns Gladys needs to create it', () => {
  for (const device of buildDiscoveredDevices(gladys, config)) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name ?? feature.external_id}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min must be a finite number`);
      assert.ok(Number.isFinite(feature.max), `${where}: max must be a finite number`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('the line is polled every minute, the tracker applying the real interval', () => {
  const [device] = buildDiscoveredDevices(gladys, config);
  assert.equal(device.poll_frequency, DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  assert.equal(device.should_poll, true);
});

test('the states of a reading are accepted by Gladys, unknown figures left out', async () => {
  const fresh = createFakeGladys();
  const unlimited = computeUsage(
    { dataUsedGb: 230, dataAllowanceGb: null, outOfPlanEur: 1.5, renewalDate: null },
    new Date('2026-11-20T10:00:00Z'),
  );
  const states = buildStates(fresh, config, unlimited);
  assert.deepEqual(
    states.map((state) => state.device_feature_external_id.split(':').at(-1)),
    ['data_used', 'out_of_plan'],
  );
  await fresh.publishStates(states);
  assert.equal(fresh.fake.lastState('ext:test-integration:line:33612345678:data_used'), 230);
});
