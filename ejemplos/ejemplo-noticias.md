# Noticias (ejemplo)

**Texto de prueba** de la documentación de una fuente RSS. Cada `<item>` del canal es una fila. Los feeds Atom (`<entry>`) funcionan igual.

El canal de ejemplo recoge seis novedades inventadas de Repo Board entre el 5 y el 18 de mayo de 2026.

## Campos

| Columna | Descripción |
| --- | --- |
| `title` | Titular de la novedad. |
| `link` | Dirección de la noticia completa. En los feeds Atom aparece como `link.@href`. |
| `author` | Correo del autor o del equipo que la publica. |
| `category` | Categoría: Producto, Seguridad o Plataforma. |
| `pubDate` | Fecha de publicación en formato RFC 822, por ejemplo `Mon, 18 May 2026 09:00:00 GMT`. |
| `description` | Resumen de una línea. |

## Notas

- Las fechas se muestran como texto, así que al ordenar por `pubDate` el orden es alfabético y no cronológico.
- Los enlaces apuntan a `example.com` y no existen.
