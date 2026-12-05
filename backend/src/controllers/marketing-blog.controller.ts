import type { Request, Response } from "express";
import { AppError } from "../errors/app-error";
import { marketingBlogActionLogRepository } from "../repositories/marketing/marketing-blog-action-log.repository";
import { marketingBlogArticleRepository } from "../repositories/marketing/marketing-blog-article.repository";
import { marketingBlogRevisionRepository } from "../repositories/marketing/marketing-blog-revision.repository";
import { marketingBlogAuthzService } from "../services/marketing/marketing-blog-authz.service";
import { marketingBlogIntegrationCredentialService } from "../services/marketing/marketing-blog-integration-credential.service";
import { marketingBlogPublicationService } from "../services/marketing/marketing-blog-publication.service";
import {
  toMarketingBlogBotArticleView,
  toMarketingBlogBotRevisionView,
} from "../utils/marketing/marketing-blog-bot-api-projection";
import { normalizeMarketingBlogIdempotencyKey } from "../utils/marketing/marketing-blog-draft-create-digest";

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
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    });
    res.status(200).json({ data: listed });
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
        data: {
          article: toMarketingBlogBotArticleView(created.article, {
            pendingRevisionId: created.revision.id,
            publishedRevisionId: created.article.publishedRevisionId,
          }),
          revision: toMarketingBlogBotRevisionView(created.revision),
        },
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
    const article = await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);
    const revision = await marketingBlogPublicationService.startNewDraftAfterPublished({
      articleId,
      content: req.body.content,
      actor,
    });
    if (actor.kind === "credential") {
      const views = await marketingBlogAuthzService.buildBotArticleView(article, actor);
      res.status(201).json({
        data: {
          article: toMarketingBlogBotArticleView(article, {
            pendingRevisionId: revision.id,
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

  async listActionLogs(req: Request, res: Response) {
    const actor = requireActor(req);
    await marketingBlogAuthzService.assertHumanPlatformEditor(actor);
    const { articleId } = req.params as { articleId: string };
    await marketingBlogAuthzService.assertCanAccessArticle(actor, articleId);
    const logs = await marketingBlogActionLogRepository.listByArticle(articleId, {
      limit: 50,
      offset: 0,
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
};