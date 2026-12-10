// -----------------------------------------------------------------------------
// User-facing texts built from a reading, in the four languages of the
// manifest (Gladys picks the user's one, English being the fallback).
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

const LOCALES = { en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };
const GB_UNIT = { en: 'GB', fr: 'Go', de: 'GB', es: 'GB' };

export const localeOf = (language) => LOCALES[language] ?? LOCALES.en;
export const gbUnit = (language) => GB_UNIT[language] ?? GB_UNIT.en;

export function formatNumber(value, language, digits = 2) {
  return new Intl.NumberFormat(localeOf(language), { maximumFractionDigits: digits }).format(value);
}

export function formatEuro(value, language) {
  return new Intl.NumberFormat(localeOf(language), { style: 'currency', currency: 'EUR' }).format(
    value,
  );
}

const gb = (value, language) => `${formatNumber(value, language)} ${gbUnit(language)}`;

/**
 * One line summing a reading up, e.g. "12.5 GB used of 100 GB, 0.00 € out of
 * plan." — the answer of the Configuration screen action and the toast of the
 * widget button (≤ 200 characters).
 */
export function usageSummary(usage) {
  const message = {};
  for (const language of LANGUAGES) {
    const used = gb(usage.dataUsedGb, language);
    const allowance = usage.dataAllowanceGb === null ? null : gb(usage.dataAllowanceGb, language);
    const outOfPlan = formatEuro(usage.outOfPlanEur, language);
    message[language] = {
      en: `${used} used${allowance ? ` of ${allowance}` : ''}, ${outOfPlan} out of plan.`,
      fr: `${used} consommés${allowance ? ` sur ${allowance}` : ''}, ${outOfPlan} hors forfait.`,
      de: `${used} verbraucht${allowance ? ` von ${allowance}` : ''}, ${outOfPlan} außerhalb des Tarifs.`,
      es: `${used} consumidos${allowance ? ` de ${allowance}` : ''}, ${outOfPlan} fuera de tarifa.`,
    }[language];
  }
  return message;
}
