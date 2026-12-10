import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { ERROR_CODES, UsageError } from '../src/operators/errors.js';
import { LINE_USAGE_ACTIONS, LINE_USAGE_WIDGET, WIDGETS, refreshWidgets } from '../src/widgets.js';

const USER_CONFIG = {
  operator: 'sfr',
  phone_number: '06 12 34 56 78',
  login: 'me@example.com',
  password: 's3cret',
};

async function start(answers, config = USER_CONFIG) {
  const gladys = createFakeGladys({ config });
  registerHandlers(gladys, {
    now: () => new Date('2026-11-20T10:00:00Z'),
    fetchUsageImpl: async () => {
      const answer = answers.shift();
      if (answer instanceof Error) {
        throw answer;
      }
      return { outOfPlanEur: 0, renewalDate: '2026-12-05', ...answer };
    },
  });
  await gladys.connect();
  return gladys;
}

const getContent = async (gladys, language = 'en') => {
  const ack = await gladys.fake.widgetGet(LINE_USAGE_WIDGET, { language });
  assert.equal(ack.success, true);
  return ack.data.content;
};

test('the line_usage content is rendered exactly as sent, in every state', async () => {
  const limited = await start([{ dataUsedGb: 80, dataAllowanceGb: 100, outOfPlanEur: 3 }]);
  const unlimited = await start([{ dataUsedGb: 230, dataAllowanceGb: null, renewalDate: null }]);
  const failing = await start([new UsageError(ERROR_CODES.CAPTCHA)]);
  const empty = await start([], {});
  for (const gladys of [limited, unlimited, failing, empty]) {
    for (const language of ['en', 'fr', 'de', 'es']) {
      // [] = nothing the core would drop, truncate or trim to the budget.
      assert.deepEqual(validateWidgetContent(await getContent(gladys, language)), []);
    }
  }
});

test('the content shows the share used, what is left and the out-of-plan charges', async () => {
  const gladys = await start([{ dataUsedGb: 80, dataAllowanceGb: 100, outOfPlanEur: 3 }]);
  const content = await getContent(gladys, 'fr');
  const gauge = content.components.find((component) => component.type === 'gauge');
  assert.equal(gauge.value, 80);
  assert.equal(gauge.color, 'warning');
  const values = content.components.filter((component) => component.type === 'value');
  assert.deepEqual(
    values.map((tile) => [tile.value, tile.unit]),
    [
      ['20', 'Go'],
      [3, '€'],
      [15, { en: 'days', fr: 'jours', de: 'Tage', es: 'días' }],
    ],
  );
  const status = content.components.find((component) => component.type === 'status');
  assert.ok(status.items.some((item) => item.value === 'SFR'));
});

test('a failing read shows its reason in the status list', async () => {
  const gladys = await start([new UsageError(ERROR_CODES.CAPTCHA)]);
  const content = await getContent(gladys);
  const status = content.components.find((component) => component.type === 'status');
  const connection = status.items.at(-1);
  assert.equal(connection.color, 'danger');
  assert.equal(connection.value.en, 'Blocked by a captcha');
});

test('the refresh button reads the line and answers a short toast', async () => {
  const gladys = await start([
    { dataUsedGb: 10, dataAllowanceGb: 100 },
    { dataUsedGb: 11, dataAllowanceGb: 100 },
  ]);
  const button = (await getContent(gladys)).components.find((c) => c.type === 'button');
  assert.equal(button.action.key, LINE_USAGE_ACTIONS.REFRESH);
  const ack = await gladys.fake.widgetAction(LINE_USAGE_WIDGET, button.action.key, {}, {});
  assert.equal(ack.success, true);
  for (const language of ['en', 'fr', 'de', 'es']) {
    assert.ok(ack.data.message[language].length <= 200, `${language}: toasts are capped at 200`);
  }
  assert.match(ack.data.message.en, /^11 GB used of 100 GB/);
});

test('an unknown widget action fails, so the user sees the error', async () => {
  const gladys = await start([{ dataUsedGb: 1, dataAllowanceGb: 10 }]);
  const ack = await gladys.fake.widgetAction(LINE_USAGE_WIDGET, 'unknown', {}, {});
  assert.equal(ack.success, false);
  assert.match(ack.error, /Unknown widget action/);
});

test('every read nudges the widget', async () => {
  const gladys = await start([{ dataUsedGb: 1, dataAllowanceGb: 10 }]);
  assert.ok(gladys.fake.widgetRefreshes.includes(LINE_USAGE_WIDGET));
});

test('refreshWidgets nudges every widget', () => {
  const fresh = createFakeGladys();
  refreshWidgets(fresh);
  assert.deepEqual(fresh.fake.widgetRefreshes, Object.keys(WIDGETS));
});
