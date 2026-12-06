/*
  Migration: 187_employee_workday_occurrence_confirmation.sql
  DIN-496 — occurrence confirmation for RECURRING WhatsApp replies.

  operation_assignments.confirmed_at stays the ONE_TIME / legacy assignment source.
  A recurring assignment covers many workdays, so a confirmation must not be
  written there. employee_workdays.confirmed_at is the occurrence marker, parallel
  to unavailable_at (migration 150).

  No backfill from operation_assignments.confirmed_at: that value is not
  per workday and would mark every future occurrence as confirmed.

  Rollback: rollback/187_employee_workday_occurrence_confirmation_rollback.sql
*/

IF OBJECT_ID(N'dbo.employee_workdays', N'U') IS NULL
BEGIN
  THROW 50187, N'Precondition failed: dbo.employee_workdays missing', 1;
END;
GO

IF COL_LENGTH(N'dbo.employee_workdays', N'confirmed_at') IS NULL
  ALTER TABLE dbo.employee_workdays ADD confirmed_at DATETIME2 NULL;
GO

IF COL_LENGTH(N'dbo.employee_workdays', N'confirmed_at') IS NULL
BEGIN
  THROW 50187, N'confirmed_at column missing after ADD', 1;
END;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE name = N'CK_employee_workdays_occurrence_confirmation'
    AND parent_object_id = OBJECT_ID(N'dbo.employee_workdays')
)
BEGIN
  ALTER TABLE dbo.employee_workdays
    ADD CONSTRAINT CK_employee_workdays_occurrence_confirmation
      CHECK (confirmed_at IS NULL OR unavailable_at IS NULL);
END;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_employee_workdays_confirmed'
    AND object_id = OBJECT_ID(N'dbo.employee_workdays')
)
BEGIN
  CREATE INDEX IX_employee_workdays_confirmed
    ON dbo.employee_workdays (company_id, confirmed_at)
    WHERE confirmed_at IS NOT NULL;
END;
GO
