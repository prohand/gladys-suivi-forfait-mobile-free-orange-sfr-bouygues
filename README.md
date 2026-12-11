# Suivi forfait mobile

Data restante et hors forfait (non officiel)

_Intégration Suivi forfait mobile (Free, Orange, SFR, Bouygues) pour Gladys Assistant._

Follows a French mobile line in Gladys: data used and left, out-of-plan charges and days before renewal, read from the operator's customer area (unofficial). Scene triggers on usage thresholds, out-of-plan charges, renewals and failures; a scene action to read the usage; a dashboard widget.

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: first version. Free Mobile and SFR logins follow their public login forms, Orange its login API (experimental), Bouygues Telecom its OAuth login with an SMS code on the first login (experimental, written from a capture of a real login); the others could not be tried on a real account yet. Follow the progress in the [issues](https://github.com/prohand/gladys-suivi-forfait-mobile-free-orange-sfr-bouygues/issues).

## Install

From Gladys: **Integrations** → external integrations store → **Suivi forfait mobile** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-suivi-forfait-mobile-free-orange-sfr-bouygues · Open in a codespace: https://codespaces.new/prohand/gladys-suivi-forfait-mobile-free-orange-sfr-bouygues

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-suivi-forfait-mobile-free-orange-sfr-bouygues:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
