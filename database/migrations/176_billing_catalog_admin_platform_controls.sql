/*
  Migration: 176_billing_catalog_admin_platform_controls.sql
  DIN-464 Fase 2A — platform catalog admin audit payload + idempotency ledger.

  Rollback: rollback/176_billing_catalog_admin_platform_controls_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.platform_audit_logs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.platform_audit_logs (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_platform_audit_logs PRIMARY KEY
            CONSTRAINT DF_platform_audit_logs_id DEFAULT NEWID(),
        user_id UNIQUEIDENTIFIER NOT NULL,
        action NVARCHAR(80) NOT NULL,
        entity_type NVARCHAR(80) NOT NULL,
        entity_id UNIQUEIDENTIFIER NOT NULL,
        result NVARCHAR(40) NOT NULL
            CONSTRAINT DF_platform_audit_logs_result DEFAULT N'SUCCESS',
        previous_data NVARCHAR(MAX) NULL,
        new_data NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_platform_audit_logs_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_platform_audit_logs_result
            CHECK (result IN (N'SUCCESS', N'DENIED', N'ERROR'))
    );
END;
GO

IF COL_LENGTH(N'dbo.platform_audit_logs', N'previous_data') IS NULL
BEGIN
    ALTER TABLE dbo.platform_audit_logs ADD previous_data NVARCHAR(MAX) NULL;
END;
GO

IF COL_LENGTH(N'dbo.platform_audit_logs', N'new_data') IS NULL
BEGIN
    ALTER TABLE dbo.platform_audit_logs ADD new_data NVARCHAR(MAX) NULL;
END;
GO

IF OBJECT_ID(N'dbo.billing_catalog_admin_requests', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_catalog_admin_requests (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_catalog_admin_requests PRIMARY KEY
            CONSTRAINT DF_billing_catalog_admin_requests_id DEFAULT NEWID(),
        admin_request_key NVARCHAR(128) NOT NULL,
        operation NVARCHAR(50) NOT NULL,
        idempotency_digest CHAR(64) NOT NULL,
        entity_type NVARCHAR(50) NOT NULL,
        entity_id UNIQUEIDENTIFIER NOT NULL,
        result_snapshot NVARCHAR(MAX) NOT NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_billing_catalog_admin_requests_created DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_billing_catalog_admin_request_key UNIQUE (admin_request_key),
        CONSTRAINT CK_billing_catalog_admin_operation CHECK (
            operation IN (
                N'CREATE_PLAN',
                N'UPDATE_PLAN',
                N'CREATE_TIER',
                N'UPDATE_TIER',
                N'PUBLISH_PRICE'
            )
        )
    );
END;
GO

IF OBJECT_ID(N'dbo.billing_catalog_admin_requests', N'U') IS NOT NULL
   AND COL_LENGTH(N'dbo.billing_catalog_admin_requests', N'result_snapshot') IS NULL
BEGIN
    ALTER TABLE dbo.billing_catalog_admin_requests
        ADD result_snapshot NVARCHAR(MAX) NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_billing_catalog_admin_requests_entity'
      AND object_id = OBJECT_ID(N'dbo.billing_catalog_admin_requests')
)
BEGIN
    CREATE INDEX IX_billing_catalog_admin_requests_entity
        ON dbo.billing_catalog_admin_requests (entity_type, entity_id, created_at DESC);
END;
GO

IF OBJECT_ID(N'dbo.billing_catalog_admin_requests', N'U') IS NOT NULL
   AND COL_LENGTH(N'dbo.billing_catalog_admin_requests', N'result_snapshot') IS NOT NULL
   AND NOT EXISTS (
        SELECT 1
        FROM dbo.billing_catalog_admin_requests
        WHERE result_snapshot IS NULL
   )
BEGIN
    ALTER TABLE dbo.billing_catalog_admin_requests
        ALTER COLUMN result_snapshot NVARCHAR(MAX) NOT NULL;
END;
GO