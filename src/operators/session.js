// -----------------------------------------------------------------------------
// A minimal browser session over `fetch`: a cookie jar, redirects followed by
// hand (so the cookies set by every hop are kept — an SSO login sets them on
// the 302), and nothing written to disk (the rootfs is read-only).
//
// `fetchImpl` is injectable: the tests drive the whole login with a fake.
// -----------------------------------------------------------------------------

import { ERROR_CODES, UsageError } from './errors.js';

const MAX_REDIRECTS = 10;
const TIMEOUT_MS = 20_000;

// A generic desktop browser: some customer areas serve an empty page to
// unknown clients. No personal detail goes in it.
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

export class HttpSession {
  /**
   * @param {{ fetchImpl?: typeof fetch }} [options]
   */
  constructor({ fetchImpl = globalThis.fetch } = {}) {
    this.fetchImpl = fetchImpl;
    // host → Map(name → value). Path and expiry are ignored: a session lives
    // for one refresh only.
    this.cookies = new Map();
  }

  cookieHeader(url) {
    const { hostname } = new URL(url);
    const pairs = [];
    for (const [domain, jar] of this.cookies) {
      if (hostname === domain || hostname.endsWith(`.${domain}`)) {
        for (const [name, value] of jar) {
          pairs.push(`${name}=${value}`);
        }
      }
    }
    return pairs.join('; ');
  }

  storeCookies(url, response) {
    const setCookies =
      typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    for (const line of setCookies) {
      const [pair, ...attributes] = line.split(';');
      const index = pair.indexOf('=');
      if (index <= 0) {
        continue;
      }
      const domainAttribute = attributes
        .map((attribute) => attribute.trim())
        .find((attribute) => /^domain=/i.test(attribute));
      const domain = domainAttribute
        ? domainAttribute.slice(7).replace(/^\./, '').toLowerCase()
        : new URL(url).hostname;
      const name = pair.slice(0, index).trim();
      // A cookie set already expired is the server deleting it (a logout).
      const expired = attributes.some((attribute) => {
        const [key, ...rest] = attribute.trim().split('=');
        const value = rest.join('=');
        if (/^max-age$/i.test(key)) {
          return Number(value) <= 0;
        }
        return /^expires$/i.test(key) && Date.parse(value) < Date.now();
      });
      if (expired) {
        this.cookies.get(domain)?.delete(name);
        continue;
      }
      if (!this.cookies.has(domain)) {
        this.cookies.set(domain, new Map());
      }
      this.cookies.get(domain).set(name, pair.slice(index + 1).trim());
    }
  }

  /**
   * The cookie jar as a plain object (domain → name → value), to keep a
   * login across restarts.
   */
  exportCookies() {
    return Object.fromEntries(
      [...this.cookies].map(([domain, jar]) => [domain, Object.fromEntries(jar)]),
    );
  }

  /** @param {Record<string, Record<string, string>>} saved from exportCookies */
  importCookies(saved) {
    for (const [domain, jar] of Object.entries(saved ?? {})) {
      if (jar && typeof jar === 'object') {
        this.cookies.set(domain, new Map(Object.entries(jar).map(([k, v]) => [k, String(v)])));
      }
    }
  }

  /**
   * Send a request, following the redirects. Resolves `{ url, status, body }`,
   * `url` being the final one.
   * @param {string} url
   * @param {{ method?: string, form?: Record<string, string>, json?: unknown, headers?: Record<string, string> }} [options]
   */
  async request(url, { method = 'GET', form, json, headers = {} } = {}) {
    let currentUrl = url;
    let currentMethod = method;
    let body;
    const extraHeaders = { ...headers };
    if (form) {
      body = new URLSearchParams(form).toString();
      extraHeaders['content-type'] = 'application/x-www-form-urlencoded';
    } else if (json !== undefined) {
      body = JSON.stringify(json);
      extraHeaders['content-type'] = 'application/json';
      extraHeaders.accept = 'application/json';
    }

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const cookie = this.cookieHeader(currentUrl);
      let response;
      try {
        response = await this.fetchImpl(currentUrl, {
          method: currentMethod,
          body,
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: {
            'user-agent': USER_AGENT,
            'accept-language': 'fr-FR,fr;q=0.9',
            accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
            ...extraHeaders,
            ...(cookie ? { cookie } : {}),
          },
        });
      } catch (err) {
        throw new UsageError(
          ERROR_CODES.NETWORK,
          `${new URL(currentUrl).hostname}: ${err.message}`,
        );
      }
      this.storeCookies(currentUrl, response);

      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        currentUrl = new URL(location, currentUrl).toString();
        // A redirected POST is re-sent as a GET, like a browser does.
        if (response.status !== 307 && response.status !== 308) {
          currentMethod = 'GET';
          body = undefined;
          delete extraHeaders['content-type'];
        }
        continue;
      }
      if (response.status >= 500) {
        throw new UsageError(
          ERROR_CODES.NETWORK,
          `${new URL(currentUrl).hostname} answered ${response.status}`,
        );
      }
      return { url: currentUrl, status: response.status, body: await response.text() };
    }
    throw new UsageError(ERROR_CODES.NETWORK, 'too many redirects');
  }
}
