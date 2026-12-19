# Obter un token de GitHub

1. Abre [crear un token clásico](https://github.com/settings/tokens/new?scopes=repo,read:org&description=Repo%20Board).
2. Ponlle un nome, escolle unha caducidade e marca `repo` e `read:org`.
3. Xera o token, cópiao e pégao en Repo Board. GitHub só o mostra unha vez.
4. Se a organización usa SSO, autorízao en [os teus tokens](https://github.com/settings/tokens) con **Configure SSO**.

Tamén podes usar un [token de gran fino](https://github.com/settings/personal-access-tokens/new). Escolle o propietario e os repositorios; concede lectura de Metadata, Pull requests, Checks e Commit statuses, e lectura e escritura de Contents para borrar ramas. Administration de só lectura permite consultar proteccións. Algunhas organizacións deben aprobar o token.

O permiso clásico `repo` dá acceso amplo aos teus repositorios. Trata o token
como un contrasinal e revógao en GitHub cando xa non o necesites.
