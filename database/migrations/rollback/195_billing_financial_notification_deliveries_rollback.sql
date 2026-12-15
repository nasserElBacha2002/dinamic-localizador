/*
  Rollback: 195_billing_financial_notification_deliveries_rollback.sql
  DIN-634 Fase 4 — DISPOSABLE DATABASES ONLY.

  Connection context must be din_test_<uuid> or din406_bce_<digits> (see ephemeral-database-names.ts).
*/

IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
    OR EXISTS (
        SELECT 1 FROM dbo.system_migrations
        WHERE migration_name = N'195_billing_financial_notification_deliveries.sql'
    )
BEGIN
    SET XACT_ABORT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @connected_db SYSNAME = DB_NAME();
        DECLARE @is_integration_ephemeral BIT = 0;
        DECLARE @is_billing_ephemeral BIT = 0;
        DECLARE @billing_suffix NVARCHAR(128) = NULL;

        IF LEN(@connected_db) = 45
           AND LEFT(@connected_db, 9) = N'din_test_'
           AND TRY_CONVERT(UNIQUEIDENTIFIER, SUBSTRING(@connected_db, 10, 36)) IS NOT NULL
        BEGIN
            SET @is_integration_ephemeral = 1;
        END;

        IF LEN(@connected_db) > 11
           AND LEFT(@connected_db, 11) = N'din406_bce_'
        BEGIN
            SET @billing_suffix = SUBSTRING(@connected_db, 12, LEN(@connected_db) - 11);
            IF LEN(@billing_suffix) > 0
               AND @billing_suffix NOT LIKE N'%[^0-9]%'
            BEGIN
                SET @is_billing_ephemeral = 1;
            END;
        END;

        IF @connected_db = N'dinamic_attendance'
           OR (@is_integration_ephemeral = 0 AND @is_billing_ephemeral = 0)
        BEGIN
            THROW 50195, 'Rollback blocked: disposable ephemeral test database required (not dinamic_attendance or protected databases).', 1;
        END;

        DECLARE @notification_rows INT = 0;

        IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
        BEGIN
            SELECT @notification_rows = COUNT(*)
            FROM dbo.billing_financial_notification_deliveries WITH (TABLOCKX, HOLDLOCK);
        END;

        IF @notification_rows > 0
        BEGIN
            THROW 50195, 'Rollback blocked: billing financial notification deliveries contain data.', 1;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_suspensions', N'U') IS NOT NULL
           OR EXISTS (
                SELECT 1 FROM dbo.system_migrations
                WHERE migration_name = N'196_billing_financial_suspensions.sql'
           )
        BEGIN
            THROW 50195, 'Rollback blocked: roll back 196 before 195.', 1;
        END;

        IF OBJECT_ID(N'dbo.TR_bfnd_references_guard', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_bfnd_references_guard;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
        BEGIN
            DROP TABLE dbo.billing_financial_notification_deliveries;
        END;

        IF OBJECT_ID(N'dbo.system_migrations', N'U') IS NOT NULL
        BEGIN
            DELETE FROM dbo.system_migrations
            WHERE migration_name = N'195_billing_financial_notification_deliveries.sql';
        END;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO