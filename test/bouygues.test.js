import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchUsage } from '../src/operators/index.js';
import { BouyguesStore, pickContract, usageFromConso } from '../src/operators/bouygues.js';
import { ERROR_CODES } from '../src/operators/errors.js';
import { normalizeConfig } from '../src/config.js';
import { createFakeFetch, redirect } from './helpers.js';

// Every value below is made up; the page and API shapes follow the real
// customer area (December 2026).
const AUTHORIZE = 'https://oauth2.bouyguestelecom.fr/authorize';
const TOKEN = 'https://oauth2.bouyguestelecom.fr/token';
const CAS = 'https://www.mon-compte.bouyguestelecom.fr/cas/login';
const CAS_CALLBACK = 'https://oauth2.bouyguestelecom.fr/callback/picasso/protocol/cas';
const CALLBACK = 'https://www.bouyguestelecom.fr/mon-compte/all/callback.html';
const API = 'https://api.bouyguestelecom.fr';
const PERSON = '800000000001';
const GIB = 1024 ** 3;

const config = (extra = {}) =>
  normalizeConfig({
    operator: 'bouygues',
    phone_number: '06 11 22 33 44',
    login: 'client@example.com',
    password: 's3cret',
    ...extra,
  });

const rejectsWith = (promise, code) =>
  assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    return true;
  });

const casPage = (view, form, config = '') => `<!DOCTYPE html><html><body>
<form method="post" id="fm1">${form}
<input type="hidden" name="execution" value="exec-${view}"/>
<input type="hidden" name="conversationId" value="conv-1" id="conversationId"/>
<input type="hidden" name="geolocation"/></form>
<script>window.LOGIN_CONFIG = { ${view}: { ${config} } }</script>
<div data-picasso-front='${view}'></div></body></html>`;

const LOGIN_PAGE = (error = false) =>
  casPage(
    'MireLogin',
    `<input type="hidden" id="username" name="username" value=""/>
     <input type="hidden" id="password" name="password" value=""/>
     <input type="hidden" name="_eventId" value="submit"/>
     <input type="hidden" id="rememberMe" name="rememberMe" value="true">`,
    `needLastname: false, errorLogin: ${error},`,
  );
const OTP_METHOD = casPage(
  'OtpMethod',
  `<input type="hidden" id="contact" name="maskedValue" value=""/>
   <input type="hidden" name="_eventId" value="submit"/>`,
  `tel: '06 ** ** ** 44', email: 'cl**@exa**.com',`,
);
const OTP_INPUT = (remaining = 3) =>
  casPage(
    'OtpInput',
    '<input type="hidden" id="codeOtp" name="token" value=""/>',
    `isSMS: true, hasOtpExpired: false, maxOtpAttempts: 3, remainingOtpAttempts: ${remaining},`,
  );
const OTP_FINAL = casPage('OtpFinal', '');

const jwt = (claims) =>
  ['{"alg":"RS256"}', JSON.stringify(claims), 'sig']
    .map((part) => Buffer.from(part).toString('base64url'))
    .join('.');

const CONSO = {
  compteursConsoDATA: [
    {
      quantiteConsommee: 0,
      quantiteTotale: 45 * GIB,
      type: 'ADDITIONNELLE',
      unite: 'O',
      priorite: 2,
    },
    {
      libelleCompteur: 'dont 45Go Europe/DOM',
      quantiteConsommee: 49.8 * GIB,
      quantiteTotale: 120 * GIB,
      type: 'PRINCIPALE',
      unite: 'O',
      priorite: 0,
    },
  ],
  dateReinitialisation: '2026-12-13',
  horsForfait: { montantTotalHorsForfaitTTC: 2.5 },
};

const CONTRACTS = {
  items: [
    {
      id: '20000000001',
      numeroTel: '+33611223344',
      statut: 'ACTIF',
      typeLigne: 'MOBILE',
      abonnement: { offreDataMobile: false },
    },
    {
      id: '20000000002',
      numeroTel: '+33799887766',
      statut: 'ACTIF',
      typeLigne: 'MOBILE',
      abonnement: { offreDataMobile: true },
    },
  ],
};

/**
 * A fake Bouygues Telecom: CAS login with an SMS code, a CAS session cookie
 * (TGC) that skips the login next time, OAuth with PKCE, the JSON API.
 */
function bouyguesWebsite({ smsCode = '123456', password = 's3cret' } = {}) {
  const site = { smsSent: 0, codesTried: [], challenge: null, state: null };
  let step = 'login';
  const toCallback = () =>
    redirect(`${CAS_CALLBACK}?id=ar-1&client_id=a360.bouyguestelecom.fr&ticket=ST-1`);
  site.fetch = createFakeFetch({
    [`GET ${AUTHORIZE}`]: ({ url }) => {
      const query = new URL(url).searchParams;
      site.challenge = query.get('code_challenge');
      site.state = query.get('state');
      return redirect(`${CAS}?authn_method=mfa-otp-bytel&service=x`);
    },
    [`GET ${CAS}`]: ({ init }) => {
      if (init.headers.cookie?.includes('TGC=valid')) {
        return toCallback();
      }
      step = 'login';
      return { body: LOGIN_PAGE() };
    },
    [`POST ${CAS}`]: ({ init }) => {
      const form = new URLSearchParams(init.body);
      if (step === 'login') {
        if (form.get('password') !== password || form.get('execution') !== 'exec-MireLogin') {
          return { body: LOGIN_PAGE(true) };
        }
        step = 'method';
        return { body: OTP_METHOD };
      }
      if (step === 'method') {
        assert.equal(form.get('maskedValue'), '06 ** ** ** 44');
        site.smsSent += 1;
        step = 'code';
        return { body: OTP_INPUT() };
      }
      if (step === 'code') {
        site.codesTried.push(form.get('token'));
        if (form.get('token') !== smsCode) {
          return { body: OTP_INPUT(2) };
        }
        step = 'final';
        return { body: OTP_FINAL };
      }
      assert.ok(form.has('_eventId_proceed'));
      return {
        ...toCallback(),
        headers: [
          ...toCallback().headers,
          ['set-cookie', 'TGC=valid; Path=/cas; Secure; HttpOnly'],
          ['set-cookie', 'TRUSTED_DEVICE=yes; Max-Age=31536000; Path=/'],
        ],
      };
    },
    [`GET ${CAS_CALLBACK}`]: () => redirect(`${CALLBACK}?code=auth-code&state=${site.state}`),
    [`GET ${CALLBACK}`]: () => ({ body: '<script></script>' }),
    [`POST ${TOKEN}`]: ({ init }) => {
      const form = new URLSearchParams(init.body);
      const challenge = createHash('sha256').update(form.get('code_verifier')).digest('base64url');
      if (form.get('code') !== 'auth-code' || challenge !== site.challenge) {
        return { status: 400, body: '{"error":"invalid_grant"}' };
      }
      return {
        body: JSON.stringify({ access_token: 'at-test', id_token: jwt({ sub: PERSON }) }),
      };
    },
    [`GET ${API}/personnes/${PERSON}/contrats-signes`]: ({ init }) =>
      init.headers.authorization === 'Bearer at-test'
        ? { body: JSON.stringify(CONTRACTS) }
        : { status: 401 },
    [`GET ${API}/contrats/20000000001/suivi-conso-mobile`]: () => ({ body: JSON.stringify(CONSO) }),
  });
  return site;
}

test('Bouygues Telecom: first login sends an SMS, then waits for the code', async () => {
  const site = bouyguesWebsite();
  const store = new BouyguesStore();
  await rejectsWith(
    fetchUsage(config(), { fetchImpl: site.fetch, bouyguesStore: store }),
    ERROR_CODES.SMS_CODE_NEEDED,
  );
  assert.equal(site.smsSent, 1);
  const post = site.fetch.calls.find((call) => call.method === 'POST');
  const sent = new URLSearchParams(post.init.body);
  assert.equal(sent.get('username'), 'client@example.com');
  assert.equal(sent.get('rememberMe'), 'true');
  assert.equal(sent.get('execution'), 'exec-MireLogin', 'the hidden inputs are sent back');

  // A new refresh without a code: no request, no new SMS.
  const before = site.fetch.calls.length;
  await rejectsWith(
    fetchUsage(config(), { fetchImpl: site.fetch, bouyguesStore: store }),
    ERROR_CODES.SMS_CODE_NEEDED,
  );
  assert.equal(site.fetch.calls.length, before);
});

test('Bouygues Telecom: the SMS code completes the login and the usage is read', async () => {
  const site = bouyguesWebsite();
  const store = new BouyguesStore();
  await rejectsWith(
    fetchUsage(config(), { fetchImpl: site.fetch, bouyguesStore: store }),
    ERROR_CODES.SMS_CODE_NEEDED,
  );
  const usage = await fetchUsage(config({ sms_code: '123 456' }), {
    fetchImpl: site.fetch,
    bouyguesStore: store,
  });
  assert.deepEqual(usage, {
    dataUsedGb: 49.8,
    dataAllowanceGb: 120,
    outOfPlanEur: 2.5,
    renewalDate: '2026-12-13',
  });
  assert.deepEqual(site.codesTried, ['123456']);
  assert.equal(site.smsSent, 1);
});

test('Bouygues Telecom: the next refresh reuses the CAS session, no password, no SMS', async () => {
  const site = bouyguesWebsite();
  const store = new BouyguesStore();
  await fetchUsage(config(), { fetchImpl: site.fetch, bouyguesStore: store }).catch(() => {});
  await fetchUsage(config({ sms_code: '123456' }), { fetchImpl: site.fetch, bouyguesStore: store });

  const before = site.fetch.calls.length;
  const usage = await fetchUsage(config({ sms_code: '123456' }), {
    fetchImpl: site.fetch,
    bouyguesStore: store,
  });
  assert.equal(usage.dataUsedGb, 49.8);
  const posts = site.fetch.calls.slice(before).filter((call) => call.url.startsWith(CAS));
  assert.equal(posts.filter((call) => call.method === 'POST').length, 0);
  assert.equal(site.smsSent, 1);
});

test('Bouygues Telecom: the login survives a restart through the saved cookies', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bouygues-')), 'session.json');
  const site = bouyguesWebsite();
  const first = new BouyguesStore({ file });
  await fetchUsage(config(), { fetchImpl: site.fetch, bouyguesStore: first }).catch(() => {});
  await fetchUsage(config({ sms_code: '123456' }), { fetchImpl: site.fetch, bouyguesStore: first });
  assert.equal(statSync(file).mode & 0o777, 0o600, 'only the integration reads the file');
  assert.ok(!readFileSync(file, 'utf8').includes('s3cret'), 'the password is never saved');
  assert.ok(!readFileSync(file, 'utf8').includes('client@example.com'), 'nor the login');

  const restarted = new BouyguesStore({ file });
  const usage = await fetchUsage(config({ sms_code: '123456' }), {
    fetchImpl: site.fetch,
    bouyguesStore: restarted,
  });
  assert.equal(usage.dataAllowanceGb, 120);
  assert.equal(site.smsSent, 1);
});

test('Bouygues Telecom: a wrong SMS code is not tried twice', async () => {
  const site = bouyguesWebsite();
  const store = new BouyguesStore();
  await fetchUsage(config(), { fetchImpl: site.fetch, bouyguesStore: store }).catch(() => {});
  await rejectsWith(
    fetchUsage(config({ sms_code: '000000' }), { fetchImpl: site.fetch, bouyguesStore: store }),
    ERROR_CODES.SMS_CODE_NEEDED,
  );
  await rejectsWith(
    fetchUsage(config({ sms_code: '000000' }), { fetchImpl: site.fetch, bouyguesStore: store }),
    ERROR_CODES.SMS_CODE_NEEDED,
  );
  assert.deepEqual(site.codesTried, ['000000']);

  const usage = await fetchUsage(config({ sms_code: '123456' }), {
    fetchImpl: site.fetch,
    bouyguesStore: store,
  });
  assert.equal(usage.outOfPlanEur, 2.5);
});

test('Bouygues Telecom: a code already in the configuration is never sent to a new login', async () => {
  const site = bouyguesWebsite();
  const store = new BouyguesStore();
  await rejectsWith(
    fetchUsage(config({ sms_code: '111111' }), { fetchImpl: site.fetch, bouyguesStore: store }),
    ERROR_CODES.SMS_CODE_NEEDED,
  );
  await rejectsWith(
    fetchUsage(config({ sms_code: '111111' }), { fetchImpl: site.fetch, bouyguesStore: store }),
    ERROR_CODES.SMS_CODE_NEEDED,
  );
  assert.deepEqual(site.codesTried, []);
});

test('Bouygues Telecom: a wrong password is a refused login', async () => {
  const site = bouyguesWebsite({ password: 'other' });
  await rejectsWith(
    fetchUsage(config(), { fetchImpl: site.fetch, bouyguesStore: new BouyguesStore() }),
    ERROR_CODES.LOGIN_REFUSED,
  );
  assert.equal(site.smsSent, 0);
});

test('Bouygues Telecom: the line is picked by its number, data-only contracts aside', () => {
  assert.equal(pickContract(CONTRACTS.items, '33611223344').id, '20000000001');
  assert.equal(pickContract(CONTRACTS.items, '33799887766').id, '20000000002');
  assert.equal(pickContract(CONTRACTS.items, '33600000000').id, '20000000001');
  assert.equal(pickContract([], '33611223344'), null);
});

test('Bouygues Telecom: usage of an unlimited plan and a missing counter', () => {
  const unlimited = usageFromConso({
    compteursConsoDATA: [
      { type: 'PRINCIPALE', unite: 'O', quantiteConsommee: GIB, quantiteTotale: -1 },
    ],
  });
  assert.deepEqual(unlimited, {
    dataUsedGb: 1,
    dataAllowanceGb: null,
    outOfPlanEur: 0,
    renewalDate: null,
  });
  assert.throws(
    () => usageFromConso({ compteursConsoDATA: [] }),
    (err) => err.code === ERROR_CODES.PARSE_FAILED,
  );
});
