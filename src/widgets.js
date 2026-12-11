// -----------------------------------------------------------------------------
// Dashboard widgets (SDK v0.14+, Gladys 5.1+), declared in the manifest
// `widgets` and registered by index.js (`onWidgetGet`, `onWidgetAction`).
//
// `line_usage` shows the essentials of the line: the share of the allowance
// used, what is left, the out-of-plan charges, the days before renewal, the
// connection state, and a button to read the customer area now. The figures
// are computed from the tracker's last reading (they exist before the user
// creates the device); index.js nudges the widget after every read.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { isConfigured } from './config.js';
import { deviceName } from './devices/mobileLine.js';
import { ERROR_CODES, ERROR_MESSAGES } from './operators/errors.js';
import { operatorOf } from './operators/index.js';
import { formatNumber, gbUnit, localeOf, usageSummary } from './messages.js';

const logger = createLogger({ name: 'widgets' });

// Widget key, as declared in the manifest `widgets` field.
export const LINE_USAGE_WIDGET = 'line_usage';

// Keys of the `button` actions the content declares.
export const LINE_USAGE_ACTIONS = { REFRESH: 'refresh' };

// Short forms of the errors, for a status row (≤ 40 characters).
const SHORT_ERRORS = {
  [ERROR_CODES.NOT_CONFIGURED]: {
    en: 'Not configured',
    fr: 'Non configurée',
    de: 'Nicht eingerichtet',
    es: 'Sin configurar',
  },
  [ERROR_CODES.LOGIN_REFUSED]: {
    en: 'Login refused',
    fr: 'Identifiants refusés',
    de: 'Anmeldung abgelehnt',
    es: 'Acceso rechazado',
  },
  [ERROR_CODES.CAPTCHA]: {
    en: 'Blocked by a captcha',
    fr: 'Bloquée par un captcha',
    de: 'Durch Captcha blockiert',
    es: 'Bloqueado por captcha',
  },
  [ERROR_CODES.TWO_FACTOR]: {
    en: 'Confirmation code asked',
    fr: 'Code de confirmation demandé',
    de: 'Bestätigungscode verlangt',
    es: 'Se pide un código',
  },
  [ERROR_CODES.SMS_CODE_NEEDED]: {
    en: 'SMS code to type',
    fr: 'Code SMS à saisir',
    de: 'SMS-Code eingeben',
    es: 'Código SMS pendiente',
  },
  [ERROR_CODES.UNSUPPORTED_LOGIN]: {
    en: 'Login page not supported',
    fr: 'Page de connexion non gérée',
    de: 'Anmeldeseite nicht unterstützt',
    es: 'Inicio de sesión no compatible',
  },
  [ERROR_CODES.PARSE_FAILED]: {
    en: 'Usage page unreadable',
    fr: 'Page de conso illisible',
    de: 'Verbrauchsseite unlesbar',
    es: 'Página de consumo ilegible',
  },
  [ERROR_CODES.NETWORK]: {
    en: 'Website unreachable',
    fr: 'Site injoignable',
    de: 'Website nicht erreichbar',
    es: 'Web inaccesible',
  },
};

const LABELS = {
  used: { en: 'Data used', fr: 'Data consommée', de: 'Daten verbraucht', es: 'Datos usados' },
  remaining: { en: 'Data left', fr: 'Data restante', de: 'Daten übrig', es: 'Datos restantes' },
  outOfPlan: { en: 'Out of plan', fr: 'Hors forfait', de: 'Außer Tarif', es: 'Fuera de tarifa' },
  renewal: { en: 'Renewal in', fr: 'Renouvellement', de: 'Erneuerung in', es: 'Renovación en' },
  line: { en: 'Line', fr: 'Ligne', de: 'Leitung', es: 'Línea' },
  operator: { en: 'Operator', fr: 'Opérateur', de: 'Anbieter', es: 'Operador' },
  updated: { en: 'Last update', fr: 'Mise à jour', de: 'Aktualisiert', es: 'Actualizado' },
  connection: { en: 'Connection', fr: 'Connexion', de: 'Verbindung', es: 'Conexión' },
  connected: { en: 'Connected', fr: 'Connectée', de: 'Verbunden', es: 'Conectada' },
  never: { en: 'Not read yet', fr: 'Pas encore lue', de: 'Noch nicht gelesen', es: 'Aún sin leer' },
  unlimited: { en: 'Unlimited', fr: 'Illimité', de: 'Unbegrenzt', es: 'Ilimitado' },
  days: { en: 'days', fr: 'jours', de: 'Tage', es: 'días' },
  refresh: { en: 'Refresh now', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
};

function percentColor(percent) {
  if (percent >= 90) {
    return WIDGET_COLORS.DANGER;
  }
  return percent >= 75 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS;
}

function tiles(usage, language) {
  const used =
    usage.usedPercent === null
      ? {
          type: 'value',
          label: LABELS.used,
          icon: 'bar-chart-2',
          value: formatNumber(usage.dataUsedGb, language, 1),
          unit: gbUnit(language),
          color: WIDGET_COLORS.PRIMARY,
        }
      : {
          type: 'gauge',
          label: LABELS.used,
          value: usage.usedPercent,
          min: 0,
          max: 100,
          unit: '%',
          color: percentColor(usage.usedPercent),
        };
  const remaining =
    usage.dataRemainingGb === null
      ? { value: LABELS.unlimited[language] ?? LABELS.unlimited.en }
      : { value: formatNumber(usage.dataRemainingGb, language, 1), unit: gbUnit(language) };
  const components = [
    used,
    {
      type: 'value',
      label: LABELS.remaining,
      icon: 'smartphone',
      color: WIDGET_COLORS.INFO,
      ...remaining,
    },
    {
      type: 'value',
      label: LABELS.outOfPlan,
      icon: 'alert-triangle',
      value: usage.outOfPlanEur,
      unit: '€',
      color: usage.outOfPlanEur > 0 ? WIDGET_COLORS.DANGER : WIDGET_COLORS.SUCCESS,
    },
  ];
  if (usage.daysUntilRenewal !== null) {
    components.push({
      type: 'value',
      label: LABELS.renewal,
      icon: 'calendar',
      value: usage.daysUntilRenewal,
      unit: LABELS.days,
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  return components;
}

function statusItems(config, tracker, language) {
  const items = [
    {
      label: LABELS.line,
      icon: 'phone',
      value: deviceName(config).slice(0, 40),
      color: WIDGET_COLORS.NEUTRAL,
    },
    {
      label: LABELS.operator,
      icon: 'radio',
      value: operatorOf(config).label,
      color: WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (tracker.last) {
    items.push({
      label: LABELS.updated,
      icon: 'clock',
      value: new Date(tracker.last.updatedAt).toLocaleString(localeOf(language), {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: process.env.TZ || 'Europe/Paris',
      }),
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  items.push(
    tracker.lastError
      ? {
          label: LABELS.connection,
          icon: 'wifi-off',
          value: SHORT_ERRORS[tracker.lastError.code],
          color: WIDGET_COLORS.DANGER,
        }
      : {
          label: LABELS.connection,
          icon: 'wifi',
          value: tracker.last ? LABELS.connected : LABELS.never,
          color: tracker.last ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
        },
  );
  return items;
}

export const WIDGETS = {
  [LINE_USAGE_WIDGET]: {
    // `language` is the one of the user viewing the dashboard, for the
    // numbers formatted here; multi-language objects are picked by the core.
    async get(_gladys, { language = 'en', config, tracker }) {
      logger.debug(`onWidgetGet <- ${LINE_USAGE_WIDGET}`);
      if (!isConfigured(config)) {
        return {
          ttl_seconds: 300,
          components: [{ type: 'text', text: ERROR_MESSAGES[ERROR_CODES.NOT_CONFIGURED] }],
        };
      }
      return {
        // The content changes with a read only, and index.js nudges the
        // widget after each one: the TTL is a safety net.
        ttl_seconds: 600,
        components: [
          ...(tracker.last ? tiles(tracker.last, language) : []),
          { type: 'status', items: statusItems(config, tracker, language) },
          {
            type: 'button',
            label: LABELS.refresh,
            icon: 'refresh-cw',
            style: 'secondary',
            action: { key: LINE_USAGE_ACTIONS.REFRESH },
          },
        ],
      };
    },

    // Resolve a toast (≤ 200 characters). After a successful action the core
    // drops the cached content and every open dashboard refetches it.
    async action(_gladys, { actionKey, config, tracker }) {
      logger.info(`onWidgetAction <- ${LINE_USAGE_WIDGET}.${actionKey}`);
      if (actionKey === LINE_USAGE_ACTIONS.REFRESH) {
        // Throwing acks the action as failed: the error reaches the user.
        return usageSummary(await tracker.refresh(config));
      }
      throw new Error(`Unknown widget action: ${actionKey}`);
    },
  },
};

/**
 * Freshness nudge: ask the core to re-pull every widget now (after a read, a
 * config change, a reconnection). Rate-limited core-side, dropped while
 * disconnected.
 */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
