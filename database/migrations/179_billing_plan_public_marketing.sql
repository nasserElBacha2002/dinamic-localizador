/*
  Migration: 179_billing_plan_public_marketing.sql
  DIN-464 — structured public marketing copy per billing plan (landing catalog).

  Rollback: rollback/179_billing_plan_public_marketing_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.billing_plans', N'marketing_badge') IS NULL
BEGIN
    ALTER TABLE dbo.billing_plans ADD marketing_badge NVARCHAR(80) NULL;
END;
GO

IF COL_LENGTH(N'dbo.billing_plans', N'marketing_drive') IS NULL
BEGIN
    ALTER TABLE dbo.billing_plans ADD marketing_drive NVARCHAR(200) NULL;
END;
GO

IF COL_LENGTH(N'dbo.billing_plans', N'marketing_description') IS NULL
BEGIN
    ALTER TABLE dbo.billing_plans ADD marketing_description NVARCHAR(500) NULL;
END;
GO

IF COL_LENGTH(N'dbo.billing_plans', N'marketing_features_json') IS NULL
BEGIN
    ALTER TABLE dbo.billing_plans ADD marketing_features_json NVARCHAR(MAX) NULL;
END;
GO