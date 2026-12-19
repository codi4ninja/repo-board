# Obtenir un token de Bitbucket Cloud

1. Obre [els teus tokens d'Atlassian](https://id.atlassian.com/manage-profile/security/api-tokens) i tria **Create API token with scopes**.
2. Indica un nom i una caducitat; selecciona **Bitbucket** com a aplicació.
3. Per llegir el tauler, concedeix `read:user:bitbucket`, `read:workspace:bitbucket`, `read:repository:bitbucket` i `read:pullrequest:bitbucket`.
4. Genera i copia el token i enganxa'l a Repo Board. Atlassian només el mostra una vegada.
5. Per fer servir l’autenticació Basic, indica el correu del teu compte d’Atlassian en connectar o renovar el token. Deixa’l buit per fer servir Bearer. Si reps un 401 amb el token sol, prova-ho amb el correu.

## CI i Bitbucket Pipelines

Repo Board consulta els estats de CI del commit del PR amb
`read:repository:bitbucket`. Si no hi ha estats publicats, mostra «Sense dades».
`read:pipeline:bitbucket` permet consultar execucions, passos i logs de
Bitbucket Pipelines, però Repo Board encara no consulta aquest detall.
És opcional: afegir-lo no crea estats de CI ni configura cap pipeline.

## Permisos segons l’ús

- **Només lectura:** els quatre permisos del pas 3 permeten llegir el perfil,
  llistar espais i repositoris i consultar PR, branques i estats de CI.
- **Esborrar branques des de Repo Board:** conserva els quatre permisos i
  afegeix **tots dos**: `write:repository:bitbucket` per esborrar branques i
  `admin:repository:bitbucket` per comprovar les restriccions.
  L’usuari ha de tenir escriptura i accés administratiu al repositori.
- Els abasts del token no amplien els permisos de l’usuari. Admin i Write no
  inclouen automàticament Read: selecciona també els permisos de lectura.
- Admin és ampli; no el concedeixis si només vols llegir. Sense accés a les
  restriccions, el tauler funciona, però el borrat queda bloquejat per seguretat.
  Les branques principals i protegides no es poden esborrar.
- No cal `delete:repository:bitbucket` per esborrar branques; permet esborrar
  repositoris. No el concedeixis per a aquest ús.

Si canvies els permisos, genera un token nou i actualitza’l a **Comptes**.
Consulta els [permisos oficials d’Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/api-token-permissions/).

Tracta el token com una contrasenya. Consulta la [guia d'Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/) i revoca'l quan ja no el necessitis.
