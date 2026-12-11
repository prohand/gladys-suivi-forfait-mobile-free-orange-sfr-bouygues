// -----------------------------------------------------------------------------
// Just enough HTML reading for a customer area: find the login form, and turn
// a page into plain text for the usage parser. Regular expressions only — the
// integration keeps a single runtime dependency (the SDK).
// -----------------------------------------------------------------------------

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  euro: '€',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  agrave: 'à',
  ccedil: 'ç',
  ocirc: 'ô',
  ucirc: 'û',
};

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code =
        entity[1].toLowerCase() === 'x'
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/**
 * Attributes of one tag: `<input type="hidden" name="lt" value="x">` →
 * `{ type: 'hidden', name: 'lt', value: 'x' }` (names lower-cased).
 * @param {string} tag
 */
export function parseAttributes(tag) {
  const attributes = {};
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const inner = tag.replace(/^<\s*[a-zA-Z]+/, '').replace(/\/?>$/, '');
  for (const match of inner.matchAll(pattern)) {
    attributes[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attributes;
}

/**
 * The login form of a page: the first `<form>` holding a password input.
 * Resolves `null` when the page has none (a JavaScript-only login page).
 *
 * The field names are read from the page, never hard-coded: the password
 * input is the `type="password"` one, the login input the first visible text
 * input before it, and every hidden input (CSRF token, CAS ticket…) is sent
 * back as served.
 * @param {string} html
 * @param {string} pageUrl the URL the page was served from (resolves `action`)
 */
export function findLoginForm(html, pageUrl) {
  for (const match of html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/gi)) {
    const formTag = match[0].slice(0, match[0].indexOf('>') + 1);
    const inputs = [...match[1].matchAll(/<input\b[^>]*>/gi)].map((input) =>
      parseAttributes(input[0]),
    );
    const passwordIndex = inputs.findIndex((input) => input.type?.toLowerCase() === 'password');
    if (passwordIndex === -1 || !inputs[passwordIndex].name) {
      continue;
    }
    const loginInput = inputs
      .slice(0, passwordIndex)
      .find((input) => input.name && ['text', 'email', 'tel', ''].includes(input.type ?? ''));
    if (!loginInput) {
      continue;
    }
    const hidden = {};
    for (const input of inputs) {
      if (input.name && input.type?.toLowerCase() === 'hidden') {
        hidden[input.name] = input.value ?? '';
      }
    }
    const form = parseAttributes(formTag);
    return {
      action: new URL(form.action || pageUrl, pageUrl).toString(),
      method: (form.method || 'post').toUpperCase(),
      loginField: loginInput.name,
      passwordField: inputs[passwordIndex].name,
      hidden,
    };
  }
  return null;
}

/**
 * The first POST form of a page, whatever its inputs: its action and the
 * hidden inputs to send back. For login pages whose fields are filled by a
 * script before the submit (Bouygues Telecom). `null` when there is none.
 * @param {string} html
 * @param {string} pageUrl
 */
export function findPostForm(html, pageUrl) {
  for (const match of html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/gi)) {
    const form = parseAttributes(match[0].slice(0, match[0].indexOf('>') + 1));
    if ((form.method || 'get').toLowerCase() !== 'post') {
      continue;
    }
    const hidden = {};
    for (const input of match[1].matchAll(/<input\b[^>]*>/gi)) {
      const { type = '', name, value = '' } = parseAttributes(input[0]);
      if (name && type.toLowerCase() === 'hidden' && !(name in hidden)) {
        hidden[name] = value;
      }
    }
    return { action: new URL(form.action || pageUrl, pageUrl).toString(), hidden };
  }
  return null;
}

/**
 * Visible text of a page, on one line: scripts, styles and tags removed,
 * entities decoded, blanks collapsed.
 * @param {string} html
 */
export function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[\u00a0\u202f\s]+/g, ' ')
    .trim();
}

/**
 * Whether a page asks for a captcha (the widget libraries the French
 * operators use, or a bot wall).
 * @param {string} html
 */
export function hasCaptcha(html) {
  return /recaptcha|hcaptcha|mtcaptcha|captcha-delivery|datadome|turnstile/i.test(html);
}

/**
 * Whether a page asks for a one-time code (two-step login).
 * @param {string} html
 */
export function asksForOneTimeCode(html) {
  for (const match of html.matchAll(/<input\b[^>]*>/gi)) {
    const { name = '', autocomplete = '' } = parseAttributes(match[0]);
    if (
      /one-time-code/i.test(autocomplete) ||
      /^(otp|code|sms_?code|verification_?code)$/i.test(name)
    ) {
      return true;
    }
  }
  return false;
}
