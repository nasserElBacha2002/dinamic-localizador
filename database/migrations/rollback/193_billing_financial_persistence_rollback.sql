/*
  Rollback: 193_billing_financial_persistence_rollback.sql
  DIN-634 Fase 1.1 — DISPOSABLE DATABASES ONLY.

  Drops movements before obligations; blocks when financial rows exist (no silent loss).
  Removes system_migrations registration and composite parent indexes added by 193.

  Connection context must be din_test_<uuid> or din406_bce_<digits> (see ephemeral-database-names.ts).
*/

IF OBJECT_ID(N'dbo.billing_financial_transfer_movements', N'U') IS NOT NULL
    OR OBJECT_ID(N'dbo.billing_financial_obligations', N'U') IS NOT NULL
    OR EXISTS (
        SELECT 1 FROM dbo.system_migrations
        WHERE migration_name = N'193_billing_financial_persistence.sql'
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
            THROW 50193, 'Rollback blocked: disposable ephemeral test database required (not dinamic_attendance or protected databases).', 1;
        END;

        DECLARE @financial_movement_rows INT = 0;
        DECLARE @financial_obligation_rows INT = 0;

        IF OBJECT_ID(N'dbo.billing_financial_transfer_movements', N'U') IS NOT NULL
        BEGIN
            SELECT @financial_movement_rows = COUNT(*)
            FROM dbo.billing_financial_transfer_movements WITH (TABLOCKX, HOLDLOCK);
        END;

        IF OBJECT_ID(N'dbo.billing_financial_obligations', N'U') IS NOT NULL
        BEGIN
            SELECT @financial_obligation_rows = COUNT(*)
            FROM dbo.billing_financial_obligations WITH (TABLOCKX, HOLDLOCK);
        END;

        IF @financial_movement_rows > 0
        BEGIN
            THROW 50193, 'Rollback blocked: billing financial transfer movements contain data.', 1;
        END;

        IF @financial_obligation_rows > 0
        BEGIN
            THROW 50193, 'Rollback blocked: billing financial obligations contain data.', 1;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NOT NULL
           OR OBJECT_ID(N'dbo.billing_financial_suspensions', N'U') IS NOT NULL
           OR EXISTS (
                SELECT 1 FROM dbo.system_migrations
                WHERE migration_name IN (
                    N'195_billing_financial_notification_deliveries.sql',
                    N'196_billing_financial_suspensions.sql'
                )
           )
        BEGIN
            THROW 50193, 'Rollback blocked: roll back 196 then 195 before 193.', 1;
        END;

        IF OBJECT_ID(N'dbo.TR_billing_financial_transfer_movements_insert_guard', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_billing_financial_transfer_movements_insert_guard;
        END;

        IF OBJECT_ID(N'dbo.TR_billing_financial_transfer_movements_immutable', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_billing_financial_transfer_movements_immutable;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_transfer_movements', N'U') IS NOT NULL
        BEGIN
            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_bftm_reversed_movement_company'
                  AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_transfer_movements')
            )
            BEGIN
                ALTER TABLE dbo.billing_financial_transfer_movements
                    DROP CONSTRAINT FK_bftm_reversed_movement_company;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'UX_bftm_company_reversed_movement'
                  AND object_id = OBJECT_ID(N'dbo.billing_financial_transfer_movements')
            )
            BEGIN
                DROP INDEX UX_bftm_company_reversed_movement
                    ON dbo.billing_financial_transfer_movements;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'IX_bftm_obligation_effective'
                  AND object_id = OBJECT_ID(N'dbo.billing_financial_transfer_movements')
            )
            BEGIN
                DROP INDEX IX_bftm_obligation_effective
                    ON dbo.billing_financial_transfer_movements;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'UQ_bftm_company_id'
                  AND object_id = OBJECT_ID(N'dbo.billing_financial_transfer_movements')
            )
            BEGIN
                DROP INDEX UQ_bftm_company_id
                    ON dbo.billing_financial_transfer_movements;
            END;

            DROP TABLE dbo.billing_financial_transfer_movements;
        END;

        IF OBJECT_ID(N'dbo.TR_billing_financial_obligations_immutable', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_billing_financial_obligations_immutable;
        END;

        IF OBJECT_ID(N'dbo.billing_financial_obligations', N'U') IS NOT NULL
        BEGIN
            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'IX_bfo_subscription_term'
                  AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
            )
            BEGIN
                DROP INDEX IX_bfo_subscription_term ON dbo.billing_financial_obligations;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'IX_bfo_company_due_at'
                  AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
            )
            BEGIN
                DROP INDEX IX_bfo_company_due_at ON dbo.billing_financial_obligations;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'UX_bfo_company_subscription_contract_period'
                  AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
            )
            BEGIN
                DROP INDEX UX_bfo_company_subscription_contract_period
                    ON dbo.billing_financial_obligations;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE name = N'UQ_bfo_company_id'
                  AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
            )
            BEGIN
                DROP INDEX UQ_bfo_company_id ON dbo.billing_financial_obligations;
            END;

            DROP TABLE dbo.billing_financial_obligations;
        END;

        IF EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE name = N'UQ_billing_subscription_terms_subscription_id'
              AND object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
        )
        BEGIN
            DROP INDEX UQ_billing_subscription_terms_subscription_id
                ON dbo.billing_subscription_terms;
        END;

        IF EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE name = N'UQ_billing_subscriptions_company_id'
              AND object_id = OBJECT_ID(N'dbo.billing_subscriptions')
        )
        BEGIN
            DROP INDEX UQ_billing_subscriptions_company_id
                ON dbo.billing_subscriptions;
        END;

        IF OBJECT_ID(N'dbo.system_migrations', N'U') IS NOT NULL
        BEGIN
            DELETE FROM dbo.system_migrations
            WHERE migration_name = N'193_billing_financial_persistence.sql';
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