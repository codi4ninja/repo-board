# Repo Board: especificaciones v1.1

> Nombre provisional. SPA local para visualizar un conjunto de repositorios de GitHub y controlar las ramas en curso y los PRs pendientes de aprobar.
>
> Esta versión refleja lo **realmente implementado**. Donde la v1.0 proponía algo distinto, se indica el motivo en la sección 9 (*Cambios respecto a la v1.0*).

## 1. Objetivo y alcance

Aplicación de escritorio (se ejecuta en Docker Desktop) para **un único usuario por instancia**. Muestra cada repo como una columna con su estado: PRs, CI, ramas en curso, ramas obsoletas y ramas protegidas. Permite borrar ramas obsoletas en GitHub y avisa de los cambios relevantes.

**Fuera de alcance (v1):** multiusuario, acceso desde la red, soporte para otros proveedores (GitLab, Bitbucket), edición de código.

## 2. Resumen de decisiones

| Tema | Decisión |
|---|---|
| Autenticación | **Token personal de acceso (PAT)** de GitHub, pegado en la interfaz o definido en `GITHUB_TOKEN` |
| Usuarios | Uno por instancia |
| Actualización de datos | Polling del servidor a GitHub cada **1 minuto** |
| Configuración | SQLite con espacios creados desde la interfaz; no se precargan espacios ni repositorios |
| Alta de repos | Diálogo con el campo `owner/repo` primero y una ventana flotante «Añadir desde GitHub» (cuadrícula con búsqueda y filtros) |
| Contenido de columna | PRs abiertos, ramas en curso, ramas obsoletas y ramas protegidas (al final) |
| Ramas protegidas | Lista configurable de patrones (`main, dev, staging, devops/*, devops-*`) + rama por defecto + protegidas en GitHub; nunca obsoletas ni borrables |
| Enlaces a Jira | URL de Jira + patrones de proyecto configurables; icono de Jira junto al título de ramas y PRs |
| Layout | Columnas que se apilan solas según el ancho, estilo **masonry**, con reordenación por drag & drop |
| Altura de columna | Crece según contenido; scrollea la página |
| Acciones | Lectura + borrar ramas obsoletas (con confirmación) |
| Avisos | Notificación del navegador + sonido |
| Despliegue | Docker Compose, **dos contenedores** (`web` + `api`) |
| Clave de cifrado | Autogenerada y guardada junto a SQLite en `DATA_DIR` |

## 3. Requisitos funcionales

### 3.1 Autenticación

- La app se conecta con un **token personal de acceso (PAT)**. No requiere que un propietario de la organización instale ni apruebe ninguna aplicación; solo que la organización permita este tipo de token.
- Dos formas de aportarlo:
  - **Pegarlo en la pantalla de conexión.** Se valida contra `GET /user` y se guarda cifrado (AES-256-GCM) en SQLite.
  - **Variable `GITHUB_TOKEN` del `.env`.** Tiene prioridad, **no se guarda en la base de datos** y no se puede desconectar desde la interfaz.
- Token recomendado: clásico con scopes `repo` y `read:org`. Si la organización usa SSO, el token debe autorizarse para ella (*Configure SSO*). También se admiten tokens de grano fino con estos permisos de repositorio: *Metadata*, *Checks*, *Commit statuses* y *Pull requests* en lectura; *Contents* en lectura y escritura; y, opcionalmente, *Administration* en lectura para detectar ramas protegidas.
- El token **nunca se envía al navegador**. El formato se valida (`^[A-Za-z0-9_]{20,255}$`) antes de contactar con GitHub; un token rechazado por GitHub devuelve un 422 con mensaje claro y no se guarda.
- Si GitHub responde 401, el token guardado se borra y la app vuelve a la pantalla de conexión. Con `GITHUB_TOKEN` se muestra el error pero no se borra.
- Guía de usuario: `docs/github-token.md`.

### 3.2 Espacios y gestión de repos

- Los botones, enlaces y selectores muestran una ayuda breve al pasar el puntero o al enfocarlos con el teclado. La ayuda no sustituye al nombre accesible de los botones con icono.
- Los enlaces a GitHub usan el mismo icono de enlace externo que el título del repositorio.
- El selector **Tamaño de fuente** de la cabecera principal tiene tres botones «A» de distinto tamaño: pequeño (85 %), normal (100 %) y grande (130 %). La opción activa se resalta. Al 130 % también crecen proporcionalmente las cajas, controles y espacios; al 85 % y al 100 % conservan sus medidas base. La preferencia se guarda en el navegador y se aplica a todos los espacios. El antiguo 115 % pasa a grande.

- La instancia puede contener varios **espacios**, cada uno identificado por un nombre único y una descripción. Se empieza sin espacios; el usuario crea el primero desde la interfaz y usa el botón verde con icono **Cambiar espacio** junto al nombre para abrir un diálogo que permite buscar por nombre o descripción, seleccionar un espacio o crear otro.
- Cada espacio guarda sus notas internas, repositorios, orden y ajustes (notificaciones, umbral global, no molestar, Jira y ramas protegidas) de forma independiente.
- Junto al nombre del espacio, **Editar espacio** y **Cambiar espacio** son botones de icono compactos y con poca separación. **Editar espacio** usa el estilo gris de **Ajustes** para distinguirse del botón verde **Cambiar espacio**. El formulario permite consultar y modificar el nombre, la descripción y las notas internas, y también se puede abrir desde **Ajustes**.
- Los repositorios solo se muestran y actualizan dentro del espacio al que pertenecen. Se puede añadir el mismo repositorio a espacios distintos.

- El botón **Añadir repo** abre un diálogo cuyo **primer campo** es el repositorio (`owner/repo`), con un botón **Añadir desde GitHub** a su lado. El repositorio se valida contra la API de GitHub antes de guardarlo.
- **Añadir desde GitHub** abre una **ventana flotante** con una **cuadrícula** de tarjetas de los repositorios accesibles con el token (propios, colaborador y de organizaciones; hasta 1.000):
  - Buscador por nombre, descripción o lenguaje; filtros por propietario y visibilidad (públicos y privados).
  - Cada tarjeta muestra propietario, nombre, descripción, lenguaje, estrellas, última actividad y marcas de privado, fork y archivado.
  - Selección múltiple; los repositorios ya añadidos aparecen deshabilitados. Se muestran 60 y se amplía con «Mostrar más».
  - Si el token no ve ningún repositorio, la ventana explica las causas habituales (SSO sin autorizar, token de grano fino sin la organización como propietario, falta de permisos).
- El diálogo permite indicar un **umbral de días para «obsoleta»** opcional, que se aplica a todos los repos que se añadan en esa operación.
- Cada repo guarda en su espacio: posición, umbral de días para "obsoleta" (opcional, hereda el global), estado silenciado, estado plegado de la tarjeta y de sus secciones, y origen.

### 3.3 Columna de repo

Cada columna muestra, de arriba abajo:

1. Cabecera: nombre del repo enlazado a GitHub, contador de avisos sin leer debajo del nombre (solo si hay avisos), indicador de silenciado y un botón para plegar o desplegar sus detalles. A continuación de los avisos se muestran los contadores de PRs, ramas en curso, obsoletas y protegidas, con los mismos valores que en las secciones. Cada repo empieza desplegado y se puede plegar de forma independiente sin ocultar la cabecera ni sus contadores. Su estado se guarda en SQLite por espacio y se recupera al recargar.
2. **PRs abiertos**: todos los del repo, con los drafts marcados como tales. Cada tarjeta incluye autor, antigüedad, estado de revisiones (aprobado, cambios pedidos, pendiente) y estado de CI.
3. **Ramas en curso.** Comparten el estilo de tarjeta y enlace de los PRs. El nombre enlaza a la rama en GitHub. Debajo se muestran el autor y la antigüedad del último commit, con la fecha exacta al pasar el puntero. Si el PR más reciente de la rama está abierto y no está en borrador, la etiqueta «PR abierto» aparece en una tercera línea, con el mismo estilo que los estados de los PRs.
4. **Ramas obsoletas**, con etiqueta del motivo y color según el motivo (ver 3.4).
5. **Ramas protegidas**, siempre al final (ver 3.4).

Los badges de la cabecera muestran un tooltip con el significado y el valor del contador, incluso si es cero.

Por defecto, **Protegidas** aparece plegada. Las demás secciones aparecen plegadas si su contador de resultados es cero y desplegadas si es mayor que cero. El título y el contador siguen visibles al plegar una sección. Un cambio manual prevalece sobre ese comportamiento: se guarda en SQLite por repositorio y espacio y se conserva al plegar toda la tarjeta o recargar la página.

### 3.4 Ramas obsoletas y protegidas

**Ramas protegidas.** Una rama es protegida si cumple **cualquiera** de estas condiciones:

- Es la rama por defecto del repositorio.
- Coincide con alguno de los patrones configurables (Ajustes → *Ramas protegidas*). Valor por defecto: `main, dev, staging, devops/*, devops-*`. `*` sustituye cualquier texto (incluida la `/`).
- Tiene una regla de protección de rama en GitHub (si el token puede leerlas).

Las ramas protegidas se muestran en su **propia categoría («Protegidas») al final de cada columna**, con la etiqueta «CI/CD» (por patrón o rama principal) o «Protegida» (por regla de GitHub). **Nunca** aparecen en «En curso», **nunca** cuentan como obsoletas y **no se pueden borrar**: el botón no existe y la API rechaza el borrado con un 400 aunque se llame directamente.

**Ramas obsoletas.** Una rama no protegida es obsoleta si cumple **cualquiera** de estos criterios, evaluados en este orden:

1. Su PR asociado más reciente está **mergeado** y la rama sigue sin borrar. Motivo: «PR mergeado» (fondo **magenta**).
2. Su PR asociado más reciente está **cerrado** (sin mergear). Motivo: «PR cerrado» (fondo **rojo**).
3. No tiene PR asociado y su último commit es anterior a X días. Motivo: «Sin PR durante X días» (fondo **ámbar**).
4. Tiene PR asociado (abierto) pero su último commit es anterior a X días. Motivo: «Sin commits durante X días» (fondo **ámbar**).

X se configura **por repo**, con un valor por defecto global (30 días). Una rama que no es protegida ni obsoleta es una rama **en curso**.

> La v1.0 incluía el criterio «ya está mergeada en la rama principal» comprobado por ascendencia de commits. No se ha implementado: la detección de ramas mergeadas se basa en el estado de sus PRs, por lo que una rama mergeada sin PR (por ejemplo, con *fast-forward* local) no se marca por este motivo.

### 3.5 Acciones sobre GitHub

- Los PRs son de solo lectura en Repo Board. Su título enlaza a GitHub, donde se pueden revisar y comentar.
- Borrar ramas obsoletas, siempre con confirmación explícita. El nombre de la rama viaja como parámetro (`DELETE /api/spaces/:spaceId/repos/:id/branches?name=…`) para admitir ramas con `/`.
- Tras cada acción se refresca de inmediato la columna afectada, sin esperar al siguiente polling.
- Si el usuario no tiene permiso, GitHub rechaza la acción y la app muestra su mensaje de error. Las acciones **no se deshabilitan de antemano** según los permisos.
- No se incluyen (v1): solicitar cambios, hacer merge ni el borrado de ramas en bloque.

### 3.6 Layout

- Las columnas fluyen y se apilan según el ancho de la ventana.
- Reparto tipo **masonry**: cada tarjeta de repo se coloca bajo la columna más corta, siguiendo el orden guardado. La altura de cada tarjeta se mide en el navegador.
- Reordenación manual por drag & drop (`dnd-kit`). El orden se persiste en SQLite por espacio al soltar.
- Sin scroll interno por columna.

### 3.7 Búsqueda global

La barra del espacio permite buscar repositorios por nombre, PRs por título, rama, autor o número, y ramas por nombre. El buscador ocupa todo el ancho disponible hasta la botonera. Al teclear se pliegan los repositorios y secciones sin coincidencias y se abren los que coinciden. Los repositorios con coincidencias se resaltan con un borde verde mientras la búsqueda está activa. El texto y los cambios de plegado hechos durante la búsqueda son temporales. El botón verde **Deshacer búsqueda** aparece antes de **Ajustes** solo si hay una búsqueda activa; borra el texto y restaura el plegado anterior. Recargar la página también descarta la búsqueda sin cambiar el plegado guardado en SQLite. Los estados de CI y revisión se siguen mostrando en los PRs.

### 3.7.1 Enlaces a Jira

- En Ajustes → *Enlaces a Jira* se define una **URL de Jira** y uno o varios **patrones** (claves de proyecto, por ejemplo `PROJ, OPS`) para todo el espacio. No hay valores por defecto: si falta la URL o no se indica ningún patrón, no se muestran enlaces.
- Los tickets (`PROJ-15`) que aparezcan en el **nombre de una rama** o en el **nombre de la rama y el título de un PR** se enlazan a `<URL>/browse/PROJ-15`. La detección no distingue mayúsculas, no genera falsos positivos como `NOPROJ-3` o `PROJ-15abc`, y no repite un ticket.
- Se muestran como el **icono de Jira**, **junto al título** de la rama o del PR, con un tooltip «Abrir PROJ-15 en Jira». Si hay varios tickets, varios iconos.
- Seguridad: la URL solo admite `http`/`https` (se rechaza `javascript:` y similares) y se normaliza a la raíz de Jira (se quita `/browse`). Los patrones solo admiten letras, números y `_`, y se guardan en mayúsculas sin duplicados.

### 3.8 Notificaciones

- Canales: notificación del navegador y sonido.
- Eventos: PR nuevo, CI que falla en un PR, PR aprobado o con cambios pedidos, PR mergeado o cerrado, rama obsoleta nueva.
- Al abrir un aviso desde el panel o desde el navegador, el tablero pliega los demás repositorios y abre y resalta el afectado. **Deshacer búsqueda** restaura la vista anterior, incluida una búsqueda que ya estuviera en curso en ese espacio. El enfoque no cambia el plegado guardado ni marca el aviso como leído.
- Alcance: todos los PRs del repo.
- Ajustes: interruptor por tipo de evento, sonido sí/no, silenciado por repo (siguen visibles pero no notifican).
- Modo **no molestar** temporal: 30 min, 1 h, hasta las 9:00 siguientes o desactivado. Los eventos ocurridos durante la pausa se registran y quedan como «nuevos» en el tablero, pero no notifican.
- Detección por diferencia entre el estado nuevo y el último guardado. La primera carga de un repo solo establece la línea base y no notifica.
- Requisitos del navegador: se pide permiso de notificaciones al abrir la app. En Ajustes, cada espacio puede elegir su tono de aviso (Clásico, Suave o Campanilla). «Probar sonido» habilita el audio en la pestaña y reproduce el tono seleccionado sin cambiar la opción de reproducir avisos. La pestaña debe estar abierta, aunque sea en segundo plano.

### 3.9 Polling

- Un ciclo por minuto, una query GraphQL por repo, procesando los repos de forma secuencial. Hay un botón para actualizar al instante.
- Consumo estimado: unas 60 queries por repo y hora, frente al límite de 5.000 puntos por hora. Sirve para varias decenas de repos.
- Si un repo falla (incluido un error de rate limit), se registra el error y el ciclo continúa con el resto; el repo se reintenta en el ciclo siguiente. **No hay espera ni reintento explícito** dentro del mismo ciclo.
- Un permiso opcional que falte (por ejemplo, leer reglas de protección de rama) no hace fallar el repo entero.

## 4. Arquitectura

### 4.1 Stack

- **Monorepo** (workspaces de npm) con `apps/web` y `apps/api`, todo en TypeScript. Zod valida las entradas del API.
- **Front:** React + Vite, TanStack Query para la caché de datos, `dnd-kit` para drag & drop y cálculo de masonry en JS, `lucide-react` para iconos y **CSS propio** (sin Tailwind ni shadcn/ui).
- **Back:** Node 22 + Fastify.
- **BD:** SQLite con `better-sqlite3`. Drizzle ORM se usa para las consultas; las tablas se crean al arrancar con `CREATE TABLE IF NOT EXISTS` y los cambios de esquema se aplican con migraciones manuales en `db.ts` (sin `drizzle-kit`).
- **API de GitHub:** GraphQL para la lectura (una query por repo con ramas, PRs abiertos, PRs cerrados/mergeados, reviews y checks) y REST para borrar ramas, validar repos y consultar el catálogo de repositorios.

### 4.2 Comunicación front-back

- REST para consultas y acciones del usuario.
- **SSE** para que el servidor avise al navegador de cambios. El front lo consume con `fetch` en streaming (para poder enviar la cabecera de protección). Al recibir un evento, invalida la caché de TanStack Query y dispara la notificación correspondiente.
- Con `Last-Event-ID` y la tabla `events` no se pierden avisos tras una reconexión. Una conexión nueva sin `Last-Event-ID` empieza desde el último evento existente, para no repetir avisos antiguos.

## 5. Modelo de datos (SQLite)

| Tabla | Contenido |
|---|---|
| `auth` | Token cifrado (una sola fila). Conserva las columnas `refresh_token`, `expires_at` y `scopes`, sin uso con tokens personales |
| `spaces` | Nombre único, descripción y notas internas; no se crea ninguno al iniciar una instalación nueva |
| `repos` | space_id, owner, name, position, stale_days (nullable), muted y origen |
| `space_settings` | Ajustes JSON aislados por espacio: notificaciones, umbral global, filtros, no molestar, Jira y ramas protegidas |
| `snapshots` | Último estado de cada repo (JSON) y fecha de la consulta |
| `events` | Cambios detectados: repo, tipo, referencia, payload, fecha, visto |
| `settings`, `excluded_repos` | Tablas de versiones anteriores; no se usan ni se migran |

Las instalaciones nuevas comienzan sin espacios ni repositorios. En bases de datos existentes, los repositorios anteriores quedan sin espacio asignado y no se muestran; no se crean espacios ni se migran sus ajustes automáticamente.

## 6. Despliegue y seguridad

### 6.1 Contenedores

- `web`: nginx (imagen sin privilegios, escucha en el 8080 interno). Sirve el front y hace de proxy inverso de `/api` hacia `api` (mismo origen, sin CORS). Para SSE: `proxy_buffering off`.
- `api`: Node + Fastify. La API HTTP se expone solo en la red interna de Compose. El puerto 3001 se publica en loopback como reserva para impedir el arranque simultáneo con la API de desarrollo.
- Imágenes con build multi-etapa, usuario no root, `healthcheck` y `restart: unless-stopped`. `web` espera a que `api` esté sano.
- `DATA_DIR` del host se monta en `/data` para SQLite y la clave de cifrado. Desarrollo y Docker alternan el acceso a la misma base, con diario de reversión en vez de WAL para evitar depender de memoria compartida sobre el montaje.

### 6.2 Red

- La web de Docker se publica **únicamente en `127.0.0.1:8080`**. El puerto de coordinación `127.0.0.1:3001` no sirve HTTP ni datos. La app no tiene login propio, así que no debe ser accesible desde la red local.

### 6.3 Secretos y cifrado

- El token de GitHub guardado se cifra con AES-256-GCM.
- La clave de GitHub se autogenera en el primer arranque y se guarda en `/data/auth/github/encryption.key`, con permisos `600` en Linux. Una clave anterior en `/data/encryption.key` se traslada al arrancar sin regenerarla.
- Limitación asumida: si alguien copia la carpeta de datos completa, clave y datos viajan juntos. El token se puede revocar en GitHub en cualquier momento.
- Un token definido en `GITHUB_TOKEN` vive solo en el `.env` (fuera del control de versiones) y en el entorno del contenedor `api`; no se escribe en la base de datos.

### 6.4 Protección del API local

- Cada petición debe venir de un `Host` local (`localhost`, `127.0.0.1` o `::1`), con `Origin` igual al `Host` (o `Sec-Fetch-Site: same-origin` si el navegador no envía `Origin`) y con la cabecera personalizada `X-Repo-Board: 1`. Si no, se responde 403. Evita que una web externa llame a `localhost` desde el navegador del usuario.
- El stream SSE no exige la cabecera personalizada pero sí la comprobación de origen. `/api/health` queda exento.
- Las peticiones con cuerpo deben ser `application/json`.

### 6.5 Variables del `.env`

| Variable | Uso |
|---|---|
| `GITHUB_TOKEN` | Opcional. Token personal; si se define, la app se conecta sola y no lo guarda en la base de datos |

`DATA_DIR` indica la carpeta de datos compartida; la ruta relativa se interpreta desde la raíz del proyecto. `API_PORT` y `API_HOST` son internas (en desarrollo local, `npm run dev` carga el `.env` de la raíz).

## 7. Decisiones confirmadas que eran hipótesis

Propuestas de la v1.0 que se han mantenido tal cual:

1. **Ramas en curso:** ramas que no son la principal, no están protegidas y no cumplen ningún criterio de obsoleta.
2. **No molestar:** duraciones predefinidas (30 min, 1 h, hasta las 9:00 siguientes, desactivado). El valor «indefinido» **no** se ha implementado.
3. **Intervalo de polling** fijo en 60 s en v1.
4. **Repositorios sin precarga:** se añaden manualmente a un espacio; las instalaciones nuevas comienzan vacías.

El **borrado en bloque** de ramas obsoletas (antes la hipótesis 3) **no está implementado**; se borra rama a rama.

## 8. Decisiones abiertas

1. **Alcance de las acciones sobre PRs:** solo lectura; las acciones se realizan en GitHub.
2. **Paginación y límites:** la consulta GraphQL toma como máximo **100 ramas**, **100 PRs abiertos**, **100 PRs cerrados o mergeados** y **10 PRs asociados por rama**, sin paginar. Un repo con más de eso queda incompleto. Pendiente decidir qué hacer (paginar, avisar en la columna o poner un tope visible).
3. **Tests y CI del propio proyecto:** hoy solo hay comprobación de tipos (`npm run typecheck`) y compilación (`npm run build`), sin tests automatizados ni integración continua. Pendiente definir una estrategia mínima.
4. **Rate limit:** falta espera y reintento explícitos dentro del ciclo (ver 3.9).
5. **Criterio «rama ya mergeada en la principal»:** pendiente decidir si se comprueba por ascendencia de commits, además de por el estado de los PRs (ver 3.4).
6. **Permisos en la interfaz:** decidir si se deshabilitan de antemano las acciones para las que el token no tiene permiso (ver 3.5).
7. **Tokens de grano fino:** muchas organizaciones exigen aprobación de un propietario o los tienen desactivados; con restricciones sobre los PAT clásicos, la conexión depende de una excepción de la organización.

## 9. Cambios respecto a la v1.0

| Tema | v1.0 | Implementado | Motivo |
|---|---|---|---|
| Autenticación | OAuth, device flow | Token personal (PAT) | El usuario es miembro, no propietario de la organización. La OAuth App con device flow se probó y no veía ningún repositorio de la organización sin aprobación de un propietario; una GitHub App exige que un propietario la instale |
| Decisión abierta OAuth App vs GitHub App | Abierta | Cerrada: ninguna de las dos | OAuth App probada y descartada; GitHub App descartada sin llegar a usarse, por el mismo requisito de aprobación |
| Variable de entorno | `GITHUB_CLIENT_ID` | `GITHUB_TOKEN` (opcional) | Consecuencia del cambio de autenticación |
| Espacios | Tablero único | Espacios con repositorios, ajustes y notas independientes | Organización del trabajo desde la interfaz |
| Alta de repos | Campo manual y lista con buscador | Diálogo con campo primero y ventana flotante con cuadrícula | Petición del usuario |
| Columna | PRs, en curso, obsoletas | + categoría **Protegidas** al final | Ramas de CI/CD que no deben contarse como en curso ni obsoletas |
| Ramas protegidas | Solo la rama por defecto y las protegidas en GitHub | + patrones configurables | Ramas de CI/CD (`dev`, `staging`, `devops/*`) sin regla en GitHub |
| Colores de ramas obsoletas | Una etiqueta de motivo | Magenta (mergeado), rojo (cerrado), ámbar (inactiva) | Petición del usuario |
| Jira | No contemplado | Enlaces por patrón con icono | Petición del usuario |
| Stack del front | Tailwind + shadcn/ui | CSS propio + lucide-react | Menos dependencias para una SPA de una sola pantalla |
| Migraciones | `drizzle-kit` | SQL manual al arrancar | Esquema pequeño y sin historial que gestionar |
| Obsoletas: «mergeada en la principal» | Criterio 1 | No implementado (solo por estado del PR) | Ver decisión abierta 5 |
| Rate limit | Espera y reintento | Registro del error y reintento en el ciclo siguiente | Ver decisión abierta 4 |
| Borrado en bloque | Hipótesis 3 | No implementado | Fuera del alcance acordado |
| Permisos | Acción deshabilitada o mensaje | Solo mensaje de error de GitHub | Ver decisión abierta 6 |
