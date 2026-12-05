/*
  Migration: 191_marketing_blog_phase3_corrections.sql
  DIN-590 Fase 3 corrections — bot identity, idempotency per actor, article identity column.

  Rollback: rollback/191_marketing_blog_phase3_corrections_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.marketing_blog_integration_credentials', N'integration_identity_id') IS NULL
BEGIN
    ALTER TABLE dbo.marketing_blog_integration_credentials
        ADD integration_identity_id UNIQUEIDENTIFIER NULL;
END;
GO

UPDATE dbo.marketing_blog_integration_credentials
SET integration_identity_id = id
WHERE integration_identity_id IS NULL;
GO

IF COL_LENGTH(N'dbo.marketing_blog_integration_credentials', N'integration_identity_id') IS NOT NULL
BEGIN
    ALTER TABLE dbo.marketing_blog_integration_credentials
        ALTER COLUMN integration_identity_id UNIQUEIDENTIFIER NOT NULL;
END;
GO

IF COL_LENGTH(N'dbo.marketing_blog_articles', N'created_by_integration_identity_id') IS NULL
BEGIN
    ALTER TABLE dbo.marketing_blog_articles
        ADD created_by_integration_identity_id UNIQUEIDENTIFIER NULL;
END;
GO

UPDATE a
SET created_by_integration_identity_id = c.integration_identity_id
FROM dbo.marketing_blog_articles AS a
INNER JOIN dbo.marketing_blog_integration_credentials AS c
    ON c.id = a.created_by_credential_id
WHERE a.created_by_integration_identity_id IS NULL
  AND a.created_by_credential_id IS NOT NULL;
GO

IF OBJECT_ID(N'dbo.marketing_blog_idempotency_keys', N'U') IS NOT NULL
BEGIN
    IF COL_LENGTH(N'dbo.marketing_blog_idempotency_keys', N'request_digest') IS NULL
    BEGIN
        ALTER TABLE dbo.marketing_blog_idempotency_keys
            ADD request_digest CHAR(64) NULL,
                revision_id UNIQUEIDENTIFIER NULL;
    END;

    IF EXISTS (
        SELECT 1 FROM sys.key_constraints
        WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key'
    )
    BEGIN
        ALTER TABLE dbo.marketing_blog_idempotency_keys
            DROP CONSTRAINT UQ_marketing_blog_idempotency_keys_scope_key;
    END;

    IF NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'FK_marketing_blog_idempotency_keys_revision'
    )
    BEGIN
        ALTER TABLE dbo.marketing_blog_idempotency_keys
            ADD CONSTRAINT FK_marketing_blog_idempotency_keys_revision
                FOREIGN KEY (revision_id) REFERENCES dbo.marketing_blog_article_revisions (id);
    END;

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key_user'
          AND object_id = OBJECT_ID(N'dbo.marketing_blog_idempotency_keys')
    )
    BEGIN
        CREATE UNIQUE INDEX UQ_marketing_blog_idempotency_keys_scope_key_user
            ON dbo.marketing_blog_idempotency_keys (scope, idempotency_key, actor_user_id)
            WHERE actor_user_id IS NOT NULL;
    END;

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key_credential'
          AND object_id = OBJECT_ID(N'dbo.marketing_blog_idempotency_keys')
    )
    BEGIN
        CREATE UNIQUE INDEX UQ_marketing_blog_idempotency_keys_scope_key_credential
            ON dbo.marketing_blog_idempotency_keys (scope, idempotency_key, actor_credential_id)
            WHERE actor_credential_id IS NOT NULL;
    END;
END;
GO