/**
 * DIN-590 Fase 3 corrections — rotation, idempotency concurrency, actor isolation.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { resolveIntegrationPlatformAdminEmail } from "../../test-helpers/integration-platform-admin";
import { userRepository } from "../../repositories/identity/user.repository";
import { marketingBlogIntegrationCredentialRepository } from "../../repositories/marketing/marketing-blog-integration-credential.repository";
import { marketingBlogIntegrationCredentialService } from "./marketing-blog-integration-credential.service";
import { marketingBlogPublicationService } from "./marketing-blog-publication.service";
import { generateMarketingBlogIntegrationApiKey } from "../../utils/marketing/marketing-blog-credential-crypto";
import { marketingBlogCredentialActor, marketingBlogHumanActor } from "../../types/marketing-blog-actor";
import { getPool } from "../../database/connection";
import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { hashPassword, normalizeEmail } from "../../utils/password";

const content = (body: string) => ({
  title: "T",
  summary: null,
  bodyMarkdown: body,
  heroImageObjectKey: null,
  heroImageAlt: null,
  metaTitle: null,
  metaDescription: null,
});

describeDatabaseIntegration("marketing blog phase 3 corrections", () => {
  let platformAdminId = "";

  before(async () => {
    await setupDatabaseIntegration();
    const platformAdmin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(platformAdmin?.isPlatformAdmin);
    platformAdminId = platformAdmin.id;
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("F41/F42 — rotation keeps integration identity and prior key stops working", async () => {
    const generated = generateMarketingBlogIntegrationApiKey();
    const created = await marketingBlogIntegrationCredentialRepository.insert({
      name: `bot-rotate-${randomUUID().slice(0, 6)}`,
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      createdByUserId: platformAdminId,
    });

    const actor = marketingBlogCredentialActor(created.id, created.integrationIdentityId);
    const draft = await marketingBlogPublicationService.createDraftArticle({
      slug: `rotate-${randomUUID().slice(0, 8)}`,
      content: content("before-rotate"),
      actor,
    });

    const rotated = await marketingBlogIntegrationCredentialService.rotate({
      actorUserId: platformAdminId,
      credentialId: created.id,
    });
    assert.notEqual(rotated.credential.id, created.id);

    await assert.rejects(
      () => marketingBlogIntegrationCredentialService.authenticateRawApiKey(generated.rawKey),
    );

    const rotatedAuth = await marketingBlogIntegrationCredentialService.authenticateRawApiKey(
      rotated.apiKey,
    );
    assert.equal(
      rotatedAuth.integrationIdentityId.toLowerCase(),
      created.integrationIdentityId.toLowerCase(),
    );

    const rotatedActor = marketingBlogCredentialActor(
      rotatedAuth.credentialId,
      rotatedAuth.integrationIdentityId,
    );
    const updated = await marketingBlogPublicationService.updateDraft({
      revisionId: draft.revision.id,
      content: content("after-rotate"),
      actor: rotatedActor,
    });
    assert.equal(updated.bodyMarkdown, "after-rotate");
  });

  it("F40/F44 — concurrent idempotent creates return one article", async () => {
    const generated = generateMarketingBlogIntegrationApiKey();
    const cred = await marketingBlogIntegrationCredentialRepository.insert({
      name: `bot-idem-${randomUUID().slice(0, 6)}`,
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      createdByUserId: platformAdminId,
    });
    const actor = marketingBlogCredentialActor(cred.id, cred.integrationIdentityId);
    const idempotencyKey = `idem-${randomUUID()}`;
    const slug = `idem-${randomUUID().slice(0, 8)}`;
    const payload = { slug, content: content("idem-concurrent") };

    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        marketingBlogPublicationService.createDraftArticle({
          ...payload,
          actor,
          idempotencyKey,
        }),
      ),
    );
    const articleIds = new Set(results.map((row) => row.article.id));
    const revisionIds = new Set(results.map((row) => row.revision.id));
    assert.equal(articleIds.size, 1);
    assert.equal(revisionIds.size, 1);

    const pool = getPool();
    const articleCount = await pool
      .request()
      .input("slug", sql.NVarChar(120), slug)
      .query(`SELECT COUNT(1) AS total FROM dbo.marketing_blog_articles WHERE slug = @slug`);
    assert.equal(Number(articleCount.recordset[0]?.total ?? 0), 1);

    const articleId = [...articleIds][0];
    const revisionCount = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_article_revisions
        WHERE article_id = @articleId
      `);
    assert.equal(Number(revisionCount.recordset[0]?.total ?? 0), 1);

    const auditCount = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_action_logs
        WHERE article_id = @articleId AND action = N'ARTICLE_DRAFT_CREATED'
      `);
    assert.equal(Number(auditCount.recordset[0]?.total ?? 0), 1);
  });

  it("F52 — article creator cannot edit another actor pending revision", async () => {
    const owner = marketingBlogHumanActor(platformAdminId);
    const created = await marketingBlogPublicationService.createDraftArticle({
      slug: `f52-${randomUUID().slice(0, 8)}`,
      content: content("owner"),
      actor: owner,
    });

    const email = normalizeEmail(`f52-other-${randomUUID().slice(0, 8)}@dinamic.test`);
    const passwordHash = await hashPassword("ci-test-password-123");
    const inserted = await getPool()
      .request()
      .input("name", sql.NVarChar(150), "F52 Other Admin")
      .input("email", sql.NVarChar(255), email)
      .input("passwordHash", sql.NVarChar(255), passwordHash)
      .query(`
        INSERT INTO users (name, email, password_hash, role, active, is_platform_admin)
        OUTPUT INSERTED.id
        VALUES (@name, @email, @passwordHash, N'ADMIN', 1, 1)
      `);
    const otherId = String(inserted.recordset[0]?.id);
    const other = marketingBlogHumanActor(otherId);

    await assert.rejects(
      () =>
        marketingBlogPublicationService.updateDraft({
          revisionId: created.revision.id,
          content: content("hijack"),
          actor: other,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "FORBIDDEN");
        return true;
      },
    );
  });

  it("F59 — concurrent credential rotation allows one winner", async () => {
    const generated = generateMarketingBlogIntegrationApiKey();
    const cred = await marketingBlogIntegrationCredentialRepository.insert({
      name: `bot-conc-rot-${randomUUID().slice(0, 6)}`,
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      createdByUserId: platformAdminId,
    });

    const results = await Promise.allSettled([
      marketingBlogIntegrationCredentialService.rotate({
        actorUserId: platformAdminId,
        credentialId: cred.id,
      }),
      marketingBlogIntegrationCredentialService.rotate({
        actorUserId: platformAdminId,
        credentialId: cred.id,
      }),
    ]);
    const fulfilled = results.filter((row) => row.status === "fulfilled");
    const rejected = results.filter((row) => row.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const stillActive = await marketingBlogIntegrationCredentialRepository.findById(cred.id);
    assert.ok(stillActive?.revokedAt || stillActive?.active === false);
  });

  it("F40 — idempotency replays original revision even after draft edit", async () => {
    const human = marketingBlogHumanActor(platformAdminId);
    const idempotencyKey = `idem-${randomUUID()}`;
    const slug = `idem-replay-${randomUUID().slice(0, 8)}`;
    const created = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("v1"),
      actor: human,
      idempotencyKey,
    });
    await marketingBlogPublicationService.updateDraft({
      revisionId: created.revision.id,
      content: content("v2"),
      actor: human,
    });
    const replay = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("v1"),
      actor: human,
      idempotencyKey,
    });
    assert.equal(replay.article.id, created.article.id);
    assert.equal(replay.revision.id, created.revision.id);
    assert.notEqual(replay.article.pendingRevisionId, null);
  });
});