# Bitbucket-Cloud-Token erstellen

1. Öffne [deine Atlassian-Tokens](https://id.atlassian.com/manage-profile/security/api-tokens) und wähle **Create API token with scopes**.
2. Gib einen Namen und ein Ablaufdatum ein; wähle **Bitbucket** als Anwendung.
3. Zum Lesen des Boards erteile `read:user:bitbucket`, `read:workspace:bitbucket`, `read:repository:bitbucket` und `read:pullrequest:bitbucket`.
4. Erstelle und kopiere das Token und füge es in Repo Board ein. Atlassian zeigt es nur einmal an.
5. Für Basic gib beim Verbinden oder Erneuern des Tokens die E-Mail-Adresse deines Atlassian-Kontos an. Für Bearer lässt du das Feld leer. Bei Fehler 401 mit dem Token allein versuche es mit deiner E-Mail-Adresse.

## CI und Bitbucket Pipelines

Repo Board liest CI-Statusmeldungen zum PR-Commit mit
`read:repository:bitbucket`. Ohne veröffentlichte Statusmeldungen zeigt es
„Keine Daten“. `read:pipeline:bitbucket` erlaubt den Zugriff auf Ausführungen,
Schritte und Logs von Bitbucket Pipelines; Repo Board ruft diese Details noch
nicht ab. Diese Berechtigung ist optional und erstellt weder CI-Statusmeldungen
noch eine Pipeline.

## Berechtigungen nach Verwendung

- **Nur lesen:** Die vier Berechtigungen aus Schritt 3 decken Profil,
  Workspaces, Repositorys, PRs, Branches und CI-Commit-Status ab.
- **Branches löschen:** Behalte die vier Leseberechtigungen und ergänze
  **beide**: `write:repository:bitbucket` zum Löschen von Branches und
  `admin:repository:bitbucket` zur Prüfung der Branch-Einschränkungen.
  Dein Benutzer benötigt Schreib- und Administratorzugriff auf das Repository.
- Token-Berechtigungen erweitern nicht die Benutzerrechte. Admin und Write
  schließen Read nicht automatisch ein: Wähle Leseberechtigungen separat.
- Admin ist weitreichend; erteile es nicht für reinen Lesezugriff. Ohne Zugriff
  auf Einschränkungen funktioniert das Board, aber das Löschen ist gesperrt.
  Hauptbranches und geschützte Branches können nicht gelöscht werden.
- `delete:repository:bitbucket` ist für Branches nicht nötig; es erlaubt das
  Löschen von Repositorys. Erteile es nicht für diesen Zweck.

Bei geänderten Rechten erstelle ein neues Token und aktualisiere es in
**Konten**. Siehe [Atlassians offizielle Berechtigungen](https://support.atlassian.com/bitbucket-cloud/docs/api-token-permissions/).

Behandle das Token wie ein Passwort. Siehe die [Atlassian-Anleitung](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/) und widerrufe es, wenn du es nicht mehr benötigst.
