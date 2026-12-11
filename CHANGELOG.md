# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Fixed

- Bouygues Telecom: the refresh now stops before contacting the operator (the password is no longer sent for a login that cannot succeed), and the error no longer claims the login page changed: Bouygues Telecom is still not supported.

## [1.1.0] - 2026-12-10

### Added

- First version of the Suivi forfait mobile integration, created from the Gladys JavaScript template.
- Mobile line device: data used, data remaining, data allowance (GB), out-of-plan charges (€) and days until renewal, read from the operator's customer area (Free Mobile, SFR, Orange; Bouygues Telecom reported as not supported yet). Unofficial.
- Configuration: operator, phone number, customer area login and password, line name, refresh interval (60 minutes by default, 15 at least), and a "Test the connection" action.
- Scene triggers: data usage threshold reached (50, 75, 90, 100 %), new out-of-plan charges, plan renewed, usage update failed.
- Scene action "Read the mobile usage", returning the figures to the next actions of the scene.
- Dashboard widget "Mobile plan usage" with a refresh button.
- Manifest and documentation in English, French, German and Spanish; the integration is declared for France (`countries: ["FR"]`, cloud transport).

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).

### Removed

- The template's demonstration devices, Open-Meteo weather driver, demo widget, scene trigger and scene action.

### Security

- A refused password stops the automatic logins until the configuration changes, so the operator does not lock the account; the password is never logged.

[Unreleased]: https://github.com/prohand/gladys-suivi-forfait-mobile-free-orange-sfr-bouygues/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/prohand/gladys-suivi-forfait-mobile-free-orange-sfr-bouygues/releases/tag/v1.1.0
