/*
  Migration: 202_billing_commercial_promotion_public_website.sql
  DIN-642 Fase 5 — opt-in public website exposure for commercial promotions.

  Additive. Does not seed, publish, or enable any campaign.
  Rollback: rollback/202_billing_commercial_promotion_public_website_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotions', N'U') IS NULL
BEGIN
    THROW 50202, 'Precondition failed: billing_commercial_promotions missing before 202.', 1;
END;
GO

IF COL_LENGTH(N'dbo.billing_commercial_promotions', N'public_website_enabled') IS NULL
BEGIN
    ALTER TABLE dbo.billing_commercial_promotions
    ADD public_website_enabled BIT NOT NULL
        CONSTRAINT DF_bcp_public_website_enabled DEFAULT (0);
END;
GO