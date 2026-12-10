# Suivi forfait mobile

Follow your mobile plan in Gladys: data used and left, out-of-plan charges, days before renewal. The integration signs in to your operator's customer area (Free Mobile, Orange, SFR, Bouygues Telecom) the way your browser does, then reads the usage page.

> **Unofficial.** No operator publishes an API for these figures. When the operator changes its page, adds a captcha or asks for a confirmation code by SMS, the reading stops and Gladys shows why.

## Operators

| Operator         | Login                      | Status                                         |
| ---------------- | -------------------------- | ---------------------------------------------- |
| Free Mobile      | customer area form         | supported                                      |
| SFR              | SFR login form (CAS)       | supported, except when SFR asks for a captcha  |
| Orange           | login.orange.fr login API  | experimental: the usage page may be unreadable |
| Bouygues Telecom | JavaScript-only login page | not supported yet: the integration says so     |

These logins were written from the operators' public login pages, without a real account to try them on: your feedback (success or error message) is welcome in the issues.

## Install

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **Suivi forfait mobile** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

In the **Configuration** tab of the integration:

- **Operator**: Free Mobile, Orange, SFR or Bouygues Telecom.
- **Phone number**: the line to follow (`06 12 34 56 78`, `+33 6…`). It identifies the line in Gladys: a new password or a new operator keeps the same device and its history.
- **Login** and **password** of the customer area (Free Mobile: the 8-digit login).
- **Line name** (optional): the device name, by default the operator and the number.
- **Refresh interval**: in minutes, 60 by default, 15 at least. Each reading is a login to the customer area: operators lock accounts that sign in too often.

Save: the integration reads the line at once. The **Test the connection** button shows the figures read, or why it failed.

To protect your account, a refused password stops the automatic readings until the configuration changes again. A network error is retried at the next refresh, never every minute.

## Device

In the **Discovery** tab, add the line. Its features, all kept in history:

- **Data used** (GB);
- **Data remaining** (GB), absent on an unlimited plan;
- **Data allowance** (GB);
- **Out-of-plan charges** (€);
- **Days until renewal**, when the page shows the period.

## Scenes and dashboards

**Triggers** (in a scene, "When…"):

- **Data usage threshold reached**: the line used 50, 75, 90 or 100 % of its allowance. Filter by threshold; variables: threshold, percentage, data used and left.
- **New out-of-plan charges**: the out-of-plan amount went up. Variables: total and increase in €.
- **Plan renewed**: a new period starts, the counter goes back to zero. Variable: data allowance.
- **Usage update failed**: the customer area could not be read. Filter by reason (login refused, captcha, confirmation code, login page not supported, usage page unreadable, website unreachable).

The triggers compare each automatic reading with the previous one: one event per threshold crossed, none when the integration restarts.

**Action** (in a scene, "Do…"):

- **Read the mobile usage**: reads the customer area now and hands the data used, left, the allowance, the percentage, the out-of-plan charges and the days before renewal to the next actions. Example: every Monday, send a message with the data left.

**Dashboard widget** **Mobile plan usage**: gauge of the data used, data left, out-of-plan charges, days before renewal, line, operator, time of the last reading, connection state, and a **Refresh now** button.

## Privacy

The password stays in the Gladys configuration and is only sent to your operator's website, over HTTPS. It never appears in the logs. Nothing is written to disk.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-suivi-forfait-mobile-free-orange-sfr-bouygues/issues). Give the operator and the message shown, never your credentials.
