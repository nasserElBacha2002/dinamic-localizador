/*
  Rollback: 187_employee_workday_occurrence_confirmation_rollback.sql

  Aborts before any schema change when an occurrence confirmation was stored.
  Does not touch operation_assignments.confirmed_at.
*/

IF OBJECT_ID(N'dbo.employee_workdays', N'U') IS NOT NULL
   AND COL_LENGTH(N'dbo.employee_workdays', N'confirmed_at') IS NOT NULL
   AND EXISTS (
        SELECT 1
        FROM dbo.employee_workdays
        WHERE confirmed_at IS NOT NULL
   )
BEGIN
  THROW 50187,
    N'Cannot rollback 187: employee_workdays.confirmed_at has occurrence confirmations',
    1;
END;
GO

IF EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_employee_workdays_confirmed'
    AND object_id = OBJECT_ID(N'dbo.employee_workdays')
)
  DROP INDEX IX_employee_workdays_confirmed ON dbo.employee_workdays;
GO

IF EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE name = N'CK_employee_workdays_occurrence_confirmation'
    AND parent_object_id = OBJECT_ID(N'dbo.employee_workdays')
)
  ALTER TABLE dbo.employee_workdays DROP CONSTRAINT CK_employee_workdays_occurrence_confirmation;
GO

IF COL_LENGTH(N'dbo.employee_workdays', N'confirmed_at') IS NOT NULL
  ALTER TABLE dbo.employee_workdays DROP COLUMN confirmed_at;
GO
