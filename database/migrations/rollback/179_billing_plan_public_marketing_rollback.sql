/*
  Rollback: 179_billing_plan_public_marketing_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.billing_plans', N'marketing_features_json') IS NOT NULL
BEGIN
    ALTER TABLE dbo.billing_plans DROP COLUMN marketing_features_json;
END;
GO

IF COL_LENGTH(N'dbo.billing_plans', N'marketing_description') IS NOT NULL
BEGIN
    ALTER TABLE dbo.billing_plans DROP COLUMN marketing_description;
END;
GO

IF COL_LENGTH(N'dbo.billing_plans', N'marketing_drive') IS NOT NULL
BEGIN
    ALTER TABLE dbo.billing_plans DROP COLUMN marketing_drive;
END;
GO

IF COL_LENGTH(N'dbo.billing_plans', N'marketing_badge') IS NOT NULL
BEGIN
    ALTER TABLE dbo.billing_plans DROP COLUMN marketing_badge;
END;
GO