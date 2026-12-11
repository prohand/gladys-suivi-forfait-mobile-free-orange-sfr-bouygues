// -----------------------------------------------------------------------------
// Operator drivers: sign in to the customer area and read the usage page.
//
// UNOFFICIAL: no French operator publishes an API for this. Each driver does
// what the customer's browser does, and stops with an explicit error code
// when the operator puts a captcha, a confirmation code or a JavaScript-only
// page in the way (see errors.js).
//
// Two login strategies:
//   - 'form': open the usage page; the customer area redirects to its login
//     page, whose HTML form is filled and submitted (field names read from the
//     page, hidden inputs sent back), and the SSO redirects back to the usage
//     page. Free Mobile and SFR (CAS) work this way.
//   - 'json': the login page is a JavaScript application that posts the login,
//     then the password, to a JSON API (Orange).
//   - 'unsupported': no driver yet (Bouygues Telecom). Its customer area is a
//     JavaScript application signed in through OAuth, its login page (CAS) is
//     filled by a script and may ask for a one-time code, and the usage API
//     behind it is not public. The refresh stops before any request: the
//     password is never sent for a login that cannot succeed.
// -----------------------------------------------------------------------------

import { ERROR_CODES, UsageError } from './errors.js';
import { asksForOneTimeCode, findLoginForm, hasCaptcha, htmlToText } from './html.js';
import { parseUsageText } from './parser.js';
import { HttpSession } from './session.js';

export const OPERATORS = {
  free: {
    key: 'free',
    label: 'Free Mobile',
    strategy: 'form',
    usageUrl: 'https://mobile.free.fr/account/v2/consommation-mobile',
  },
  orange: {
    key: 'orange',
    label: 'Orange',
    strategy: 'json',
    loginPageUrl: 'https://login.orange.fr/',
    loginApiUrl: 'https://login.orange.fr/api',
    usageUrl: 'https://espace-client.orange.fr/consommation',
  },
  sfr: {
    key: 'sfr',
    label: 'SFR',
    strategy: 'form',
    usageUrl: 'https://www.sfr.fr/routage/conso-mobile',
  },
  bouygues: {
    key: 'bouygues',
    label: 'Bouygues Telecom',
    strategy: 'unsupported',
    usageUrl: 'https://www.bouyguestelecom.fr/mon-compte/suivi-conso',
  },
};

export const OPERATOR_KEYS = Object.keys(OPERATORS);

export function operatorOf(config) {
  return OPERATORS[config.operator] ?? OPERATORS.free;
}

/**
 * Submit a login form found on a page, and check the answer.
 * Resolves the page the login lands on.
 */
async function submitLoginForm(session, form, { login, password }) {
  // The password only ever leaves over HTTPS.
  if (new URL(form.action).protocol !== 'https:') {
    throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, 'login form not served over HTTPS');
  }
  const fields = { ...form.hidden, [form.loginField]: login, [form.passwordField]: password };
  const answer =
    form.method === 'GET'
      ? await session.request(`${form.action}?${new URLSearchParams(fields)}`)
      : await session.request(form.action, { method: 'POST', form: fields });
  if (asksForOneTimeCode(answer.body)) {
    throw new UsageError(ERROR_CODES.TWO_FACTOR);
  }
  if (findLoginForm(answer.body, answer.url)) {
    // Back on a login form: refused — or blocked by a captcha, which the
    // first page may carry only once a challenge is needed.
    throw new UsageError(hasCaptcha(answer.body) ? ERROR_CODES.CAPTCHA : ERROR_CODES.LOGIN_REFUSED);
  }
  return answer;
}

async function formStrategy(session, operator, credentials) {
  const first = await session.request(operator.usageUrl);
  const form = findLoginForm(first.body, first.url);
  if (!form) {
    // Neither a login form nor the figures: a JavaScript-only login page.
    const usage = parseUsageText(htmlToText(first.body));
    if (usage) {
      return usage;
    }
    throw new UsageError(
      hasCaptcha(first.body) ? ERROR_CODES.CAPTCHA : ERROR_CODES.UNSUPPORTED_LOGIN,
      `${operator.key}: no login form`,
    );
  }
  const landed = await submitLoginForm(session, form, credentials);
  return parseUsageText(htmlToText(landed.body)) ?? readUsagePage(session, operator);
}

async function jsonStrategy(session, operator, { login, password }) {
  // The login page sets the session cookies the API expects.
  await session.request(operator.loginPageUrl);
  const steps = [
    { url: `${operator.loginApiUrl}/login`, json: { login } },
    { url: `${operator.loginApiUrl}/password`, json: { password } },
  ];
  for (const step of steps) {
    const answer = await session.request(step.url, { method: 'POST', json: step.json });
    if (hasCaptcha(answer.body)) {
      throw new UsageError(ERROR_CODES.CAPTCHA);
    }
    if (answer.status === 401 || answer.status === 403 || answer.status === 400) {
      throw new UsageError(ERROR_CODES.LOGIN_REFUSED, `${operator.key}: HTTP ${answer.status}`);
    }
    if (answer.status >= 400) {
      throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, `${operator.key}: HTTP ${answer.status}`);
    }
  }
  return readUsagePage(session, operator);
}

async function readUsagePage(session, operator) {
  const page = await session.request(operator.usageUrl);
  if (findLoginForm(page.body, page.url)) {
    // Sent back to the login page: the session was not accepted.
    throw new UsageError(ERROR_CODES.LOGIN_REFUSED, `${operator.key}: session refused`);
  }
  const usage = parseUsageText(htmlToText(page.body));
  if (!usage) {
    throw new UsageError(ERROR_CODES.PARSE_FAILED, `${operator.key}: no usage figure`);
  }
  return usage;
}

/**
 * Sign in to the operator's customer area and read the line usage.
 * @param {{ operator: string, login: string, password: string }} config
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ dataUsedGb: number, dataAllowanceGb: number | null, outOfPlanEur: number, renewalDate: string | null }>}
 */
export async function fetchUsage(config, { fetchImpl } = {}) {
  if (!config.login || !config.password) {
    throw new UsageError(ERROR_CODES.NOT_CONFIGURED);
  }
  const operator = operatorOf(config);
  if (operator.strategy === 'unsupported') {
    throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, `${operator.key}: not supported yet`);
  }
  const session = new HttpSession({ fetchImpl });
  const credentials = { login: config.login, password: config.password };
  return operator.strategy === 'json'
    ? jsonStrategy(session, operator, credentials)
    : formStrategy(session, operator, credentials);
}
