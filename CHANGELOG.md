# Historial de cambios

## 2.2.0

- El lector Markdown y la documentación de las fuentes muestran diagramas
  Mermaid, incluidos sus colores y etiquetas; si fallan, muestran su código.

## 2.1.0

- La aplicación de escritorio se actualiza sola. Busca nuevas versiones en
  las releases de GitHub al arrancar y cada seis horas, las descarga en
  segundo plano y pregunta si quieres reiniciar para instalarlas; si eliges
  «Más tarde», se instalan al salir. El menú de la bandeja incluye «Buscar
  actualizaciones» y puede desactivarse con `REPO_BOARD_DISABLE_UPDATES=1`.
  Solo está disponible en Windows y Linux (AppImage); la versión web y
  Docker no cambian. Para recibirlas hay que instalar a mano esta versión.
- Al actualizar se conservan los datos y el idioma de la interfaz.
- El instalador de Windows se llama ahora `Repo-Board-Setup-<versión>.exe`,
  con guiones, para poder publicarlo en GitHub.
- Repo Board se distribuye bajo la licencia AGPL 3.0 o posterior, incluida
  también en los paquetes de escritorio.

## 2.0.0

- Conecta varias cuentas de GitHub.com y Bitbucket Cloud y combina sus
  repositorios en un mismo espacio, con sus respectivas credenciales.
- Usa cuentas seleccionables para acceder a archivos privados de GitHub y
  Bitbucket en Databoard.
- En Bitbucket se muestran los PR, CI y ramas disponibles; si no se pueden
  consultar las protecciones, se impide borrar ramas. Un icono naranja en
  lugar del botón de borrado explica el motivo al pasar el cursor, sin ocupar
  espacio con un aviso en la tarjeta.
  Se corrige el error «Invalid pagelen» que impedía actualizar repositorios;
  los PR se recuperan con el tamaño de página predeterminado de Bitbucket.
  Los PR muestran aprobaciones, cambios solicitados o revisión pendiente y
  distinguen los conflictos Git de otros bloqueos de fusión.
- En Bitbucket Cloud puedes usar el correo de Atlassian junto al token o
  conectar solo con el token. Al conectar se distingue entre credenciales
  rechazadas y falta de permisos para leer el perfil.
  Si falla una actualización, se identifica la consulta rechazada y se
  muestra el detalle disponible de Bitbucket para facilitar el diagnóstico.
  La ayuda distingue los permisos de lectura de los necesarios para borrar
  ramas y aclara los derechos que debe tener el usuario en el repositorio.
  En todos los idiomas se documenta el permiso opcional de lectura de
  Pipelines, cuyo detalle todavía no se consulta desde la aplicación.
  Al rechazarse la autenticación, la tarjeta muestra solo el error y oculta
  los datos anteriores hasta que se pueda actualizar de nuevo.
- Las cuentas muestran el usuario y la caducidad disponible en una fila
  compacta, con controles azules y campos de tamaño uniforme. Solo si hay
  varias cuentas aparece un distintivo numerado junto a cada cuenta y en
  sus repositorios, alineado con los demás indicadores.
  Al pasar el cursor sobre el número se muestra el mismo texto que en
  Cuentas, sin la fecha de caducidad.
- Abre la personalización desde el engranaje de la cabecera, que sustituye
  al nombre y al avatar de la cuenta.
- Al añadir una cuenta se puede elegir el proveedor con botones de opción y
  consultar una guía para obtener el token en el idioma de la aplicación.
  El nombre del proveedor aparece como ejemplo en el campo Nombre, sin
  rellenarlo automáticamente ni sustituir el nombre escrito por el usuario.
  La pantalla inicial muestra solo «Conectar», sin controles duplicados.
  El proveedor y su ayuda se eligen dentro del formulario de cuenta.
- Al añadir un repositorio, elige la cuenta con botones de opción. La cuenta
  seleccionada se resalta en verde. Pulsa «Elegir repositorios» para añadir
  uno o varios desde su catálogo. Ya no se admite escribir el nombre a mano.

## 1.2.1

- Cuando una rama tiene varios PR asociados, su estado (en curso, «PR mergeado»
  o «PR cerrado») y la etiqueta «PR abierto» dependen del PR más reciente, no de
  los anteriores. Además, el aviso de un PR cerrado ya no se confunde con el
  merge de otro PR de la misma rama.

## 1.2.0

- La búsqueda del tablero de repositorios admite varios términos separados por
  comas y muestra las coincidencias de cualquiera de ellos. Los espacios
  alrededor de cada término se ignoran.
- Se incluye este historial en la aplicación y en el asistente de instalación
  de Windows.
