/*
  Rollback: 188_marketing_blog_persistence.sql
  DIN-590 Fase 2A — disposable databases only.
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.marketing_blog_action_logs', N'U') IS NOT NULL
   OR OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NOT NULL
   OR OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
   OR OBJECT_ID(N'dbo.marketing_blog_integration_credentials', N'U') IS NOT NULL
BEGIN
    SET XACT_ABORT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        IF OBJECT_ID(N'dbo.marketing_blog_idempotency_keys', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id FROM dbo.marketing_blog_idempotency_keys WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_idempotency_keys)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_idempotency_keys contains rows.', 1;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key_credential'
                  AND object_id = OBJECT_ID(N'dbo.marketing_blog_idempotency_keys')
            )
            BEGIN
                DROP INDEX UQ_marketing_blog_idempotency_keys_scope_key_credential
                    ON dbo.marketing_blog_idempotency_keys;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key_user'
                  AND object_id = OBJECT_ID(N'dbo.marketing_blog_idempotency_keys')
            )
            BEGIN
                DROP INDEX UQ_marketing_blog_idempotency_keys_scope_key_user
                    ON dbo.marketing_blog_idempotency_keys;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_idempotency_keys_revision'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_idempotency_keys
                    DROP CONSTRAINT FK_marketing_blog_idempotency_keys_revision;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_idempotency_keys', N'revision_id') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_idempotency_keys DROP COLUMN revision_id;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_idempotency_keys', N'request_digest') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_idempotency_keys DROP COLUMN request_digest;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_idempotency_keys', N'actor_integration_identity_id') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_idempotency_keys DROP COLUMN actor_integration_identity_id;
            END;

            DROP TABLE dbo.marketing_blog_idempotency_keys;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_action_logs', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id FROM dbo.marketing_blog_action_logs WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_action_logs)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_action_logs contains rows.', 1;
            END;

            DROP TABLE dbo.marketing_blog_action_logs;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_article_revisions_immutable_approved_delete', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_article_revisions_immutable_approved_delete;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_article_revisions_update_guard', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_article_revisions_update_guard;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_article_revisions_immutable_approved', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_article_revisions_immutable_approved;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_action_logs_revision_scope', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_action_logs_revision_scope;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_articles_slug_format', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_articles_slug_format;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_articles_slug_lock', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_articles_slug_lock;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_articles_revision_scope', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_articles_revision_scope;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id FROM dbo.marketing_blog_articles WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_articles)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_articles contains rows.', 1;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_articles_published_revision_pair'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_articles
                    DROP CONSTRAINT FK_marketing_blog_articles_published_revision_pair;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_articles_pending_revision_pair'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_articles
                    DROP CONSTRAINT FK_marketing_blog_articles_pending_revision_pair;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_articles_published_revision'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_articles
                    DROP CONSTRAINT FK_marketing_blog_articles_published_revision;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_articles_pending_revision'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_articles
                    DROP CONSTRAINT FK_marketing_blog_articles_pending_revision;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_articles', N'created_by_integration_identity_id') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_articles DROP COLUMN created_by_integration_identity_id;
            END;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id FROM dbo.marketing_blog_article_revisions WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_article_revisions)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_article_revisions contains rows.', 1;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_article_revisions_article'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_article_revisions
                    DROP CONSTRAINT FK_marketing_blog_article_revisions_article;
            END;

            DROP TABLE dbo.marketing_blog_article_revisions;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
        BEGIN
            DROP TABLE dbo.marketing_blog_articles;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_integration_credentials', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id FROM dbo.marketing_blog_integration_credentials WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_integration_credentials)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_integration_credentials contains rows.', 1;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_integration_credentials_rotated_from'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_integration_credentials
                    DROP CONSTRAINT FK_marketing_blog_integration_credentials_rotated_from;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'IX_marketing_blog_integration_credentials_key_prefix'
                  AND object_id = OBJECT_ID(N'dbo.marketing_blog_integration_credentials')
            )
            BEGIN
                DROP INDEX IX_marketing_blog_integration_credentials_key_prefix
                    ON dbo.marketing_blog_integration_credentials;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_integration_credentials', N'rotated_from_credential_id') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_integration_credentials DROP COLUMN rotated_from_credential_id;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_integration_credentials', N'expires_at') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_integration_credentials DROP COLUMN expires_at;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_integration_credentials', N'key_hash') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_integration_credentials DROP COLUMN key_hash;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_integration_credentials', N'integration_identity_id') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_integration_credentials DROP COLUMN integration_identity_id;
            END;

            DROP TABLE dbo.marketing_blog_integration_credentials;
        END;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO