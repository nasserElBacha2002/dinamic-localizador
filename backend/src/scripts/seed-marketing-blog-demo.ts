/**
 * Publica o republica artículos de demo en el blog (borrador → revisión → aprobación).
 * Uso: cd backend && npm run seed:marketing-blog-demo
 */
import { closeDatabase, connectDatabase, getPool } from "../database/connection";
import { marketingBlogArticleRepository } from "../repositories/marketing/marketing-blog-article.repository";
import { marketingBlogPublicationService } from "../services/marketing/marketing-blog-publication.service";
import type { MarketingBlogRevisionContentInput } from "../types/marketing-blog";
import { marketingBlogHumanActor } from "../types/marketing-blog-actor";
import { env } from "../config/env";

const FIELD_TEAMS_BODY = `## Por qué el control en campo es distinto al de una oficina fija

En limpieza, seguridad, mantenimiento o logística, el equipo **no comparte un mismo reloj ni el mismo lugar**. Hay desplazamientos, ventanas de ingreso amplias y supervisores que necesitan evidencia clara sin llamar a cada persona.

Un buen proceso de asistencia en campo tiene que cumplir tres cosas a la vez:

- Ser **rápido para quien marca** (segundos, no formularios).
- Ser **verificable para RRHH y operaciones** (ubicación, hora, operación correcta).
- Dejar **historial auditable** si hay reclamos o diferencias en liquidación.

## Cómo funciona con WhatsApp y geolocalización

Dinamic Operations combina mensajes de WhatsApp con reglas de cada operación. El colaborador sigue un flujo guiado; el sistema valida contra la geocerca configurada y registra el evento en el panel.

### Flujo típico de llegada

1. El colaborador abre la conversación de WhatsApp de la empresa.
2. Envía la acción de **llegada** cuando está en el servicio.
3. Comparte ubicación cuando el flujo lo solicita.
4. Recibe confirmación con hora y estado (a tiempo, tarde, fuera de zona, etc.).

### Qué ve el supervisor en el panel

- Listado por **operación**, **fecha** y **equipo**.
- Detalle de cada registro: hora, ubicación, tolerancias aplicadas.
- Faltantes y llegadas tardías para actuar el mismo día.

## Geocercas, tolerancias y múltiples turnos

No todas las sedes son iguales. Por eso las reglas se definen **por operación**:

| Concepto | Para qué sirve |
| --- | --- |
| Geocerca | Aceptar marcas solo dentro del perímetro del servicio |
| Tolerancia de llegada | No penalizar demoras cortas dentro de lo acordado |
| Ventana de turno | Saber a qué franja pertenece cada marca del día |

Si una persona tiene **más de un turno** o más de una operación en el mismo día, el motor de asistencia elige el contexto válido según hora y ubicación, sin mezclar registros.

## Errores frecuentes (y cómo evitarlos)

- **Marcar antes de llegar:** la geocerca rechaza la marca y el flujo puede pedir reintento en destino.
- **WhatsApp personal sin vincular:** el número debe estar asociado al legajo en el sistema.
- **Supervisor sin operación asignada:** los reportes filtran por permisos; revisá que cada rol vea solo lo que corresponde.

## Buenas prácticas para implementarlo

Comunicá el cambio con anticipación: qué se espera, en qué horario y qué pasa si falla la ubicación. Hacé una semana piloto en **una operación chica**, medí rechazos y ajustá tolerancias antes de escalar.

\`\`\`text
Piloto sugerido (7 días):
Día 1-2 → Capacitación + prueba en sitio
Día 3-5 → Operación real con supervisión cercana
Día 6-7 → Revisión de reportes y ajustes
\`\`\`

## Próximo paso

Si querés ver el flujo con tu operación y tus turnos, [solicitá una demo](/#solicitar-demo). También podés leer más en el [blog](/blog/) sobre presentismo y multisucursal.

Para documentación de producto visitá [dinamicoperations.com](https://dinamicoperations.com/).`;

type DemoArticle = {
  slug: string;
  title: string;
  summary: string;
  bodyMarkdown: string;
  metaTitle: string;
  metaDescription: string;
};

const DEMO_ARTICLES: DemoArticle[] = [
  {
    slug: "control-asistencia-equipos-campo",
    title: "Control de asistencia para equipos en campo",
    summary:
      "Guía práctica para validar llegadas con WhatsApp, geocercas y un panel único de supervisión — sin apps extra para el colaborador.",
    bodyMarkdown: FIELD_TEAMS_BODY,
    metaTitle: "Asistencia en campo con WhatsApp",
    metaDescription:
      "Cómo implementar control de asistencia para equipos en campo con geolocalización, tolerancias por operación y trazabilidad para RRHH.",
  },
  {
    slug: "presentismo-servicios-limpieza",
    title: "Presentismo en servicios de limpieza",
    summary: "Indicadores y alertas para cubrir turnos y reducir huecos en el servicio.",
    bodyMarkdown: `## Presentismo operativo

Un flujo claro reduce reclamos y mejora la cobertura de turnos.

1. Planificación del turno en el panel
2. Confirmación de llegada del equipo
3. Reporte de incidencias al supervisor

\`\`\`text
planificación → llegada → cierre
\`\`\`

[Ver demo](/#solicitar-demo)`,
    metaTitle: "Presentismo en limpieza",
    metaDescription: "Buenas prácticas de presentismo para empresas de servicios.",
  },
  {
    slug: "multiples-sucursales-un-solo-panel",
    title: "Múltiples sucursales en un solo panel",
    summary: "Supervisión centralizada sin perder el detalle por sede.",
    bodyMarkdown: `## Un panel, varias operaciones

Coordiná equipos distribuidos con reportes por servicio, fecha y sede sin perder el detalle operativo.

**Tip:** definí tolerancias y reglas por operación para que la supervisión sea comparable entre sucursales.

[Blog](/blog/)`,
    metaTitle: "Panel multisucursal",
    metaDescription: "Supervisión de asistencia en múltiples ubicaciones.",
  },
];

const resolvePublisherUserId = async (): Promise<string> => {
  const configured = env.MARKETING_BLOG_PUBLISHER_USER_ID?.trim();
  if (configured) {
    return configured;
  }
  const pool = getPool();
  const result = await pool.request().query(`
      SELECT TOP 1 id FROM dbo.users WHERE active = 1 AND is_platform_admin = 1 ORDER BY created_at ASC
    `);
  const id = result.recordset[0]?.id as string | undefined;
  if (!id) {
    throw new Error("No hay superadmin de plataforma. Definí MARKETING_BLOG_PUBLISHER_USER_ID o creá un admin.");
  }
  return id;
};

const submitAndPublish = async (
  actorUserId: string,
  articleId: string,
  revisionId: string,
  initialDigest: string,
): Promise<void> => {
  const actor = marketingBlogHumanActor(actorUserId);
  let digest = initialDigest;
  const submitted = await marketingBlogPublicationService.submitForReview({
    articleId,
    revisionId,
    expectedContentSha256: digest,
    actor,
  });
  digest = submitted.contentSha256;
  await marketingBlogPublicationService.approveAndPublishRevision({
    articleId,
    revisionId: submitted.id,
    expectedContentSha256: digest,
    approver: actor,
  });
};

const upsertAndPublishDemoArticle = async (
  actorUserId: string,
  article: DemoArticle,
): Promise<void> => {
  const actor = marketingBlogHumanActor(actorUserId);
  const content: MarketingBlogRevisionContentInput = {
    title: article.title,
    summary: article.summary,
    bodyMarkdown: article.bodyMarkdown,
    heroImageObjectKey: null,
    heroImageAlt: null,
    metaTitle: article.metaTitle,
    metaDescription: article.metaDescription,
  };

  const existing = await marketingBlogArticleRepository.findBySlug(article.slug);
  if (!existing) {
    const { article: row, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug: article.slug,
      content,
      actor,
    });
    await submitAndPublish(actorUserId, row.id, revision.id, revision.contentSha256);
    console.log(`Publicado: /blog/${article.slug}/`);
    return;
  }

  const draft = await marketingBlogPublicationService.startNewDraftAfterPublished({
    articleId: existing.id,
    content,
    actor,
  });
  await submitAndPublish(actorUserId, existing.id, draft.id, draft.contentSha256);
  console.log(`Republicado: /blog/${article.slug}/`);
};

async function main(): Promise<void> {
  await connectDatabase();
  const publisherId = await resolvePublisherUserId();
  process.env.MARKETING_BLOG_PUBLISHER_USER_ID = publisherId;
  for (const article of DEMO_ARTICLES) {
    await upsertAndPublishDemoArticle(publisherId, article);
  }
}

main()
  .then(async () => {
    await closeDatabase();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await closeDatabase().catch(() => undefined);
    process.exit(1);
  });