# Modellstatus

Der Bericht zeigt je Modell den letzten beobachteten Versuch, das Ergebnis und den Zeitpunkt der letzten nicht leeren Antwort. Er liest nur das Ereignisformat `advisor-model-v1` aus der Standardeingabe. Ein fehlender Eintrag erlaubt keine Aussage über die Erreichbarkeit.

```sh
node apps/admin/status.mjs < modellereignisse.log > /tmp/steuer-eule-modellstatus.html
node --test apps/admin/status.test.mjs
```

Der Export bleibt lokal. Verwende eine freigegebene Auswahl der Modellereignisse ohne Anfrageinhalte oder personenbezogene Daten. Jeder Versuch zählt einzeln, auch bei einem Wechsel zum Ersatzmodell. Die Uhrzeiten sind in UTC. Der Bericht startet keine Modellaufrufe und benötigt keinen API-Schlüssel.
