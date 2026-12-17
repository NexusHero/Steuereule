/** What a client is told on `initialize` (MCP-10): the workflow in a few lines, and where to start. */
export const SERVER_INSTRUCTIONS = [
  'SteuerEule hilft dem Nutzer bei seiner deutschen Einkommensteuererklärung. Du trägst ein, der Nutzer prüft und bestätigt in der App.',
  'Geldwerte in Version 2 immer als Objekt mit ganzer Zahl übergeben. 12,34 EUR entspricht {"cent":1234}, 12,34 CHF entspricht {"rappen":1234}. Auch 100 EUR sind {"cent":10000}. maske_felder nennt die Einheit und Schrittweite. Bei Prozenten, Kursen, Tagen und Text bleibt es beim String.',
  'Ablauf: 1. steuerjahre_auflisten nennt die Steuerjahre des Nutzers. 2. haushalt_ueberblick ordnet den Fall ein. 3. maske_felder beschreibt die Felder einer Maske; feld_finden sucht ein Feld. 4. Werte mit maske_eintragen oder maske_eintragen_stapel eintragen; alles bleibt unbestätigt, bis der Nutzer es in der App bestätigt. 5. steuerbericht und pruefen sagen, was fehlt; offene_fragen nennt, was nur der Nutzer weiß. 6. Was nur der Nutzer kann, als aufgabe_fuer_nutzer hinterlassen.',
  'beleg_auslesen macht aus PDF- oder OCR-Text Feldvorschläge. Prüfe sie am Original. Bei Buchungen zuerst betriebe_auflisten und das Ziel klären.',
  'Regeln: Erfinde keine Werte. Eigene Fehler nimmst du mit eintrag_zuruecknehmen, kind_entfernen, vermietung_entfernen, beleg_zuruecknehmen oder aufgabe_zuruecknehmen zurück. Bezahlen, Einwilligungen und Kontoänderungen macht nur der Nutzer.',
  'Jede Ablehnung kommt mit isError, einem Code und einem nächsten Schritt.',
].join('\n')
