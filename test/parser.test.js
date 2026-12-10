import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUsageText } from '../src/operators/parser.js';
import {
  asksForOneTimeCode,
  findLoginForm,
  hasCaptcha,
  htmlToText,
} from '../src/operators/html.js';
import { CAS_LOGIN_PAGE, FREE_LOGIN_PAGE, FREE_USAGE_PAGE } from './helpers.js';

const NOW = new Date('2026-11-20T10:00:00Z');

test('a usage page gives the domestic figures, not the roaming ones nor the scripts', () => {
  const usage = parseUsageText(htmlToText(FREE_USAGE_PAGE), NOW);
  assert.deepEqual(usage, {
    dataUsedGb: 37.52,
    dataAllowanceGb: 150,
    outOfPlanEur: 3.4,
    // The period ends on 04/12: the next one starts on 05/12.
    renewalDate: '2026-12-05',
  });
});

test('megabytes are converted, 1 Go being 1024 Mo', () => {
  const usage = parseUsageText('Internet : 512 Mo / 2 Go', NOW);
  assert.equal(usage.dataUsedGb, 0.5);
  assert.equal(usage.dataAllowanceGb, 2);
});

test('"sur" and a missing first unit are read too', () => {
  assert.equal(parseUsageText('Vous avez consommé 12,5 Go sur 100 Go', NOW).dataUsedGb, 12.5);
  assert.equal(parseUsageText('Data : 80 / 100 Go', NOW).dataUsedGb, 80);
});

test('the remaining data and the plan size give the used part', () => {
  const usage = parseUsageText('Forfait 100 Go. Il vous reste 87,5 Go.', NOW);
  assert.equal(usage.dataUsedGb, 12.5);
  assert.equal(usage.dataAllowanceGb, 100);
});

test('an unlimited plan has no allowance', () => {
  const usage = parseUsageText('Internet illimité — 230 Go consommés', NOW);
  assert.equal(usage.dataUsedGb, 230);
  assert.equal(usage.dataAllowanceGb, null);
});

test('out-of-plan amounts are read before or after the words, 0 when absent', () => {
  assert.equal(parseUsageText('1 Go / 10 Go. 12,30 € de hors forfait', NOW).outOfPlanEur, 12.3);
  assert.equal(parseUsageText('1 Go / 10 Go. Hors-forfait: 0.99€', NOW).outOfPlanEur, 0.99);
  assert.equal(parseUsageText('1 Go / 10 Go.', NOW).outOfPlanEur, 0);
});

test('a renewal date without a year is the next one', () => {
  assert.equal(
    parseUsageText('1 Go / 10 Go. Renouvellement le 5 décembre', NOW).renewalDate,
    '2026-12-05',
  );
  assert.equal(
    parseUsageText('1 Go / 10 Go. Renouvelé le 03/01', NOW).renewalDate,
    '2027-01-03',
    'January is next year',
  );
  assert.equal(parseUsageText('1 Go / 10 Go.', NOW).renewalDate, null);
});

test('a page without any data figure is not a reading', () => {
  assert.equal(parseUsageText('Bienvenue dans votre espace client', NOW), null);
  assert.equal(parseUsageText('', NOW), null);
});

test('the login form is found from the page, field names included', () => {
  const free = findLoginForm(FREE_LOGIN_PAGE, 'https://mobile.free.fr/account/v2/login?x=1');
  assert.deepEqual(free, {
    action: 'https://mobile.free.fr/account/v2/login?x=1',
    method: 'POST',
    loginField: 'username',
    passwordField: 'password',
    hidden: { csrf: 'token-123' },
  });
  const cas = findLoginForm(CAS_LOGIN_PAGE, 'https://www.sfr.fr/cas/login');
  assert.equal(
    cas.action,
    'https://www.sfr.fr/cas/login?domain=mire-sfr&service=https%3A%2F%2Fwww.sfr.fr%2Froutage%2Fj_spring_cas_security_check',
  );
  assert.deepEqual(cas.hidden, { lt: 'LT-1', execution: 'e1s1', _eventId: 'submit' });
});

test('a page without a password form has no login form', () => {
  assert.equal(findLoginForm('<form><input name="q" type="search"></form>', 'https://x.fr'), null);
  assert.equal(findLoginForm('<div id="root"></div>', 'https://x.fr'), null);
});

test('captchas and one-time codes are recognized', () => {
  assert.equal(hasCaptcha(CAS_LOGIN_PAGE), true);
  assert.equal(hasCaptcha(FREE_LOGIN_PAGE), false);
  assert.equal(asksForOneTimeCode('<input name="otp" type="text">'), true);
  assert.equal(asksForOneTimeCode('<input autocomplete="one-time-code" name="x">'), true);
  assert.equal(asksForOneTimeCode(FREE_LOGIN_PAGE), false);
});
