/*
  Rollback: 202_billing_commercial_promotion_public_website_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.billing_commercial_promotions', N'public_website_enabled') IS NOT NULL
BEGIN
    DECLARE @df SYSNAME;
    SELECT @df = dc.name
    FROM sys.default_constraints dc
    INNER JOIN sys.columns c
        ON c.default_object_id = dc.object_id
    WHERE dc.parent_object_id = OBJECT_ID(N'dbo.billing_commercial_promotions')
      AND c.name = N'public_website_enabled';

    IF @df IS NOT NULL
    BEGIN
        EXEC(N'ALTER TABLE dbo.billing_commercial_promotions DROP CONSTRAINT ' + QUOTENAME(@df));
    END;

    ALTER TABLE dbo.billing_commercial_promotions DROP COLUMN public_website_enabled;
END;
GO