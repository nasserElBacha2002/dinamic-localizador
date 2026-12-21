/*
  Migration: 199_billing_commercial_promotion_lifecycle.sql
  DIN-642 Fase 3 — lifecycle audit events and commitment start tracking.

  Rollback: rollback/199_billing_commercial_promotion_lifecycle_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions', N'U') IS NULL
BEGIN
    THROW 50199, 'Precondition failed: billing commercial promotion adhesions missing before 199.', 1;
END;
GO

IF COL_LENGTH(N'dbo.billing_commercial_promotion_adhesions', N'commitment_started_on') IS NULL
BEGIN
    ALTER TABLE dbo.billing_commercial_promotion_adhesions
        ADD commitment_started_on DATE NULL;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_bcpa_commitment_started'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions')
)
BEGIN
    ALTER TABLE dbo.billing_commercial_promotion_adhesions DROP CONSTRAINT CK_bcpa_commitment_started;
END;
GO

ALTER TABLE dbo.billing_commercial_promotion_adhesions
    ADD CONSTRAINT CK_bcpa_commitment_started
        CHECK (
            commitment_started_on IS NULL
            OR (
                commitment_started_on >= effective_start_on
                AND commitment_started_on < calendar_ends_on
            )
        );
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
                N'CANCELLATION_ASSESSED'
            )
        );
GO