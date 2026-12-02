/*
  Rollback: 181_billing_subscription_term_contract_kind_rollback.sql
  DIN-584 — DISPOSABLE DATABASES ONLY.
  Blocks when trial contract markers (contract_kind) or active trial terms exist.
*/

USE dinamic_attendance;
GO

SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    SELECT TOP 0 id FROM dbo.billing_subscription_terms WITH (TABLOCKX, HOLDLOCK);

    IF EXISTS (
        SELECT 1
        FROM dbo.billing_subscription_terms
        WHERE contract_kind IS NOT NULL
    )
    BEGIN
        THROW 50181, 'Rollback blocked: billing_subscription_terms contain contract_kind data.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM dbo.billing_subscription_terms WITH (HOLDLOCK)
        WHERE commercial_reference = N'DIN584_TRIAL'
    )
    BEGIN
        THROW 50181, 'Rollback blocked: trial commercial markers present on subscription terms.', 1;
    END;

    IF EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = N'IX_billing_subscription_terms_contract_kind_active'
          AND object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
    )
    BEGIN
        DROP INDEX IX_billing_subscription_terms_contract_kind_active ON dbo.billing_subscription_terms;
    END;

    IF EXISTS (
        SELECT 1 FROM sys.check_constraints
        WHERE name = N'CK_billing_subscription_terms_contract_kind'
          AND parent_object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
    )
    BEGIN
        ALTER TABLE dbo.billing_subscription_terms
            DROP CONSTRAINT CK_billing_subscription_terms_contract_kind;
    END;

    IF COL_LENGTH(N'dbo.billing_subscription_terms', N'contract_kind') IS NOT NULL
    BEGIN
        ALTER TABLE dbo.billing_subscription_terms DROP COLUMN contract_kind;
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO