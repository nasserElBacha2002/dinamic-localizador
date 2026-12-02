/*
  Migration: 181_billing_subscription_term_contract_kind.sql
  DIN-584 — explicit typed contractual marker for trial and paid terms.

  Rollback: rollback/181_billing_subscription_term_contract_kind_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.billing_subscription_terms', N'contract_kind') IS NULL
BEGIN
    ALTER TABLE dbo.billing_subscription_terms
        ADD contract_kind NVARCHAR(40) NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_billing_subscription_terms_contract_kind'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
)
BEGIN
    ALTER TABLE dbo.billing_subscription_terms
        ADD CONSTRAINT CK_billing_subscription_terms_contract_kind
            CHECK (
                contract_kind IS NULL
                OR contract_kind IN (
                    N'STANDARD_PAID',
                    N'STANDARD_TRIAL',
                    N'CUSTOM_NEGOTIATED',
                    N'ADMIN_STANDARD'
                )
            );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_billing_subscription_terms_contract_kind_active'
      AND object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
)
BEGIN
    CREATE INDEX IX_billing_subscription_terms_contract_kind_active
        ON dbo.billing_subscription_terms (billing_subscription_id, contract_kind, effective_from DESC)
        INCLUDE (effective_to, seat_max);
END;
GO