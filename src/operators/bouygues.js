// -----------------------------------------------------------------------------
// Bouygues Telecom driver.
//
// The customer area is a JavaScript application. It signs in with OAuth 2
// (authorization code + PKCE, public client `a360.bouyguestelecom.fr`, no
// secret), through a CAS login page whose fields a script fills, then reads
// JSON from api.bouyguestelecom.fr. This driver does the same requests:
//
//   1. GET  oauth2 /authorize      → the CAS login page, or straight back to
//                                    the callback when the CAS session cookie
//                                    is still valid (no password sent);
//   2. POST CAS login, password    → "send the code by SMS?" (OtpMethod);
//   3. POST CAS, the SMS choice    → "type the code" (OtpInput). The user types
//                                    the code in the configuration: the
//                                    conversation waits in memory meanwhile;
//   4. POST CAS, the code          → "trusted device" (OtpFinal);
//   5. POST CAS, proceed           → callback.html?code=…;
//   6. POST oauth2 /token          → access token + id token (person id);
//   7. GET  /personnes/{id}/contrats-signes, then
//      GET  /contrats/{id}/suivi-conso-mobile.
//
// Once the code is accepted, Bouygues trusts the "device" (a cookie) and the
// CAS keeps a session (another cookie): the cookie jar is saved under /data,
// so the next refreshes sign in without a new SMS.
//
// Request shapes come from a capture of the real customer area (December 2026).
// -----------------------------------------------------------------------------

import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizePhoneNumber } from '../config.js';
import { ERROR_CODES, UsageError } from './errors.js';
import { findPostForm, hasCaptcha } from './html.js';
import { HttpSession } from './session.js';

const CLIENT_ID = 'a360.bouyguestelecom.fr';
const AUTHORIZE_URL = 'https://oauth2.bouyguestelecom.fr/authorize';
const TOKEN_URL = 'https://oauth2.bouyguestelecom.fr/token';
const USERINFO_URL = 'https://oauth2.bouyguestelecom.fr/userinfo';
// Exactly as the customer area sends it (double slash included): the OAuth
// server compares it with the registered one.
const REDIRECT_URI = 'https://www.bouyguestelecom.fr/mon-compte/all//callback.html';
// The OAuth server answers on the normalized path (one slash).
const CALLBACK = /^https:\/\/www\.bouyguestelecom\.fr\/mon-compte\/all\/+callback\.html(?:[?#]|$)/;
const API_URL = 'https://api.bouyguestelecom.fr';

// A typed code is accepted for about ten minutes; after that, a new login
// (and a new SMS) is needed.
const PENDING_TTL_MS = 10 * 60_000;
const MAX_STEPS = 8;
const GIB = 1024 ** 3;

const base64url = (buffer) => buffer.toString('base64url');
const sha256 = (text) => createHash('sha256').update(text).digest();
const round2 = (value) => Math.round(value * 100) / 100;

/**
 * Login state kept between two refreshes: the cookie jar (saved to a file
 * when one is given, mode 600) and the conversation waiting for an SMS code.
 */
export class BouyguesStore {
  /** @param {{ file?: string | null }} [options] */
  constructor({ file = null } = {}) {
    this.file = file;
    this.states = new Map();
  }

  /** @param {string} login */
  get(login) {
    const key = base64url(sha256(login));
    if (!this.states.has(key)) {
      const session = new HttpSession();
      session.importCookies(this.load()[key]);
      this.states.set(key, { key, session, pending: null });
    }
    return this.states.get(key);
  }

  load() {
    if (!this.file) {
      return {};
    }
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) ?? {};
    } catch {
      return {};
    }
  }

  save(state) {
    if (!this.file) {
      return;
    }
    // One account at a time: the file holds the jar of the last one only.
    const content = JSON.stringify({ [state.key]: state.session.exportCookies() });
    try {
      writeFileSync(this.file, content, { mode: 0o600 });
    } catch {
      // No /data volume (development run): the login is kept in memory only.
    }
  }
}

export const defaultBouyguesStore = new BouyguesStore({
  file: join(process.env.DATA_DIR || '/data', 'bouygues-session.json'),
});

/** The CAS view a page shows: MireLogin, OtpMethod, OtpInput, OtpFinal… */
const picassoView = (html) => /data-picasso-front=["'](\w+)["']/.exec(html)?.[1] ?? null;
const configString = (html, key) => new RegExp(`${key}:\\s*'([^']*)'`).exec(html)?.[1] ?? '';
const configFlag = (html, key) => new RegExp(`${key}:\\s*true\\b`).test(html);

function newPkce() {
  const verifier = base64url(randomBytes(32));
  return {
    verifier,
    challenge: base64url(sha256(verifier)),
    state: `${base64url(randomBytes(12))}_login`,
    nonce: base64url(randomBytes(12)),
  };
}

function authorizeUrl(pkce) {
  const query = new URLSearchParams({
    tmpl: 'sasUnique',
    prompt: '',
    redirect_uri: REDIRECT_URI,
    nonce: pkce.nonce,
    state: pkce.state,
    client_id: CLIENT_ID,
    code_challenge_method: 'S256',
    response_type: 'code',
    code_challenge: pkce.challenge,
  });
  return `${AUTHORIZE_URL}?${query}`;
}

async function postCasForm(session, page, fields) {
  const form = findPostForm(page.body, page.url);
  if (!form) {
    throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, 'bouygues: no form on the login page');
  }
  if (new URL(form.action).protocol !== 'https:') {
    throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, 'login form not served over HTTPS');
  }
  return session.request(form.action, { method: 'POST', form: { ...form.hidden, ...fields } });
}

const smsCodeNeeded = (detail) =>
  new UsageError(ERROR_CODES.SMS_CODE_NEEDED, `bouygues: ${detail}`);

/**
 * Walk the login pages until the OAuth callback. Resolves the authorization
 * code. `pending` is the conversation of an earlier refresh waiting for the
 * SMS code; `smsCode` the code from the configuration.
 */
async function signIn(state, config, now) {
  const { session } = state;
  let pending = state.pending;
  if (pending && now - pending.createdAt > PENDING_TTL_MS) {
    pending = null;
  }
  state.pending = null;

  let pkce;
  let page;
  let codeToSend = null;
  if (pending) {
    // Only a code typed after the SMS was sent: the one already in the
    // configuration then belongs to an older login.
    if (!config.sms_code || config.sms_code === pending.codeBefore) {
      state.pending = pending;
      throw smsCodeNeeded('waiting for the SMS code');
    }
    ({ pkce, page } = pending);
    codeToSend = config.sms_code;
  } else {
    pkce = newPkce();
    page = await session.request(authorizeUrl(pkce));
  }

  let passwordSent = false;
  for (let step = 0; step < MAX_STEPS; step += 1) {
    if (CALLBACK.test(page.url)) {
      const query = new URL(page.url).searchParams;
      if (query.get('state') !== pkce.state || !query.get('code')) {
        throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, 'bouygues: no authorization code');
      }
      return { code: query.get('code'), pkce };
    }
    if (hasCaptcha(page.body)) {
      throw new UsageError(ERROR_CODES.CAPTCHA);
    }

    const view = picassoView(page.body);
    if (view === 'MireLogin') {
      if (passwordSent || configFlag(page.body, 'errorLogin')) {
        throw new UsageError(ERROR_CODES.LOGIN_REFUSED, 'bouygues: login form shown again');
      }
      if (configFlag(page.body, 'needLastname')) {
        throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, 'bouygues: last name asked');
      }
      passwordSent = true;
      page = await postCasForm(session, page, {
        username: config.login,
        password: config.password,
        rememberMe: 'true',
      });
    } else if (view === 'OtpMethod') {
      // The page offers the masked number (SMS) and the masked e-mail: the
      // choice sent back is the masked value itself.
      const contact = configString(page.body, 'tel') || configString(page.body, 'email');
      if (!contact) {
        throw new UsageError(ERROR_CODES.TWO_FACTOR, 'bouygues: no contact for the code');
      }
      page = await postCasForm(session, page, { maskedValue: contact });
    } else if (view === 'OtpInput') {
      if (configFlag(page.body, 'hasOtpExpired') || /remainingOtpAttempts:\s*0\b/.test(page.body)) {
        // Expired or too many wrong codes: the next refresh starts again.
        throw smsCodeNeeded('code expired or attempts exhausted');
      }
      if (!codeToSend) {
        state.pending = { pkce, page, createdAt: now, codeBefore: config.sms_code };
        state.store?.save(state);
        throw smsCodeNeeded(pending ? 'SMS code refused' : 'SMS code sent');
      }
      page = await postCasForm(session, page, { token: codeToSend, _eventId_submit: 'submit' });
      codeToSend = null;
    } else if (view === 'OtpFinal') {
      page = await postCasForm(session, page, { _eventId_proceed: 'proceed' });
    } else {
      throw new UsageError(
        ERROR_CODES.UNSUPPORTED_LOGIN,
        `bouygues: unexpected page ${view ?? ''}`,
      );
    }
  }
  throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, 'bouygues: too many login steps');
}

function parseJson(answer, what) {
  try {
    return JSON.parse(answer.body);
  } catch {
    throw new UsageError(ERROR_CODES.PARSE_FAILED, `bouygues: ${what} is not JSON`);
  }
}

async function exchangeCode(session, { code, pkce }) {
  const answer = await session.request(TOKEN_URL, {
    method: 'POST',
    form: {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      client_id: CLIENT_ID,
      code_verifier: pkce.verifier,
    },
  });
  if (answer.status >= 400) {
    throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, `bouygues: token HTTP ${answer.status}`);
  }
  const tokens = parseJson(answer, 'the token answer');
  if (!tokens.access_token) {
    throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, 'bouygues: no access token');
  }
  return tokens;
}

/** The customer id: a numeric claim of the id token, or of /userinfo. */
function personIdFromClaims(claims) {
  if (!claims || typeof claims !== 'object') {
    return null;
  }
  for (const [key, value] of Object.entries(claims)) {
    if ((key === 'sub' || /personne|person/i.test(key)) && /^\d{5,}$/.test(String(value))) {
      return String(value);
    }
  }
  return null;
}

async function findPersonId(session, tokens, headers) {
  try {
    const payload = tokens.id_token?.split('.')[1];
    const claims = payload ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) : null;
    const id = personIdFromClaims(claims);
    if (id) {
      return id;
    }
  } catch {
    // Not a readable JWT: ask /userinfo.
  }
  const answer = await session.request(USERINFO_URL, { headers });
  const id = answer.status < 400 ? personIdFromClaims(parseJson(answer, 'userinfo')) : null;
  if (!id) {
    throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, 'bouygues: no customer id');
  }
  return id;
}

async function apiGet(session, path, headers) {
  const answer = await session.request(`${API_URL}${path}`, { headers });
  if (answer.status === 401 || answer.status === 403) {
    throw new UsageError(ERROR_CODES.UNSUPPORTED_LOGIN, `bouygues: API HTTP ${answer.status}`);
  }
  if (answer.status >= 400) {
    throw new UsageError(ERROR_CODES.PARSE_FAILED, `bouygues: API HTTP ${answer.status}`);
  }
  return parseJson(answer, path.split('/').pop());
}

/**
 * The contract of the configured line among the account's contracts. Falls
 * back to the only mobile plan when the number does not match (a number typed
 * in an unusual form).
 */
export function pickContract(contracts, phoneNumber) {
  const mobiles = (contracts ?? []).filter(
    (contract) => contract?.typeLigne === 'MOBILE' && contract.statut !== 'RESILIE',
  );
  const byNumber = mobiles.find(
    (contract) => phoneNumber && normalizePhoneNumber(contract.numeroTel) === phoneNumber,
  );
  if (byNumber) {
    return byNumber;
  }
  // A data-only contract (multi-SIM, tablet) is never the phone line.
  const plans = mobiles.filter((contract) => !contract.abonnement?.offreDataMobile);
  return plans.length === 1 ? plans[0] : null;
}

const BYTES_PER_UNIT = { O: 1, KO: 1024, MO: 1024 ** 2, GO: GIB, TO: 1024 ** 4 };

/**
 * Turn the /suivi-conso-mobile answer into a reading. The main data counter
 * holds the plan (Europe/DOM roaming included); the extra counters are
 * roaming sub-allowances.
 */
export function usageFromConso(conso) {
  const counters = Array.isArray(conso?.compteursConsoDATA) ? conso.compteursConsoDATA : [];
  const main =
    counters.find((counter) => counter?.type === 'PRINCIPALE') ??
    [...counters].sort((a, b) => (a?.priorite ?? 99) - (b?.priorite ?? 99))[0];
  const perByte = BYTES_PER_UNIT[String(main?.unite ?? 'O').toUpperCase()];
  if (!main || !perByte || !Number.isFinite(Number(main.quantiteConsommee))) {
    throw new UsageError(ERROR_CODES.PARSE_FAILED, 'bouygues: no data counter');
  }
  const total = Number(main.quantiteTotale);
  const renewal = /^\d{4}-\d{2}-\d{2}/.exec(String(conso.dateReinitialisation ?? ''));
  return {
    dataUsedGb: round2((Number(main.quantiteConsommee) * perByte) / GIB),
    // -1: unlimited.
    dataAllowanceGb: total > 0 ? round2((total * perByte) / GIB) : null,
    outOfPlanEur: Number(conso.horsForfait?.montantTotalHorsForfaitTTC) || 0,
    renewalDate: renewal ? renewal[0] : null,
  };
}

/**
 * Sign in to the Bouygues Telecom customer area and read the line usage.
 * @param {{ login: string, password: string, phone_number: string, sms_code?: string }} config
 * @param {{ fetchImpl?: typeof fetch, store?: BouyguesStore, now?: () => number }} [options]
 */
export async function fetchBouyguesUsage(
  config,
  { fetchImpl = globalThis.fetch, store = defaultBouyguesStore, now = Date.now } = {},
) {
  const state = store.get(config.login);
  state.store = store;
  state.session.fetchImpl = fetchImpl;
  const { session } = state;

  const authorization = await signIn(state, config, now());
  const tokens = await exchangeCode(session, authorization);
  // The login went through: keep the CAS session and the trusted device.
  store.save(state);

  const headers = {
    authorization: `Bearer ${tokens.access_token}`,
    accept: 'application/json',
    origin: 'https://www.bouyguestelecom.fr',
    source: 'ACO',
    'x-source': 'ACO',
    'x-process': 'suivi-conso',
  };
  const personId = await findPersonId(session, tokens, headers);
  const contracts = await apiGet(session, `/personnes/${personId}/contrats-signes`, headers);
  const contract = pickContract(contracts.items, config.phone_number);
  if (!contract?.id) {
    throw new UsageError(ERROR_CODES.PARSE_FAILED, 'bouygues: the line is not on this account');
  }
  const conso = await apiGet(
    session,
    `/contrats/${encodeURIComponent(contract.id)}/suivi-conso-mobile`,
    headers,
  );
  return usageFromConso(conso);
}
