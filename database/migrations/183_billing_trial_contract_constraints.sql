/*
  Migration: 183_billing_trial_contract_constraints.sql
  DIN-584 Round 1 — trial must have bounded effective_to; anti-duplicate provisioned trial CUIT.

  Rollback: rollback/183_billing_trial_contract_constraints_rollback.sql
*/

USE dinamic_attendance;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_billing_subscription_terms_trial_requires_end'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
)
BEGIN
    ALTER TABLE dbo.billing_subscription_terms
        ADD CONSTRAINT CK_billing_subscription_terms_trial_requires_end
            CHECK (
                contract_kind IS NULL
                OR contract_kind <> N'STANDARD_TRIAL'
                OR (
                    effective_to IS NOT NULL
                    AND effective_to > effective_from
                )
            );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_company_registration_requests_tax_id_provisioned_trial'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    CREATE UNIQUE INDEX UX_company_registration_requests_tax_id_provisioned_trial
        ON dbo.company_registration_requests (tax_id_normalized)
        WHERE registration_flow = N'FREE_TRIAL'
          AND tax_id_normalized IS NOT NULL
          AND trial_provisioned_at IS NOT NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_company_registration_requests_pending_email_token'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    CREATE INDEX IX_company_registration_requests_pending_email_token
        ON dbo.company_registration_requests (email_verification_token_hash)
        WHERE status = N'PENDING_EMAIL_VERIFICATION';
END;
GO