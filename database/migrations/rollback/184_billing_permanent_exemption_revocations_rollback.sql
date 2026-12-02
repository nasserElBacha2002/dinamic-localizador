/*
  Rollback: 184_billing_permanent_exemption_revocations_rollback.sql
  DISPOSABLE DATABASES ONLY — never drop revocations while rows exist (prevents reviving revoked exemptions).
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_company_permanent_exemption_revocations', N'U') IS NOT NULL
BEGIN
    SET XACT_ABORT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        SELECT TOP 0 id
        FROM dbo.billing_company_permanent_exemption_revocations WITH (TABLOCKX, HOLDLOCK);

        IF EXISTS (SELECT 1 FROM dbo.billing_company_permanent_exemption_revocations)
        BEGIN
            THROW 50184, 'Rollback blocked: permanent exemption revocations contain data.', 1;
        END;

        IF EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE name = N'IX_bce_perm_revocation_company'
              AND object_id = OBJECT_ID(N'dbo.billing_company_permanent_exemption_revocations')
        )
        BEGIN
            DROP INDEX IX_bce_perm_revocation_company ON dbo.billing_company_permanent_exemption_revocations;
        END;

        IF EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE name = N'UX_bce_perm_revocation_exemption'
              AND object_id = OBJECT_ID(N'dbo.billing_company_permanent_exemption_revocations')
        )
        BEGIN
            DROP INDEX UX_bce_perm_revocation_exemption ON dbo.billing_company_permanent_exemption_revocations;
        END;

        DROP TABLE dbo.billing_company_permanent_exemption_revocations;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO