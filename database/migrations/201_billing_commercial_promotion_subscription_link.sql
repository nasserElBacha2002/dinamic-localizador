/*
  Migration: 201_billing_commercial_promotion_subscription_link.sql
  DIN-642 Fase 4 — link adhesions to subscriptions and cancellation-request audit events.

  Rollback: rollback/201_billing_commercial_promotion_subscription_link_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions', N'U') IS NULL
BEGIN
    THROW 50199, 'Precondition failed: billing commercial promotion adhesions missing before 201.', 1;
END;
GO

IF COL_LENGTH(N'dbo.billing_commercial_promotion_adhesions', N'billing_subscription_id') IS NULL
BEGIN
    ALTER TABLE dbo.billing_commercial_promotion_adhesions
        ADD billing_subscription_id UNIQUEIDENTIFIER NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE name = N'FK_bcpa_billing_subscription'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions')
)
BEGIN
    ALTER TABLE dbo.billing_commercial_promotion_adhesions
        ADD CONSTRAINT FK_bcpa_billing_subscription
            FOREIGN KEY (billing_subscription_id) REFERENCES dbo.billing_subscriptions (id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bcpa_company_subscription'
      AND object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions')
)
BEGIN
    CREATE INDEX IX_bcpa_company_subscription
        ON dbo.billing_commercial_promotion_adhesions (company_id, billing_subscription_id)
        WHERE billing_subscription_id IS NOT NULL;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_bcpae_event_type'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesion_events')
)
BEGIN
    ALTER TABLE dbo.billing_commercial_promotion_adhesion_events DROP CONSTRAINT CK_bcpae_event_type;
END;
GO

ALTER TABLE dbo.billing_commercial_promotion_adhesion_events
    ADD CONSTRAINT CK_bcpae_event_type
        CHECK (
            event_type IN (
                N'CREATED',
                N'STATUS_CHANGED',
                N'ACCEPTANCE_RECORDED',
                N'CANCELLED',
                N'LIFECYCLE_RECONCILED',
                N'CANCELLATION_ASSESSED',
                N'CANCELLATION_REQUESTED'
            )
        );
GO