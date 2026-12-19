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
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_bcp_cancellation_policy_json'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_commercial_promotions')
)
BEGIN
    ALTER TABLE dbo.billing_commercial_promotions
        ADD CONSTRAINT CK_bcp_cancellation_policy_json
            CHECK (
                cancellation_policy_json IS NULL
                OR ISJSON(cancellation_policy_json) = 1
            );
END;
GO

CREATE OR ALTER TRIGGER dbo.TR_bcp_guard
ON dbo.billing_commercial_promotions
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        WHERE NOT EXISTS (SELECT 1 FROM deleted d WHERE d.id = i.id)
          AND i.status <> N'DRAFT'
    )
    BEGIN
        THROW 50197, 'New commercial promotions must be created as DRAFT.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE i.promotion_code <> d.promotion_code
    )
    BEGIN
        THROW 50197, 'Commercial promotion code is immutable.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE (
            i.billing_plan_id <> d.billing_plan_id
            OR i.reference_currency <> d.reference_currency
            OR i.reference_monthly_amount <> d.reference_monthly_amount
            OR i.terms_version <> d.terms_version
            OR ISNULL(i.cancellation_policy_json, N'') <> ISNULL(d.cancellation_policy_json, N'')
        )
        AND (
            d.status <> N'DRAFT'
            OR EXISTS (
                SELECT 1
                FROM dbo.billing_commercial_promotion_adhesions a
                WHERE a.promotion_id = d.id
            )
        )
    )
    BEGIN
        THROW 50197, 'Promotion economic conditions are immutable after publish or adhesion.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE i.status <> d.status
          AND NOT (
              (d.status = N'DRAFT' AND i.status IN (N'ACTIVE', N'ARCHIVED'))
              OR (d.status = N'ACTIVE' AND i.status IN (N'PAUSED', N'EXPIRED'))
              OR (d.status = N'PAUSED' AND i.status IN (N'ACTIVE', N'EXPIRED', N'ARCHIVED'))
              OR (d.status = N'EXPIRED' AND i.status = N'ARCHIVED')
          )
    )
    BEGIN
        THROW 50197, 'Invalid commercial promotion status transition.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE i.status = N'ACTIVE'
          AND d.status <> N'ACTIVE'
          AND NOT EXISTS (
              SELECT 1
              FROM dbo.billing_commercial_promotion_stages s
              WHERE s.promotion_id = i.id
          )
    )
    BEGIN
        THROW 50197, 'Cannot activate a commercial promotion without stages.', 1;
    END;
END;
GO