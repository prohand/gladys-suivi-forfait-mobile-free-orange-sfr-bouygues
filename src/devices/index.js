// -----------------------------------------------------------------------------
// Device registry. One device type: the mobile line (src/devices/mobileLine.js),
// published once the configuration names a phone number.
// -----------------------------------------------------------------------------

import { isConfigured } from '../config.js';
import { buildDevice, deviceExternalId } from './mobileLine.js';

/**
 * Discovery payload for Gladys: the configured line, or nothing yet.
 */
export function buildDiscoveredDevices(gladys, config) {
  return isConfigured(config) ? [buildDevice(gladys, config)] : [];
}

/**
 * Whether a device Gladys talks about is the configured line.
 */
export function isLineDevice(gladys, config, device) {
  return isConfigured(config) && device?.external_id === deviceExternalId(gladys, config);
}
