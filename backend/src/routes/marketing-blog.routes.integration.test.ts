/**
 * DIN-590 Fase 3 — marketing blog API authz.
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
import { marketingBlogIntegrationCredentialRepository } from "../repositories/marketing/marketing-blog-integration-credential.repository";
import { marketingBlogIntegrationCredentialService } from "../services/marketing/marketing-blog-integration-credential.service";
import { generateMarketingBlogIntegrationApiKey } from "../utils/marketing/marketing-blog-credential-crypto";
import { getPool } from "../database/connection";
import { marketingBlogArticleRepository } from "../repositories/marketing/marketing-blog-article.repository";
import { marketingBlogRevisionRepository } from "../repositories/marketing/marketing-blog-revision.repository";
import sql from "mssql";
import { hashPassword, normalizeEmail } from "../utils/password";

const blogRequest = async (
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string;
    apiKey?: string;
    body?: unknown;
    idempotencyKey?: string;
  } = {},
): Promise<{ status: number; body: Record<string, unknown> }> => {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.apiKey) {
    headers["X-Marketing-Blog-Api-Key"] = options.apiKey;
  }
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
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

describeDatabaseIntegration("marketing blog routes", () => {
  let baseUrl = "";
  let closeServer: (() => Promise<void>) | null = null;
  let platformAdminId = "";
  let platformToken = "";
  let publisherToken = "";
  let nonPublisherAdminToken = "";
  let regularUserToken = "";
  let botApiKey = "";
  let botACredentialId = "";
  let botBCredentialId = "";
  let botBApiKey = "";

  before(async () => {
    setupUnitTestEnv();
    await setupDatabaseIntegration();
    const platformAdmin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(platformAdmin?.isPlatformAdmin);
    platformAdminId = platformAdmin.id;
    process.env.MARKETING_BLOG_PUBLISHER_USER_ID = platformAdminId;
    platformToken = signTestToken({
      userId: platformAdminId,
      email: platformAdmin.email,
      role: platformAdmin.role,
      tokenVersion: platformAdmin.tokenVersion,
    });
    publisherToken = platformToken;

    const generated = generateMarketingBlogIntegrationApiKey();
    const botACred = await marketingBlogIntegrationCredentialRepository.insert({
      name: "integration-bot",
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      createdByUserId: platformAdminId,
    });
    botApiKey = generated.rawKey;
    botACredentialId = botACred.id;

    const pool = getPool();
    const nopubEmail = normalizeEmail(`din590-nopub-${randomUUID().slice(0, 8)}@dinamic.test`);
    const nopubPassword = "ci-test-password-123";
    const nopubHash = await hashPassword(nopubPassword);
    const nopubCreated = await pool
      .request()
      .input("name", sql.NVarChar(150), "DIN590 Non Publisher Admin")
      .input("email", sql.NVarChar(255), nopubEmail)
      .input("passwordHash", sql.NVarChar(255), nopubHash)
      .query(`
        INSERT INTO users (name, email, password_hash, role, active, is_platform_admin)
        OUTPUT INSERTED.id, INSERTED.email, INSERTED.role, INSERTED.token_version AS tokenVersion
        VALUES (@name, @email, @passwordHash, N'ADMIN', 1, 1)
      `);
    const nopubRow = nopubCreated.recordset[0] as {
      id: string;
      email: string;
      role: string;
      tokenVersion: number;
    };
    nonPublisherAdminToken = signTestToken({
      userId: String(nopubRow.id),
      email: String(nopubRow.email),
      role: nopubRow.role as "ADMIN",
      tokenVersion: Number(nopubRow.tokenVersion),
    });

    const owner = await userRepository.findByEmail(normalizeEmail("owner@dinamicsystems.com"));
    assert.ok(owner?.active);
    regularUserToken = signTestToken({
      userId: owner.id,
      email: owner.email,
      role: owner.role,
      tokenVersion: owner.tokenVersion,
    });

    const botB = generateMarketingBlogIntegrationApiKey();
    const botBCred = await marketingBlogIntegrationCredentialRepository.insert({
      name: "integration-bot-b",
      keyPrefix: botB.keyPrefix,
      keyHash: botB.keyHash,
      createdByUserId: platformAdminId,
    });
    botBApiKey = botB.rawKey;
    botBCredentialId = botBCred.id;

    const app = express();
    app.use(express.json());
    app.use("/api/platform/marketing/blog", marketingBlogRouter);
    app.use(errorHandler);
    const server = await startTestServer(app);
    baseUrl = server.baseUrl;
    closeServer = server.close;
  });

  after(async () => {
    try {
      await closeServer?.();
    } finally {
      await teardownDatabaseIntegration();
    }
  });

  it("creates and updates a draft with a valid bot credential", async () => {
    const slug = `api-bot-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "bot-draft",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(created.status, 201);
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const createdDigest = String(
      (created.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );
    const updated = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/draft`,
      {
        method: "PATCH",
        apiKey: botApiKey,
        body: {
          expectedContentSha256: createdDigest,
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "bot-draft-edited",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(updated.status, 200);
    const updatedDigest = String(
      (updated.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );

    const submit = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/submit-review`,
      {
        method: "POST",
        apiKey: botApiKey,
        body: { expectedContentSha256: updatedDigest },
      },
    );
    assert.equal(submit.status, 200);
  });

  it("rejects invalid bot credentials and bot publish attempts", async () => {
    const slug = `api-deny-${randomUUID().slice(0, 8)}`;
    const invalid = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: "mblog_dead_beef",
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "x",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(invalid.status, 401);

    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "x",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(created.status, 201);
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const digest = String((created.body.data as { revision: { contentSha256: string } }).revision.contentSha256);

    const deniedPublish = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/approve-publish`,
      {
        method: "POST",
        apiKey: botApiKey,
        body: { expectedContentSha256: digest },
      },
    );
    assert.equal(deniedPublish.status, 403);
  });

  it("allows only the configured publisher human to approve and publish", async () => {
    const slugDenied = `api-nopub-${randomUUID().slice(0, 8)}`;
    const createdDenied = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      token: nonPublisherAdminToken,
      body: {
        slug: slugDenied,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "x",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(createdDenied.status, 201);
    const deniedArticleId = String(
      (createdDenied.body.data as { article: { id: string } }).article.id,
    );
    const deniedRevisionId = String(
      (createdDenied.body.data as { revision: { id: string } }).revision.id,
    );
    const deniedDigest = String(
      (createdDenied.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${deniedArticleId}/revisions/${deniedRevisionId}/submit-review`,
      {
        method: "POST",
        token: nonPublisherAdminToken,
        body: { expectedContentSha256: deniedDigest },
      },
    );
    const denied = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${deniedArticleId}/revisions/${deniedRevisionId}/approve-publish`,
      {
        method: "POST",
        token: nonPublisherAdminToken,
        body: { expectedContentSha256: deniedDigest },
      },
    );
    assert.equal(
      (denied.body.error as { code?: string })?.code,
      "MARKETING_BLOG_PUBLISHER_REQUIRED",
    );

    const slug = `api-pub-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      token: publisherToken,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "live",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(created.status, 201);
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const digest = String((created.body.data as { revision: { contentSha256: string } }).revision.contentSha256);
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/submit-review`,
      {
        method: "POST",
        token: publisherToken,
        body: { expectedContentSha256: digest },
      },
    );
    const published = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/approve-publish`,
      {
        method: "POST",
        token: publisherToken,
        body: { expectedContentSha256: digest },
      },
    );
    assert.equal(published.status, 200);
    void marketingBlogIntegrationCredentialService;
  });

  it("rejects revoked and expired bot credentials", async () => {
    const expiredGen = generateMarketingBlogIntegrationApiKey();
    await marketingBlogIntegrationCredentialRepository.insert({
      name: "expired-bot",
      keyPrefix: expiredGen.keyPrefix,
      keyHash: expiredGen.keyHash,
      createdByUserId: platformAdminId,
      expiresAt: new Date("2000-01-01T00:00:00.000Z"),
    });
    const expired = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: expiredGen.rawKey,
      body: {
        slug: `api-exp-${randomUUID().slice(0, 8)}`,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "x",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(expired.status, 401);

    const revokedGen = generateMarketingBlogIntegrationApiKey();
    const revokedRow = await marketingBlogIntegrationCredentialRepository.insert({
      name: "revoked-bot",
      keyPrefix: revokedGen.keyPrefix,
      keyHash: revokedGen.keyHash,
      createdByUserId: platformAdminId,
    });
    await marketingBlogIntegrationCredentialRepository.revoke(revokedRow.id);
    const revoked = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: revokedGen.rawKey,
      body: {
        slug: `api-rev-${randomUUID().slice(0, 8)}`,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "x",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(revoked.status, 401);
  });

  it("deduplicates draft creation with Idempotency-Key", async () => {
    const slug = `api-idem-${randomUUID().slice(0, 8)}`;
    const idempotencyKey = `idem-${randomUUID()}`;
    const body = {
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "idem-body",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
    };
    const first = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body,
    });
    const second = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body,
    });
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    const firstArticleId = String(
      (first.body.data as { article: { id: string } }).article.id,
    );
    const secondArticleId = String(
      (second.body.data as { article: { id: string } }).article.id,
    );
    assert.equal(firstArticleId, secondArticleId);
  });

  it("rejects bot access to another bot draft (IDOR)", async () => {
    const slug = `api-idor-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "secret",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(created.status, 201);
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const idorDigest = String(
      (created.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );

    const deniedGet = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}`,
      { apiKey: botBApiKey },
    );
    assert.equal(deniedGet.status, 403);

    const deniedPatch = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/draft`,
      {
        method: "PATCH",
        apiKey: botBApiKey,
        body: {
          expectedContentSha256: idorDigest,
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "hijack",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(deniedPatch.status, 403);
  });

  it("keeps published revision visible while bot edits a new draft", async () => {
    const slug = `api-live-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "Live",
          summary: null,
          bodyMarkdown: "published-body",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const digest = String(
      (created.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/submit-review`,
      { method: "POST", apiKey: botApiKey, body: { expectedContentSha256: digest } },
    );
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/approve-publish`,
      { method: "POST", token: publisherToken, body: { expectedContentSha256: digest } },
    );

    const newDraft = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/drafts`,
      {
        method: "POST",
        apiKey: botApiKey,
        body: {
          content: {
            title: "Live",
            summary: null,
            bodyMarkdown: "pending-edit",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(newDraft.status, 201);

    const detail = await blogRequest(baseUrl, `/api/platform/marketing/blog/articles/${articleId}`, {
      token: platformToken,
    });
    assert.equal(detail.status, 200);
    const data = detail.body.data as {
      publishedRevision: { bodyMarkdown: string } | null;
      pendingRevision: { bodyMarkdown: string } | null;
    };
    assert.equal(data.publishedRevision?.bodyMarkdown, "published-body");
    assert.equal(data.pendingRevision?.bodyMarkdown, "pending-edit");
  });

  it("restricts action logs to human editors and records bot actors", async () => {
    const slug = `api-audit-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "audit",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const botDenied = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/action-logs`,
      { apiKey: botApiKey },
    );
    assert.equal(botDenied.status, 403);
    const logs = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/action-logs`,
      { token: platformToken },
    );
    assert.equal(logs.status, 200);
    const items = (logs.body.data as { items: { actorCredentialId: string | null }[] }).items;
    assert.ok(items.some((row) => row.actorCredentialId));
  });

  it("F50 — rejects regular users and idempotency payload conflicts", async () => {
    const regularList = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      token: regularUserToken,
    });
    assert.equal((regularList.body.error as { code?: string })?.code, "PLATFORM_ADMIN_REQUIRED");

    const idempotencyKey = `idem-${randomUUID()}`;
    const slug = `api-conflict-${randomUUID().slice(0, 8)}`;
    const body = {
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "same",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
    };
    const first = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body,
    });
    assert.equal(first.status, 201);
    const conflict = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body: {
        ...body,
        slug: `${slug}-other`,
        content: { ...body.content, bodyMarkdown: "different" },
      },
    });
    assert.equal(conflict.status, 409);
    assert.equal(
      (conflict.body.error as { code?: string })?.code,
      "MARKETING_BLOG_IDEMPOTENCY_CONFLICT",
    );
  });

  it("F50 — bot cannot unpublish or manage credentials", async () => {
    const deniedUnpublish = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${randomUUID()}/unpublish`,
      { method: "POST", apiKey: botApiKey },
    );
    assert.equal(deniedUnpublish.status, 403);
    const deniedCreds = await blogRequest(baseUrl, "/api/platform/marketing/blog/integration-credentials", {
      apiKey: botApiKey,
    });
    assert.equal(deniedCreds.status, 403);
    void botBCredentialId;
  });

  it("F43 — bot article detail omits admin metadata", async () => {
    const slug = `api-proj-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "proj",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const detail = await blogRequest(baseUrl, `/api/platform/marketing/blog/articles/${articleId}`, {
      apiKey: botApiKey,
    });
    const article = (detail.body.data as { article: Record<string, unknown> }).article;
    assert.equal("createdByUserId" in article, false);
    assert.equal("slugLocked" in article, false);
    assert.equal("unpublishedAt" in article, false);
  });

  it("F58 — idempotency keys are isolated per bot identity over HTTP", async () => {
    const idempotencyKey = `idem-${randomUUID()}`;
    const bodyFor = (slug: string) => ({
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "iso",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
    });
    const first = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body: bodyFor(`iso-a-${randomUUID().slice(0, 8)}`),
    });
    const second = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botBApiKey,
      idempotencyKey,
      body: bodyFor(`iso-b-${randomUUID().slice(0, 8)}`),
    });
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    const articleA = String((first.body.data as { article: { id: string } }).article.id);
    const articleB = String((second.body.data as { article: { id: string } }).article.id);
    assert.notEqual(articleA, articleB);
  });

  it("F59 — HTTP retains draft access after credential rotation", async () => {
    const slug = `http-rot-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "before",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(created.status, 201);
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const createdDigest = String(
      (created.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );

    const rotate = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/integration-credentials/${botACredentialId}/rotate`,
      { method: "POST", token: platformToken, body: {} },
    );
    assert.equal(rotate.status, 200);
    const newApiKey = String((rotate.body.data as { apiKey: string }).apiKey);

    const deniedOldKey = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/draft`,
      {
        method: "PATCH",
        apiKey: botApiKey,
        body: {
          expectedContentSha256: createdDigest,
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "stale-key",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(deniedOldKey.status, 401);

    const updated = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/draft`,
      {
        method: "PATCH",
        apiKey: newApiKey,
        body: {
          expectedContentSha256: createdDigest,
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "after-rotate",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(updated.status, 200);
    const revision = (updated.body.data as { revision: { bodyMarkdown: string } }).revision;
    assert.equal(revision.bodyMarkdown, "after-rotate");
    botApiKey = newApiKey;
  });

  it("F69 — bot creator cannot edit or submit after human opened a new draft on published article", async () => {
    const slug = `f69-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "bot-published",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(created.status, 201);
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const digest = String(
      (created.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/submit-review`,
      { method: "POST", apiKey: botApiKey, body: { expectedContentSha256: digest } },
    );
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/approve-publish`,
      { method: "POST", token: publisherToken, body: { expectedContentSha256: digest } },
    );
    const humanDraft = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/drafts`,
      {
        method: "POST",
        token: platformToken,
        body: {
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "human-draft",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(humanDraft.status, 201);
    const humanRevision = humanDraft.body.data as { id: string; contentSha256: string };
    const humanRevisionId = String(humanRevision.id);
    const humanDigest = String(humanRevision.contentSha256);
    const deniedPatch = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${humanRevisionId}/draft`,
      {
        method: "PATCH",
        apiKey: botApiKey,
        body: {
          expectedContentSha256: humanDigest,
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "bot-hijack",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(deniedPatch.status, 403);
    const deniedSubmit = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${humanRevisionId}/submit-review`,
      { method: "POST", apiKey: botApiKey, body: { expectedContentSha256: humanDigest } },
    );
    assert.equal(deniedSubmit.status, 403);
  });

  it("F80 — idempotent replay omits private markdown for unauthorized historical revision", async () => {
    const idempotencyKey = `f80-${randomUUID()}`;
    const slug = `f80-${randomUUID().slice(0, 8)}`;
    const body = {
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "secret-bot-body",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
    };
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body,
    });
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const digest = String(
      (created.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/submit-review`,
      { method: "POST", apiKey: botApiKey, body: { expectedContentSha256: digest } },
    );
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/approve-publish`,
      { method: "POST", token: publisherToken, body: { expectedContentSha256: digest } },
    );
    const humanDraft = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/drafts`,
      {
        method: "POST",
        token: platformToken,
        body: {
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "human-private-body",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(humanDraft.status, 201);
    const replay = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body,
    });
    assert.equal(replay.status, 201);
    const replayRevision = (replay.body.data as { revision: Record<string, unknown> }).revision;
    assert.equal(replayRevision.id, revisionId);
    assert.equal(replayRevision.contentSha256, digest);
    assert.equal("bodyMarkdown" in replayRevision, false);
    assert.equal("title" in replayRevision, false);

    const humanRevisionId = String((humanDraft.body.data as { id: string }).id);
    const humanPendingDigest = String((humanDraft.body.data as { contentSha256: string }).contentSha256);
    const deniedGet = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}`,
      { apiKey: botApiKey },
    );
    assert.equal(deniedGet.status, 403);
    const deniedPatch = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${humanRevisionId}/draft`,
      {
        method: "PATCH",
        apiKey: botApiKey,
        body: {
          expectedContentSha256: humanPendingDigest,
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "leak",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(deniedPatch.status, 403);

    const humanDigest = humanPendingDigest;
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${humanRevisionId}/submit-review`,
      { method: "POST", token: platformToken, body: { expectedContentSha256: humanDigest } },
    );
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${humanRevisionId}/approve-publish`,
      { method: "POST", token: publisherToken, body: { expectedContentSha256: humanDigest } },
    );

    const replayAfterSecondPublish = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body,
    });
    assert.equal(replayAfterSecondPublish.status, 201);
    const replayAfterSecondRevision = (
      replayAfterSecondPublish.body.data as { revision: Record<string, unknown> }
    ).revision;
    assert.equal(replayAfterSecondRevision.id, revisionId);
    assert.equal(replayAfterSecondRevision.contentSha256, digest);
    assert.equal("bodyMarkdown" in replayAfterSecondRevision, false);
    assert.equal("title" in replayAfterSecondRevision, false);
  });

  it("F74 — bot create POST pendingRevisionId matches GET and database", async () => {
    const slug = `f74-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "f74",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(created.status, 201);
    const data = created.body.data as {
      article: { id: string; pendingRevisionId: string | null };
      revision: { id: string };
    };
    assert.equal(data.article.pendingRevisionId, data.revision.id);
    const fromDb = await marketingBlogArticleRepository.findById(data.article.id);
    assert.equal(fromDb?.pendingRevisionId, data.revision.id);
    const got = await blogRequest(baseUrl, `/api/platform/marketing/blog/articles/${data.article.id}`, {
      apiKey: botApiKey,
    });
    assert.equal(got.status, 200);
    const gotArticle = (got.body.data as { article: { pendingRevisionId: string | null } }).article;
    assert.equal(gotArticle.pendingRevisionId, data.revision.id);
  });

  it("F66 — idempotent bot create hides stale pending after publish over HTTP", async () => {
    const idempotencyKey = `http-idem-${randomUUID()}`;
    const slug = `idem-http-${randomUUID().slice(0, 8)}`;
    const body = {
      slug,
      content: {
        title: "T",
        summary: null,
        bodyMarkdown: "idem-http",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      },
    };
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body,
    });
    assert.equal(created.status, 201);
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const digest = String(
      (created.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );
    await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/submit-review`,
      { method: "POST", apiKey: botApiKey, body: { expectedContentSha256: digest } },
    );
    const approve = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/approve-publish`,
      { method: "POST", token: publisherToken, body: { expectedContentSha256: digest } },
    );
    assert.equal(approve.status, 200);
    const fromDbPublished = await marketingBlogArticleRepository.findById(articleId);
    assert.equal(fromDbPublished?.publicationStatus, "PUBLISHED");
    assert.equal(fromDbPublished?.publishedRevisionId, revisionId);
    assert.equal(fromDbPublished?.pendingRevisionId, null);

    const newDraft = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/drafts`,
      {
        method: "POST",
        apiKey: botApiKey,
        body: {
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "after-publish",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(newDraft.status, 201);
    const newRevisionId = String((newDraft.body.data as { revision: { id: string } }).revision.id);

    const replay = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      idempotencyKey,
      body,
    });
    assert.equal(replay.status, 201);
    const replayData = replay.body.data as {
      article: { pendingRevisionId: string | null; publishedRevisionId: string | null };
      revision: { id: string };
    };
    assert.equal(replayData.article.pendingRevisionId, newRevisionId);
    assert.equal(replayData.article.publishedRevisionId, revisionId);
    assert.equal(replayData.revision.id, revisionId);
    assert.equal(replayData.revision.contentSha256, digest);
  });

  it("F70 — rejects unknown nested content fields on draft update", async () => {
    const slug = `strict-nested-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "x",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const strictDigest = String(
      (created.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );
    const invalid = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/draft`,
      {
        method: "PATCH",
        apiKey: botApiKey,
        body: {
          expectedContentSha256: strictDigest,
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "x",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
            authorUserId: platformAdminId,
          },
        },
      },
    );
    assert.equal(invalid.status, 400);
  });

  it("F61 — rejects unknown payload fields on draft create", async () => {
    const invalid = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      apiKey: botApiKey,
      body: {
        slug: `strict-${randomUUID().slice(0, 8)}`,
        approverUserId: platformAdminId,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "x",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(invalid.status, 400);
  });

  it("phase 4 — capabilities reflects publisher flag for human gestor", async () => {
    const publisherCaps = await blogRequest(
      baseUrl,
      "/api/platform/marketing/blog/capabilities",
      { token: publisherToken },
    );
    assert.equal(publisherCaps.status, 200);
    const publisherData = publisherCaps.body.data as { isPublisher: boolean };
    assert.equal(publisherData.isPublisher, true);

    const nonPublisherCaps = await blogRequest(
      baseUrl,
      "/api/platform/marketing/blog/capabilities",
      { token: nonPublisherAdminToken },
    );
    assert.equal(nonPublisherCaps.status, 200);
    const nonPublisherData = nonPublisherCaps.body.data as { isPublisher: boolean };
    assert.equal(nonPublisherData.isPublisher, false);
  });

  it("F83 — stale draft PATCH is rejected without persisting changes", async () => {
    const slug = `stale-patch-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      token: platformToken,
      body: {
        slug,
        content: {
          title: "T",
          summary: null,
          bodyMarkdown: "v1",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(created.status, 201);
    const articleId = String((created.body.data as { article: { id: string } }).article.id);
    const revisionId = String((created.body.data as { revision: { id: string } }).revision.id);
    const digest = String(
      (created.body.data as { revision: { contentSha256: string } }).revision.contentSha256,
    );
    const stale = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles/${articleId}/revisions/${revisionId}/draft`,
      {
        method: "PATCH",
        token: platformToken,
        body: {
          expectedContentSha256: "f".repeat(64),
          content: {
            title: "T",
            summary: null,
            bodyMarkdown: "should-not-save",
            heroImageObjectKey: null,
            heroImageAlt: null,
            metaTitle: null,
            metaDescription: null,
          },
        },
      },
    );
    assert.equal(stale.status, 409);
    const fromDb = await marketingBlogRevisionRepository.findById(revisionId);
    assert.equal(fromDb?.bodyMarkdown, "v1");
  });

  it("phase 4 — human list filters by publicationStatus", async () => {
    const slug = `filter-pub-${randomUUID().slice(0, 8)}`;
    const created = await blogRequest(baseUrl, "/api/platform/marketing/blog/articles", {
      method: "POST",
      token: platformToken,
      body: {
        slug,
        content: {
          title: "Filtro",
          summary: null,
          bodyMarkdown: "cuerpo",
          heroImageObjectKey: null,
          heroImageAlt: null,
          metaTitle: null,
          metaDescription: null,
        },
      },
    });
    assert.equal(created.status, 201);
    const listedDraft = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles?publicationStatus=DRAFT&slugPrefix=${encodeURIComponent(slug)}`,
      { token: platformToken },
    );
    assert.equal(listedDraft.status, 200);
    const draftData = listedDraft.body.data as { items: { slug: string }[]; total: number };
    assert.ok(draftData.items.some((item) => item.slug === slug));

    const listedPublished = await blogRequest(
      baseUrl,
      `/api/platform/marketing/blog/articles?publicationStatus=PUBLISHED&slugPrefix=${encodeURIComponent(slug)}`,
      { token: platformToken },
    );
    assert.equal(listedPublished.status, 200);
    const publishedData = listedPublished.body.data as { items: { slug: string }[]; total: number };
    assert.equal(
      publishedData.items.some((item) => item.slug === slug),
      false,
    );
  });
});