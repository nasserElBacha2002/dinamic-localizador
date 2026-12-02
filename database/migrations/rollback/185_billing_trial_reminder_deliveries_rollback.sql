/*
  Rollback: 185_billing_trial_reminder_deliveries_rollback.sql
  DIN-584 — DISPOSABLE DATABASES ONLY.
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_trial_reminder_deliveries', N'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.billing_trial_reminder_deliveries;
END;
GO