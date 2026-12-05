/*
  Rollback: 191_marketing_blog_phase3_corrections.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.marketing_blog_idempotency_keys', N'U') IS NOT NULL
   OR COL_LENGTH(N'dbo.marketing_blog_articles', N'created_by_integration_identity_id') IS NOT NULL
   OR COL_LENGTH(N'dbo.marketing_blog_integration_credentials', N'integration_identity_id') IS NOT NULL
BEGIN
    SET XACT_ABORT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        IF COL_LENGTH(N'dbo.marketing_blog_articles', N'created_by_integration_identity_id') IS NOT NULL
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM dbo.marketing_blog_articles
                WHERE created_by_integration_identity_id IS NOT NULL
            )
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_articles has integration identity data.', 1;
            END;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_idempotency_keys', N'U') IS NOT NULL
        BEGIN
            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_idempotency_keys)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_idempotency_keys contains rows.', 1;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key_identity'
                  AND object_id = OBJECT_ID(N'dbo.marketing_blog_idempotency_keys')
            )
            BEGIN
                DROP INDEX UQ_marketing_blog_idempotency_keys_scope_key_identity
                    ON dbo.marketing_blog_idempotency_keys;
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

            IF COL_LENGTH(N'dbo.marketing_blog_idempotency_keys', N'actor_integration_identity_id') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_idempotency_keys DROP COLUMN actor_integration_identity_id;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_idempotency_keys', N'revision_id') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_idempotency_keys DROP COLUMN revision_id;
            END;

            IF COL_LENGTH(N'dbo.marketing_blog_idempotency_keys', N'request_digest') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.marketing_blog_idempotency_keys DROP COLUMN request_digest;
            END;

            IF NOT EXISTS (
                SELECT 1 FROM sys.key_constraints
                WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_idempotency_keys
                    ADD CONSTRAINT UQ_marketing_blog_idempotency_keys_scope_key UNIQUE (scope, idempotency_key);
            END;
        END;

        IF COL_LENGTH(N'dbo.marketing_blog_articles', N'created_by_integration_identity_id') IS NOT NULL
        BEGIN
            ALTER TABLE dbo.marketing_blog_articles DROP COLUMN created_by_integration_identity_id;
        END;

        IF COL_LENGTH(N'dbo.marketing_blog_integration_credentials', N'integration_identity_id') IS NOT NULL
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM dbo.marketing_blog_integration_credentials
                WHERE integration_identity_id IS NOT NULL
            )
            BEGIN
                THROW 50188, N'Rollback blocked: marketing blog integration identities are configured.', 1;
            END;

            ALTER TABLE dbo.marketing_blog_integration_credentials DROP COLUMN integration_identity_id;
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