/*
  Migration: 190_marketing_blog_credentials_auth.sql
  DIN-590 Fase 3 — secure integration credential storage, expiry, idempotency.

  Rollback: rollback/190_marketing_blog_credentials_auth_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.marketing_blog_integration_credentials', N'key_hash') IS NULL
BEGIN
    ALTER TABLE dbo.marketing_blog_integration_credentials
        ADD key_hash CHAR(64) NULL,
            expires_at DATETIME2 NULL,
            rotated_from_credential_id UNIQUEIDENTIFIER NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE name = N'FK_marketing_blog_integration_credentials_rotated_from'
)
BEGIN
    ALTER TABLE dbo.marketing_blog_integration_credentials
        ADD CONSTRAINT FK_marketing_blog_integration_credentials_rotated_from
            FOREIGN KEY (rotated_from_credential_id)
            REFERENCES dbo.marketing_blog_integration_credentials (id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_marketing_blog_integration_credentials_key_prefix'
      AND object_id = OBJECT_ID(N'dbo.marketing_blog_integration_credentials')
)
BEGIN
    CREATE UNIQUE INDEX IX_marketing_blog_integration_credentials_key_prefix
        ON dbo.marketing_blog_integration_credentials (key_prefix)
        WHERE revoked_at IS NULL AND active = 1;
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_idempotency_keys', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.marketing_blog_idempotency_keys (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_marketing_blog_idempotency_keys PRIMARY KEY
            CONSTRAINT DF_marketing_blog_idempotency_keys_id DEFAULT NEWID(),
        scope NVARCHAR(40) NOT NULL,
        idempotency_key NVARCHAR(128) NOT NULL,
        actor_user_id UNIQUEIDENTIFIER NULL,
        actor_credential_id UNIQUEIDENTIFIER NULL,
        article_id UNIQUEIDENTIFIER NOT NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_marketing_blog_idempotency_keys_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_marketing_blog_idempotency_keys_actor CHECK (
            (actor_user_id IS NOT NULL AND actor_credential_id IS NULL)
            OR (actor_user_id IS NULL AND actor_credential_id IS NOT NULL)
        ),
        CONSTRAINT UQ_marketing_blog_idempotency_keys_scope_key UNIQUE (scope, idempotency_key),
        CONSTRAINT FK_marketing_blog_idempotency_keys_article
            FOREIGN KEY (article_id) REFERENCES dbo.marketing_blog_articles (id),
        CONSTRAINT FK_marketing_blog_idempotency_keys_actor_user
            FOREIGN KEY (actor_user_id) REFERENCES dbo.users (id),
        CONSTRAINT FK_marketing_blog_idempotency_keys_actor_credential
            FOREIGN KEY (actor_credential_id) REFERENCES dbo.marketing_blog_integration_credentials (id)
    );
END;
GO