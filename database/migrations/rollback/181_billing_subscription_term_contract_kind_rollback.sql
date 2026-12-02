USE dinamic_attendance;
GO

IF EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_billing_subscription_terms_contract_kind_active'
      AND object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
)
BEGIN
    DROP INDEX IX_billing_subscription_terms_contract_kind_active ON dbo.billing_subscription_terms;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_billing_subscription_terms_contract_kind'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
)
BEGIN
    ALTER TABLE dbo.billing_subscription_terms
        DROP CONSTRAINT CK_billing_subscription_terms_contract_kind;
END;
GO

IF COL_LENGTH(N'dbo.billing_subscription_terms', N'contract_kind') IS NOT NULL
BEGIN
    ALTER TABLE dbo.billing_subscription_terms DROP COLUMN contract_kind;
END;
GO