// -----------------------------------------------------------------------------
// Usage parser: reads the figures off the visible text of a "ma conso" page.
//
// The four operators word it alike, in French: "12,5 Go / 100 Go",
// "Il vous reste 87,5 Go", "Hors forfait : 3,20 €", "Consommation du
// 05/11/2026 au 04/12/2026", "Renouvellement le 5 décembre". Reading the text
// rather than a given element keeps working when a class name or a tag moves;
// it stops when the wording itself changes, and then says so (null).
// -----------------------------------------------------------------------------

const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT = String.raw`(To|Go|Mo|Ko|TB|GB|MB|KB|Gb|Mb)`;

// Operators bill 1 Go as 1024 Mo.
const TO_GB = { t: 1024, g: 1, m: 1 / 1024, k: 1 / (1024 * 1024) };

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

const toNumber = (text) => Number(text.replace(',', '.'));
const toGb = (value, unit) => toNumber(value) * TO_GB[unit[0].toLowerCase()];
const round2 = (value) => Math.round(value * 100) / 100;

function isoDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// A date written "04/12/2026", "04/12/26", "04/12" or "4 décembre (2026)".
// Without a year, the next such day from `now`.
const DATE = String.raw`(\d{1,2})(?:[/.-](\d{1,2})(?:[/.-](\d{2,4}))?|\s+(${MONTHS.join('|')})(?:\s+(\d{4}))?)`;

function readDate(match, offset, now) {
  const day = Number(match[offset]);
  const month = match[offset + 1]
    ? Number(match[offset + 1])
    : match[offset + 3]
      ? MONTHS.indexOf(match[offset + 3].toLowerCase()) + 1
      : NaN;
  const yearText = match[offset + 2] ?? match[offset + 4];
  if (!Number.isInteger(month) || month < 1) {
    return null;
  }
  if (yearText) {
    const year = Number(yearText.length === 2 ? `20${yearText}` : yearText);
    return isoDate(year, month, day);
  }
  const today = now.toISOString().slice(0, 10);
  const thisYear = isoDate(now.getUTCFullYear(), month, day);
  return thisYear && thisYear >= today ? thisYear : isoDate(now.getUTCFullYear() + 1, month, day);
}

function findRenewalDate(text, now) {
  // "du 05/11/2026 au 04/12/2026": the next period starts the day after.
  const period = new RegExp(String.raw`\bdu\s+${DATE}\s+au\s+${DATE}`, 'i').exec(text);
  if (period) {
    const end = readDate(period, 6, now);
    if (end) {
      return addDays(end, 1);
    }
  }
  const keyword = new RegExp(
    String.raw`(?:renouvel\w*|réinitialis\w*|remise? à zéro|recharg\w*|prochaine facture)\D{0,40}?${DATE}`,
    'i',
  ).exec(text);
  return keyword ? readDate(keyword, 1, now) : null;
}

function findOutOfPlan(text) {
  const after = new RegExp(String.raw`hors[\s-]forfait\D{0,30}?${NUMBER}\s*(?:€|eur)`, 'i').exec(
    text,
  );
  if (after) {
    return toNumber(after[1]);
  }
  const before = new RegExp(
    String.raw`${NUMBER}\s*(?:€|eur)\s*(?:TTC\s*)?(?:de\s+|en\s+)?hors[\s-]forfait`,
    'i',
  ).exec(text);
  return before ? toNumber(before[1]) : 0;
}

/**
 * Read the usage figures of a page text.
 * Resolves null when the text holds no data figure at all.
 * @param {string} text visible text of the page (see htmlToText)
 * @param {Date} [now]
 * @returns {null | { dataUsedGb: number, dataAllowanceGb: number | null, outOfPlanEur: number, renewalDate: string | null }}
 */
export function parseUsageText(text, now = new Date()) {
  let used = null;
  let allowance = null;

  // "12,5 Go / 100 Go", "12,5 / 100 Go", "12,5 Go sur 100 Go". The roaming
  // allowance (Europe/DOM) is printed next to the domestic one and is always
  // the smaller: keep the pair with the largest allowance.
  const pairs = new RegExp(
    String.raw`${NUMBER}\s*${UNIT}?\s*(?:/|sur)\s*${NUMBER}\s*${UNIT}(?![a-z])`,
    'g',
  );
  for (const match of text.matchAll(pairs)) {
    const pairAllowance = toGb(match[3], match[4]);
    if (allowance === null || pairAllowance > allowance) {
      allowance = pairAllowance;
      used = toGb(match[1], match[2] ?? match[4]);
    }
  }

  const unlimited =
    allowance === null &&
    /(?:internet|data|données)\D{0,40}illimit|illimit\w*\s+(?:en\s+)?(?:internet|data|données)/i.test(
      text,
    );

  // "Forfait 100 Go", when the page prints no used/allowance pair.
  if (allowance === null) {
    const plan = new RegExp(String.raw`forfait\D{0,20}?${NUMBER}\s*${UNIT}(?![a-z])`, 'i').exec(
      text,
    );
    if (plan) {
      allowance = toGb(plan[1], plan[2]);
    }
  }

  if (used === null) {
    const alone = new RegExp(
      String.raw`(?:${NUMBER}\s*${UNIT}(?![a-z])\s*(?:consommés?|utilisés?))|(?:(?:consommés?|utilisés?|consommation)\s*:?\s*${NUMBER}\s*${UNIT}(?![a-z]))`,
      'i',
    ).exec(text);
    if (alone) {
      used = alone[1] ? toGb(alone[1], alone[2]) : toGb(alone[3], alone[4]);
    }
  }

  // "Il vous reste 87,5 Go": with an allowance, gives the used part.
  if (used === null && allowance !== null) {
    const remaining = new RegExp(
      String.raw`(?:reste|restant)\w*\s*:?\s*${NUMBER}\s*${UNIT}(?![a-z])`,
      'i',
    ).exec(text);
    if (remaining) {
      used = Math.max(0, allowance - toGb(remaining[1], remaining[2]));
    }
  }
  if (used === null) {
    return null;
  }

  return {
    dataUsedGb: round2(used),
    dataAllowanceGb: unlimited || allowance === null ? null : round2(allowance),
    outOfPlanEur: round2(findOutOfPlan(text)),
    renewalDate: findRenewalDate(text, now),
  };
}
