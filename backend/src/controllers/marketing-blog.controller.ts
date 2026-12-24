import type { Request, Response } from "express";
import { AppError } from "../errors/app-error";
import type {
  MarketingBlogArticle,
  MarketingBlogPublicationStatus,
  MarketingBlogRevision,
} from "../types/marketing-blog";
import type { MarketingBlogActor } from "../types/marketing-blog-actor";
import { marketingBlogActionLogRepository } from "../repositories/marketing/marketing-blog-action-log.repository";
import { marketingBlogArticleRepository } from "../repositories/marketing/marketing-blog-article.repository";
import { marketingBlogRevisionRepository } from "../repositories/marketing/marketing-blog-revision.repository";
import { marketingBlogAuthzService } from "../services/marketing/marketing-blog-authz.service";
import { marketingBlogIntegrationCredentialService } from "../services/marketing/marketing-blog-integration-credential.service";
import { marketingBlogPublicationService } from "../services/marketing/marketing-blog-publication.service";
import { marketingBlogMediaService } from "../services/marketing/marketing-blog-media.service";
import {
  toMarketingBlogBotArticleView,
  toMarketingBlogBotRevisionIdentityView,
  toMarketingBlogBotRevisionView,
} from "../utils/marketing/marketing-blog-bot-api-projection";
import { normalizeMarketingBlogIdempotencyKey } from "../utils/marketing/marketing-blog-draft-create-digest";

const buildBotDraftCreatePayload = async (
  actor: Extract<MarketingBlogActor, { kind: "credential" }>,
  created: { article: MarketingBlogArticle; revision: MarketingBlogRevision },
) => {
  if (!(await marketingBlogAuthzService.canBotAccessArticle(actor, created.article))) {
    return {
      article: toMarketingBlogBotArticleView(created.article, {
        pendingRevisionId: null,
        publishedRevisionId: null,
      }),
      revision: toMarketingBlogBotRevisionIdentityView(created.revision),
    };
  }
  const views = await marketingBlogAuthzService.buildBotArticleView(created.article, actor);
  const authorizedRevision =
    views.pendingRevision?.id === created.revision.id
      ? views.pendingRevision
      : views.publishedRevision?.id === created.revision.id
        ? views.publishedRevision
        : null;
  let revisionPayload;
  if (authorizedRevision) {
    revisionPayload = toMarketingBlogBotRevisionView(authorizedRevision);
  } else {
    try {
      await marketingBlogAuthzService.assertBotCanViewRevision(actor, created.article, created.revision);
      revisionPayload = toMarketingBlogBotRevisionView(created.revision);
    } catch (error) {
      if (!(error instanceof AppError) || error.statusCode !== 403) {
        throw error;
      }
      revisionPayload = toMarketingBlogBotRevisionIdentityView(created.revision);
    }
  }
  return {
    article: toMarketingBlogBotArticleView(created.article, {
      pendingRevisionId: views.pendingRevisionId,
      publishedRevisionId: views.publishedRevisionId,
    }),
    revision: revisionPayload,
  };
};

const requireActor = (req: Request) => {
  if (!req.marketingBlogActor) {
    throw new AppError(401, "UNAUTHORIZED", "Autenticación requerida.");
  }
  return req.marketingBlogActor;
};

export const marketingBlogController = {
  async listArticles(req: Request, res: Response) {
    const actor = requireActor(req);
    const query = req.validatedQuery as {
      limit?: number;
      offset?: number;
      slugPrefix?: string;
      publicationStatus?: MarketingBlogPublicationStatus;
    };
    if (actor.kind === "credential") {
      const listed = await marketingBlogArticleRepository.listForIntegrationIdentity({
        integrationIdentityId: actor.integrationIdentityId,
        slugPrefix: query.slugPrefix,
        limit: query.limit ?? 20,
        offset: query.offset ?? 0,
      });
      const items = await Promise.all(
        listed.items.map(async (article) => {
          const views = await marketingBlogAuthzService.buildBotArticleView(article, actor);
          return toMarketingBlogBotArticleView(article, {
            pendingRevisionId: views.pendingRevisionId,
            publishedRevisionId: views.publishedRevisionId,
          });
        }),
      );
      res.status(200).json({ data: { items, total: listed.total } });
      return;
    }
    await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
    const listed = await marketingBlogArticleRepository.list({
      slugPrefix: query.slugPrefix,
      publicationStatus: query.publicationStatus,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    });
    res.status(200).json({ data: listed });
  },

  async getCapabilities(req: Request, res: Response) {
    const actor = requireActor(req);
    if (actor.kind !== "user") {
      throw new AppError(403, "FORBIDDEN", "Solo usuarios humanos pueden usar el gestor.");
    }
    await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
    res.status(200).json({
      data: {
        isPublisher: marketingBlogAuthzService.isPublisher(actor.userId),
      },
    });
  },

  async getArticle(req: Request, res: Response) {
    const actor = requireActor(req);
    const { articleId } = req.params as { articleId: string };
    const article = await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);

    if (actor.kind === "credential") {
      const views = await marketingBlogAuthzService.buildBotArticleView(article, actor);
      res.status(200).json({
        data: {
          article: toMarketingBlogBotArticleView(article, {
            pendingRevisionId: views.pendingRevisionId,
            publishedRevisionId: views.publishedRevisionId,
          }),
          pendingRevision: views.pendingRevision
            ? toMarketingBlogBotRevisionView(views.pendingRevision)
            : null,
          publishedRevision: views.publishedRevision
            ? toMarketingBlogBotRevisionView(views.publishedRevision)
            : null,
        },
      });
      return;
    }

    const pendingRevision = article.pendingRevisionId
      ? await marketingBlogRevisionRepository.findById(article.pendingRevisionId)
      : null;
    const publishedRevision = article.publishedRevisionId
      ? await marketingBlogRevisionRepository.findById(article.publishedRevisionId)
      : null;
    res.status(200).json({
      data: {
        article,
        pendingRevision,
        publishedRevision,
      },
    });
  },

  async createDraft(req: Request, res: Response) {
    const actor = requireActor(req);
    if (actor.kind === "credential") {
      await marketingBlogAuthzService.assertBotActor(actor);
    } else {
      await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
    }
    const body = req.body as { slug: string; content: unknown };
    let idempotencyKey: string | undefined;
    try {
      idempotencyKey = normalizeMarketingBlogIdempotencyKey(req.header("Idempotency-Key") ?? undefined);
    } catch {
      throw new AppError(400, "VALIDATION_ERROR", "Idempotency-Key inválida.");
    }
    const created = await marketingBlogPublicationService.createDraftArticle({
      slug: body.slug,
      content: body.content as Parameters<
        typeof marketingBlogPublicationService.createDraftArticle
      >[0]["content"],
      actor,
      idempotencyKey,
    });
    if (actor.kind === "credential") {
      res.status(201).json({
        data: await buildBotDraftCreatePayload(actor, created),
      });
      return;
    }
    res.status(201).json({ data: created });
  },

  async updateDraft(req: Request, res: Response) {
    const actor = requireActor(req);
    const { articleId, revisionId } = req.params as { articleId: string; revisionId: string };
    await marketingBlogAuthzService.assertCanAccessRevision(actor, articleId, revisionId);
    const updated = await marketingBlogPublicationService.updateDraft({
      revisionId,
      content: req.body.content,
      expectedContentSha256: req.body.expectedContentSha256,
      actor,
    });
    if (actor.kind === "credential") {
      res.status(200).json({ data: { revision: toMarketingBlogBotRevisionView(updated) } });
      return;
    }
    res.status(200).json({ data: updated });
  },

  async startDraftAfterPublished(req: Request, res: Response) {
    const actor = requireActor(req);
    const { articleId } = req.params as { articleId: string };
    await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);
    const revision = await marketingBlogPublicationService.startNewDraftAfterPublished({
      articleId,
      content: req.body.content,
      actor,
    });
    if (actor.kind === "credential") {
      const refreshed = await marketingBlogArticleRepository.findById(articleId);
      if (!refreshed) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
      }
      const views = await marketingBlogAuthzService.buildBotArticleView(refreshed, actor);
      res.status(201).json({
        data: {
          article: toMarketingBlogBotArticleView(refreshed, {
            pendingRevisionId: views.pendingRevisionId,
            publishedRevisionId: views.publishedRevisionId,
          }),
          revision: toMarketingBlogBotRevisionView(revision),
        },
      });
      return;
    }
    res.status(201).json({ data: revision });
  },

  async submitReview(req: Request, res: Response) {
    const actor = requireActor(req);
    const { articleId, revisionId } = req.params as { articleId: string; revisionId: string };
    await marketingBlogAuthzService.assertCanAccessRevision(actor, articleId, revisionId);
    const updated = await marketingBlogPublicationService.submitForReview({
      articleId,
      revisionId,
      expectedContentSha256: req.body.expectedContentSha256,
      actor,
    });
    if (actor.kind === "credential") {
      res.status(200).json({ data: { revision: toMarketingBlogBotRevisionView(updated) } });
      return;
    }
    res.status(200).json({ data: updated });
  },

  async requestChanges(req: Request, res: Response) {
    const actor = requireActor(req);
    await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
    const { articleId, revisionId } = req.params as { articleId: string; revisionId: string };
    await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);
    const updated = await marketingBlogPublicationService.requestChanges({
      articleId,
      revisionId,
      expectedContentSha256: req.body.expectedContentSha256,
      reviewer: actor,
      note: req.body.note,
    });
    res.status(200).json({ data: updated });
  },

  async approveAndPublish(req: Request, res: Response) {
    const actor = requireActor(req);
    const publisher = await marketingBlogAuthzService.assertHumanPublisher(actor);
    const { articleId, revisionId } = req.params as { articleId: string; revisionId: string };
    await marketingBlogAuthzService.assertCanAccessArticle(publisher, articleId);
    const published = await marketingBlogPublicationService.approveAndPublishRevision({
      articleId,
      revisionId,
      expectedContentSha256: req.body.expectedContentSha256,
      approver: publisher,
    });
    res.status(200).json({ data: published });
  },

  async unpublish(req: Request, res: Response) {
    const actor = requireActor(req);
    const publisher = await marketingBlogAuthzService.assertHumanPublisher(actor);
    const { articleId } = req.params as { articleId: string };
    await marketingBlogAuthzService.assertCanAccessArticle(publisher, articleId);
    const updated = await marketingBlogPublicationService.unpublishArticle({
      articleId,
      actor: publisher,
    });
    res.status(200).json({ data: updated });
  },

  async archive(req: Request, res: Response) {
    const actor = requireActor(req);
    const publisher = await marketingBlogAuthzService.assertHumanPublisher(actor);
    const { articleId } = req.params as { articleId: string };
    await marketingBlogAuthzService.assertCanAccessArticle(publisher, articleId);
    const updated = await marketingBlogPublicationService.archiveArticle({
      articleId,
      actor: publisher,
    });
    res.status(200).json({ data: updated });
  },

  async getRevision(req: Request, res: Response) {
    const actor = requireActor(req);
    await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
    const { articleId, revisionId } = req.params as { articleId: string; revisionId: string };
    await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);
    const revision = await marketingBlogRevisionRepository.findById(revisionId);
    if (!revision || revision.articleId !== articleId) {
      throw new AppError(404, "NOT_FOUND", "Revisión no encontrada.");
    }
    res.status(200).json({ data: revision });
  },

  async listRevisions(req: Request, res: Response) {
    const actor = requireActor(req);
    await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
    const { articleId } = req.params as { articleId: string };
    await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);
    const query = req.validatedQuery as {
      limit?: number;
      offset?: number;
      workflowStatus?: MarketingBlogRevision["workflowStatus"];
    };
    const revisions = await marketingBlogRevisionRepository.listByArticle(articleId, {
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
      workflowStatus: query.workflowStatus,
    });
    res.status(200).json({ data: revisions });
  },

  async listActionLogs(req: Request, res: Response) {
    const actor = requireActor(req);
    await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
    const { articleId } = req.params as { articleId: string };
    await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);
    const query = req.validatedQuery as { limit?: number; offset?: number };
    const logs = await marketingBlogActionLogRepository.listByArticle(articleId, {
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    });
    res.status(200).json({ data: logs });
  },

  async listCredentials(req: Request, res: Response) {
    const actor = requireActor(req);
    if (actor.kind !== "user") {
      throw new AppError(403, "FORBIDDEN", "Solo usuarios humanos pueden administrar credenciales.");
    }
    const data = await marketingBlogIntegrationCredentialService.list(actor.userId);
    res.status(200).json({ data });
  },

  async createCredential(req: Request, res: Response) {
    const actor = requireActor(req);
    if (actor.kind !== "user") {
      throw new AppError(403, "FORBIDDEN", "Solo usuarios humanos pueden administrar credenciales.");
    }
    const data = await marketingBlogIntegrationCredentialService.create({
      actorUserId: actor.userId,
      name: req.body.name,
      expiresAt: req.body.expiresAt ?? null,
    });
    res.status(201).json({ data });
  },

  async revokeCredential(req: Request, res: Response) {
    const actor = requireActor(req);
    if (actor.kind !== "user") {
      throw new AppError(403, "FORBIDDEN", "Solo usuarios humanos pueden administrar credenciales.");
    }
    await marketingBlogIntegrationCredentialService.revoke({
      actorUserId: actor.userId,
      credentialId: String(req.params.credentialId),
    });
    res.status(204).send();
  },

  async rotateCredential(req: Request, res: Response) {
    const actor = requireActor(req);
    if (actor.kind !== "user") {
      throw new AppError(403, "FORBIDDEN", "Solo usuarios humanos pueden administrar credenciales.");
    }
    const data = await marketingBlogIntegrationCredentialService.rotate({
      actorUserId: actor.userId,
      credentialId: String(req.params.credentialId),
      expiresAt: req.body.expiresAt ?? null,
    });
    res.status(200).json({ data });
  },

  async uploadArticleMedia(req: Request, res: Response) {
    const actor = requireActor(req);
    const { articleId } = req.params as { articleId: string };
    const article = await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);
    if (!article.pendingRevisionId) {
      throw new AppError(409, "MARKETING_BLOG_INVALID_TRANSITION", "No hay un borrador editable.");
    }
    const { revision } = await marketingBlogAuthzService.assertCanAccessRevision(
      actor,
      articleId,
      article.pendingRevisionId,
    );
    if (revision.workflowStatus !== "DRAFT" && revision.workflowStatus !== "CHANGES_REQUESTED") {
      throw new AppError(
        409,
        "MARKETING_BLOG_INVALID_TRANSITION",
        "No hay un borrador editable.",
      );
    }
    const stored = await marketingBlogMediaService.uploadArticleImage({
      articleId,
      dataBase64: String(req.body.dataBase64),
      contentType: req.body.contentType,
    });
    res.status(201).json({ data: stored });
  },
};