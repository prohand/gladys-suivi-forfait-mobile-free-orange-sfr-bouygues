// -----------------------------------------------------------------------------
// Handler wiring, separate from index.js so the tests run it against the SDK's
// fake Gladys: `registerHandlers(createFakeGladys(), { fetchUsageImpl })`.
//
// Every handler is registered here, before connect().
// -----------------------------------------------------------------------------

import { logger } from '@gladysassistant/integration-sdk';
import { isConfigured, normalizeConfig } from './config.js';
import { buildDiscoveredDevices, isLineDevice } from './devices/index.js';
import { ERROR_CODES, ERROR_MESSAGES } from './operators/errors.js';
import { usageSummary } from './messages.js';
import { SCENE_ACTIONS } from './scenes.js';
import { UsageTracker } from './tracker.js';
import { WIDGETS, refreshWidgets } from './widgets.js';

/**
 * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
 * @param {{ fetchUsageImpl?: Function, now?: () => Date }} [options]
 */
export function registerHandlers(gladys, options = {}) {
  const app = {
    config: normalizeConfig(),
    tracker: new UsageTracker(gladys, { ...options, onChange: () => refreshWidgets(gladys) }),
  };

  // Publish the line (or nothing yet) and say what is missing.
  async function publishLine() {
    await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, app.config));
    if (!isConfigured(app.config)) {
      await gladys.setConnectionStatus(false, ERROR_MESSAGES[ERROR_CODES.NOT_CONFIGURED]);
    }
    refreshWidgets(gladys);
  }

  // --- Discovery ---------------------------------------------------------------
  gladys.onScanRequest(async () => {
    await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, app.config));
  });

  // --- Polling: Gladys polls the line once a minute ---------------------------
  // The tracker reads the customer area only once the refresh interval of the
  // config has elapsed; every other poll is a no-op.
  gladys.onPoll(async (device) => {
    if (isLineDevice(gladys, app.config, device)) {
      await app.tracker.refreshIfDue(app.config);
    }
  });

  // The user just created the line: Gladys dropped the states published
  // before, send the last reading again instead of waiting for the next read.
  gladys.onDeviceCreated(async (device) => {
    if (isLineDevice(gladys, app.config, device)) {
      await app.tracker.publishStates(app.config);
    }
  });

  // --- Configuration screen action --------------------------------------------
  // Read now and show the figures (or the reason of the failure, thrown).
  gladys.onAction('test_connection', async () => {
    const usage = await app.tracker.refresh(app.config);
    return usageSummary(usage);
  });

  // --- Scene actions -------------------------------------------------------------
  for (const [actionKey, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(actionKey, (fields) =>
      handler(gladys, { fields, config: app.config, tracker: app.tracker }),
    );
  }

  // --- Dashboard widgets ---------------------------------------------------------
  for (const [widgetKey, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(widgetKey, (request) =>
      widget.get(gladys, { ...request, config: app.config, tracker: app.tracker }),
    );
    gladys.onWidgetAction(widgetKey, (actionKey, params, { settings }) =>
      widget.action(gladys, {
        actionKey,
        params,
        settings,
        config: app.config,
        tracker: app.tracker,
      }),
    );
  }

  // --- Configuration updated by the user -------------------------------------------
  // A new password may fix a refused login: the tracker forgets the failure
  // and reads at once.
  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('onConfigUpdated -> new configuration received');
    app.config = normalizeConfig(newConfig);
    app.tracker.configure(app.config);
    await publishLine();
    await app.tracker.refreshIfDue(app.config);
  });

  // --- Connection lifecycle -----------------------------------------------------
  // A reconnection to Gladys does not log in to the operator again: the
  // tracker keeps its interval, so only the first connection reads at once.
  gladys.on('connected', async () => {
    try {
      app.config = normalizeConfig(await gladys.getConfig());
      app.tracker.useConfig(app.config);
      await publishLine();
      await app.tracker.refreshIfDue(app.config);
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
      await gladys
        .setConnectionStatus(false, {
          en: 'Initialization failed, check the integration logs.',
          fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
          de: 'Initialisierung fehlgeschlagen, prüfen Sie die Protokolle der Integration.',
          es: 'La inicialización falló, consulte los registros de la integración.',
        })
        .catch(() => {});
    }
  });

  return app;
}
