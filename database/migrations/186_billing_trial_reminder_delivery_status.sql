/*
  Migration: 186_billing_trial_reminder_delivery_status.sql
  DIN-584 — atomic reminder reservation status for databases that applied 185
  before delivery_status existed.

  Rollback: rollback/186_billing_trial_reminder_delivery_status_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_trial_reminder_deliveries', N'U') IS NOT NULL
   AND COL_LENGTH(N'dbo.billing_trial_reminder_deliveries', N'delivery_status') IS NULL
BEGIN
    ALTER TABLE dbo.billing_trial_reminder_deliveries
        ADD delivery_status NVARCHAR(20) NOT NULL
            CONSTRAINT DF_billing_trial_reminder_deliveries_status DEFAULT N'SENT';
END;
GO

IF OBJECT_ID(N'dbo.billing_trial_reminder_deliveries', N'U') IS NOT NULL
   AND NOT EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE name = N'CK_billing_trial_reminder_deliveries_status'
          AND parent_object_id = OBJECT_ID(N'dbo.billing_trial_reminder_deliveries')
   )
BEGIN
    ALTER TABLE dbo.billing_trial_reminder_deliveries
        ADD CONSTRAINT CK_billing_trial_reminder_deliveries_status
            CHECK (delivery_status IN (N'RESERVED', N'SENT', N'UNCERTAIN'));
END;
GO
