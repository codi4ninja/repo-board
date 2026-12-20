# A1 - Nueva versión de escritorio

## Objetivo

Preparar una nueva versión de Repo Board y generar el instalador Electron de la plataforma actual. Trabaja desde la raíz del proyecto y conserva los instaladores y datos existentes.

## Guion

1. Lee `electron/package.json`, `package-lock.json`, `electron/build.cjs`, `docs/electron.md` y los instaladores existentes en `dist`. Comprueba qué cambios hay desde la última versión distribuida; usa el historial y las etiquetas de Git si están disponibles. Si no hay evidencia suficiente para decidir la versión o existe una versión posterior, consulta al usuario antes de incrementarla. No sobrescribas un instalador existente.
2. Aplica SemVer según [SEMVER.md](../SEMVER.md): **major** para cambios incompatibles, **minor** para funcionalidades compatibles y **patch** para correcciones compatibles. Justifica la elección. La fuente de versión es `electron/package.json`; la interfaz también la utiliza. Actualiza el paquete y el lockfile con `npm version <major|minor|patch> -w @repo-board/desktop --no-git-tag-version`. No crees commits ni etiquetas salvo petición explícita.
   Actualiza `CHANGELOG.md` con los cambios de la nueva versión: renombra la sección `Sin publicar` con el número de versión y revisa que recoja todo lo cambiado desde la última versión distribuida; se incluye en la aplicación y se muestra en el instalador Windows.
3. Comprueba que Node.js es 22.12 o posterior, que su arquitectura corresponde al destino y que su licencia existe junto al ejecutable o en su directorio padre; si no está, configura `NODE_LICENSE` con la ruta de la licencia. Las dependencias deben corresponder al lockfile. No ejecutes instalaciones ni restauraciones innecesarias.
4. Antes de empaquetar, identifica y detén el servidor de desarrollo y los servicios Docker de este proyecto si están activos; no detengas procesos ni contenedores ajenos. Comprueba que los puertos 3000, 3001 y 5173 están libres. Si los ocupa otro servicio, solicita autorización o informa de la validación omitida. Ejecuta las pruebas pertinentes de los cambios y las pruebas de escritorio posibles.
5. Genera en la propia plataforma, nunca mediante compilación cruzada:

   | Plataforma y arquitectura de Node.js | Comando | Resultado |
   | --- | --- | --- |
   | Windows x64 | `npm run desktop:dist` | `dist/windows/Repo-Board-Setup-<versión>.exe` |
   | macOS x64 o ARM64 | `npm run desktop:dist:mac` | `.dmg` en `dist/macos` |
   | Linux x64 o ARM64 | `npm run desktop:dist:linux` | `.AppImage` en `dist/linux` |

   Cada comando compila API e interfaz antes de empaquetar y requiere dependencias de producción instalables en el staging temporal. Los paquetes macOS y Linux no están validados y macOS puede requerir firma y notarización.
6. Comprueba que el instalador generado existe, no está vacío y corresponde a la versión; calcula su SHA-256. En Windows, ejecuta `npm run test:packaged -w @repo-board/desktop` solo con los puertos libres y conserva `dist/windows/win-unpacked` hasta terminar. Verifica los datos aislados y no instales ni alteres perfiles existentes sin autorización. Indica las pruebas omitidas o fallidas, y no presentes un paquete fallido como validado.
7. Tras completar las comprobaciones, inspecciona el directorio de salida y limpia únicamente los restos identificados de la generación actual. En Windows, elimina `dist/windows/win-unpacked` y `dist/windows/builder-debug.yml`. Conserva `latest.yml` y el `.blockmap` del instalador generado: el actualizador los necesita y se suben con la release según [A2_publicarRelease.md](A2_publicarRelease.md), que los limpia al publicar. En macOS y Linux, identifica primero los restos concretos de esa plataforma; no elimines archivos de finalidad desconocida. Conserva todos los instaladores, versiones anteriores, datos y archivos necesarios para la distribución. Si la validación falla o queda pendiente, conserva los archivos necesarios para investigar o repetirla.
8. Actualiza la documentación de instalación si hace referencia a una versión fija. Entrega la ruta, versión, plataforma, hash y resultado de validación. El resultado en `dist` es una distribución local: no publiques ni subas archivos, crees releases ni distribuyas datos o credenciales a terceros sin destino y autorización explícitos; para publicar una release, usa A2 solo si el usuario lo pide. El instalador Windows no está firmado; las instalaciones que incluyen el actualizador buscan nuevas versiones en las releases de GitHub.
