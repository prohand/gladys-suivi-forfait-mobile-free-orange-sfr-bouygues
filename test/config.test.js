import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  formatPhoneNumber,
  isConfigured,
  normalizeConfig,
  normalizePhoneNumber,
} from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
  assert.equal(isConfigured(normalizeConfig()), false);
});

test('phone numbers are stored in international form, whatever the typing', () => {
  for (const typed of ['06 12 34 56 78', '06.12.34.56.78', '+33 6 12 34 56 78', '0033612345678']) {
    assert.equal(normalizePhoneNumber(typed), '33612345678', typed);
  }
  assert.equal(normalizePhoneNumber('12'), '');
  assert.equal(normalizePhoneNumber(undefined), '');
  assert.equal(formatPhoneNumber('33612345678'), '06 12 34 56 78');
});

test('normalizeConfig trims the texts and coerces the interval coming from a form', () => {
  const config = normalizeConfig({
    operator: ' sfr ',
    phone_number: '07 00 00 00 01',
    login: ' me@example.com ',
    password: ' pass ',
    refresh_interval: '120',
  });
  assert.equal(config.operator, 'sfr');
  assert.equal(config.phone_number, '33700000001');
  assert.equal(config.login, 'me@example.com');
  assert.equal(config.password, ' pass ', 'a password is kept as typed');
  assert.equal(config.refresh_interval, 120);
  assert.equal(isConfigured(config), true);
});

test('the refresh interval stays within 15 minutes and a day', () => {
  assert.equal(normalizeConfig({ refresh_interval: 1 }).refresh_interval, 15);
  assert.equal(normalizeConfig({ refresh_interval: 99999 }).refresh_interval, 1440);
  assert.equal(normalizeConfig({ refresh_interval: 'abc' }).refresh_interval, 60);
});
