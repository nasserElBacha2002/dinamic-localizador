/*
  Rollback: 172_replacement_coverage_notifications_rollback.sql

  Reverses only migration 172:
  - absence_request_id and FK_replacement_requests_absence_request
  - CK_waan_alert_type value REPLACEMENT_MANUAL_LINK

  Does not drop columns added by 173 or 174.
  Restores the alert-type check from migration 150.
  Aborts before any schema change when rollback would drop stored data
  or reject rows that still use REPLACEMENT_MANUAL_LINK.
*/

IF OBJECT_ID(N'dbo.whatsapp_admin_alert_notifications', N'U') IS NOT NULL
   AND EXISTS (
        SELECT 1
        FROM dbo.whatsapp_admin_alert_notifications
        WHERE alert_type = N'REPLACEMENT_MANUAL_LINK'
   )
BEGIN
  THROW 50172,
    N'Cannot rollback 172: whatsapp_admin_alert_notifications rows use REPLACEMENT_MANUAL_LINK',
    1;
END;
GO

IF OBJECT_ID(N'dbo.replacement_requests', N'U') IS NOT NULL
   AND COL_LENGTH(N'dbo.replacement_requests', N'absence_request_id') IS NOT NULL
   AND EXISTS (
        SELECT 1
        FROM dbo.replacement_requests
        WHERE absence_request_id IS NOT NULL
   )
BEGIN
  THROW 50172,
    N'Cannot rollback 172: replacement_requests.absence_request_id is populated',
    1;
END;
GO

IF EXISTS (
  SELECT 1 FROM sys.foreign_keys
  WHERE name = N'FK_replacement_requests_absence_request'
    AND parent_object_id = OBJECT_ID(N'dbo.replacement_requests')
)
  ALTER TABLE dbo.replacement_requests DROP CONSTRAINT FK_replacement_requests_absence_request;
GO

IF COL_LENGTH(N'dbo.replacement_requests', N'absence_request_id') IS NOT NULL
  ALTER TABLE dbo.replacement_requests DROP COLUMN absence_request_id;
GO

IF OBJECT_ID(N'dbo.whatsapp_admin_alert_notifications', N'U') IS NOT NULL
BEGIN
  IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_waan_alert_type'
      AND parent_object_id = OBJECT_ID(N'dbo.whatsapp_admin_alert_notifications')
  )
    ALTER TABLE dbo.whatsapp_admin_alert_notifications DROP CONSTRAINT CK_waan_alert_type;

  ALTER TABLE dbo.whatsapp_admin_alert_notifications ADD CONSTRAINT CK_waan_alert_type CHECK (alert_type IN (
    N'EMPLOYEE_UNAVAILABLE',
    N'MISSING_CHECKIN_AFTER_OPERATION',
    N'FORWARDED_LOCATION_REJECTED',
    N'ABSENCE_REQUEST_PENDING',
    N'ATTENDANCE_THRESHOLD_CROSSED',
    N'ATTENDANCE_CONFIRMATION_MISSING',
    N'MISSING_CHECKIN_AFTER_START',
    N'MISSING_CHECKOUT_AFTER_END',
    N'REPLACEMENT_REQUEST'));
END;
GO
