/*
  Rollback: 204_company_registration_promotion_attribution.sql
*/

USE dinamic_attendance;
GO

IF EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE name = N'CK_company_registration_requests_marketing_attribution_json'
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    ALTER TABLE dbo.company_registration_requests
        DROP CONSTRAINT CK_company_registration_requests_marketing_attribution_json;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'marketing_attribution_json') IS NOT NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        DROP COLUMN marketing_attribution_json;
END;
GO

IF OBJECT_ID(N'dbo.system_migrations', N'U') IS NOT NULL
BEGIN
    DELETE FROM dbo.system_migrations
    WHERE migration_name = N'204_company_registration_promotion_attribution.sql';
END;
GO