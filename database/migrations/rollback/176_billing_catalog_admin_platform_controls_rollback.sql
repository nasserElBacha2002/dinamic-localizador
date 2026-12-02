/*
  Rollback: 176_billing_catalog_admin_platform_controls.sql
  DIN-464 Fase 2A — non-destructive catalog admin rollback.

  DISPOSABLE DATABASES ONLY (USE dinamic_attendance). Guards and DDL run in one
  transaction so a failed THROW does not leave later batches dropping ledger/audit data.
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_catalog_admin_requests', N'U') IS NOT NULL
    OR COL_LENGTH(N'dbo.platform_audit_logs', N'previous_data') IS NOT NULL
    OR COL_LENGTH(N'dbo.platform_audit_logs', N'new_data') IS NOT NULL
BEGIN
    SET XACT_ABORT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        IF OBJECT_ID(N'dbo.billing_catalog_admin_requests', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id
            FROM dbo.billing_catalog_admin_requests WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.billing_catalog_admin_requests)
            BEGIN
                THROW 50176, 'Rollback blocked: billing_catalog_admin_requests contains catalog idempotency data.', 1;
            END;

            DROP TABLE dbo.billing_catalog_admin_requests;
        END;

        IF OBJECT_ID(N'dbo.platform_audit_logs', N'U') IS NOT NULL
            AND (
                COL_LENGTH(N'dbo.platform_audit_logs', N'previous_data') IS NOT NULL
                OR COL_LENGTH(N'dbo.platform_audit_logs', N'new_data') IS NOT NULL
            )
        BEGIN
            SELECT TOP 0 id
            FROM dbo.platform_audit_logs WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (
                SELECT 1
                FROM dbo.platform_audit_logs
                WHERE previous_data IS NOT NULL OR new_data IS NOT NULL
            )
            BEGIN
                THROW 50176, 'Rollback blocked: platform_audit_logs contains catalog audit payloads.', 1;
            END;

            IF COL_LENGTH(N'dbo.platform_audit_logs', N'new_data') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.platform_audit_logs DROP COLUMN new_data;
            END;

            IF COL_LENGTH(N'dbo.platform_audit_logs', N'previous_data') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.platform_audit_logs DROP COLUMN previous_data;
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