/*
  Rollback: 178_company_registration_checkout_rollback.sql
*/

USE dinamic_attendance;
GO

IF EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_company_registration_requests_request_digest'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    DROP INDEX IX_company_registration_requests_request_digest ON dbo.company_registration_requests;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_company_registration_requests_simulation_outcome'
)
BEGIN
    ALTER TABLE dbo.company_registration_requests DROP CONSTRAINT CK_company_registration_requests_simulation_outcome;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'simulation_outcome') IS NOT NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests DROP COLUMN simulation_outcome;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'billing_subscription_id') IS NOT NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests DROP COLUMN billing_subscription_id;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'company_id') IS NOT NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests DROP COLUMN company_id;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'request_digest') IS NOT NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests DROP COLUMN request_digest;
END;
GO