// -----------------------------------------------------------------------------
// Test helpers: a fake `fetch` playing an operator's website, and sample
// pages. No test ever touches the network.
// -----------------------------------------------------------------------------

/**
 * A `fetch` answering from a route table. A route is `"METHOD url"` (the URL
 * without its query string) → a function of the request returning
 * `{ status?, body?, headers? }`. Every request is recorded in `calls`.
 * @param {Record<string, (request: { url: string, init: RequestInit }) => { status?: number, body?: string, headers?: [string, string][] }>} routes
 */
export function createFakeFetch(routes) {
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ method, url, init });
    const route = routes[`${method} ${url.split('?')[0]}`];
    if (!route) {
      return new Response('not found', { status: 404 });
    }
    const { status = 200, body = '', headers = [] } = route({ url, init });
    return new Response(status === 204 || status === 304 ? null : body, {
      status,
      headers: new Headers(headers),
    });
  };
  fakeFetch.calls = calls;
  return fakeFetch;
}

export const redirect = (location, cookies = []) => ({
  status: 302,
  headers: [['location', location], ...cookies.map((cookie) => ['set-cookie', cookie])],
});

// A login page like Free Mobile's (field names from the real page).
export const FREE_LOGIN_PAGE = `<!DOCTYPE html><html><body>
<form class="flex flex-col" method="POST">
  <input type="hidden" name="csrf" value="token-123"/>
  <input id="login-username" placeholder="Ex : 76543210" type="text" maxLength="8" autoComplete="username" name="username"/>
  <input id="login-password" type="password" autoComplete="current-password" name="password"/>
  <button type="submit">Se connecter</button>
</form></body></html>`;

// A usage page in the wording the operators use.
export const FREE_USAGE_PAGE = `<!DOCTYPE html><html><head>
<script>window.__DATA__ = { "fake": "12 Go / 999 Go" }</script>
<style>.x{content:"1 Go / 2 Go"}</style></head><body>
<h1>Ma consommation</h1>
<p>Consommation du 05/11/2026 au 04/12/2026</p>
<section><h2>Internet mobile en France</h2>
  <p><span>37,52&nbsp;Go</span> / <span>150Go</span></p></section>
<section><h2>Depuis l'Europe / DOM</h2><p>1,2 Go / 35 Go</p></section>
<section><h2>Hors forfait</h2><p>Montant hors forfait : 3,40&nbsp;&euro;</p></section>
</body></html>`;

// A CAS login page like SFR's (hidden fields from the real page).
export const CAS_LOGIN_PAGE = `<html><body>
<script>mt_service.src = 'https://service.mtcaptcha.com/mtcv1/client/mtcaptcha.min.js';</script>
<form name="loginForm" id="loginForm" action="/cas/login?domain=mire-sfr&amp;service=https%3A%2F%2Fwww.sfr.fr%2Froutage%2Fj_spring_cas_security_check" method="post">
  <input type="hidden" name="lt" value="LT-1"/>
  <input type="hidden" name="execution" value="e1s1"/>
  <input type="hidden" name="_eventId" value="submit"/>
  <input name="username" type="text"/>
  <input name="password" type="password"/>
  <input type="checkbox" name="remember-me"/>
</form></body></html>`;
