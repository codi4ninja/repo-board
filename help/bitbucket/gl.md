# Obter un token de Bitbucket Cloud

1. Abre [os teus tokens de Atlassian](https://id.atlassian.com/manage-profile/security/api-tokens) e escolle **Create API token with scopes**.
2. Indica un nome e unha caducidade; selecciona **Bitbucket** como aplicación.
3. Para ler o taboleiro, concede `read:user:bitbucket`, `read:workspace:bitbucket`, `read:repository:bitbucket` e `read:pullrequest:bitbucket`.
4. Xera e copia o token e pégao en Repo Board. Atlassian só o mostra unha vez.
5. Para usar Basic, indica o correo da túa conta de Atlassian ao conectar ou renovar o token. Déixao baleiro para usar Bearer. Se recibes un erro 401 só co token, proba co correo.

## CI e Bitbucket Pipelines

Repo Board consulta os estados de CI do commit do PR con
`read:repository:bitbucket`. Se non hai estados publicados, mostra «Sen datos».
`read:pipeline:bitbucket` permite consultar execucións, pasos e logs de
Bitbucket Pipelines, pero Repo Board aínda non consulta ese detalle.
É opcional: engadilo non crea estados de CI nin configura un pipeline.

## Permisos segundo o uso

- **Só lectura:** os catro permisos do paso 3 cobren o perfil, espazos,
  repositorios, PR, ramas e estados de CI dos commits.
- **Borrar ramas:** conserva os catro permisos e engade **ambos**:
  `write:repository:bitbucket` para borrar ramas e
  `admin:repository:bitbucket` para comprobar as restricións.
  O usuario debe ter escritura e acceso administrativo ao repositorio.
- Os permisos do token non amplían os do usuario. Admin e Write non inclúen
  Read automaticamente: selecciona tamén os permisos de lectura.
- Admin é amplo; non o concedas se só precisas ler. Sen acceso ás restricións,
  o taboleiro funciona, pero o borrado queda bloqueado por seguridade.
  As ramas principais e protexidas non se poden borrar.
- Non precisas `delete:repository:bitbucket` para ramas; permite borrar
  repositorios. Non o concedas para este uso.

Se cambias permisos, xera un token novo e actualízao en **Contas**.
Consulta os [permisos oficiais de Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/api-token-permissions/).

Trata o token como un contrasinal. Consulta a [guía de Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/) e revógao cando xa non o necesites.
