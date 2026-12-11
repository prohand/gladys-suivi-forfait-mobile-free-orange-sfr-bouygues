# Suivi forfait mobile

Verfolgen Sie Ihren Mobilfunktarif in Gladys: verbrauchte und verbleibende Daten, Zusatzkosten außerhalb des Tarifs, Tage bis zur Erneuerung. Die Integration meldet sich wie Ihr Browser im Kundenkonto Ihres Anbieters an (Free Mobile, Orange, SFR, Bouygues Telecom) und liest die Verbrauchsseite.

> **Inoffiziell.** Kein Anbieter veröffentlicht eine API für diese Werte. Ändert der Anbieter seine Seite, fügt ein Captcha hinzu oder verlangt einen Bestätigungscode (außer dem SMS-Code von Bouygues Telecom, siehe unten), stoppt das Auslesen und Gladys zeigt den Grund an.

## Anbieter

| Anbieter         | Anmeldung                                                           | Stand                                                 |
| ---------------- | ------------------------------------------------------------------- | ----------------------------------------------------- |
| Free Mobile      | Formular des Kundenkontos                                           | unterstützt                                           |
| SFR              | SFR-Anmeldeformular (CAS)                                           | unterstützt, außer wenn SFR ein Captcha verlangt      |
| Orange           | Anmelde-API von login.orange.fr                                     | experimentell: die Verbrauchsseite kann unlesbar sein |
| Bouygues Telecom | OAuth-Anmeldung des Kundenkontos, SMS-Code bei der ersten Anmeldung | experimentell: unterstützt                            |

Diese Anmeldungen wurden anhand der öffentlichen Anmeldeseiten der Anbieter geschrieben, ohne echtes Konto zum Testen: Ihre Rückmeldungen (Erfolg oder Fehlermeldung) sind in den Issues willkommen.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Suivi forfait mobile** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container startet: die Integration erscheint in der Liste.

## Konfiguration

Im Reiter **Konfiguration** der Integration:

- **Anbieter**: Free Mobile, Orange, SFR oder Bouygues Telecom.
- **Rufnummer**: die zu verfolgende Leitung (`06 12 34 56 78`, `+33 6…`). Sie kennzeichnet die Leitung in Gladys: ein neues Passwort oder ein Anbieterwechsel behält dasselbe Gerät und seinen Verlauf.
- **Kennung** und **Passwort** des Kundenkontos (Free Mobile: die 8-stellige Kennung).
- **SMS-Code (Bouygues Telecom)**: zunächst leer lassen. Siehe unten.
- **Name der Leitung** (optional): der Gerätename, standardmäßig Anbieter und Nummer.
- **Aktualisierungsintervall**: in Minuten, standardmäßig 60, mindestens 15. Jedes Auslesen ist eine Anmeldung im Kundenkonto: Anbieter sperren Konten, die sich zu oft anmelden.

Speichern: die Integration liest die Leitung sofort. Der Knopf **Verbindung testen** zeigt die gelesenen Werte oder den Grund des Fehlers.

Zum Schutz Ihres Kontos stoppt ein abgelehntes Passwort oder ein erwarteter SMS-Code das automatische Auslesen bis zur nächsten Änderung der Konfiguration. Ein Netzwerkfehler wird bei der nächsten Aktualisierung erneut versucht, nie jede Minute.

### Bouygues Telecom: der SMS-Code

Bei der ersten Anmeldung sendet Bouygues Telecom einen Code per SMS. Die Integration zeigt dann „Geben Sie den per SMS erhaltenen Code ein".

1. Geben Sie den Code im Feld **SMS-Code** ein und speichern Sie (innerhalb von 10 Minuten).
2. Die Integration schließt die Anmeldung ab und liest die Leitung.
3. Bouygues vertraut der Integration danach als Gerät: die nächsten Abrufe brauchen keine neue SMS.

Verlangt Bouygues später erneut einen Code, wiederholen Sie dies mit dem neuen Code. Code abgelaufen: speichern Sie die Konfiguration erneut, um einen neuen zu erhalten.

## Gerät

Fügen Sie die Leitung im Reiter **Erkennung** hinzu. Ihre Funktionen, alle mit Verlauf:

- **Daten verbraucht** (GB);
- **Restdaten** (GB), fehlt bei einem unbegrenzten Tarif;
- **Datenvolumen** (GB);
- **Zusatzkosten** (€);
- **Tage bis zur Erneuerung**, wenn die Seite den Zeitraum angibt.

## Szenen und Dashboards

**Auslöser** (in einer Szene, „Wenn…“):

- **Datenverbrauchsschwelle erreicht**: die Leitung hat 50, 75, 90 oder 100 % ihres Volumens verbraucht. Filter nach Schwelle; Variablen: Schwelle, Prozentsatz, verbrauchte und verbleibende Daten.
- **Neue Zusatzkosten**: der Betrag außerhalb des Tarifs ist gestiegen. Variablen: Gesamtbetrag und Anstieg in €.
- **Tarif erneuert**: ein neuer Zeitraum beginnt, der Zähler steht wieder auf null. Variable: Datenvolumen.
- **Aktualisierung fehlgeschlagen**: das Kundenkonto konnte nicht gelesen werden. Filter nach Grund (Anmeldung abgelehnt, Captcha, Bestätigungscode, SMS-Code eingeben, Anmeldeseite nicht unterstützt, Verbrauchsseite unlesbar, Website nicht erreichbar).

Die Auslöser vergleichen jedes automatische Auslesen mit dem vorherigen: ein Ereignis pro überschrittener Schwelle, keines beim Neustart der Integration.

**Aktion** (in einer Szene, „Tue…“):

- **Mobilverbrauch abrufen**: liest das Kundenkonto jetzt und gibt verbrauchte und verbleibende Daten, Volumen, Prozentsatz, Zusatzkosten und Tage bis zur Erneuerung an die folgenden Aktionen weiter. Beispiel: jeden Montag eine Nachricht mit den Restdaten senden.

**Dashboard-Widget** **Mobilfunkverbrauch**: Anzeige der verbrauchten Daten, Restdaten, Zusatzkosten, Tage bis zur Erneuerung, Leitung, Anbieter, Zeit des letzten Auslesens, Verbindungsstatus und ein Knopf **Aktualisieren**.

## Datenschutz

Das Passwort bleibt in der Gladys-Konfiguration und wird nur per HTTPS an die Website Ihres Anbieters gesendet. Es erscheint nie in den Protokollen. Nur für Bouygues Telecom werden die Sitzungs-Cookies im Volume `/data` der Integration gespeichert (nur für sie lesbar), damit nicht bei jedem Abruf eine SMS kommt. Passwort und Kennung werden dort nie gespeichert.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-suivi-forfait-mobile-free-orange-sfr-bouygues/issues). Nennen Sie den Anbieter und die angezeigte Meldung, nie Ihre Zugangsdaten.
