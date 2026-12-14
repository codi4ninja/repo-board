# Tareas (ejemplo)

**Texto de prueba** de la documentación de una fuente JSON. El archivo de datos es `ejemplo-tareas.json`: un objeto con la fecha de generación y una lista `tareas`, que Databoard toma como filas.

Los objetos anidados se aplanan con puntos (por ejemplo `responsable.nombre`) y las listas se unen con comas.

## Campos

| Columna | Tipo | Descripción |
| --- | --- | --- |
| `id` | texto | Código de la tarea, con formato `T-NNN`. |
| `titulo` | texto | Resumen de lo que hay que hacer. |
| `estado` | texto | `Pendiente`, `En curso`, `Bloqueado` o `Hecho`. |
| `prioridad` | número | De 1 (más urgente) a 5 (menos urgente). |
| `responsable.nombre` | texto | Persona asignada. Vacío si la tarea no tiene responsable. |
| `responsable.equipo` | texto | Equipo de la persona asignada: Backend, Frontend o Datos. |
| `etiquetas` | lista | Etiquetas de la tarea, separadas por comas. |
| `estimacionHoras` | número | Horas estimadas de trabajo. |
| `vence` | fecha (`AAAA-MM-DD`) | Fecha límite. Vacío si no tiene. |
| `responsable` | — | Aparece vacía en las tareas sin responsable (valor `null` en el JSON). |

## Notas

1. La tarea `T-110` no tiene responsable ni fecha límite: sirve para ver cómo se muestran los valores vacíos.
2. Los datos son ficticios.
