# Repo Board

Tablero local para revisar pull requests, estado de CI y ramas de varios repositorios de GitHub. La aplicación es monousuario; la web solo se publica en `127.0.0.1`.

## Arquitectura

El proyecto está organizado como un monorepositorio de npm con tres componentes:

| Componente | Tecnología | Responsabilidad |
| --- | --- | --- |
| [Interfaz](apps/web) | React, TypeScript y Vite | Presenta Repo Board, Databoard y NotesBoard, consulta la API y recibe actualizaciones por SSE. |
| [API](apps/api) | Node.js, Fastify, Drizzle y SQLite | Gestiona espacios, ajustes y credenciales; consulta GitHub y lee las fuentes de Databoard. |
| [Escritorio](electron) | Electron | Abre la misma interfaz, inicia la API local y gestiona la ventana, la bandeja y los datos de escritorio. |

```text
Navegador o ventana Electron
      (interfaz web)
           │ HTTP / SSE
           ▼
       API local ──────► GitHub / fuentes web y locales
           │
           ▼
    SQLite + clave
```

En desarrollo, Vite sirve la interfaz y reenvía `/api` a Fastify. En Docker, Nginx sirve la interfaz y actúa como proxy de la API. En Electron instalado, la API sirve también la interfaz compilada; la base de escritorio es independiente de la utilizada por web y Docker. Las credenciales guardadas se cifran en SQLite y requieren la clave de la carpeta de datos.

Consulta el [manual de ejecución](HOWTO.md), la [especificación](docs/especificaciones-repo-board.md) y los detalles de [Electron](docs/electron.md).

## Requisitos

- Docker Desktop con Docker Compose, o Node.js 22+ para desarrollo local.
- Un **token personal de GitHub** (PAT) con acceso a los repositorios que quieras ver. Consulta [cómo crearlo](docs/github-token.md).

## Ejecutar con Docker Compose

1. Copia `.env.example` a `.env`. Opcionalmente, define `GITHUB_TOKEN` para conectarte sin pegar el token en la interfaz.
2. Desde la raíz del proyecto, crea la carpeta de datos si no existe (`New-Item -ItemType Directory -Force data` en PowerShell, o la carpeta indicada por `DATA_DIR`). Detén el servidor de desarrollo y ejecuta `docker compose up --build -d`.
3. Abre <http://127.0.0.1:8080>. Si no definiste `GITHUB_TOKEN`, pega el token en la pantalla de conexión y crea un espacio para empezar.

Docker y desarrollo local usan la misma carpeta `DATA_DIR` (por defecto, `data` en la raíz); Docker la monta en `/data`. Protege esa carpeta: contiene SQLite y `auth/github/encryption.key`, la clave AES-256-GCM para descifrar el token de GitHub guardado. Conserva la clave junto con SQLite al hacer copias de seguridad. En Linux, la carpeta debe permitir escritura al usuario del contenedor (`node`, UID 1000).

Al actualizar, la API mueve automáticamente la clave antigua de la raíz de `DATA_DIR` a `auth/github/encryption.key` si todavía no existe allí. Si recuperas datos del antiguo volumen `repo-board-data`, detén ambas API y copia la base y su clave antes de iniciar la nueva versión. No borres el volumen antiguo ni sobrescribas una base local que ya tenga datos.

## Desarrollo local

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose stop # si la versión Docker está en marcha
npm install
npm run dev
```

Usa este modo para las pruebas interactivas de los cambios, sin reconstruir imágenes. Vite recarga la web al editarla y la API se reinicia al cambiar su código. Abre <http://127.0.0.1:5173>; la web reenvía `/api` al puerto 3000 y puedes comprobarlo en <http://127.0.0.1:5173/api/health>. Los espacios y ajustes se conservan al alternar porque la base es la misma. Usa **una sola API a la vez**: detén Docker para pasar a desarrollo y usa `Ctrl+C` antes de volver a Docker. El puerto local 3001 se reserva para impedir que los dos modos abran la base a la vez.

Para validar y compilar:

```powershell
npm run typecheck
npm run build
node --experimental-strip-types --test apps\web\test\i18n.test.mjs
```

Para validar cambios de contenedores o del despliegue, detén primero el servidor de desarrollo y comprueba la web y la API con Docker Compose:

```powershell
docker compose up --build -d
docker compose ps
(Invoke-WebRequest http://127.0.0.1:8080/ -UseBasicParsing).StatusCode
Invoke-RestMethod http://127.0.0.1:8080/api/health
```

## Funcionalidad

- Conexión con token personal: se pega una vez en la interfaz (o se define con `GITHUB_TOKEN`); se valida contra GitHub, permanece en la API y se cifra en SQLite.
- Espacios con nombre, descripción, notas internas, repositorios y ajustes independientes. Las instalaciones nuevas empiezan sin espacios; se crean desde la interfaz.
- Repositorios añadidos manualmente o desde una ventana con cuadrícula de los repositorios accesibles con el token.
- Tarjetas de PR de solo lectura con enlace a GitHub, checks y decisiones de revisión; ramas activas y borrado confirmado de ramas obsoletas.
- Búsqueda temporal, plegado persistente, reordenación, silenciamiento por repo, notificaciones del navegador, sonido, modo no molestar y actualizaciones por SSE.
- En el tablero de repositorios, la búsqueda admite términos separados por comas: muestra las coincidencias de cualquiera de ellos e ignora los espacios alrededor.
- Cabecera y pie visibles al desplazarse por el tablero, con un botón en la cabecera para volver al principio.
- Tema claro u oscuro, tamaño de letra e idioma en Personalización, guardados en el navegador; el panel también muestra la versión de la aplicación. El catalán es el predeterminado; también se ofrecen español, inglés, francés, portugués, italiano, alemán, gallego y euskera. Los datos y documentos del usuario no se traducen.
- Enlaces a Jira: en Ajustes → Enlaces a Jira, indica la URL y uno o varios patrones para todos los repositorios del espacio. Sin ambos datos no se muestran enlaces; con el patrón `PROJ`, un ticket `PROJ-15` enlaza a `<URL>/browse/PROJ-15`.
- Polling de un minuto; fallos por repo se registran sin detener la actualización de los siguientes repositorios.

## NotesBoard

El icono lila de la cabecera abre un tablero de notas independiente para el espacio activo. Cada nota tiene título, descripción y contenido Markdown; se guarda en SQLite, no como archivo `.md`. Al eliminar un espacio se eliminan también sus notas.

Las notas empiezan en «Pendiente» y se pueden mover y ordenar arrastrando el borde izquierdo o mediante el teclado. El orden inicial es por fecha de creación y los cambios de prioridad se guardan. Al mover una nota a otra columna, pasa al primer lugar. Las columnas se pueden plegar; «Pendiente» empieza abierta, «En curso» se abre si contiene notas y las demás empiezan plegadas. Al soltar una nota en una columna plegada, esta se abre. La descripción aparece en la tarjeta; pulsa el título para abrir el detalle o el botón de edición para modificarla. El detalle muestra la fecha y el icono del estado bajo el título, y la descripción como cita desplazable antes del contenido.

El botón junto a «Nueva nota» alterna entre las columnas y una lista única. La lista se ordena por defecto por fecha de creación descendente; también permite ordenar por fecha, estado o título en ambos sentidos. El orden de estados sigue las columnas: Pendiente, En curso, Hecho y Descartado. La lista muestra el estado de cada nota y permite abrirla, editarla y cambiar su visibilidad; para moverla o priorizarla se utiliza la vista de columnas.

En la lista, «Seleccionar notas» permite marcar notas individuales o todas las visibles y eliminarlas tras confirmar. También permite exportarlas: una nota se descarga como archivo `.md`, y varias como ZIP con un `.md` independiente para cada una. Los archivos incluyen título, descripción, contenido y metadatos de estado y fechas; exportar no modifica las notas. La selección se limpia al cambiar la búsqueda, la visibilidad o la vista. Si alguna nota seleccionada ha cambiado o ya no existe, no se elimina ninguna; actualiza la lista y vuelve a seleccionarlas.

Las notas terminadas se ocultan siete días después de entrar en «Hecho» o «Descartado». Al ocultarse, pierden su prioridad manual y se intercalan por fecha de creación sin cambiar el orden de las demás. El botón junto a la fecha permite ocultar o mostrar notas de esas columnas; al mostrar una nota, permanece visible hasta que se oculte de nuevo o cambie de estado. El interruptor del ojo permite mostrar las notas ocultas, que están ocultas por defecto al abrir el tablero. La búsqueda incluye título, descripción y contenido de todas las notas, incluso las ocultas; abre las columnas con resultados y cierra las demás. Al limpiar la búsqueda se recupera el estado anterior de las columnas. Ocultar notas no las elimina.

El contenido del formulario es plegable: empieza abierto si la nota contiene Markdown y cerrado en las notas sin contenido. Plegarlo no elimina su contenido. El editor ofrece modo visual y modo Markdown, y puede maximizarse y restaurarse con el botón junto a esos modos. En el modo visual, los botones de bloque aplican párrafos, encabezados y citas. Si el contenido no es compatible con el editor visual, permanece intacto en modo Markdown. El formulario indica los cambios sin guardar y pide confirmación antes de descartarlos; el navegador también avisa al abandonar la página. Los cambios se guardan al pulsar «Guardar»; si otra ventana modifica una nota, la aplicación avisa para evitar sobrescribirla.

## Databoard

Segunda página de la aplicación (icono naranja junto al título «repoboard»), con el mismo espacio activo. A la izquierda se listan las fuentes de datos del espacio; a la derecha se muestra la tabla de la fuente seleccionada (buscable, ordenable, con columnas ocultables y paginada; el orden y las columnas visibles se guardan por fuente).

En «Columnas», arrastra el asa de cada columna o usa las flechas del teclado para cambiar su posición. El orden se guarda por fuente; las columnas nuevas se añaden al final.

Para añadir un documento Markdown, elige «Documento Markdown (.md)» e indica su URL HTTP o HTTPS, incluida una URL de GitHub. Se muestra en el lector del panel y se puede recargar o abrir en otra ventana. Como en la documentación de fuentes, el HTML crudo no se interpreta y las imágenes se sustituyen por su texto alternativo. Los enlaces web anteriores siguen funcionando como antes.

**Fuentes admitidas** (archivos `.csv`, `.json`, `.xml` y `.rss`/`.atom`, hasta 10 MB y 20.000 filas). En «Ubicación del archivo» se acepta:

| Origen | Ejemplos |
| --- | --- |
| GitHub | `https://github.com/owner/repo/blob/main/datos/ventas.csv`, `owner/repo/datos/ventas.csv`, `owner/repo/datos/ventas.csv@dev` (rama) |
| Web | `https://example.com/datos/clientes.json` (el formato sale de la extensión o del tipo de contenido) |
| Local | `C:\datos\ventas.csv`, `file:///C:/datos/ventas.csv`, `./ejemplos/ejemplo-ventas.csv` (relativa a la raíz del proyecto) |

Los archivos de [ejemplos/](ejemplos) (`ejemplo-ventas.csv`, `ejemplo-tareas.json`, `ejemplo-clientes.xml`, `ejemplo-noticias.rss`) sirven de fuentes de prueba. Las rutas locales se leen en el equipo donde corre la API (con Docker, el contenedor).

**Documentación de una fuente.** Si junto al archivo existe otro con el mismo nombre y extensión `.md` (por ejemplo `ventas.md` junto a `ventas.csv`, en la misma ubicación y rama), aparece un icono de información junto al de recarga que abre su contenido en un modal. Se admite Markdown con tablas; el HTML crudo no se interpreta, las imágenes se sustituyen por su texto alternativo y solo se enlazan URLs `http(s)`. Los `.md` de ejemplo están en [ejemplos/](ejemplos).

**Actualización automática.** Mientras una fuente de datos está abierta se vuelve a leer sola. En Ajustes de Databoard (icono junto al nombre del espacio) se define el intervalo general y, por fuente, uno propio o desactivar la actualización. El intervalo se escribe como un número entero de **minutos** entre 1 y 1440; no se admiten unidades ni decimales. Los documentos Markdown se recargan manualmente desde su panel.

| Escribes | Se actualiza |
| --- | --- |
| `1` | cada minuto (mínimo) |
| `5` | cada 5 minutos (por defecto) |
| `15` | cada cuarto de hora |
| `60` | cada hora |
| `120` | cada 2 horas |
| `1440` | una vez al día (máximo) |

Con el campo de una fuente vacío se usa el intervalo general.

La consulta GraphQL del tablero obtiene hasta 100 ramas y 100 PR abiertos por repositorio en cada ciclo. La lista para escoger repositorios pagina hasta 1.000 resultados. La paginación GraphQL y las decisiones pendientes de la sección 8 de la especificación quedan como evolución.

## Aplicación de escritorio

Hay una [aplicación para Windows con Electron](docs/electron.md), con instalador independiente y una opción de desarrollo desde el proyecto.
