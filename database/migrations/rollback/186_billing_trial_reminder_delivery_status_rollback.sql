/*
  Rollback: 186_billing_trial_reminder_delivery_status_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_trial_reminder_deliveries', N'U') IS NOT NULL
   AND EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE name = N'CK_billing_trial_reminder_deliveries_status'
          AND parent_object_id = OBJECT_ID(N'dbo.billing_trial_reminder_deliveries')
   )
BEGIN
    ALTER TABLE dbo.billing_trial_reminder_deliveries
        DROP CONSTRAINT CK_billing_trial_reminder_deliveries_status;
END;
GO

IF OBJECT_ID(N'dbo.billing_trial_reminder_deliveries', N'U') IS NOT NULL
   AND COL_LENGTH(N'dbo.billing_trial_reminder_deliveries', N'delivery_status') IS NOT NULL
BEGIN
    DECLARE @constraint sysname;
    SELECT @constraint = dc.name
    FROM sys.default_constraints dc
    INNER JOIN sys.columns c
        ON c.object_id = dc.parent_object_id
       AND c.column_id = dc.parent_column_id
    WHERE dc.parent_object_id = OBJECT_ID(N'dbo.billing_trial_reminder_deliveries')
      AND c.name = N'delivery_status';

    IF @constraint IS NOT NULL
    BEGIN
        EXEC(N'ALTER TABLE dbo.billing_trial_reminder_deliveries DROP CONSTRAINT ' + QUOTENAME(@constraint));
    END;

    ALTER TABLE dbo.billing_trial_reminder_deliveries DROP COLUMN delivery_status;
END;
GO
