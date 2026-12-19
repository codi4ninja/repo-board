# Conectar Repo Board con un token personal (PAT)

Repo Board se conecta a GitHub.com con un **token personal de acceso**. No necesita que un propietario de la organización instale ninguna aplicación; la organización debe permitir el token y puede requerir su aprobación.

## Opción A: token clásico (la más sencilla)

1. Abre el enlace preconfigurado: [crear token clásico](https://github.com/settings/tokens/new?scopes=repo,read:org&description=Repo%20Board). Ya vendrá con los permisos `repo` y `read:org` marcados.
2. Elige una caducidad (por ejemplo, 90 días) y pulsa **Generate token**.
3. Copia el token (empieza por `ghp_`). GitHub solo lo muestra una vez.
4. **Si tus repositorios están en una organización con SSO**, en <https://github.com/settings/tokens> pulsa **Configure SSO** junto al token y autorízalo para esa organización. Lo puedes hacer tú, sin ser propietario.

| Permiso | Para qué |
|---|---|
| `repo` | Ver repositorios privados y PRs, y borrar ramas |
| `read:org` | Listar repositorios de tus organizaciones |

## Opción B: token de grano fino (más seguro)

1. Abre <https://github.com/settings/personal-access-tokens/new>.
2. En **Resource owner**, elige la organización (o tu cuenta). Cada token solo vale para un propietario.
3. En **Repository access**, selecciona los repositorios.
4. En **Repository permissions**, concede:

   | Permiso | Nivel |
   |---|---|
   | Metadata | Read-only |
   | Pull requests | Read-only |
   | Contents | Read and write |
   | Checks | Read-only |
   | Commit statuses | Read-only |
   | Administration | Read-only (opcional; detecta ramas protegidas) |

5. Genera y copia el token (empieza por `github_pat_`).

Muchas organizaciones exigen que un propietario apruebe los tokens de grano fino, o los tienen desactivados. En ese caso usa la opción A.

La fecha de caducidad solo aparece cuando GitHub la devuelve para el token.

## Usar el token

### Pegarlo en la pantalla de conexión

Abre <http://127.0.0.1:8080>, pega el token y pulsa **Conectar con GitHub**. Se valida contra GitHub y se guarda cifrado (AES-256-GCM) en la API local; no vuelve al navegador. Para conectar otras identidades, abre **Cuentas**, selecciona GitHub y añade un nombre y un token para cada una. Desde ahí puedes actualizar las credenciales o eliminar las cuentas añadidas que no estén en uso.

### Definirlo en `.env`

```env
GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxx
```

Reinicia con `docker compose up -d --build`. La app se conecta sola al arrancar. En este modo el token **no se guarda en la base de datos** y no se puede desconectar desde la interfaz: quítalo del `.env` y reinicia.

## Solución de problemas

| Síntoma | Causa y solución |
|---|---|
| «GitHub no acepta este token» | Está mal copiado, ha caducado o se ha revocado. Genera uno nuevo. |
| «El token no da acceso a ningún repositorio» al explorar | Falta autorizar SSO para la organización, faltan permisos (`repo`, `read:org`), o el token de grano fino no apunta a la organización. |
| «no existe o el token no tiene acceso» al añadir un repositorio | Mismo origen: autoriza SSO o revisa el propietario y los repositorios del token. |
| Una rama no se puede borrar | El token no tiene escritura en *Contents* o tu usuario no tiene permisos en ese repositorio. |
| La app vuelve a pedir el token | El token ha caducado. Genera uno nuevo y pégalo. |
| No puedo crear tokens clásicos | La organización o empresa los restringe: usa la opción B o pide una excepción. |

## Seguridad

- Un token actúa con **tus** permisos: trátalo como una contraseña y usa la caducidad más corta que te resulte práctica.
- El token se cifra con AES-256-GCM en SQLite; la clave está junto a los datos en `DATA_DIR` (montada en `/data` en Docker). Si alguien copia la carpeta completa, tendría ambos.
- Puedes revocarlo en cualquier momento en <https://github.com/settings/tokens>.
- `.env` está en `.gitignore`; no lo subas al repositorio.
