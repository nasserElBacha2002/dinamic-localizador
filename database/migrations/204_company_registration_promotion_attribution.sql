/*
  Migration: 204_company_registration_promotion_attribution.sql
  DIN-763 — persist marketing attribution on public promotion registration requests.

  Rollback: rollback/204_company_registration_promotion_attribution_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'marketing_attribution_json') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD marketing_attribution_json NVARCHAR(2000) NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE name = N'CK_company_registration_requests_marketing_attribution_json'
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD CONSTRAINT CK_company_registration_requests_marketing_attribution_json
            CHECK (marketing_attribution_json IS NULL OR ISJSON(marketing_attribution_json) = 1);
END;
GO