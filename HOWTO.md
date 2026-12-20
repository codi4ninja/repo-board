# Cómo ejecutar Repo Board

Ejecuta los comandos desde la raíz del proyecto. Los ejemplos de preparación son para PowerShell en Windows; los comandos `npm` y `docker compose` también se pueden ejecutar en macOS y Linux.

## Requisitos y preparación

- Para ejecución local o Electron: Node.js 22.12 o posterior y npm.
- Para Docker: Docker con Compose en marcha.
- Opcionalmente, un [token de GitHub](docs/github-token.md); también se puede introducir desde la interfaz.

En Windows, prepara la configuración y las dependencias:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm install
```

En macOS o Linux:

```sh
test -f .env || cp .env.example .env
npm install
```

No sobrescribas `.env` si ya existe. Si quieres, edítalo para definir `GITHUB_TOKEN` y `DATA_DIR`. Mantén el token y el archivo fuera del control de versiones.

**Ejecuta un solo modo a la vez.** La API reserva el puerto 3001 para impedir accesos simultáneos a SQLite. El desarrollo web y Electron también usan los puertos 3000 y 5173. Cierra el modo anterior antes de arrancar otro.

## Desarrollo local: API y web

Para arrancar ambos procesos en una terminal:

```sh
npm run dev
```

Abre <http://127.0.0.1:5173>. La API está en <http://127.0.0.1:3000> y su estado también puede consultarse en <http://127.0.0.1:5173/api/health>. Detén ambos con `Ctrl+C` en esa terminal.

Si prefieres gestionarlos por separado, abre dos terminales en la raíz y ejecuta:

```sh
# Terminal 1: API
npm run dev -w @repo-board/api
```

```sh
# Terminal 2: interfaz
npm run dev -w @repo-board/web
```

Usa `Ctrl+C` en cada terminal para detener el proceso correspondiente. La API se reinicia al cambiar su código y Vite recarga la interfaz.

## Docker Compose

Crea la carpeta indicada por `DATA_DIR` antes de iniciar Docker; por defecto es `data`. En Windows:

```powershell
New-Item -ItemType Directory -Force data
```

En macOS o Linux:

```sh
mkdir -p data
```

Si has cambiado `DATA_DIR`, crea esa carpeta en lugar de `data`. En Linux debe permitir escritura al usuario del contenedor (`node`, UID 1000).

```sh
# Construir y arrancar en segundo plano
docker compose up --build -d

# Estado y logs de ambos servicios
docker compose ps
docker compose logs -f
```

Abre <http://127.0.0.1:8080>; el estado de la API está en <http://127.0.0.1:8080/api/health>. `Ctrl+C` deja de mostrar los logs, pero no detiene los contenedores.

```sh
# Ver logs de un servicio concreto
docker compose logs -f api
docker compose logs -f web

# Detener o reiniciar los servicios
docker compose stop
docker compose start
docker compose restart

# Detener y retirar los contenedores y la red del proyecto
docker compose down
```

`docker compose down` conserva la carpeta de datos montada. Tras cambiar código o dependencias, usa de nuevo `docker compose up --build -d` para reconstruir.

## Electron desde el proyecto

Con los demás modos detenidos:

```sh
npm run desktop
```

El comando compila la API y abre Electron; este inicia y gestiona la API y Vite. Cerrar la ventana solo la oculta: usa **Salir** en el menú del icono de la bandeja para cerrar la aplicación y sus procesos. También puedes interrumpir el comando desde su terminal con `Ctrl+C`.

En este modo se leen `.env` y `DATA_DIR`. La primera ejecución importa la base de origen si aún no existen datos de escritorio. Los cambios posteriores no se sincronizan con los datos de la web o Docker.

## Generar e instalar paquetes de escritorio

Ejecuta cada comando en su plataforma de destino, con Node.js 22.12 o posterior y las dependencias instaladas:

| Plataforma y arquitectura de Node.js | Comando | Resultado |
| --- | --- | --- |
| Windows x64 | `npm run desktop:dist` | Instalador NSIS `.exe` en `dist/windows` |
| macOS x64 o ARM64 | `npm run desktop:dist:mac` | `.dmg` en `dist/macos` |
| Linux x64 o ARM64 | `npm run desktop:dist:linux` | `.AppImage` en `dist/linux` |

Cada comando compila la API y la web antes de empaquetar. El paquete incluye Node.js y las dependencias de producción, pero no `.env` ni los datos del proyecto. Si no se encuentra la licencia de Node.js junto al ejecutable o en su directorio padre, indica su ruta antes de generar:

```powershell
# Windows
$env:NODE_LICENSE = "C:\ruta\a\LICENSE"
```

```sh
# macOS o Linux
export NODE_LICENSE="/ruta/a/LICENSE"
```

En Windows, ejecuta el instalador `.exe` generado y sigue el asistente; después abre Repo Board desde el menú Inicio. El instalador no está firmado y Windows puede mostrar una advertencia. Una vez instalada, la aplicación se actualiza sola desde las releases de GitHub ([detalles](docs/electron.md#actualizaciones)); para desinstalar o instalar a mano otra versión, sal primero desde la bandeja.

En macOS, abre el `.dmg` y sigue las instrucciones de instalación. En Linux, concede permiso de ejecución al `.AppImage` generado y ejecútalo:

```sh
chmod +x "/ruta/al/archivo.AppImage"
"/ruta/al/archivo.AppImage"
```

Los paquetes de macOS y Linux aún no se han validado; macOS puede requerir firma y notarización para distribuir la aplicación. La prueba automatizada del paquete actualmente solo está preparada para Windows.

## Comprobaciones

```sh
npm run typecheck
npm run build
npm run test -w @repo-board/desktop
```

Para probar el paquete de Windows, genera primero el instalador y conserva `dist/windows/win-unpacked`:

```sh
npm run test:packaged -w @repo-board/desktop
```

Las pruebas de escritorio requieren los puertos de la aplicación libres. La prueba empaquetada utiliza datos temporales.

## Datos

Desarrollo local y Docker comparten `DATA_DIR`; Electron mantiene sus propios datos. En Windows, la instalación de Electron usa `%APPDATA%\Repo Board\data`. Para una copia de seguridad, conserva la base SQLite junto con `auth/github/encryption.key`: la clave permite recuperar el token cifrado y debe mantenerse protegida.

Consulta [Electron](docs/electron.md) para más detalles sobre instalación, migración y perfiles.
