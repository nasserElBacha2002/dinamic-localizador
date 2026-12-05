/*
  Migration: 192_marketing_blog_idempotency_identity.sql
  DIN-590 Fase 3 R2 — idempotency scoped by integration identity (rotation-safe).

  Rollback: rollback/192_marketing_blog_idempotency_identity_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.marketing_blog_idempotency_keys', N'U') IS NOT NULL
BEGIN
    IF COL_LENGTH(N'dbo.marketing_blog_idempotency_keys', N'actor_integration_identity_id') IS NULL
    BEGIN
        ALTER TABLE dbo.marketing_blog_idempotency_keys
            ADD actor_integration_identity_id UNIQUEIDENTIFIER NULL;
    END;
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_idempotency_keys', N'U') IS NOT NULL
BEGIN
    UPDATE k
    SET actor_integration_identity_id = c.integration_identity_id
    FROM dbo.marketing_blog_idempotency_keys AS k
    INNER JOIN dbo.marketing_blog_integration_credentials AS c
        ON c.id = k.actor_credential_id
    WHERE k.actor_integration_identity_id IS NULL
      AND k.actor_credential_id IS NOT NULL;

    IF EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key_credential'
          AND object_id = OBJECT_ID(N'dbo.marketing_blog_idempotency_keys')
    )
    BEGIN
        DROP INDEX UQ_marketing_blog_idempotency_keys_scope_key_credential
            ON dbo.marketing_blog_idempotency_keys;
    END;

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key_identity'
          AND object_id = OBJECT_ID(N'dbo.marketing_blog_idempotency_keys')
    )
    BEGIN
        CREATE UNIQUE INDEX UQ_marketing_blog_idempotency_keys_scope_key_identity
            ON dbo.marketing_blog_idempotency_keys (scope, idempotency_key, actor_integration_identity_id)
            WHERE actor_integration_identity_id IS NOT NULL;
    END;
END;
GO