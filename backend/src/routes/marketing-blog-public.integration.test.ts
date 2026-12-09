/**
 * DIN-590 Fase 5 — blog público, SEO y medios.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { after, before, it } from "node:test";
import express from "express";
import { asyncHandler } from "../middleware/async-handler";
import { marketingBlogPublicController } from "../controllers/marketing-blog-public.controller";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { resolveIntegrationPlatformAdminEmail } from "../test-helpers/integration-platform-admin";
import { startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { errorHandler } from "../middleware/error-handler";
import { userRepository } from "../repositories/identity/user.repository";
import { marketingBlogHumanActor } from "../types/marketing-blog-actor";
import { marketingBlogPublicationService } from "../services/marketing/marketing-blog-publication.service";
import { marketingBlogPublicApiRouter } from "./marketing-blog-public.routes";
import { marketingBlogPublicPagesRouter } from "./marketing-blog-public-pages.routes";
import {
  InMemoryAttachmentStorage,
  setAttachmentStorageForTests,
  type AttachmentStorage,
} from "../services/attachments/storage";
import { env } from "../config/env";
import {
  buildMarketingBlogMediaObjectKey,
  PUBLIC_MARKETING_BLOG_IMAGE_CACHE_CONTROL,
  PUBLIC_MARKETING_BLOG_NOT_FOUND_CACHE_CONTROL,
} from "../services/marketing/marketing-blog-media.service";
import { getAttachmentStorage } from "../services/attachments/storage";

const MINIMAL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const minimalPngBody = (): Buffer => Buffer.from(MINIMAL_PNG_BASE64, "base64");

class StreamFailureAttachmentStorage extends InMemoryAttachmentStorage {
  failObjectKey: string | null = null;

  constructor(bucketName = "test-marketing-blog") {
    super(bucketName);
  }

  override async getObjectStream(
    input: Parameters<AttachmentStorage["getObjectStream"]>[0],
  ): ReturnType<AttachmentStorage["getObjectStream"]> {
    if (this.failObjectKey && input.objectKey === this.failObjectKey) {
      const broken = new Readable({
        read() {
          this.destroy(new Error("simulated storage read failure"));
        },
      });
      return broken;
    }
    return super.getObjectStream(input);
  }
}

const content = (body: string, heroImageObjectKey: string | null = null) => ({
  title: "Título público",
  summary: "Resumen",
  bodyMarkdown: body,
  heroImageObjectKey,
  heroImageAlt: heroImageObjectKey ? "Alt" : null,
  metaTitle: "Meta título",
  metaDescription: "Meta descripción",
});

describeDatabaseIntegration("marketing blog public routes", () => {
  let baseUrl = "";
  let closeServer: (() => Promise<void>) | null = null;
  let actorUserId = "";

  before(async () => {
    setupUnitTestEnv();
    setAttachmentStorageForTests(new InMemoryAttachmentStorage("test-marketing-blog"));
    await setupDatabaseIntegration();
    const platformAdmin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(platformAdmin?.isPlatformAdmin);
    actorUserId = platformAdmin.id;
    process.env.MARKETING_BLOG_PUBLISHER_USER_ID = actorUserId;
    process.env.MARKETING_WEBSITE_PUBLIC_ORIGIN = "https://dinamicoperations.com";

    const app = express();
    app.use("/blog", marketingBlogPublicPagesRouter);
    app.get("/sitemap-blog.xml", asyncHandler(marketingBlogPublicController.renderSitemapXml));
    app.use("/api/public/marketing/blog", marketingBlogPublicApiRouter);
    app.use(errorHandler);
    const server = await startTestServer(app);
    baseUrl = server.baseUrl;
    closeServer = server.close;
  });

  after(async () => {
    setAttachmentStorageForTests(null);
    if (closeServer) {
      await closeServer();
    }
    await teardownDatabaseIntegration();
  });

  it("draft slug is not publicly accessible", async () => {
    const slug = `draft-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(actorUserId);
    await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("secreto"),
      actor,
    });
    const json = await fetch(`${baseUrl}/api/public/marketing/blog/articles/${slug}`);
    assert.equal(json.status, 404);
    const html = await fetch(`${baseUrl}/blog/${slug}/`);
    assert.equal(html.status, 404);
  });

  it("published article is visible in JSON and HTML without rebuild", async () => {
    const slug = `live-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(actorUserId);
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("v1 visible"),
      actor,
    });
    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    const published = await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });
    assert.equal(published.publicationStatus, "PUBLISHED");

    const jsonRes = await fetch(`${baseUrl}/api/public/marketing/blog/articles/${slug}`);
    assert.equal(jsonRes.status, 200);
    const json = (await jsonRes.json()) as { data: { bodyMarkdown: string } };
    assert.equal(json.data.bodyMarkdown, "v1 visible");
    assert.match(jsonRes.headers.get("cache-control") ?? "", /must-revalidate/);

    const htmlRes = await fetch(`${baseUrl}/blog/${slug}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(
      html,
      new RegExp(
        `<link rel="canonical" href="https://dinamicoperations\\.com/blog/${slug}/"`,
      ),
    );
    assert.match(html, /application\/ld\+json/);
    assert.match(html, /v1 visible/);
    assert.doesNotMatch(
      html,
      /<script(?![^>]*(?:type="application\/ld\+json"|data-dop-gtag|src="https:\/\/www\.googletagmanager\.com"|type="module"[^>]*src="\/marketing\/cookie-consent\.js"))/,
    );
  });

  it("private edit does not change public content until republish", async () => {
    const slug = `edit-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(actorUserId);
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("público"),
      actor,
    });
    let digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });

    const draft = await marketingBlogPublicationService.startNewDraftAfterPublished({
      articleId: article.id,
      content: content("borrador privado"),
      actor,
    });
    digest = draft.contentSha256;
    await marketingBlogPublicationService.updateDraft({
      revisionId: draft.id,
      content: content("borrador privado editado"),
      expectedContentSha256: digest,
      actor,
    });
    // Public body unchanged while only a private pending revision exists.

    const publicJson = await fetch(`${baseUrl}/api/public/marketing/blog/articles/${slug}`);
    assert.equal(publicJson.status, 200);
    const body = (await publicJson.json()) as { data: { bodyMarkdown: string } };
    assert.equal(body.data.bodyMarkdown, "público");
  });

  it("unpublish and archive return 404 publicly", async () => {
    const slug = `off-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(actorUserId);
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("temp"),
      actor,
    });
    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });
    await marketingBlogPublicationService.unpublishArticle({ articleId: article.id, actor });
    const offHtml = await fetch(`${baseUrl}/blog/${slug}/`);
    assert.equal(offHtml.status, 404);
    assert.match(offHtml.headers.get("cache-control") ?? "", /no-store/);
    await marketingBlogPublicationService.archiveArticle({ articleId: article.id, actor });
    assert.equal((await fetch(`${baseUrl}/api/public/marketing/blog/articles/${slug}`)).status, 404);
  });

  it("only published hero images are streamable", async () => {
    const slug = `img-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(actorUserId);
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("sin img"),
      actor,
    });
    const pngBody = minimalPngBody();
    const privateKey = buildMarketingBlogMediaObjectKey({
      articleId: article.id,
      contentType: "image/png",
    });
    await getAttachmentStorage().putObject({
      objectKey: privateKey,
      body: pngBody,
      contentType: "image/png",
    });

    const privateMedia = await fetch(
      `${baseUrl}/api/public/marketing/blog/media?objectKey=${encodeURIComponent(privateKey)}`,
    );
    assert.equal(privateMedia.status, 404);

    let digest = revision.contentSha256;
    const withImage = await marketingBlogPublicationService.updateDraft({
      revisionId: revision.id,
      content: content("con img", privateKey),
      expectedContentSha256: digest,
      actor,
    });
    digest = withImage.contentSha256;
    const submitted = await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: withImage.id,
      expectedContentSha256: digest,
      actor,
    });
    digest = submitted.contentSha256;
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: submitted.id,
      expectedContentSha256: digest,
      approver: actor,
    });

    const publicMedia = await fetch(
      `${baseUrl}/api/public/marketing/blog/media?objectKey=${encodeURIComponent(privateKey)}`,
    );
    assert.equal(publicMedia.status, 200);
    assert.equal(publicMedia.headers.get("content-type"), "image/png");
    assert.equal(publicMedia.headers.get("cache-control"), PUBLIC_MARKETING_BLOG_IMAGE_CACHE_CONTROL);

    const wrongCaseKey =
      privateKey.slice(0, -4) + (privateKey.endsWith(".png") ? ".PNG" : ".png");
    assert.equal(
      (await fetch(
        `${baseUrl}/api/public/marketing/blog/media?objectKey=${encodeURIComponent(wrongCaseKey)}`,
      )).status,
      404,
    );

    assert.equal(
      (await fetch(
        `${baseUrl}/api/public/marketing/blog/media?objectKey=${encodeURIComponent(`${privateKey} `)}`,
      )).status,
      404,
    );

    await marketingBlogPublicationService.unpublishArticle({ articleId: article.id, actor });
    const depublished = await fetch(
      `${baseUrl}/api/public/marketing/blog/media?objectKey=${encodeURIComponent(privateKey)}`,
    );
    assert.equal(depublished.status, 404);
    assert.equal(
      depublished.headers.get("cache-control"),
      PUBLIC_MARKETING_BLOG_NOT_FOUND_CACHE_CONTROL,
    );

    const foreignKey = buildMarketingBlogMediaObjectKey({
      articleId: randomUUID(),
      contentType: "image/png",
    });
    await getAttachmentStorage().putObject({
      objectKey: foreignKey,
      body: pngBody,
      contentType: "image/png",
    });
    assert.equal(
      (await fetch(
        `${baseUrl}/api/public/marketing/blog/media?objectKey=${encodeURIComponent(foreignKey)}`,
      )).status,
      404,
    );
  });

  it("does not expose images referenced only inside markdown body (F113)", async () => {
    const slug = `md-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(actorUserId);
    const pngBody = minimalPngBody();
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("sin hero"),
      actor,
    });
    const hiddenKey = buildMarketingBlogMediaObjectKey({
      articleId: article.id,
      contentType: "image/png",
    });
    await getAttachmentStorage().putObject({
      objectKey: hiddenKey,
      body: pngBody,
      contentType: "image/png",
    });
  let digest = revision.contentSha256;
    const bodyOnly = await marketingBlogPublicationService.updateDraft({
      revisionId: revision.id,
      content: {
        ...content(`texto con ${hiddenKey} embebido`, null),
        heroImageObjectKey: null,
      },
      expectedContentSha256: digest,
      actor,
    });
    digest = bodyOnly.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: bodyOnly.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: bodyOnly.id,
      expectedContentSha256: digest,
      approver: actor,
    });
    assert.equal(
      (await fetch(
        `${baseUrl}/api/public/marketing/blog/media?objectKey=${encodeURIComponent(hiddenKey)}`,
      )).status,
      404,
    );
  });

  it("returns 404 for list page out of range", async () => {
    const res = await fetch(`${baseUrl}/blog/?page=999`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
  });

  it("published sitemap lists live articles with lastmod and drops drafts and unpublished", async () => {
    const liveSlug = `sitemap-live-${randomUUID().slice(0, 8)}`;
    const draftSlug = `sitemap-draft-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(actorUserId);

    const live = await marketingBlogPublicationService.createDraftArticle({
      slug: liveSlug,
      content: content("live"),
      actor,
    });
    let digest = live.revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: live.article.id,
      revisionId: live.revision.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: live.article.id,
      revisionId: live.revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });

    await marketingBlogPublicationService.createDraftArticle({
      slug: draftSlug,
      content: content("draft"),
      actor,
    });

    const xmlRes = await fetch(`${baseUrl}/sitemap-blog.xml`);
    assert.equal(xmlRes.status, 200);
    assert.equal(xmlRes.headers.get("content-type"), "application/xml; charset=utf-8");
    const xml = await xmlRes.text();
    assert.match(xml, new RegExp(`/blog/${liveSlug}/`));
    assert.doesNotMatch(xml, new RegExp(`/blog/${draftSlug}/`));
    assert.match(xml, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);

    await marketingBlogPublicationService.unpublishArticle({
      articleId: live.article.id,
      actor,
    });
    const afterUnpublish = await (await fetch(`${baseUrl}/sitemap-blog.xml`)).text();
    assert.doesNotMatch(afterUnpublish, new RegExp(`/blog/${liveSlug}/`));
  });

  it("sanitizes stored markdown XSS in public article HTML", async () => {
    const slug = `xss-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(actorUserId);
    const malicious = `[x](javascript:alert(1))\n\n![](javascript:alert(1))\n\n# <img onerror=alert(1)>`;
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content(malicious),
      actor,
    });
    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });
    const html = await (await fetch(`${baseUrl}/blog/${slug}/`)).text();
    assert.doesNotMatch(html, /javascript:/);
    assert.doesNotMatch(html, /onerror=/);
    assert.doesNotMatch(
      html,
      /<script(?![^>]*(?:type="application\/ld\+json"|data-dop-gtag|src="https:\/\/www\.googletagmanager\.com"|type="module"[^>]*src="\/marketing\/cookie-consent\.js"))/,
    );
  });

  it("applies nonce-based CSP on blog HTML without unsafe-inline", async () => {
    const res = await fetch(`${baseUrl}/blog/`);
    assert.equal(res.status, 200);
    const csp = res.headers.get("content-security-policy") ?? "";
    assert.match(csp, /'nonce-/);
    assert.doesNotMatch(csp, /unsafe-inline/);
  });

  it("returns 502 when public image stream fails during read", async () => {
    const slug = `stream-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(actorUserId);
    const pngBody = minimalPngBody();
    const storage = new StreamFailureAttachmentStorage("test-marketing-blog-stream");
    setAttachmentStorageForTests(storage);

    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("hero stream"),
      actor,
    });
    const privateKey = buildMarketingBlogMediaObjectKey({
      articleId: article.id,
      contentType: "image/png",
    });
    await storage.putObject({
      objectKey: privateKey,
      body: pngBody,
      contentType: "image/png",
    });
    const withHero = await marketingBlogPublicationService.updateDraft({
      revisionId: revision.id,
      content: content("hero stream", privateKey),
      expectedContentSha256: revision.contentSha256,
      actor,
    });
    const digest = withHero.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: withHero.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: withHero.id,
      expectedContentSha256: digest,
      approver: actor,
    });

    storage.failObjectKey = privateKey;
    const mediaRes = await fetch(
      `${baseUrl}/api/public/marketing/blog/media?objectKey=${encodeURIComponent(privateKey)}`,
    );
    assert.equal(mediaRes.status, 502);

    setAttachmentStorageForTests(new InMemoryAttachmentStorage("test-marketing-blog"));
  });
});