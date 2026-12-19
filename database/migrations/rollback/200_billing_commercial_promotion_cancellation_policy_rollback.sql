/*
  Rollback: 200_billing_commercial_promotion_cancellation_policy_rollback.sql
  DISPOSABLE DATABASES ONLY.
*/

IF COL_LENGTH(N'dbo.billing_commercial_promotions', N'cancellation_policy_json') IS NOT NULL
    OR EXISTS (
        SELECT 1 FROM dbo.system_migrations
        WHERE migration_name = N'200_billing_commercial_promotion_cancellation_policy.sql'
    )
BEGIN
    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @connected_db SYSNAME = DB_NAME();
        IF @connected_db = N'dinamic_attendance'
           OR (
               NOT (LEN(@connected_db) = 45 AND LEFT(@connected_db, 9) = N'din_test_')
               AND NOT (LEN(@connected_db) > 11 AND LEFT(@connected_db, 11) = N'din406_bce_')
           )
        BEGIN
            THROW 50200, 'Rollback blocked: disposable ephemeral test database required.', 1;
        END;

        IF COL_LENGTH(N'dbo.billing_commercial_promotions', N'cancellation_policy_json') IS NOT NULL
        BEGIN
            ALTER TABLE dbo.billing_commercial_promotions DROP COLUMN cancellation_policy_json;
        END;

        DELETE FROM dbo.system_migrations
        WHERE migration_name = N'200_billing_commercial_promotion_cancellation_policy.sql';

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO