# Enlaces de campaña para LinkedIn

`https://dinamicoperations.com/li/ejemplo` y `https://dinamicoperations.com/li/ejemplo/`
responden 301 a la portada con
`?utm_source=linkedin&utm_medium=paid-social&utm_campaign=lanzamiento_2027&utm_content=ejemplo`.
Publicá la URL de Dinamic Operations directamente en LinkedIn.

Para sumar un enlace, agregá al mapa `linkedin_campaign_query` de `website/nginx.conf`
una clave `~^/li/nuevo-slug/?$` con los cuatro UTM fijos. Usá letras minúsculas,
números y guiones para el slug. Codificá los valores de campaña y contenido para
una URL. El contenedor ignora la query entrante y devuelve 404 para slugs
desconocidos. El nginx del host ya envía estas rutas al contenedor por `location /`.
