USE dinamic_attendance;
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