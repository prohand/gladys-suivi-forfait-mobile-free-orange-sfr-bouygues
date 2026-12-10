// -----------------------------------------------------------------------------
// Scene actions (SDK v0.14+, Gladys 5.1+), declared in the manifest
// `scene_actions` and registered by index.js with `gladys.onSceneAction`.
//
// Scene TRIGGERS are fired by the tracker after an automatic read (see
// src/tracker.js and src/usage.js).
//
// The rules that matter:
//   - resolve an object of the declared `outputs` (scalars only); an output
//     the plan does not have (remaining data of an unlimited plan) is left
//     out, and the scene reads it as null;
//   - throwing fails THIS action only: the scene logs it and continues;
//   - never fire a scene event because of a received action: the read below
//     fires none (the next automatic read compares against the previous one).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'scenes' });

// Output key (manifest `outputs`) → reading field.
const OUTPUTS = {
  data_used_gb: 'dataUsedGb',
  data_remaining_gb: 'dataRemainingGb',
  data_allowance_gb: 'dataAllowanceGb',
  used_percent: 'usedPercent',
  out_of_plan_eur: 'outOfPlanEur',
  days_until_renewal: 'daysUntilRenewal',
};

export const SCENE_ACTIONS = {
  // Read the customer area now and hand the figures to the following actions
  // of the scene (a message "12 GB left", a condition on the percentage…).
  async refresh_usage(_gladys, { config, tracker }) {
    logger.info('Scene action refresh_usage');
    const usage = await tracker.refresh(config);
    const outputs = {};
    for (const [key, field] of Object.entries(OUTPUTS)) {
      if (typeof usage[field] === 'number') {
        outputs[key] = usage[field];
      }
    }
    return outputs;
  },
};
