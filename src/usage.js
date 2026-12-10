// -----------------------------------------------------------------------------
// Usage model: what a line reading means, and which scene events a new
// reading fires compared with the previous one. Pure functions, no I/O.
// -----------------------------------------------------------------------------

// Percentages of the data allowance that fire `usage_threshold_reached`. They
// are the filter options of the trigger in the manifest: never rename one.
export const USAGE_THRESHOLDS = [50, 75, 90, 100];

// Scene trigger keys, as declared in the manifest `scene_triggers`.
export const TRIGGERS = {
  THRESHOLD: 'usage_threshold_reached',
  OUT_OF_PLAN: 'out_of_plan_charges',
  RENEWED: 'plan_renewed',
  FAILED: 'usage_update_failed',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const round2 = (value) => Math.round(value * 100) / 100;

/**
 * Complete a parsed reading with the derived figures.
 * @param {{ dataUsedGb: number, dataAllowanceGb: number | null, outOfPlanEur: number, renewalDate: string | null }} raw
 * @param {Date} [now]
 */
export function computeUsage(raw, now = new Date()) {
  const allowance = raw.dataAllowanceGb;
  const limited = typeof allowance === 'number' && allowance > 0;
  let daysUntilRenewal = null;
  if (raw.renewalDate) {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const renewal = Date.parse(`${raw.renewalDate}T00:00:00Z`);
    daysUntilRenewal = Math.max(0, Math.round((renewal - today) / DAY_MS));
  }
  return {
    dataUsedGb: round2(raw.dataUsedGb),
    dataAllowanceGb: limited ? round2(allowance) : null,
    dataRemainingGb: limited ? round2(Math.max(0, allowance - raw.dataUsedGb)) : null,
    usedPercent: limited ? round2(Math.min(100, (raw.dataUsedGb / allowance) * 100)) : null,
    outOfPlanEur: round2(raw.outOfPlanEur ?? 0),
    renewalDate: raw.renewalDate ?? null,
    daysUntilRenewal,
    updatedAt: now.toISOString(),
  };
}

/**
 * Whether `current` belongs to a new billing period: the renewal date moved
 * forward, or the counter went back down.
 */
export function isRenewal(previous, current) {
  if (previous.renewalDate && current.renewalDate && current.renewalDate > previous.renewalDate) {
    return true;
  }
  // 10 MB of tolerance: a counter never decreases inside a period.
  return current.dataUsedGb < previous.dataUsedGb - 0.01;
}

/**
 * Scene events fired by a new reading, one per transition. Nothing on the
 * first reading (no `previous`): a restart must not replay the alerts.
 * @param {ReturnType<typeof computeUsage> | null} previous
 * @param {ReturnType<typeof computeUsage>} current
 * @param {string} device the line device external_id (the `device` filter)
 * @returns {{ key: string, data: Record<string, string | number | boolean | null> }[]}
 */
export function detectUsageEvents(previous, current, device) {
  if (!previous) {
    return [];
  }
  const events = [];
  const renewed = isRenewal(previous, current);
  // After a renewal, the new period starts from zero.
  const before = renewed
    ? { usedPercent: 0, outOfPlanEur: 0 }
    : { usedPercent: previous.usedPercent ?? 0, outOfPlanEur: previous.outOfPlanEur };

  if (renewed) {
    events.push({
      key: TRIGGERS.RENEWED,
      data: { device, data_allowance_gb: current.dataAllowanceGb },
    });
  }

  if (current.usedPercent !== null) {
    for (const threshold of USAGE_THRESHOLDS) {
      if (before.usedPercent < threshold && current.usedPercent >= threshold) {
        events.push({
          key: TRIGGERS.THRESHOLD,
          data: {
            device,
            // A string: the select options of the filter are strings.
            threshold: String(threshold),
            used_percent: current.usedPercent,
            data_used_gb: current.dataUsedGb,
            data_remaining_gb: current.dataRemainingGb,
          },
        });
      }
    }
  }

  const increase = round2(current.outOfPlanEur - before.outOfPlanEur);
  if (increase > 0) {
    events.push({
      key: TRIGGERS.OUT_OF_PLAN,
      data: { device, amount_eur: current.outOfPlanEur, increase_eur: increase },
    });
  }
  return events;
}
