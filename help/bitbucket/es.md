# Obtener un token de Bitbucket Cloud

1. Abre [tus tokens de Atlassian](https://id.atlassian.com/manage-profile/security/api-tokens) y elige **Create API token with scopes**.
2. Indica un nombre y una caducidad; selecciona **Bitbucket** como aplicación.
3. Para leer el tablero, concede `read:user:bitbucket`, `read:workspace:bitbucket`, `read:repository:bitbucket` y `read:pullrequest:bitbucket`.
4. Genera y copia el token y pégalo en Repo Board. Atlassian solo lo muestra una vez.
5. Para usar autenticación Basic, indica también el correo de tu cuenta de Atlassian al conectar o renovar el token. Déjalo vacío para usar Bearer. Si recibes un 401 con el token solo, prueba con el correo.

## CI y Bitbucket Pipelines

Repo Board consulta los estados de CI publicados para el commit del PR con
`read:repository:bitbucket`. Si no hay estados publicados, muestra «Sin datos».
`read:pipeline:bitbucket` permite consultar ejecuciones, pasos y logs de
Bitbucket Pipelines, pero Repo Board todavía no consulta ese detalle.
Es un permiso opcional: añadirlo no crea estados de CI ni configura un pipeline.

## Permisos según el uso

- **Solo lectura:** concede los cuatro permisos del paso 3. Permiten leer el
  perfil, listar espacios y repositorios y consultar PR, ramas y estados de CI.
- **Borrar ramas desde Repo Board:** conserva los cuatro permisos de lectura
  y añade **ambos**: `write:repository:bitbucket` para borrar ramas y
  `admin:repository:bitbucket` para comprobar sus restricciones.
  Tu usuario debe tener escritura y acceso administrativo al repositorio.
- Los alcances del token no amplían los permisos de tu usuario. Admin y Write
  tampoco incluyen automáticamente los permisos Read: selecciónalos aparte.
- El permiso administrativo es amplio; no lo añadas si solo necesitas leer.
  Sin acceso a las restricciones, el tablero funciona, pero Repo Board bloquea
  el borrado por seguridad. Las ramas principales y protegidas no se borran.
- No necesitas `delete:repository:bitbucket` para borrar ramas; ese permiso
  permite borrar repositorios. No lo concedas para este uso.

Si cambias los permisos, genera un token con los alcances necesarios y
actualízalo en **Cuentas**. Consulta los [permisos oficiales de Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/api-token-permissions/).

Trata el token como una contraseña. Consulta la [guía de Atlassian](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/) y revócalo cuando ya no lo necesites.
