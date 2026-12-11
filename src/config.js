// -----------------------------------------------------------------------------
// Integration configuration.
//
// The configuration is filled in by the user in Gladys, from the `config_schema`
// declared in `gladys-assistant-integration.json`. The SDK fetches it for you
// (`gladys.getConfig()`) and notifies you of every change through
// `gladys.onConfigUpdated()`.
//
// This module only provides defaults and normalizes the received object, so the
// rest of the code never has to deal with `undefined`.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest.
export const DEFAULT_CONFIG = {
  operator: 'free', // 'free' | 'orange' | 'sfr' | 'bouygues'
  phone_number: '',
  login: '',
  password: '',
  // Bouygues Telecom: the code received by SMS on the first login.
  sms_code: '',
  line_name: '',
  // Minutes between two reads of the customer area. Each read is a full
  // login: keep it slow, operators lock accounts that log in too often.
  refresh_interval: 60,
};

export const MIN_REFRESH_INTERVAL = 15;
export const MAX_REFRESH_INTERVAL = 1440;

/**
 * Turn a French phone number, typed in any usual form, into its international
 * digits: "06 12 34 56 78", "+33 6 12 34 56 78" and "0033612345678" all give
 * "33612345678". Returns '' when the value does not look like a number.
 * @param {unknown} value
 */
export function normalizePhoneNumber(value) {
  const digits = String(value ?? '').replace(/[^\d+]/g, '');
  let international = digits.replace(/^\+/, '').replace(/^00/, '');
  if (/^0\d{9}$/.test(digits)) {
    international = `33${digits.slice(1)}`;
  }
  return /^\d{8,15}$/.test(international) ? international : '';
}

/**
 * Display form of an international number: "33612345678" → "06 12 34 56 78".
 * @param {string} international
 */
export function formatPhoneNumber(international) {
  if (/^33\d{9}$/.test(international)) {
    return `0${international.slice(2)}`.replace(/(\d{2})(?=\d)/g, '$1 ');
  }
  return international ? `+${international}` : '';
}

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const interval = Number(raw.refresh_interval ?? DEFAULT_CONFIG.refresh_interval);
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    operator: trimmed(raw.operator) || DEFAULT_CONFIG.operator,
    phone_number: normalizePhoneNumber(raw.phone_number),
    login: trimmed(raw.login),
    // A password is kept as typed: leading spaces may be part of it.
    password: typeof raw.password === 'string' ? raw.password : '',
    sms_code: String(raw.sms_code ?? '').replace(/\D/g, ''),
    line_name: trimmed(raw.line_name),
    refresh_interval: Number.isFinite(interval)
      ? Math.min(MAX_REFRESH_INTERVAL, Math.max(MIN_REFRESH_INTERVAL, interval))
      : DEFAULT_CONFIG.refresh_interval,
  };
}

/**
 * True when the config holds everything a refresh needs.
 * @param {ReturnType<typeof normalizeConfig>} config
 */
export function isConfigured(config) {
  return Boolean(config.phone_number && config.login && config.password);
}
