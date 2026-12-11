// -----------------------------------------------------------------------------
// Usage tracker: the one place that reads the customer area, publishes the
// line states, reports the connection status and fires the scene events.
//
// The safety rules live here:
//   - at most one read at a time (a poll, a scene action and a widget button
//     may ask together: they share the read in flight);
//   - the automatic reads keep to the refresh interval, failed or not: a
//     failing login is never retried every minute;
//   - a refused password stops the automatic reads until the config changes:
//     operators lock an account after a few wrong passwords; so does a login
//     waiting for an SMS code (each new login would send another SMS);
//   - scene events come from the automatic reads only, never from a read a
//     scene action asked for (a scene bound to the event would loop).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { isConfigured } from './config.js';
import { buildStates, deviceExternalId } from './devices/mobileLine.js';
import { ERROR_CODES, UsageError, toUsageError } from './operators/errors.js';
import { fetchUsage } from './operators/index.js';
import { TRIGGERS, computeUsage, detectUsageEvents } from './usage.js';

const logger = createLogger({ name: 'tracker' });

// An unchanged figure is re-sent every 6 hours, so the line stays recently
// dated in Gladys even when nothing is consumed.
const HEARTBEAT_MS = 6 * 60 * 60 * 1000;
// Gladys' poll ticks drift a little: a read due within 30 s runs now.
const POLL_TOLERANCE_MS = 30_000;

// What identifies the account being read: another one starts afresh.
const accountKey = (config) => `${config.operator}|${config.phone_number}|${config.login}`;

export class UsageTracker {
  /**
   * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
   * @param {{ fetchUsageImpl?: typeof fetchUsage, now?: () => Date, onChange?: () => void }} [options]
   */
  constructor(gladys, { fetchUsageImpl = fetchUsage, now = () => new Date(), onChange } = {}) {
    this.gladys = gladys;
    this.fetchUsageImpl = fetchUsageImpl;
    this.now = now;
    this.onChange = onChange ?? (() => {});
    this.account = null;
    this.last = null; // last successful reading
    this.baseline = null; // last reading the scene events were computed on
    this.lastError = null;
    this.lastAttemptAt = null;
    this.loginBlocked = false;
    this.inFlight = null;
  }

  /**
   * Take a new configuration into account: the next automatic read runs at
   * once, and a different account forgets the readings of the previous one.
   */
  configure(config) {
    if (this.account !== accountKey(config)) {
      this.account = accountKey(config);
      this.last = null;
      this.baseline = null;
    }
    this.lastError = null;
    this.lastAttemptAt = null;
    this.loginBlocked = false;
  }

  /**
   * Follow the config read on a (re)connection: start afresh only for
   * another account, so a reconnection does not log in again at once.
   */
  useConfig(config) {
    if (this.account !== accountKey(config)) {
      this.configure(config);
    }
  }

  isDue(config) {
    if (!isConfigured(config) || this.loginBlocked) {
      return false;
    }
    if (this.lastAttemptAt === null) {
      return true;
    }
    const elapsed = this.now().getTime() - this.lastAttemptAt;
    return elapsed >= config.refresh_interval * 60_000 - POLL_TOLERANCE_MS;
  }

  /**
   * Automatic read (poll, connection): runs only when due, fires the scene
   * events. Resolves the reading, or null when skipped. Never throws: the
   * failure is reported through the connection status and the event.
   */
  async refreshIfDue(config) {
    if (!this.isDue(config)) {
      return null;
    }
    try {
      return await this.refresh(config, { emitEvents: true });
    } catch {
      return null;
    }
  }

  /**
   * Read now, whatever the interval (a button, a scene action). Throws a
   * UsageError on failure.
   */
  refresh(config, { emitEvents = false } = {}) {
    if (!isConfigured(config)) {
      return Promise.reject(new UsageError(ERROR_CODES.NOT_CONFIGURED));
    }
    this.useConfig(config);
    if (!this.inFlight) {
      this.inFlight = this.read(config, emitEvents).finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  async read(config, emitEvents) {
    const device = deviceExternalId(this.gladys, config);
    this.lastAttemptAt = this.now().getTime();
    let usage;
    try {
      usage = computeUsage(await this.fetchUsageImpl(config), this.now());
    } catch (err) {
      const error = toUsageError(err);
      const firstFailure = this.lastError === null;
      this.lastError = error;
      // A refused password, or a login waiting for a code the user must
      // type: retrying alone would lock the account or send SMS after SMS.
      if (
        [ERROR_CODES.LOGIN_REFUSED, ERROR_CODES.SMS_CODE_NEEDED, ERROR_CODES.TWO_FACTOR].includes(
          error.code,
        )
      ) {
        this.loginBlocked = true;
      }
      logger.warn(`Usage refresh failed: ${error.message}`);
      await this.gladys.setConnectionStatus(false, error.messages).catch(() => {});
      if (emitEvents && firstFailure) {
        await this.fire(TRIGGERS.FAILED, { device, reason: error.code });
      }
      this.onChange();
      throw error;
    }

    this.last = usage;
    this.lastError = null;
    await this.gladys.setConnectionStatus(true).catch(() => {});
    await this.publishStates(config);
    if (emitEvents) {
      for (const event of detectUsageEvents(this.baseline, usage, device)) {
        await this.fire(event.key, event.data);
      }
      this.baseline = usage;
    }
    this.onChange();
    return usage;
  }

  /**
   * Publish the last reading again (e.g. once the user created the device:
   * Gladys drops the states of a feature that does not exist yet).
   */
  async publishStates(config) {
    if (!this.last) {
      return;
    }
    try {
      await this.gladys.publishChangedStates(buildStates(this.gladys, config, this.last), {
        heartbeat: HEARTBEAT_MS,
      });
    } catch (err) {
      logger.error('Publishing the line states failed', err);
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.error(`Scene event ${key} failed`, err);
    }
  }
}
