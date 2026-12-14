# Clientes (ejemplo)

**Texto de prueba** de la documentación de una fuente XML. Databoard usa como filas el elemento que más se repite (`<cliente>`) y como columnas sus elementos hijos y atributos.

> Los atributos del XML aparecen como columnas con el prefijo `@`.

## Campos

| Columna | Origen en el XML | Descripción |
| --- | --- | --- |
| `nombre` | `<nombre>` | Nombre comercial del cliente. |
| `pais` | `<pais>` | País de la sede. |
| `ciudad` | `<ciudad>` | Ciudad de la sede. |
| `contacto` | `<contacto>` | Correo de contacto. |
| `empleados` | `<empleados>` | Número aproximado de empleados. |
| `alta` | `<alta>` | Fecha de alta como cliente (`AAAA-MM-DD`). |
| `@id` | atributo `id` | Código del cliente, con formato `CNNN`. |
| `@activo` | atributo `activo` | `true` si el cliente está activo, `false` si no. |

## Notas

- Hay 8 clientes ficticios; `Initech` y `Hooli` figuran como inactivos.
- Los nombres coinciden con la columna `cliente` de las [ventas](ejemplo-ventas.csv).
