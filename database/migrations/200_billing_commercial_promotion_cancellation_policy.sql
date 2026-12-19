/*
  Migration: 200_billing_commercial_promotion_cancellation_policy.sql
  DIN-642 Fase 3 — optional cancellation policy on promotion definition.

  Rollback: rollback/200_billing_commercial_promotion_cancellation_policy_rollback.sql
*/

IF OBJECT_ID(N'dbo.billing_commercial_promotions', N'U') IS NULL
BEGIN
    THROW 50200, 'Precondition failed: billing_commercial_promotions missing before 200.', 1;
END;
GO

IF COL_LENGTH(N'dbo.billing_commercial_promotions', N'cancellation_policy_json') IS NULL
BEGIN
    ALTER TABLE dbo.billing_commercial_promotions
        ADD cancellation_policy_json NVARCHAR(2000) NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM dbo.system_migrations
    WHERE migration_name = N'200_billing_commercial_promotion_cancellation_policy.sql'
)
BEGIN
    INSERT INTO dbo.system_migrations (migration_name, applied_at)
    VALUES (N'200_billing_commercial_promotion_cancellation_policy.sql', SYSUTCDATETIME());
END;
GO