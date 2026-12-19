# GitHub-Token erstellen

1. Öffne [klassisches Token erstellen](https://github.com/settings/tokens/new?scopes=repo,read:org&description=Repo%20Board).
2. Vergib einen Namen, wähle ein Ablaufdatum und aktiviere `repo` und `read:org`.
3. Erstelle und kopiere das Token und füge es in Repo Board ein. GitHub zeigt es nur einmal an.
4. Verwendet die Organisation SSO, autorisiere es unter [deinen Tokens](https://github.com/settings/tokens) mit **Configure SSO**.

Alternativ kannst du ein [feingranulares Token](https://github.com/settings/personal-access-tokens/new) verwenden. Wähle Eigentümer und Repositories; erteile Leserechte für Metadata, Pull requests, Checks und Commit statuses sowie Lese- und Schreibrechte für Contents, um Branches zu löschen. Administration mit Leserechten erlaubt die Prüfung von Schutzregeln. Manche Organisationen müssen das Token genehmigen.

Die klassische Berechtigung `repo` gewährt umfassenden Zugriff auf deine
Repositories. Behandle das Token wie ein Passwort und widerrufe es, wenn du es
nicht mehr benötigst.
