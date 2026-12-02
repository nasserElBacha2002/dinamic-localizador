/*
  Rollback: 183_billing_trial_contract_constraints_rollback.sql
  DIN-584 — DISPOSABLE DATABASES ONLY.
*/

USE dinamic_attendance;
GO

SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    SELECT TOP 0 id FROM dbo.billing_subscription_terms WITH (TABLOCKX, HOLDLOCK);

    IF EXISTS (
        SELECT 1 FROM dbo.billing_subscription_terms
        WHERE contract_kind = N'STANDARD_TRIAL'
    )
    BEGIN
        THROW 50183, 'Rollback blocked: STANDARD_TRIAL terms exist.', 1;
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO

IF EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_company_registration_requests_pending_email_token'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    DROP INDEX IX_company_registration_requests_pending_email_token ON dbo.company_registration_requests;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_company_registration_requests_tax_id_provisioned_trial'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    DROP INDEX UX_company_registration_requests_tax_id_provisioned_trial ON dbo.company_registration_requests;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_billing_subscription_terms_trial_requires_end'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
)
BEGIN
    ALTER TABLE dbo.billing_subscription_terms
        DROP CONSTRAINT CK_billing_subscription_terms_trial_requires_end;
END;
GO