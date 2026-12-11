// -----------------------------------------------------------------------------
// Errors of a usage refresh.
//
// Every failure carries a stable `code`: it is the `reason` variable of the
// `usage_update_failed` scene trigger (a filter option, so never renamed) and
// it picks the message shown in the Configuration screen, in four languages.
// -----------------------------------------------------------------------------

export const ERROR_CODES = {
  NOT_CONFIGURED: 'not_configured',
  LOGIN_REFUSED: 'login_refused',
  CAPTCHA: 'captcha',
  TWO_FACTOR: 'two_factor',
  SMS_CODE_NEEDED: 'sms_code_needed',
  UNSUPPORTED_LOGIN: 'unsupported_login',
  PARSE_FAILED: 'parse_failed',
  NETWORK: 'network',
};

export const ERROR_MESSAGES = {
  [ERROR_CODES.NOT_CONFIGURED]: {
    en: 'Fill in the operator, the phone number, the login and the password.',
    fr: "Renseignez l'opérateur, le numéro, l'identifiant et le mot de passe.",
    de: 'Geben Sie Anbieter, Rufnummer, Kennung und Passwort ein.',
    es: 'Indique el operador, el número, el usuario y la contraseña.',
  },
  [ERROR_CODES.LOGIN_REFUSED]: {
    en: 'The operator refused the login or password. Check them, then save again.',
    fr: "L'opérateur refuse l'identifiant ou le mot de passe. Vérifiez-les puis enregistrez.",
    de: 'Der Anbieter lehnt Kennung oder Passwort ab. Prüfen und erneut speichern.',
    es: 'El operador rechaza el usuario o la contraseña. Revíselos y guarde de nuevo.',
  },
  [ERROR_CODES.CAPTCHA]: {
    en: 'The operator asks for a captcha: automatic login is blocked for now.',
    fr: "L'opérateur demande un captcha : la connexion automatique est bloquée pour l'instant.",
    de: 'Der Anbieter verlangt ein Captcha: die automatische Anmeldung ist blockiert.',
    es: 'El operador pide un captcha: el inicio de sesión automático está bloqueado.',
  },
  [ERROR_CODES.TWO_FACTOR]: {
    en: 'The operator asks for a confirmation code (two-step login), not supported.',
    fr: "L'opérateur demande un code de confirmation (double authentification), non pris en charge.",
    de: 'Der Anbieter verlangt einen Bestätigungscode (Zwei-Faktor), nicht unterstützt.',
    es: 'El operador pide un código de confirmación (doble factor), no compatible.',
  },
  [ERROR_CODES.SMS_CODE_NEEDED]: {
    en: 'Type the code received by SMS in the "SMS code" field, then save. Expired? Save again later for a new one.',
    fr: 'Tapez le code reçu par SMS dans le champ « Code SMS », puis enregistrez. Expiré ? Réenregistrez plus tard pour en recevoir un autre.',
    de: 'Geben Sie den per SMS erhaltenen Code im Feld „SMS-Code" ein und speichern Sie. Abgelaufen? Später erneut speichern.',
    es: 'Escriba el código recibido por SMS en el campo «Código SMS» y guarde. ¿Caducado? Guarde más tarde para recibir otro.',
  },
  [ERROR_CODES.UNSUPPORTED_LOGIN]: {
    en: "This integration cannot sign in to this operator's site (login not supported or changed).",
    fr: "L'intégration ne sait pas se connecter au site de cet opérateur (connexion non gérée ou modifiée).",
    de: 'Die Integration kann sich bei diesem Anbieter nicht anmelden (nicht unterstützt oder geändert).',
    es: 'La integración no puede conectarse a la web de este operador (acceso no compatible o cambiado).',
  },
  [ERROR_CODES.PARSE_FAILED]: {
    en: 'Logged in, but the usage page could not be read (its layout changed?).',
    fr: 'Connecté, mais la page de consommation est illisible (sa mise en page a changé ?).',
    de: 'Angemeldet, aber die Verbrauchsseite ist nicht lesbar (Layout geändert?).',
    es: 'Conectado, pero la página de consumo no se puede leer (¿cambió su diseño?).',
  },
  [ERROR_CODES.NETWORK]: {
    en: "The operator's website did not answer. A new try follows at the next refresh.",
    fr: "Le site de l'opérateur ne répond pas. Nouvel essai au prochain rafraîchissement.",
    de: 'Die Website des Anbieters antwortet nicht. Neuer Versuch beim nächsten Abruf.',
    es: 'La web del operador no responde. Se reintentará en la próxima actualización.',
  },
};

export class UsageError extends Error {
  /**
   * @param {string} code one of ERROR_CODES
   * @param {string} [detail] technical detail for the logs (never a secret)
   */
  constructor(code, detail) {
    super(detail ? `${ERROR_MESSAGES[code].en} (${detail})` : ERROR_MESSAGES[code].en);
    this.name = 'UsageError';
    this.code = code;
    this.messages = ERROR_MESSAGES[code];
  }
}

/**
 * Wrap any thrown value into a UsageError (a fetch failure is a network one).
 * @param {unknown} err
 */
export function toUsageError(err) {
  if (err instanceof UsageError) {
    return err;
  }
  return new UsageError(ERROR_CODES.NETWORK, err?.message ?? String(err));
}
