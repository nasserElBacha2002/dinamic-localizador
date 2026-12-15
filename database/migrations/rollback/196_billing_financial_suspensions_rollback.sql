/*
  Rollback: 196_billing_financial_suspensions_rollback.sql
  DIN-634 Fase 5 — DISPOSABLE DATABASES ONLY.
*/

IF OBJECT_ID(N'dbo.billing_financial_suspensions', N'U') IS NOT NULL
    OR OBJECT_ID(N'dbo.billing_financial_suspension_worker_cursors', N'U') IS NOT NULL
    OR EXISTS (
        SELECT 1 FROM dbo.system_migrations
        WHERE migration_name = N'196_billing_financial_suspensions.sql'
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
            THROW 50196, 'Rollback blocked: disposable ephemeral test database required (not dinamic_attendance or protected databases).', 1;
        END;

        DECLARE @suspension_rows INT = 0;

        IF OBJECT_ID(N'dbo.billing_financial_suspensions', N'U') IS NOT NULL
        BEGIN
            SELECT @suspension_rows = COUNT(*)
            FROM dbo.billing_financial_suspensions WITH (TABLOCKX, HOLDLOCK);
        END;

        IF @suspension_rows > 0
        BEGIN
            THROW 50196, 'Rollback blocked: billing financial suspensions contain data.', 1;
        END;

        DECLARE @suspension_notification_rows INT = 0;
        IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
        BEGIN
            SELECT @suspension_notification_rows = COUNT(*)
            FROM dbo.billing_financial_notification_deliveries WITH (TABLOCKX, HOLDLOCK)
            WHERE notification_kind IN (
                N'SUSPENSION_PROXIMITY',
                N'SUSPENSION_APPLIED',
                N'SUSPENSION_RESOLVED'
            );
        END;

        IF @suspension_notification_rows > 0
        BEGIN
            THROW 50196, 'Rollback blocked: billing financial suspension notifications contain data.', 1;
        END;

        IF OBJECT_ID(N'dbo.TR_billing_financial_suspension_obligations_immutable', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_billing_financial_suspension_obligations_immutable;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
           AND EXISTS (
               SELECT 1 FROM sys.check_constraints
               WHERE name = N'CK_bfnd_suspension_episode_requires_id'
                 AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_notification_deliveries')
           )
        BEGIN
            ALTER TABLE dbo.billing_financial_notification_deliveries
                DROP CONSTRAINT CK_bfnd_suspension_episode_requires_id;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
           AND EXISTS (
               SELECT 1 FROM sys.check_constraints
               WHERE name = N'CK_bfnd_suspension_proximity_requires_obligation'
                 AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_notification_deliveries')
           )
        BEGIN
            ALTER TABLE dbo.billing_financial_notification_deliveries
                DROP CONSTRAINT CK_bfnd_suspension_proximity_requires_obligation;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
           AND EXISTS (
               SELECT 1 FROM sys.foreign_keys
               WHERE name = N'FK_bfnd_suspension_company'
                 AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_notification_deliveries')
           )
        BEGIN
            ALTER TABLE dbo.billing_financial_notification_deliveries
                DROP CONSTRAINT FK_bfnd_suspension_company;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
           AND COL_LENGTH(N'dbo.billing_financial_notification_deliveries', N'billing_financial_suspension_id') IS NOT NULL
        BEGIN
            ALTER TABLE dbo.billing_financial_notification_deliveries
                DROP COLUMN billing_financial_suspension_id;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_suspension_obligations', N'U') IS NOT NULL
        BEGIN
            DROP TABLE dbo.billing_financial_suspension_obligations;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_suspension_worker_cursors', N'U') IS NOT NULL
        BEGIN
            DROP TABLE dbo.billing_financial_suspension_worker_cursors;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_suspensions', N'U') IS NOT NULL
        BEGIN
            DROP TABLE dbo.billing_financial_suspensions;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
           AND EXISTS (
               SELECT 1 FROM sys.check_constraints
               WHERE name = N'CK_bfnd_notification_kind'
                 AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_notification_deliveries')
           )
        BEGIN
            ALTER TABLE dbo.billing_financial_notification_deliveries
                DROP CONSTRAINT CK_bfnd_notification_kind;

            ALTER TABLE dbo.billing_financial_notification_deliveries
                ADD CONSTRAINT CK_bfnd_notification_kind
                    CHECK (notification_kind IN (
                        N'PAID_CONTRACT_CONFIRMATION',
                        N'NEW_OBLIGATION',
                        N'DUE_REMINDER_BEFORE',
                        N'DUE_REMINDER_ON',
                        N'PAYMENT_PARTIAL',
                        N'PAYMENT_COMPLETE',
                        N'PAYMENT_REVERSAL'
                    ));
        END;

        IF OBJECT_ID(N'dbo.system_migrations', N'U') IS NOT NULL
        BEGIN
            DELETE FROM dbo.system_migrations
            WHERE migration_name = N'196_billing_financial_suspensions.sql';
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