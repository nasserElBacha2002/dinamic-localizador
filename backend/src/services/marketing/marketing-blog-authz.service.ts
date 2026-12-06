import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { marketingBlogArticleRepository } from "../../repositories/marketing/marketing-blog-article.repository";
import { marketingBlogIntegrationCredentialRepository } from "../../repositories/marketing/marketing-blog-integration-credential.repository";
import { marketingBlogRevisionRepository } from "../../repositories/marketing/marketing-blog-revision.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type { MarketingBlogArticle, MarketingBlogRevision } from "../../types/marketing-blog";
import type { MarketingBlogActor, MarketingBlogHumanActor } from "../../types/marketing-blog-actor";
import { platformAdminService } from "../companies/platform-admin.service";

const identityMatchesArticle = (
  actor: Extract<MarketingBlogActor, { kind: "credential" }>,
  article: MarketingBlogArticle,
): boolean =>
  Boolean(
    article.createdByIntegrationIdentityId &&
      article.createdByIntegrationIdentityId.toLowerCase() ===
        actor.integrationIdentityId.toLowerCase(),
  );

const revisionAuthoredByIdentity = async (
  revision: MarketingBlogRevision,
  integrationIdentityId: string,
): Promise<boolean> => {
  if (!revision.authorCredentialId) {
    return false;
  }
  const credential = await marketingBlogIntegrationCredentialRepository.findById(
    revision.authorCredentialId,
  );
  return (
    credential?.integrationIdentityId.toLowerCase() === integrationIdentityId.toLowerCase()
  );
};

const revisionAuthoredByActor = async (
  revision: MarketingBlogRevision,
  actor: MarketingBlogActor,
): Promise<boolean> => {
  if (actor.kind === "user") {
    return Boolean(revision.authorUserId && revision.authorUserId === actor.userId);
  }
  return revisionAuthoredByIdentity(revision, actor.integrationIdentityId);
};

const botPendingAuthoredByIdentity = async (
  article: MarketingBlogArticle,
  integrationIdentityId: string,
): Promise<boolean> => {
  if (!article.pendingRevisionId) {
    return true;
  }
  const pending = await marketingBlogRevisionRepository.findById(article.pendingRevisionId);
  return Boolean(pending && (await revisionAuthoredByIdentity(pending, integrationIdentityId)));
};

const botCanAccessArticle = async (
  actor: Extract<MarketingBlogActor, { kind: "credential" }>,
  article: MarketingBlogArticle,
): Promise<boolean> => {
  if (!identityMatchesArticle(actor, article)) {
    if (!article.pendingRevisionId) {
      return false;
    }
    const pending = await marketingBlogRevisionRepository.findById(article.pendingRevisionId);
    return Boolean(pending && (await revisionAuthoredByIdentity(pending, actor.integrationIdentityId)));
  }
  return botPendingAuthoredByIdentity(article, actor.integrationIdentityId);
};

export const marketingBlogAuthzService = {
  async canBotAccessArticle(
    actor: Extract<MarketingBlogActor, { kind: "credential" }>,
    article: MarketingBlogArticle,
  ): Promise<boolean> {
    return botCanAccessArticle(actor, article);
  },

  isPublisher(userId: string): boolean {
    const configured = (
      process.env.MARKETING_BLOG_PUBLISHER_USER_ID?.trim() ||
      env.MARKETING_BLOG_PUBLISHER_USER_ID ||
      ""
    ).trim();
    if (!configured) {
      return false;
    }
    return configured.toLowerCase() === userId.toLowerCase();
  },

  async assertHumanPlatformEditor(actor: MarketingBlogActor): Promise<MarketingBlogHumanActor> {
    if (actor.kind !== "user") {
      throw new AppError(403, "FORBIDDEN", "Solo usuarios humanos pueden realizar esta operación.");
    }
    const user = await userRepository.findById(actor.userId);
    if (!user?.active || !platformAdminService.isPlatformAdmin(user)) {
      throw new AppError(
        403,
        "PLATFORM_ADMIN_REQUIRED",
        "Solo un superadministrador de plataforma puede gestionar el blog.",
      );
    }
    return actor;
  },

  async assertHumanPublisher(actor: MarketingBlogActor): Promise<MarketingBlogHumanActor> {
    const editor = await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
    if (!marketingBlogAuthzService.isPublisher(editor.userId)) {
      throw new AppError(
        403,
        "MARKETING_BLOG_PUBLISHER_REQUIRED",
        "Solo el publicador autorizado puede aprobar o publicar contenido.",
      );
    }
    return editor;
  },

  async assertBotActor(actor: MarketingBlogActor): Promise<MarketingBlogActor> {
    if (actor.kind !== "credential") {
      throw new AppError(403, "FORBIDDEN", "Credencial de integración requerida.");
    }
    return actor;
  },

  async assertCanAccessArticle(actor: MarketingBlogActor, articleId: string): Promise<MarketingBlogArticle> {
    const article = await marketingBlogArticleRepository.findById(articleId);
    if (!article) {
      throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
    }
    if (actor.kind === "user") {
      await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
      return article;
    }
    if (!(await botCanAccessArticle(actor, article))) {
      throw new AppError(403, "FORBIDDEN", "No tiene acceso a este borrador.");
    }
    return article;
  },

  async assertCanMutatePendingRevision(
    actor: MarketingBlogActor,
    article: MarketingBlogArticle,
    revision: MarketingBlogRevision,
  ): Promise<void> {
    if (revision.articleId !== article.id) {
      throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Revisión no encontrada.");
    }
    if (article.pendingRevisionId !== revision.id) {
      throw new AppError(403, "FORBIDDEN", "Solo puede editar la revisión pendiente vigente.");
    }
    if (actor.kind === "user") {
      await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
      return;
    }
    await marketingBlogAuthzService.assertBotActor(actor);
    if (!(await botCanAccessArticle(actor, article))) {
      throw new AppError(403, "FORBIDDEN", "No tiene acceso a este borrador.");
    }
    if (!(await revisionAuthoredByActor(revision, actor))) {
      throw new AppError(403, "FORBIDDEN", "No puede modificar revisiones de otro actor.");
    }
  },

  async assertCanAccessRevision(
    actor: MarketingBlogActor,
    articleId: string,
    revisionId: string,
  ): Promise<{ article: MarketingBlogArticle; revision: MarketingBlogRevision }> {
    const article = await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);
    const revision = await marketingBlogRevisionRepository.findById(revisionId);
    if (!revision || revision.articleId !== article.id) {
      throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Revisión no encontrada.");
    }
    await marketingBlogAuthzService.assertCanMutatePendingRevision(actor, article, revision);
    return { article, revision };
  },

  async assertBotCanViewRevision(
    actor: Extract<MarketingBlogActor, { kind: "credential" }>,
    article: MarketingBlogArticle,
    revision: MarketingBlogRevision,
  ): Promise<void> {
    if (revision.articleId !== article.id) {
      throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Revisión no encontrada.");
    }
    if (
      article.publishedRevisionId === revision.id &&
      identityMatchesArticle(actor, article)
    ) {
      return;
    }
    if (
      article.pendingRevisionId === revision.id &&
      (await revisionAuthoredByIdentity(revision, actor.integrationIdentityId))
    ) {
      return;
    }
    throw new AppError(403, "FORBIDDEN", "No tiene acceso a esta revisión.");
  },

  async buildBotArticleView(
    article: MarketingBlogArticle,
    actor: Extract<MarketingBlogActor, { kind: "credential" }>,
  ): Promise<{
    pendingRevision: MarketingBlogRevision | null;
    publishedRevision: MarketingBlogRevision | null;
    pendingRevisionId: string | null;
    publishedRevisionId: string | null;
  }> {
    const canViewRevision = async (
      revision: MarketingBlogRevision | null,
    ): Promise<MarketingBlogRevision | null> => {
      if (!revision) {
        return null;
      }
      try {
        await marketingBlogAuthzService.assertBotCanViewRevision(actor, article, revision);
        return revision;
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 403) {
          return null;
        }
        throw error;
      }
    };

    const pendingRevision = await canViewRevision(
      article.pendingRevisionId
        ? await marketingBlogRevisionRepository.findById(article.pendingRevisionId)
        : null,
    );
    const publishedRevision = await canViewRevision(
      article.publishedRevisionId
        ? await marketingBlogRevisionRepository.findById(article.publishedRevisionId)
        : null,
    );

    return {
      pendingRevision,
      publishedRevision,
      pendingRevisionId: pendingRevision?.id ?? null,
      publishedRevisionId: publishedRevision?.id ?? null,
    };
  },
};