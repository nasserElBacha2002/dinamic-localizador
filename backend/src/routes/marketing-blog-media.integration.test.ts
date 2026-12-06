/**
 * DIN-590 Fase 5 — HTTP upload de imágenes del blog.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import express from "express";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { resolveIntegrationPlatformAdminEmail } from "../test-helpers/integration-platform-admin";
import { signTestToken, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { userRepository } from "../repositories/identity/user.repository";
import { marketingBlogRouter } from "./marketing-blog.routes";
import { errorHandler } from "../middleware/error-handler";
import { marketingBlogPublicationService } from "../services/marketing/marketing-blog-publication.service";
import { marketingBlogHumanActor } from "../types/marketing-blog-actor";
import {
  InMemoryAttachmentStorage,
  setAttachmentStorageForTests,
} from "../services/attachments/storage";
import { env } from "../config/env";
import { normalizeEmail } from "../utils/password";
import { generateMarketingBlogIntegrationApiKey } from "../utils/marketing/marketing-blog-credential-crypto";
import { marketingBlogIntegrationCredentialRepository } from "../repositories/marketing/marketing-blog-integration-credential.repository";

const MINIMAL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const blogRequest = async (
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string;
    apiKey?: string;
    body?: unknown;
  } = {},
): Promise<{ status: number; body: Record<string, unknown> }> => {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.apiKey) {
    headers["X-Marketing-Blog-Api-Key"] = options.apiKey;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
};

describeDatabaseIntegration("marketing blog media upload HTTP", () => {
  let baseUrl = "";
  let closeServer: (() => Promise<void>) | null = null;
  let platformToken = "";
  let regularUserToken = "";
  let botApiKey = "";
  let botBCredentialApiKey = "";
  let actorUserId = "";

  before(async () => {
    setupUnitTestEnv();
    setAttachmentStorageForTests(new InMemoryAttachmentStorage("test-marketing-blog-upload"));
    await setupDatabaseIntegration();
    const platformAdmin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(platformAdmin?.isPlatformAdmin);
    actorUserId = platformAdmin.id;
    platformToken = signTestToken({
      userId: platformAdmin.id,
      email: platformAdmin.email,
      role: platformAdmin.role,
      tokenVersion: platformAdmin.tokenVersion,
    });

    const owner = await userRepository.findByEmail(normalizeEmail("owner@dinamicsystems.com"));
    assert.ok(owner?.active);
    regularUserToken = signTestToken({
      userId: owner.id,
      email: owner.email,
      role: owner.role,
      tokenVersion: owner.tokenVersion,
    });

    const generated = generateMarketingBlogIntegrationApiKey();
    await marketingBlogIntegrationCredentialRepository.insert({
      name: "media-upload-bot",
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      createdByUserId: actorUserId,
    });
    botApiKey = generated.rawKey;

    const botB = generateMarketingBlogIntegrationApiKey();
    await marketingBlogIntegrationCredentialRepository.insert({
      name: "media-upload-bot-b",
      keyPrefix: botB.keyPrefix,
      keyHash: botB.keyHash,
      createdByUserId: actorUserId,
    });
    botBCredentialApiKey = botB.rawKey;

    const app = express();
    app.use(express.json());
    app.use("/api/platform/marketing/blog", marketingBlogRouter);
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

  it("uploads hero image for editable draft via HTTP", async () => {
    const actor = marketingBlogHumanActor(actorUserId);
    const slug = `upload-${randomUUID().slice(0, 8)}`;
    const { article } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "cuerpo",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
      actor,
    });

    const uploaded = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${article.id}/media`,
      {
        method: "POST",
        token: platformToken,
        body: {
          contentType: "image/png",
          dataBase64: MINIMAL_PNG_BASE64,
        },
      },
    );
    assert.equal(uploaded.status, 201);
    const objectKey = String((uploaded.body.data as { objectKey: string }).objectKey);
    assert.match(objectKey, new RegExp(`^${env.GCS_STORAGE_PREFIX}/marketing-blog/${article.id}/`));
    assert.match(objectKey, /\.png$/);
  });

  it("rejects unauthenticated upload, non-platform user, invalid base64 and truncated PNG", async () => {
    const actor = marketingBlogHumanActor(actorUserId);
    const slug = `reject-${randomUUID().slice(0, 8)}`;
    const { article } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "cuerpo",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
      actor,
    });
    const path = `/api/platform/marketing/blog/articles/${article.id}/media`;
    const body = { contentType: "image/png", dataBase64: MINIMAL_PNG_BASE64 };

    assert.equal((await blogRequest(baseUrl, path, { method: "POST", body })).status, 401);
    assert.equal(
      (await blogRequest(baseUrl, path, { method: "POST", token: regularUserToken, body })).status,
      403,
    );

    const badUpload = await blogRequest(baseUrl, path, {
      method: "POST",
      token: platformToken,
      body: { contentType: "image/png", dataBase64: "@@@" },
    });
    assert.equal(badUpload.status, 400);

    const truncated = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]).toString("base64");
    const truncatedUpload = await blogRequest(baseUrl, path, {
      method: "POST",
      token: platformToken,
      body: { contentType: "image/png", dataBase64: truncated },
    });
    assert.equal(truncatedUpload.status, 400);
  });

  it("rejects foreign article scope on draft update", async () => {
    const actor = marketingBlogHumanActor(actorUserId);
    const slug = `scope-${randomUUID().slice(0, 8)}`;
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "cuerpo",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
      actor,
    });

    const otherArticleId = randomUUID();
    const foreignKey = `${env.GCS_STORAGE_PREFIX}/marketing-blog/${otherArticleId}/hack.png`;
    await assert.rejects(
      marketingBlogPublicationService.updateDraft({
        revisionId: revision.id,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "cuerpo",
          heroImageObjectKey: foreignKey,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
        expectedContentSha256: revision.contentSha256,
        actor,
      }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        return true;
      },
    );
  });

  it("rejects upload when article has no editable pending revision", async () => {
    const actor = marketingBlogHumanActor(actorUserId);
    const slug = `locked-${randomUUID().slice(0, 8)}`;
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "cuerpo",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
      actor,
    });
    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });

    const locked = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${article.id}/media`,
      {
        method: "POST",
        token: platformToken,
        body: { contentType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      },
    );
    assert.equal(locked.status, 409);
  });

  it("allows bot upload on its draft and rejects foreign bot article", async () => {
    const content = {
      title: "T",
      summary: null,
      bodyMarkdown: "cuerpo",
      heroImageObjectKey: null,
      heroImageAlt: null,
      metaTitle: null,
      metaDescription: null,
    };
    const slugA = `bot-a-${randomUUID().slice(0, 8)}`;
    const slugB = `bot-b-${randomUUID().slice(0, 8)}`;
    const createdA = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: { slug: slugA, content },
    });
    assert.equal(createdA.status, 201);
    const articleAId = String((createdA.body.data as { article: { id: string } }).article.id);

    const createdB = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botBCredentialApiKey,
      body: { slug: slugB, content },
    });
    assert.equal(createdB.status, 201);
    const articleBId = String((createdB.body.data as { article: { id: string } }).article.id);

    const ownUpload = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleAId}/media`,
      {
        method: "POST",
        apiKey: botApiKey,
        body: { contentType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      },
    );
    assert.equal(ownUpload.status, 201);

    const foreignUpload = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleBId}/media`,
      {
        method: "POST",
        apiKey: botApiKey,
        body: { contentType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      },
    );
    assert.equal(foreignUpload.status, 403);
  });

  it("rejects corrupt PNG bytes that pass magic header check", async () => {
    const actor = marketingBlogHumanActor(actorUserId);
    const slug = `corrupt-${randomUUID().slice(0, 8)}`;
    const { article } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "cuerpo",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
      actor,
    });
    const corrupt = Buffer.from(MINIMAL_PNG_BASE64, "base64").subarray(0, 32);
    const corruptUpload = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${article.id}/media`,
      {
        method: "POST",
        token: platformToken,
        body: { contentType: "image/png", dataBase64: corrupt.toString("base64") },
      },
    );
    assert.equal(corruptUpload.status, 400);
  });
});