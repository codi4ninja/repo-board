# Repo Board para Windows

La aplicación de escritorio utiliza Electron, la API local y la misma interfaz que la versión web. Docker y el desarrollo web siguen disponibles.

## Estado

Se dispone de un instalador Windows x64 por usuario. Incluye Electron, Node.js, la API, sus dependencias y la interfaz compilada: **no necesita Node.js ni el proyecto en el equipo de destino**. El instalador no está firmado y Windows puede advertirlo. No incluye actualizaciones automáticas; para actualizar, sal de la aplicación e instala la nueva versión.

El cierre de la ventana la deja en segundo plano. Desde el icono de la bandeja se puede abrir de nuevo o salir; salir detiene la API. Una segunda ejecución abre la ventana existente. La bandeja muestra un punto rojo mientras existan avisos sin leer en cualquier espacio, y el número aparece al situar el cursor sobre el icono.

## Instalación y datos

Ejecuta el instalador `Repo Board Setup <versión>.exe` en Windows x64 y sigue el asistente. La instalación es por usuario y no requiere administrador. Antes de actualizar o desinstalar, sal desde el menú de la bandeja.

El asistente muestra el historial de cambios, que también se incluye como `resources\CHANGELOG.md` en la carpeta de instalación.

El idioma seleccionado en el instalador se aplica a la interfaz del primer perfil que se inicie después de cada instalación, incluso si ya había otro idioma guardado. Después se puede cambiar en Personalización; los demás perfiles conservan su propio idioma. Los diálogos y menús nativos de escritorio todavía se muestran en español.

Los datos se guardan en `%APPDATA%\Repo Board\data`. Si ya existe la carpeta de datos de una ejecución anterior de Electron, se utiliza sin sobrescribirla. En una instalación nueva se puede seleccionar una carpeta de datos existente o empezar sin datos. La importación copia SQLite, sus archivos de recuperación presentes y la clave de cifrado; no modifica el origen. Si falta la clave, la importación falla.

Para usar un perfil independiente, se puede iniciar el ejecutable con `--user-data-dir=<carpeta>`; sus datos y preferencias se guardarán en esa carpeta.

Las bases de escritorio y de los modos web/Docker son **independientes**: los cambios no se sincronizan. Para recuperar un token guardado, conserva juntos la base y `auth/github/encryption.key`. Quien pueda copiar ambos puede descifrar el token. Las preferencias de `localStorage` del navegador web no se importan. La desinstalación conserva los datos de usuario.

El instalador no incluye el archivo `.env` del proyecto. Si existe `GITHUB_TOKEN` en el entorno de ejecución, la aplicación lo utiliza; en caso contrario se puede conectar desde la interfaz. Las rutas locales relativas nuevas de Databoard se resuelven desde la carpeta Documentos del usuario; las rutas absolutas ya guardadas no se modifican.

La aplicación instalada sirve la interfaz y la API únicamente en `127.0.0.1:5173`, y utiliza el puerto 3001 para impedir el acceso simultáneo a SQLite. Si los puertos están ocupados, muestra un error en lugar de conectarse a otra instancia.

## Desarrollo y generación

Para desarrollar desde el proyecto se necesitan Windows x64, Node.js 22.12 o posterior y las dependencias:

```powershell
npm install
npm run desktop
```

En este modo la API y Vite escuchan en `127.0.0.1:3000` y `127.0.0.1:5173`; el puerto 3001 reserva el acceso a SQLite. Se leen `.env` y `DATA_DIR` del proyecto y se importa automáticamente la base de origen si aún no existen datos de escritorio.

Para generar un paquete, ejecuta el comando correspondiente en la propia plataforma, con Node.js 22.12 o posterior y su licencia disponible:

```powershell
npm run desktop:dist        # Windows x64: dist/windows (instalador NSIS .exe)
npm run desktop:dist:mac    # macOS x64 o ARM64: dist/macos (.dmg)
npm run desktop:dist:linux  # Linux x64 o ARM64: dist/linux (.AppImage)
```

La arquitectura es la del Node.js utilizado. El empaquetado incluye una copia de ese Node.js y crea las dependencias de producción en una carpeta temporal aislada. Si su licencia no está junto al ejecutable o en su directorio padre, indica su ruta mediante la variable de entorno `NODE_LICENSE`. No se incluyen `.env` ni los datos del proyecto. Los paquetes de macOS y Linux no se han validado todavía; macOS puede requerir firma y notarización para su distribución.

Para preparar una versión nueva según SemVer, consulta el [guion de empaquetado](../agent/A1_nuevaVersion.md).

## Validación

```powershell
npm run test -w @repo-board/desktop
npm run test:packaged -w @repo-board/desktop
```

La segunda prueba es para Windows y necesita generar primero el paquete y conservar la carpeta `dist/windows/win-unpacked` hasta terminarla; después puede eliminarse junto con el `.blockmap` y `builder-debug.yml`. Ambas requieren los puertos de la aplicación libres. La prueba empaquetada utiliza datos temporales y comprueba el arranque real, la interfaz y la API; no instala ni modifica los datos existentes. Quedan pendientes la firma digital y la validación del asistente de instalación y la desinstalación en un equipo limpio.
