# Ventas (ejemplo)

Este es un **texto de prueba** para la documentación de una fuente CSV. Databoard la muestra cuando existe un archivo `.md` con el mismo nombre junto al archivo de datos (aquí, `ejemplo-ventas.md` junto a `ejemplo-ventas.csv`).

Contiene 25 pedidos ficticios de equipos de red entre enero y mayo de 2026. El archivo usa `;` como separador y la coma como separador decimal.

## Campos

| Campo | Tipo | Descripción |
| --- | --- | --- |
| `id` | número | Identificador único del pedido. |
| `fecha` | fecha (`AAAA-MM-DD`) | Día en que se registró el pedido. |
| `cliente` | texto | Nombre del cliente. Coincide con el campo `nombre` de [clientes](ejemplo-clientes.xml). |
| `producto` | texto | Producto pedido: Router X200, Switch S48, Firewall F10, Punto de acceso A5 o Cable Cat6 (100 m). |
| `unidades` | número | Unidades pedidas. |
| `precio` | decimal (coma) | Precio unitario en euros, sin impuestos. |
| `total` | decimal (coma) | `unidades × precio`, en euros. |
| `estado` | texto | `Pagado`, `Pendiente` o `Cancelado`. |

## Notas

- Los datos son inventados y solo sirven para probar la tabla.
- Los importes con coma decimal se tratan como texto, por lo que se ordenan alfabéticamente.
- Puedes ordenar por cualquier columna, ocultar columnas y buscar texto libre.
