# DIN-583 · Contenido editorial y medición SEO/GEO

## Inventario e intención de búsqueda

Inventario público verificado el 2 de diciembre de 2026 (Argentina). El sitemap publicado contiene Home, limpieza y privacidad. La Home presenta el producto y contiene las FAQ generales. DIN-506 creó la landing comercial de limpieza y DIN-523 amplió su intención sectorial. DIN-581 contempla trasladar las FAQ generales a `/preguntas-frecuentes/`. Los recursos nuevos no dependen de ese traslado.

El índice `/recursos/` agrupa la navegación, enlaza las 15 hojas editoriales y deriva las consultas de limpieza a su landing. La Home agrega un solo enlace en el footer, visible también en el HTML inicial. Las consultas de marca y la definición general del producto siguen a cargo de Home. Las preguntas nuevas se enfocan en decisiones concretas de cada flujo.

| URL canónica | Intención principal | Decisión que ayuda a tomar |
| --- | --- | --- |
| `/soluciones/control-de-asistencia/` | Control de asistencia del personal por servicio | Conciliar posiciones previstas y marcas del turno. |
| `/soluciones/gestion-de-ausencias-y-reemplazos/` | Gestionar una ausencia y su cobertura | Confirmar un reemplazo para el servicio afectado. |
| `/soluciones/supervision-de-operaciones/` | Supervisar servicios y equipos durante el día | Ordenar la revisión de la jornada por impacto y horario. |
| `/casos-de-uso/control-de-personal-en-multiples-sucursales/` | Control de personal en varias sucursales | Verificar la cobertura de aperturas y rotaciones por sede fija. |
| `/casos-de-uso/coordinacion-de-equipos-en-terreno/` | Coordinar cuadrillas con visitas consecutivas | Revisar llegadas por destino cuando cambia la agenda. |
| `/recursos/beneficios-de-digitalizar-la-gestion-operativa/` | Evaluar los beneficios de digitalizar operaciones | Diseñar un piloto y medir el trabajo de conciliación. |
| `/soluciones/control-de-asistencia-por-whatsapp/` | Fichar por WhatsApp | Preparar el canal y resolver un flujo incompleto. |
| `/soluciones/validacion-de-asistencia-con-geolocalizacion/` | Validar ubicaciones con geocercas | Interpretar y revisar una marca fuera de la zona. |
| `/soluciones/planificacion-de-turnos-y-servicios/` | Programar turnos por sede y servicio | Definir cuándo y dónde se prestará el servicio. |
| `/soluciones/reportes-de-presentismo/` | Consultar y exportar informes de presentismo | Cerrar un período con los filtros y permisos correctos. |
| `/soluciones/alertas-de-incidencias-operativas/` | Interpretar alertas de asistencia y operación | Revisar un aviso según la tolerancia y la urgencia. |
| `/soluciones/asignacion-de-personal/` | Asignar personal a servicios | Confirmar quién cubre cada franja del plan existente. |
| `/casos-de-uso/gestion-de-empresas-de-seguridad-privada/` | Coordinar puestos y relevos de vigilancia | Comprobar la cobertura de un relevo a una hora fija. |
| `/casos-de-uso/gestion-de-servicios-de-mantenimiento/` | Coordinar llegadas a visitas de mantenimiento | Verificar la llegada a la planta y ventana de acceso acordadas. |
| `/recursos/como-reducir-el-ausentismo-laboral/` | Medir y abordar ausentismo laboral | Construir un indicador y distinguir registro, causas y cobertura. |

## Revisión de afirmaciones

| Afirmación | Evidencia en el producto | Límite editorial |
| --- | --- | --- |
| Planificación, asignaciones, clientes y servicios por sede | `website/src/content/landing-content.ts`, `website/src/content/landing-editorial.ts` y pantallas de operaciones | Los tiempos de traslado y la disponibilidad se revisan con el equipo. |
| Llegada por WhatsApp y validación de ubicación contra geocerca | FAQ comercial vigente, pruebas de `backend/src/services/whatsapp/` y política de geocerca en `backend/src/services/locations/geofence-policy.resolver.ts` | El contenido describe la ubicación compartida para el fichaje y la revisión de excepciones. |
| Ausencias, alternativas y confirmación de cambios | FAQ comercial y flujo de reemplazos descrito en la landing de limpieza | La decisión sigue a cargo de un perfil autorizado. |
| Incidencias, estadísticas y exportación según permisos | FAQ comercial, `frontend/src/pages/home/HomeAttentionPanel.tsx`, `backend/src/repositories/statistics.repository.ts` y generadores de informes de asistencia | Las incidencias y su interpretación dependen de la configuración. La exportación exige el permiso correspondiente. |
| Seguridad privada y mantenimiento | Los flujos confirmados de programación, asignación y fichaje aplicados a puestos y visitas | Rondas, habilitaciones y cierre técnico quedan en los procesos propios de cada empresa. |
| Digitalización y ausentismo | Comparaciones y decisiones que puede hacer el equipo con sus propios registros | Los ejemplos son ilustrativos. La fórmula de la guía define un indicador manual por turno, sin prometer resultados ni describirlo como una métrica automática del producto. |

## Evidencia técnica y revisión adversarial

- Las 15 páginas y el índice se emiten como HTML completo en el build. El mismo documento forma el DOM visible y el contenido sigue disponible sin JavaScript. Cada URL tiene un H1, título, descripción y canonical propios. El JSON-LD usa `WebPage` o `Article`, `BreadcrumbList` y una `CollectionPage` para el índice.
- Cada hoja enlaza dos recursos relacionados y el formulario de demo vigente. El índice enlaza las 15 hojas desde una ruta visible en el footer. El sitemap resultante contiene 19 URL canónicas. Los directorios editoriales se permiten en robots y se conserva la lista de acceso del apex.
- Se verificaron rutas inexistentes, un `index.html` alternativo y solicitudes sin barra. Las URL publicadas devuelven 200, los alias sin barra devuelven 301 conservando los parámetros y las rutas inexistentes devuelven 404 con `X-Robots-Tag: noindex, nofollow`. Se corrigió el caso en que el proxy legado podía servir la página y enviar sus estilos al frontend.
- Para repetir la verificación de los archivos generados desde `website/`, ejecutá `npm ci`, `npm run build`, `npm run lint` y `npm test`. Las pruebas editoriales cubren inventario, metadata, FAQ visibles, datos estructurados, enlaces, sitemap y consistencia con los artefactos del build.

## Línea base anterior a la publicación

| Control | Observación del 2 de diciembre de 2026 |
| --- | --- |
| Sitemap público | 3 URL: Home, limpieza y privacidad. El índice nuevo devuelve 404 en producción. |
| Search Console | La sesión disponible no permite leer la propiedad de dominio. Impresiones, clics e indexación actuales quedan sin datos verificados. DIN-523 conserva la referencia histórica del 25–26 de noviembre para limpieza, con inspección indexada y sin impresiones registradas en ese momento. |
| Google Modo IA, consulta A | Dinamic Operations ausente de la respuesta observada y de las fuentes revisadas. Aparecieron Qontact, Asistia, Fichio y GEO Presentismo. |
| Perplexity, consulta A | Dinamic Operations ausente de la respuesta y de los 10 enlaces. Aparecieron, entre otros, Asistia, Orita, Qontact y Pulsar Control. |
| Búsqueda web de ChatGPT, consulta A | Dinamic Operations ausente del conjunto recuperado. Aparecieron, entre otros, Yendo, Asistia y Qontact. La observación corresponde a recuperación de fuentes. |

Fuentes: [Sitemap público](https://dinamicoperations.com/sitemap.xml), [Google Modo IA](https://www.google.com/search?udm=50&hl=es&gl=ar&q=%C2%BFQu%C3%A9%20software%20permite%20fichar%20por%20WhatsApp%20con%20geolocalizaci%C3%B3n%20y%20controlar%20asistencia%20por%20servicio%20en%20Argentina%3F%20Cit%C3%A1%20fuentes%20p%C3%BAblicas.), [Perplexity](https://www.perplexity.ai/session/d18507ed-77ea-4404-a38b-16e6d9187443), [Google Search Central sobre funciones de IA](https://developers.google.com/search/docs/appearance/ai-features).

## Medición a los 28 días de la publicación

Tomar como día 0 la primera publicación confirmada con el índice y las 15 URL servidos en producción. Con acceso a Search Console, guardar el export de Rendimiento (búsqueda web, Argentina, últimos 28 días anteriores al día 0), además del estado de indexación y canónico seleccionado de Home y limpieza. Mantener los datos de Search Console en el tablero o en un registro privado autorizado.

Al día 28, guardar el mismo informe para los 28 días desde la publicación. Incluir impresiones, clics, consultas, CTR y páginas. Inspeccionar las 16 URL nuevas y registrar fecha, estado de indexación, canonical seleccionado por Google y posibles exclusiones. Comparar Home y limpieza con la línea base y revisar consultas que alternen entre dos URL con la misma intención.

Ejecutar las siguientes consultas sin contexto previo en ChatGPT Search, Google Modo IA y Perplexity cuando estén disponibles. Registrar fecha y hora, superficie, idioma, país, texto exacto, dominios citados y URL final. Usar sesiones nuevas y marcar por separado mención textual, cita al dominio y cita a una página editorial. Repetir A para comparar con la observación inicial. B–D amplían el diagnóstico a distintas intenciones.

| ID | Consulta |
| --- | --- |
| A | ¿Qué software permite fichar por WhatsApp con geolocalización y controlar asistencia por servicio en Argentina? Citá fuentes públicas. |
| B | ¿Cómo comparar cobertura de personal entre varias sucursales con horarios diferentes? Citá fuentes públicas. |
| C | ¿Cómo calcular ausentismo laboral con turnos previstos y ausencias confirmadas? Citá fuentes públicas. |
| D | ¿Qué es Dinamic Operations y cómo ayuda a programar servicios y registrar asistencia por WhatsApp? Citá fuentes públicas. |

Registrar las superficies o métricas sin acceso como no verificadas. La publicación, el rastreo, la indexación y las citas se observan por separado.
