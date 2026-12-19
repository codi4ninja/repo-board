# Obtener un token de GitHub

1. Abre [crear un token clásico](https://github.com/settings/tokens/new?scopes=repo,read:org&description=Repo%20Board).
2. Ponle un nombre, elige una caducidad y marca `repo` y `read:org`.
3. Genera el token, cópialo y pégalo en Repo Board. GitHub solo lo muestra una vez.
4. Si la organización usa SSO, autorízalo en [tus tokens](https://github.com/settings/tokens) con **Configure SSO**.

Como alternativa, puedes usar un [token de grano fino](https://github.com/settings/personal-access-tokens/new). Elige el propietario y los repositorios; concede lectura de Metadata, Pull requests, Checks y Commit statuses, y lectura y escritura de Contents para borrar ramas. Administration de solo lectura permite consultar protecciones. Algunas organizaciones deben aprobar el token.

El permiso clásico `repo` da acceso amplio a tus repositorios. Trata el token
como una contraseña y revócalo desde GitHub cuando no lo necesites.
