/*
  Rollback: 190_marketing_blog_credentials_auth.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.marketing_blog_idempotency_keys', N'U') IS NOT NULL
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

            DROP TABLE dbo.marketing_blog_idempotency_keys;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_integration_credentials', N'U') IS NOT NULL
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM dbo.marketing_blog_integration_credentials
                WHERE key_hash IS NOT NULL
            )
            BEGIN
                THROW 50188, N'Rollback blocked: marketing blog integration credentials are configured.', 1;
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