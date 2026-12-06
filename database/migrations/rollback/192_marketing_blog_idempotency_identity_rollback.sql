/*
  Rollback: 192_marketing_blog_idempotency_identity.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.marketing_blog_idempotency_keys', N'U') IS NOT NULL
BEGIN
    SET XACT_ABORT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        IF EXISTS (
            SELECT 1 FROM dbo.marketing_blog_idempotency_keys
            WHERE actor_integration_identity_id IS NOT NULL
        )
        BEGIN
            THROW 50188, N'Rollback blocked: marketing_blog_idempotency_keys contains identity-scoped rows.', 1;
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

        IF COL_LENGTH(N'dbo.marketing_blog_idempotency_keys', N'actor_integration_identity_id') IS NOT NULL
        BEGIN
            ALTER TABLE dbo.marketing_blog_idempotency_keys DROP COLUMN actor_integration_identity_id;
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

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO