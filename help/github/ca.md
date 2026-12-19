# Obtenir un token de GitHub

1. Obre [crear un token clàssic](https://github.com/settings/tokens/new?scopes=repo,read:org&description=Repo%20Board).
2. Posa-li un nom, tria una caducitat i marca `repo` i `read:org`.
3. Genera el token, copia'l i enganxa'l a Repo Board. GitHub només el mostra una vegada.
4. Si l'organització fa servir SSO, autoritza'l a [els teus tokens](https://github.com/settings/tokens) amb **Configure SSO**.

També pots fer servir un [token de gra fi](https://github.com/settings/personal-access-tokens/new). Tria el propietari i els repositoris; concedeix lectura de Metadata, Pull requests, Checks i Commit statuses, i lectura i escriptura de Contents per esborrar branques. Administration de només lectura permet consultar proteccions. Algunes organitzacions han d'aprovar el token.

El permís clàssic `repo` dona accés ampli als teus repositoris. Tracta el token
com una contrasenya i revoca'l des de GitHub quan no el necessitis.
