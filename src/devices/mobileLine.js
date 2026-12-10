// -----------------------------------------------------------------------------
// The mobile line device: one per configured phone number.
//
// Its external id is built on the phone number in international form: the
// identifier the network itself gives the line. It survives a password
// change and a number portability to another operator, so the history
// continues. Feature keys are forever too (FEATURES below).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { formatPhoneNumber } from '../config.js';
import { operatorOf } from '../operators/index.js';

export const DEVICE_TYPE = 'line';

// Feature key → how it is published, and which reading field feeds it.
// Ranges are generous: a 5G plan reaches several hundred GB.
export const FEATURES = {
  data_used: {
    name: 'Data used',
    category: DEVICE_FEATURE_CATEGORIES.DATA,
    type: DEVICE_FEATURE_TYPES.DATA.SIZE,
    unit: DEVICE_FEATURE_UNITS.GIGABYTE,
    min: 0,
    max: 10000,
    reading: 'dataUsedGb',
  },
  data_remaining: {
    name: 'Data remaining',
    category: DEVICE_FEATURE_CATEGORIES.DATA,
    type: DEVICE_FEATURE_TYPES.DATA.SIZE,
    unit: DEVICE_FEATURE_UNITS.GIGABYTE,
    min: 0,
    max: 10000,
    reading: 'dataRemainingGb',
  },
  data_allowance: {
    name: 'Data allowance',
    category: DEVICE_FEATURE_CATEGORIES.DATA,
    type: DEVICE_FEATURE_TYPES.DATA.SIZE,
    unit: DEVICE_FEATURE_UNITS.GIGABYTE,
    min: 0,
    max: 10000,
    reading: 'dataAllowanceGb',
  },
  out_of_plan: {
    name: 'Out-of-plan charges',
    category: DEVICE_FEATURE_CATEGORIES.CURRENCY,
    type: DEVICE_FEATURE_TYPES.CURRENCY.DECIMAL,
    unit: DEVICE_FEATURE_UNITS.EURO,
    min: 0,
    max: 10000,
    reading: 'outOfPlanEur',
  },
  days_until_renewal: {
    name: 'Days until renewal',
    category: DEVICE_FEATURE_CATEGORIES.DURATION,
    type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
    unit: DEVICE_FEATURE_UNITS.DAYS,
    min: 0,
    max: 31,
    reading: 'daysUntilRenewal',
  },
};

export function lineIds(gladys, config) {
  return gladys.externalIds(DEVICE_TYPE, config.phone_number);
}

export function deviceExternalId(gladys, config) {
  return lineIds(gladys, config).device;
}

export function deviceName(config) {
  return (
    config.line_name || `${operatorOf(config).label} ${formatPhoneNumber(config.phone_number)}`
  );
}

/**
 * Discovery payload of the line.
 */
export function buildDevice(gladys, config) {
  const ids = lineIds(gladys, config);
  return {
    name: deviceName(config),
    external_id: ids.device,
    model: operatorOf(config).label,
    // Gladys polls once a minute at most; the tracker skips the polls until
    // the refresh interval of the config is reached.
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    features: Object.entries(FEATURES).map(([key, feature]) => ({
      name: feature.name,
      external_id: ids.feature(key),
      category: feature.category,
      type: feature.type,
      unit: feature.unit,
      min: feature.min,
      max: feature.max,
      read_only: true,
      has_feedback: false,
      keep_history: true,
    })),
  };
}

/**
 * States of a reading, in the `publishStates` format. A figure the plan does
 * not have (the remaining data of an unlimited plan) is not published.
 */
export function buildStates(gladys, config, usage) {
  const ids = lineIds(gladys, config);
  return Object.entries(FEATURES)
    .filter(([, feature]) => typeof usage[feature.reading] === 'number')
    .map(([key, feature]) => ({
      device_feature_external_id: ids.feature(key),
      state: usage[feature.reading],
    }));
}
