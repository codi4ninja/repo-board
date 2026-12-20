# Versionado semántico

Repo Board sigue [SemVer 2.0.0](https://semver.org/lang/es/): `MAJOR.MINOR.PATCH`, por ejemplo `1.2.1`.

La fuente única de la versión es `electron/package.json`; la interfaz y el instalador la leen de ahí. El `package-lock.json` debe coincidir. Las versiones ya distribuidas no se modifican nunca: cualquier cambio posterior, por pequeño que sea, genera una versión nueva.

## Qué número subir

| Número | Cuándo | Ejemplos |
| --- | --- | --- |
| **MAJOR** (`2.0.0`) | Cambios incompatibles: el usuario pierde algo que ya tenía o tiene que actuar para seguir usando la aplicación. | Cambio de esquema de SQLite que impide abrir datos anteriores sin migrar o volver atrás; eliminar una función; cambiar el formato de datos importados, de ajustes o de la clave de cifrado; cambiar la plataforma o los requisitos mínimos de instalación. |
| **MINOR** (`1.3.0`) | Funcionalidad nueva compatible: todo lo anterior sigue funcionando igual. | Una sección, ajuste, evento, formato de fuente de datos o idioma nuevo; una mejora visible del comportamiento existente. |
| **PATCH** (`1.2.1`) | Corrección compatible de un comportamiento erróneo, sin funcionalidad nueva. | Un estado mal calculado, un texto o traducción incorrectos, un fallo de rendimiento o de seguridad sin cambio de uso. |

Criterios:

- Si un cambio mezcla varios niveles, se aplica el **más alto**.
- Al subir un número, los de menor nivel vuelven a `0`: `1.2.1` → `1.3.0` → `2.0.0`.
- Ante la duda entre dos niveles, se elige el mayor y se justifica en la respuesta.
- Los cambios que no afectan al usuario (refactorizaciones, pruebas, formato, documentación interna) no generan versión por sí solos.
- Las dependencias actualizadas solo cuentan si cambian lo que ve o usa el usuario; entonces se clasifican según ese efecto.
- Se mantiene la serie `1.x`; no se usan versiones `0.x`. Las preversiones (`-beta.1`) no se utilizan salvo petición expresa.

## Cómo numerar y registrar los cambios

1. Mientras se trabaja, cada cambio visible se anota en `CHANGELOG.md` bajo `## Sin publicar` (ver `AGENTS.md`). No se toca la versión del paquete.
2. Al preparar una versión, se decide el número según la tabla, partiendo de la última versión distribuida y del contenido de `Sin publicar`.
3. Se actualiza el paquete y el lockfile desde la raíz:

   ```powershell
   npm version <major|minor|patch> -w @repo-board/desktop --no-git-tag-version
   ```

   Comprueba después que en `package-lock.json` solo cambia la línea de versión de `@repo-board/desktop`.
4. En `CHANGELOG.md`, `## Sin publicar` pasa a `## <versión>` (sin la `v`), con las versiones de más reciente a más antigua.
5. Se genera el instalador siguiendo [agent/A1_nuevaVersion.md](agent/A1_nuevaVersion.md). El archivo resultante es `Repo-Board-Setup-<versión>.exe`; nunca se sobrescribe un instalador existente. Para publicarlo en GitHub Releases, que es de donde lo toma el actualizador de Electron, se sigue [agent/A2_publicarRelease.md](agent/A2_publicarRelease.md).
6. No se crean etiquetas, releases ni se publica nada sin petición explícita. Si se crea una etiqueta, es `v<versión>` (por ejemplo, `v1.2.1`).

## Ejemplos del proyecto

| Versión | Cambio | Nivel |
| --- | --- | --- |
| `1.2.0` | La búsqueda admite varios términos separados por comas. | MINOR: funcionalidad nueva compatible. |
| `1.2.1` | Una rama con varios PR muestra el estado del más reciente. | PATCH: corrección compatible. |
