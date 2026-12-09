import type { Request, Response } from "express";
import { AppError } from "../errors/app-error";
import { marketingBlogPublicService } from "../services/marketing/marketing-blog-public.service";
import { marketingBlogMediaService } from "../services/marketing/marketing-blog-media.service";
import {
  PUBLIC_MARKETING_BLOG_CACHE_CONTROL,
  PUBLIC_MARKETING_BLOG_NOT_FOUND_CACHE_CONTROL,
  renderMarketingBlogArticlePageHtml,
  renderMarketingBlogListPageHtml,
  resolveMarketingBlogPublicListPage,
} from "../utils/marketing/marketing-blog-public-html";
import { resolveMarketingWebsitePublicOrigin } from "../utils/marketing/marketing-blog-public-origin";
import { normalizeMarketingBlogPagination } from "../utils/marketing/marketing-blog-pagination";
import { MARKETING_BLOG_CSP_NONCE_LOCAL } from "../middleware/marketing-blog-public-security";

const PAGE_SIZE = 10;
const HTML_PAGE_SIZE = 12;

const readBlogCspNonce = (res: Response): string | undefined =>
  typeof res.locals[MARKETING_BLOG_CSP_NONCE_LOCAL] === "string"
    ? res.locals[MARKETING_BLOG_CSP_NONCE_LOCAL]
    : undefined;

const parsePage = (raw: unknown): number => {
  const page = Number(raw ?? 1);
  return Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
};

const setNotFound = (res: Response): void => {
  res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_NOT_FOUND_CACHE_CONTROL);
};

export const marketingBlogPublicController = {
  async listArticlesJson(req: Request, res: Response) {
    const page = parsePage(req.query.page);
    try {
      const { limit, offset } = normalizeMarketingBlogPagination({
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      const data = await marketingBlogPublicService.listPublishedArticles({ limit, offset });
      resolveMarketingBlogPublicListPage({ total: data.total, page, pageSize: PAGE_SIZE });
      res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_CACHE_CONTROL);
      res.status(200).json({
        data: {
          items: data.items.map((item) => ({
            slug: item.slug,
            title: item.title,
            summary: item.summary,
            publishedAt: item.publishedAt,
            publishedContentAt: item.publishedContentAt,
            heroImageObjectKey: item.heroImageObjectKey,
            heroImageAlt: item.heroImageAlt,
          })),
          total: data.total,
          page,
          pageSize: PAGE_SIZE,
        },
      });
    } catch (error) {
      if (error instanceof Error && error.message === "MARKETING_BLOG_PUBLIC_PAGE_OUT_OF_RANGE") {
        setNotFound(res);
        res.status(404).json({ error: { code: "NOT_FOUND", message: "Página no encontrada." } });
        return;
      }
      throw error;
    }
  },

  async getArticleJson(req: Request, res: Response) {
    const slug = String(req.params.slug ?? "");
    try {
      const article = await marketingBlogPublicService.getPublishedArticleBySlug(slug);
      res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_CACHE_CONTROL);
      res.status(200).json({ data: article });
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 404) {
        setNotFound(res);
        res.status(404).json({ error: { code: "NOT_FOUND", message: "Artículo no encontrado." } });
        return;
      }
      throw error;
    }
  },

  async renderListPage(req: Request, res: Response) {
    const page = parsePage(req.query.page);
    const publicOrigin = resolveMarketingWebsitePublicOrigin();
    try {
      const { limit, offset } = normalizeMarketingBlogPagination({
        limit: HTML_PAGE_SIZE,
        offset: (page - 1) * HTML_PAGE_SIZE,
      });
      const data = await marketingBlogPublicService.listPublishedArticles({ limit, offset });
      resolveMarketingBlogPublicListPage({ total: data.total, page, pageSize: HTML_PAGE_SIZE });
      const html = renderMarketingBlogListPageHtml({
        publicOrigin,
        items: data.items,
        total: data.total,
        page,
        pageSize: HTML_PAGE_SIZE,
        buildImageUrl: (objectKey) => marketingBlogMediaService.buildPublicMediaUrl(objectKey),
        cspNonce: readBlogCspNonce(res),
      });
      res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_CACHE_CONTROL);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(200).send(html);
    } catch (error) {
      if (error instanceof Error && error.message === "MARKETING_BLOG_PUBLIC_PAGE_OUT_OF_RANGE") {
        setNotFound(res);
        res.status(404).setHeader("Content-Type", "text/html; charset=utf-8").send(
          "<!doctype html><html lang=\"es\"><head><title>No encontrado</title></head><body><h1>Página no encontrada</h1></body></html>",
        );
        return;
      }
      throw error;
    }
  },

  async renderArticlePage(req: Request, res: Response) {
    const slug = String(req.params.slug ?? "");
    const publicOrigin = resolveMarketingWebsitePublicOrigin();
    try {
      const article = await marketingBlogPublicService.getPublishedArticleBySlug(slug);
      const { items } = await marketingBlogPublicService.listPublishedArticles({
        limit: HTML_PAGE_SIZE,
        offset: 0,
      });
      const articleIndex = items.findIndex((item) => item.slug === article.slug);
      const relatedArticle = items[articleIndex + 1] ?? items[0];
      const imageUrl = article.heroImageObjectKey
        ? marketingBlogMediaService.buildPublicMediaUrl(article.heroImageObjectKey)
        : null;
      const html = renderMarketingBlogArticlePageHtml({
        article,
        publicOrigin,
        imageUrl,
        relatedArticle: relatedArticle?.slug !== article.slug ? relatedArticle : undefined,
        cspNonce: readBlogCspNonce(res),
      });
      res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_CACHE_CONTROL);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(200).send(html);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 404) {
        setNotFound(res);
        res.status(404).setHeader("Content-Type", "text/html; charset=utf-8").send(
          "<!doctype html><html lang=\"es\"><head><title>No encontrado</title></head><body><h1>Artículo no encontrado</h1></body></html>",
        );
        return;
      }
      throw error;
    }
  },

  async renderSitemapXml(_req: Request, res: Response) {
    const xml = await marketingBlogPublicService.renderPublishedSitemapXml();
    res.setHeader("Cache-Control", PUBLIC_MARKETING_BLOG_CACHE_CONTROL);
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.status(200).send(xml);
  },

  async streamPublicMedia(req: Request, res: Response) {
    const objectKey = String(req.query.objectKey ?? "");
    try {
      await marketingBlogMediaService.streamPublicObject({ res, objectKey });
    } catch (error) {
      if (error instanceof AppError) {
        if (error.statusCode === 404) {
          setNotFound(res);
          res.status(404).send();
          return;
        }
        if (error.statusCode === 502) {
          if (!res.headersSent) {
            setNotFound(res);
            res.status(502).send();
          }
          return;
        }
      }
      throw error;
    }
  },
};