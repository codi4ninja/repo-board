# A2 - Publicar una release de escritorio

## Objetivo

Publicar en GitHub Releases la versión de escritorio ya generada con [A1_nuevaVersion.md](A1_nuevaVersion.md), para que las instalaciones de Electron la detecten, descarguen y ofrezcan instalarla. Trabaja desde la raíz del proyecto.

El actualizador de la aplicación (`electron/updater.cjs`) consulta la última release **publicada** de `codi4ninja/repo-board`: ignora borradores y preversiones. Lee `latest.yml`, descarga el instalador que este indica y comprueba su SHA-512. Solo se actualizan las versiones que ya incluyen el actualizador; quien tenga una anterior debe instalar a mano una vez.

## Reglas

- Solo se ejecuta si el usuario pide expresamente publicar. No hagas `push`, etiquetas ni releases por iniciativa propia.
- No cambies la versión ni `CHANGELOG.md`: eso es de A1. Si falta algo, vuelve a A1.
- Una release publicada no se modifica ni se sobrescribe: ni sus archivos ni su etiqueta. Si hay un error, se corrige con una versión nueva (PATCH) según [SEMVER.md](../SEMVER.md). Si todavía es un borrador, puede rehacerse.
- No añadas atribuciones a Copilot ni a ninguna IA en notas, etiquetas o metadatos, ni cambies `user.name` o `user.email`.
- No incluyas `.env`, datos, claves ni credenciales. Los tokens de GitHub no se guardan en el proyecto.

## Guion

1. **Estado del repositorio.** Lee la versión de `electron/package.json` (`<v>`). Comprueba que:
   - `git status` está limpio y el commit de la versión ya está en `origin/main` (`git fetch` y `git status -sb`);
   - `CHANGELOG.md` tiene una sección `## <v>` y no queda contenido en `Sin publicar` que pertenezca a esta versión;
   - no existe la etiqueta `v<v>` ni una release con ese nombre (`git ls-remote --tags origin`).
   Si algo falla, detente e informa.
2. **Archivos a publicar.** Comprueba que existen en `dist/windows` y corresponden a `<v>`:
   - `Repo-Board-Setup-<v>.exe`
   - `Repo-Board-Setup-<v>.exe.blockmap`
   - `latest.yml`

   Abre `latest.yml`: `version`, `path` y `files[0].url` deben coincidir con `<v>` y con el nombre exacto del instalador, y `size` y `sha512` con el archivo real:

   ```powershell
   node -e "const c=require('crypto'),f=require('fs'),p=process.argv[1];console.log(f.statSync(p).size,c.createHash('sha512').update(f.readFileSync(p)).digest('base64'))" "dist\windows\Repo-Board-Setup-<v>.exe"
   ```

   Imprime el tamaño y el SHA-512 en base64, que deben ser iguales a `size` y `sha512` de `latest.yml`. El instalador debe haberse generado después de añadir el actualizador y con el mismo código que el commit publicado: ante la duda, vuelve a generarlo con A1.

   En Linux, los equivalentes son `Repo-Board-<v>-<arquitectura>.AppImage` y `latest-linux.yml`. macOS no recibe actualizaciones automáticas hasta que se firme y notarice.
3. **Notas.** Crea un archivo temporal fuera del repositorio con el contenido de la sección `## <v>` de `CHANGELOG.md`, sin el encabezado, y úsalo como notas de la release.
4. **Crear la release como borrador.** El nombre de cada archivo subido debe ser exactamente el de `latest.yml`: GitHub sustituye los espacios por puntos, y por eso el instalador se genera con guiones.

   Con la CLI de GitHub (`gh`, autenticada con `gh auth login`):

   ```powershell
   gh release create v<v> --repo codi4ninja/repo-board --target (git rev-parse HEAD) `
     --title "Repo Board <v>" --notes-file <notas.md> --draft `
     "dist\windows\Repo-Board-Setup-<v>.exe" "dist\windows\Repo-Board-Setup-<v>.exe.blockmap" "dist\windows\latest.yml"
   ```

   Sin `gh`, hazlo desde <https://github.com/codi4ninja/repo-board/releases/new>: crea la etiqueta `v<v>` sobre `main`, pon el título «Repo Board <v>», pega las notas, adjunta los tres archivos y guarda como borrador. Indica al usuario qué debe hacer si no puedes hacerlo tú.
5. **Comprobar el borrador.** Verifica que los tres archivos aparecen con su nombre exacto y que el tamaño del instalador coincide. Si hay un error, borra el borrador y repite desde el paso 4.
6. **Publicar.** Confirma con el usuario si no lo ha indicado ya, y publica: `gh release edit v<v> --repo codi4ninja/repo-board --draft=false --latest`, o el botón **Publish release** de la web. No marques la release como preversión.
7. **Verificar la publicación.** Comprueba que la release es la última y que el actualizador podrá leerla:

   ```powershell
   Invoke-WebRequest "https://github.com/codi4ninja/repo-board/releases/latest/download/latest.yml" -UseBasicParsing | Select-Object -ExpandProperty Content
   ```

   Debe devolver el `latest.yml` de `<v>`. Descarga el instalador desde la release y comprueba que su SHA-512 coincide con `latest.yml`. Si hay una instalación anterior con actualizador, el menú **Buscar actualizaciones** de la bandeja es la prueba final; no instales ni alteres perfiles existentes sin autorización.
8. **Limpiar.** Una vez publicada, elimina de `dist/windows` los restos de generación: `win-unpacked`, `builder-debug.yml`, `latest.yml` y el `.blockmap`. Conserva el instalador y las versiones anteriores. Si la publicación falla o queda pendiente, conserva todo.
9. **Informar.** Entrega la URL de la release, la versión, los nombres y el hash del instalador y lo comprobado. Recuerda que el instalador no está firmado, por lo que Windows puede mostrar un aviso al instalarlo a mano, y que la integridad de las actualizaciones automáticas depende del SHA-512 de `latest.yml`, publicado en la misma release.
