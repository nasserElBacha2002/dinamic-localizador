import { randomUUID } from "node:crypto";
import type { Response } from "express";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { marketingBlogRevisionRepository } from "../../repositories/marketing/marketing-blog-revision.repository";
import { getAttachmentStorage, isGcsConfigured } from "../attachments/storage";
import { marketingBlogArticleRepository } from "../../repositories/marketing/marketing-blog-article.repository";
import {
  assertMarketingBlogImageBinary,
  decodeMarketingBlogImageBase64,
  marketingBlogImageExtensionForMime,
} from "../../utils/marketing/marketing-blog-image-validation";
import {
  buildMarketingBlogPublicAssetUrl,
  resolveMarketingWebsitePublicOrigin,
} from "../../utils/marketing/marketing-blog-public-origin";

const MAX_BYTES = 5 * 1024 * 1024;

export const PUBLIC_MARKETING_BLOG_IMAGE_CACHE_CONTROL = "private, no-cache, must-revalidate";
export const PUBLIC_MARKETING_BLOG_NOT_FOUND_CACHE_CONTROL = "no-store";

export const buildMarketingBlogMediaObjectKey = (input: {
  articleId: string;
  contentType: "image/jpeg" | "image/png" | "image/webp";
}): string => {
  const ext = marketingBlogImageExtensionForMime(input.contentType);
  return `${env.GCS_STORAGE_PREFIX}/marketing-blog/${input.articleId}/${randomUUID()}.${ext}`;
};

const assertMarketingBlogObjectKeyScope = (objectKey: string, articleId: string): void => {
  const expectedPrefix = `${env.GCS_STORAGE_PREFIX}/marketing-blog/${articleId}/`;
  if (!objectKey.startsWith(expectedPrefix)) {
    throw new AppError(403, "FORBIDDEN", "La clave de imagen no pertenece al artículo.");
  }
};

const assertImageMetadata = (contentType: string): void => {
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
    throw new AppError(400, "VALIDATION_ERROR", "Tipo de imagen no permitido.");
  }
};

export const marketingBlogMediaService = {
  buildPublicMediaUrl(objectKey: string): string {
    const mediaPath = `/api/public/marketing/blog/media?objectKey=${encodeURIComponent(objectKey)}`;
    return buildMarketingBlogPublicAssetUrl(mediaPath);
  },

  resolvePublicOrigin(): string {
    return resolveMarketingWebsitePublicOrigin();
  },

  async assertHeroObjectReadyForPublication(input: {
    articleId: string;
    heroImageObjectKey: string | null;
  }): Promise<void> {
    const key = input.heroImageObjectKey?.trim();
    if (!key) {
      return;
    }
    assertMarketingBlogObjectKeyScope(key, input.articleId);
    if (!isGcsConfigured()) {
      throw new AppError(503, "STORAGE_UNAVAILABLE", "Almacenamiento no disponible.");
    }
    const storage = getAttachmentStorage();
    const exists = await storage.objectExists({ objectKey: key });
    if (!exists) {
      throw new AppError(400, "VALIDATION_ERROR", "La imagen principal no existe en almacenamiento.");
    }
    const metadata = await storage.getObjectMetadata({ objectKey: key });
    assertImageMetadata(metadata.contentType);
  },

  async assertDraftHeroObjectReferenced(input: {
    articleId: string;
    heroImageObjectKey: string | null;
  }): Promise<void> {
    await marketingBlogMediaService.assertHeroObjectReadyForPublication(input);
  },

  async uploadArticleImage(input: {
    articleId: string;
    dataBase64: string;
    contentType: string;
  }): Promise<{ objectKey: string }> {
    if (!isGcsConfigured()) {
      throw new AppError(503, "STORAGE_UNAVAILABLE", "Almacenamiento no disponible.");
    }
    const article = await marketingBlogArticleRepository.findById(input.articleId);
    if (!article) {
      throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
    }
    if (article.publicationStatus === "ARCHIVED") {
      throw new AppError(409, "MARKETING_BLOG_INVALID_TRANSITION", "Artículo archivado.");
    }
    const body = decodeMarketingBlogImageBase64(input.dataBase64);
    const { contentType } = await assertMarketingBlogImageBinary({
      buffer: body,
      declaredContentType: input.contentType,
      maxBytes: MAX_BYTES,
    });

    const objectKey = buildMarketingBlogMediaObjectKey({
      articleId: input.articleId,
      contentType,
    });
    const storage = getAttachmentStorage();
    await storage.putObject({
      objectKey,
      body,
      contentType,
      ifGenerationMatch: 0,
    });
    return { objectKey };
  },

  assertHeroObjectKeyScope(articleId: string, objectKey: string | null | undefined): void {
    if (!objectKey?.trim()) {
      return;
    }
    assertMarketingBlogObjectKeyScope(objectKey.trim(), articleId);
  },

  async streamPublicObject(input: { res: Response; objectKey: string }): Promise<void> {
    const requestedKey = input.objectKey;
    if (!requestedKey || requestedKey !== requestedKey.trim()) {
      input.res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_NOT_FOUND_CACHE_CONTROL);
      throw new AppError(404, "NOT_FOUND", "Imagen no disponible.");
    }
    const authorized = await marketingBlogRevisionRepository.findPublishedHeroImageObjectKey(
      requestedKey,
    );
    if (!authorized) {
      input.res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_NOT_FOUND_CACHE_CONTROL);
      throw new AppError(404, "NOT_FOUND", "Imagen no disponible.");
    }
    assertMarketingBlogObjectKeyScope(authorized.objectKey, authorized.articleId);
    const storage = getAttachmentStorage();
    const metadata = await storage.getObjectMetadata({ objectKey: authorized.objectKey });
    assertImageMetadata(metadata.contentType);
    const stream = await storage.getObjectStream({ objectKey: authorized.objectKey });
    await new Promise<void>((resolve) => {
      let started = false;
      const failBeforeBody = (): void => {
        if (started || input.res.headersSent) {
          if (!input.res.writableEnded) {
            input.res.destroy();
          }
          resolve();
          return;
        }
        input.res.status(502);
        input.res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_NOT_FOUND_CACHE_CONTROL);
        input.res.end();
        resolve();
      };

      stream.on("error", () => {
        failBeforeBody();
      });
      stream.on("data", (chunk: Buffer) => {
        if (!started) {
          started = true;
          input.res.status(200);
          input.res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_IMAGE_CACHE_CONTROL);
          input.res.setHeader("Content-Type", metadata.contentType);
          input.res.setHeader("X-Content-Type-Options", "nosniff");
          input.res.setHeader("Content-Disposition", "inline");
        }
        input.res.write(chunk);
      });
      stream.on("end", () => {
        if (!started) {
          failBeforeBody();
          return;
        }
        input.res.end();
        resolve();
      });
      stream.resume();
    });
  },
};