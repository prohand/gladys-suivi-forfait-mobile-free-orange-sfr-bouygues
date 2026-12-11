import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchUsage } from '../src/operators/index.js';
import { ERROR_CODES } from '../src/operators/errors.js';
import { normalizeConfig } from '../src/config.js';
import {
  CAS_LOGIN_PAGE,
  FREE_LOGIN_PAGE,
  FREE_USAGE_PAGE,
  createFakeFetch,
  redirect,
} from './helpers.js';

const FREE_USAGE = 'https://mobile.free.fr/account/v2/consommation-mobile';
const FREE_LOGIN = 'https://mobile.free.fr/account/v2/login';

const config = (operator) =>
  normalizeConfig({ operator, phone_number: '0612345678', login: '12345678', password: 's3cret' });

const rejectsWith = (promise, code) =>
  assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    return true;
  });

// Free Mobile: the usage page redirects to the login form; the login sets the
// session cookie and redirects back to the usage page.
function freeWebsite({ acceptPassword = 's3cret', afterLogin } = {}) {
  let loggedIn = false;
  return createFakeFetch({
    [`GET ${FREE_USAGE}`]: ({ init }) =>
      loggedIn && init.headers.cookie?.includes('session=ok')
        ? { body: FREE_USAGE_PAGE }
        : redirect(`${FREE_LOGIN}?redirect=${encodeURIComponent(FREE_USAGE)}`),
    [`GET ${FREE_LOGIN}`]: () => ({ body: FREE_LOGIN_PAGE }),
    [`POST ${FREE_LOGIN}`]: ({ init }) => {
      const form = new URLSearchParams(init.body);
      if (form.get('username') !== '12345678' || form.get('password') !== acceptPassword) {
        return { body: afterLogin ?? FREE_LOGIN_PAGE };
      }
      if (afterLogin) {
        return { body: afterLogin };
      }
      loggedIn = true;
      return redirect(FREE_USAGE, ['session=ok; Path=/; HttpOnly; Secure']);
    },
  });
}

test('Free Mobile: logs in through the form and reads the usage page', async () => {
  const fakeFetch = freeWebsite();
  const usage = await fetchUsage(config('free'), { fetchImpl: fakeFetch });
  assert.equal(usage.dataUsedGb, 37.52);
  assert.equal(usage.dataAllowanceGb, 150);
  assert.equal(usage.outOfPlanEur, 3.4);

  const post = fakeFetch.calls.find((call) => call.method === 'POST');
  const sent = new URLSearchParams(post.init.body);
  assert.equal(sent.get('csrf'), 'token-123', 'the hidden inputs are sent back');
  assert.equal(post.init.redirect, 'manual', 'redirects are followed by hand, cookies kept');
});

test('Free Mobile: a wrong password is a refused login', async () => {
  const fakeFetch = freeWebsite({ acceptPassword: 'other' });
  await rejectsWith(
    fetchUsage(config('free'), { fetchImpl: fakeFetch }),
    ERROR_CODES.LOGIN_REFUSED,
  );
});

test('a confirmation code asked after the login is reported as such', async () => {
  const fakeFetch = freeWebsite({
    afterLogin: '<form method="post"><input name="code" autocomplete="one-time-code"></form>',
  });
  await rejectsWith(fetchUsage(config('free'), { fetchImpl: fakeFetch }), ERROR_CODES.TWO_FACTOR);
});

test('logged in on a page without figures: the usage page is unreadable', async () => {
  let loggedIn = false;
  const fakeFetch = createFakeFetch({
    [`GET ${FREE_USAGE}`]: () =>
      loggedIn ? { body: '<div id="root"></div>' } : redirect(FREE_LOGIN),
    [`GET ${FREE_LOGIN}`]: () => ({ body: FREE_LOGIN_PAGE }),
    [`POST ${FREE_LOGIN}`]: () => {
      loggedIn = true;
      return { body: '<p>Bienvenue</p>' };
    },
  });
  await rejectsWith(fetchUsage(config('free'), { fetchImpl: fakeFetch }), ERROR_CODES.PARSE_FAILED);
});

test('SFR: a CAS login refused with a captcha on the page is a captcha', async () => {
  const fakeFetch = createFakeFetch({
    'GET https://www.sfr.fr/routage/conso-mobile': () =>
      redirect('https://www.sfr.fr/cas/login?service=x'),
    'GET https://www.sfr.fr/cas/login': () => ({ body: CAS_LOGIN_PAGE }),
    'POST https://www.sfr.fr/cas/login': () => ({ body: CAS_LOGIN_PAGE }),
  });
  await rejectsWith(fetchUsage(config('sfr'), { fetchImpl: fakeFetch }), ERROR_CODES.CAPTCHA);
});

test('Bouygues Telecom: not supported yet, and the password is never sent', async () => {
  const fakeFetch = createFakeFetch({});
  await rejectsWith(
    fetchUsage(config('bouygues'), { fetchImpl: fakeFetch }),
    ERROR_CODES.UNSUPPORTED_LOGIN,
  );
  assert.equal(fakeFetch.calls.length, 0, 'no request to the operator');
});

test('a JavaScript-only login page is not supported', async () => {
  const fakeFetch = createFakeFetch({
    [`GET ${FREE_USAGE}`]: () => ({
      body: '<html><body><div id="app"></div><script src="/app.js"></script></body></html>',
    }),
  });
  await rejectsWith(
    fetchUsage(config('free'), { fetchImpl: fakeFetch }),
    ERROR_CODES.UNSUPPORTED_LOGIN,
  );
});

test('Orange: posts the login, then the password, to the JSON API', async () => {
  const fakeFetch = createFakeFetch({
    'GET https://login.orange.fr/': () => ({
      body: '<div id="root"></div>',
      headers: [['set-cookie', 'idme=1; Domain=.orange.fr']],
    }),
    'POST https://login.orange.fr/api/login': () => ({ body: '{}' }),
    'POST https://login.orange.fr/api/password': ({ init }) =>
      JSON.parse(init.body).password === 's3cret'
        ? { body: '{}', headers: [['set-cookie', 'wassup=ok; Domain=.orange.fr']] }
        : { status: 401, body: '{}' },
    'GET https://espace-client.orange.fr/consommation': ({ init }) => ({
      body: init.headers.cookie?.includes('wassup=ok') ? '<p>Internet 4 Go / 40 Go</p>' : '',
    }),
  });
  const usage = await fetchUsage(config('orange'), { fetchImpl: fakeFetch });
  assert.equal(usage.dataUsedGb, 4);
  const login = fakeFetch.calls.find((call) => call.url.endsWith('/api/login'));
  assert.deepEqual(JSON.parse(login.init.body), { login: '12345678' });

  const refused = normalizeConfig({ ...config('orange'), password: 'wrong' });
  await rejectsWith(fetchUsage(refused, { fetchImpl: fakeFetch }), ERROR_CODES.LOGIN_REFUSED);
});

test('a network failure or a server error is a network error', async () => {
  const down = async () => {
    throw new TypeError('fetch failed');
  };
  await rejectsWith(fetchUsage(config('free'), { fetchImpl: down }), ERROR_CODES.NETWORK);
  const failing = createFakeFetch({ [`GET ${FREE_USAGE}`]: () => ({ status: 503 }) });
  await rejectsWith(fetchUsage(config('free'), { fetchImpl: failing }), ERROR_CODES.NETWORK);
});

test('no credentials, no request', async () => {
  const fakeFetch = createFakeFetch({});
  await rejectsWith(
    fetchUsage(normalizeConfig({ operator: 'free' }), { fetchImpl: fakeFetch }),
    ERROR_CODES.NOT_CONFIGURED,
  );
  assert.equal(fakeFetch.calls.length, 0);
});

test('the password never appears in an error message', async () => {
  const fakeFetch = freeWebsite({ acceptPassword: 'other' });
  await assert.rejects(fetchUsage(config('free'), { fetchImpl: fakeFetch }), (err) => {
    assert.ok(!err.message.includes('s3cret'));
    return true;
  });
});

test('the password is never sent to a login form outside HTTPS', async () => {
  const fakeFetch = createFakeFetch({
    [`GET ${FREE_USAGE}`]: () => ({
      body: '<form action="http://mobile.free.fr/login" method="post"><input name="u" type="text"><input name="p" type="password"></form>',
    }),
  });
  await rejectsWith(
    fetchUsage(config('free'), { fetchImpl: fakeFetch }),
    ERROR_CODES.UNSUPPORTED_LOGIN,
  );
  assert.ok(fakeFetch.calls.every((call) => call.method === 'GET'));
});
