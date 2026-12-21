/*
  Rollback: 198_billing_fx_quotes_and_obligation_settlement_rollback.sql
  DIN-642 Fase 2 — DISPOSABLE DATABASES ONLY.
*/

IF OBJECT_ID(N'dbo.billing_fx_quotes', N'U') IS NOT NULL
    OR COL_LENGTH(N'dbo.billing_financial_obligations', N'settlement_agreed_amount') IS NOT NULL
    OR EXISTS (
        SELECT 1 FROM dbo.system_migrations
        WHERE migration_name = N'198_billing_fx_quotes_and_obligation_settlement.sql'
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
            THROW 50198, 'Rollback blocked: disposable ephemeral test database required (not dinamic_attendance or protected databases).', 1;
        END;

        DECLARE @fx_quote_rows INT = 0;
        DECLARE @converted_obligations INT = 0;

        IF OBJECT_ID(N'dbo.billing_fx_quotes', N'U') IS NOT NULL
        BEGIN
            SELECT @fx_quote_rows = COUNT(*)
            FROM dbo.billing_fx_quotes WITH (TABLOCKX, HOLDLOCK);
        END;

        IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_id') IS NOT NULL
        BEGIN
            SELECT @converted_obligations = COUNT(*)
            FROM dbo.billing_financial_obligations WITH (TABLOCKX, HOLDLOCK)
            WHERE fx_quote_id IS NOT NULL;
        END;

        IF @fx_quote_rows > 0 OR @converted_obligations > 0
        BEGIN
            THROW 50198, 'Rollback blocked: FX quotes or converted obligations would be destroyed.', 1;
        END;

        IF OBJECT_ID(N'dbo.TR_billing_fx_quotes_immutable', N'TR') IS NOT NULL
            DROP TRIGGER dbo.TR_billing_fx_quotes_immutable;

        IF OBJECT_ID(N'dbo.TR_billing_financial_obligations_fx_insert_guard', N'TR') IS NOT NULL
            DROP TRIGGER dbo.TR_billing_financial_obligations_fx_insert_guard;

        IF OBJECT_ID(N'dbo.billing_financial_obligations', N'U') IS NOT NULL
        BEGIN
            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_bfo_fx_quote'
                  AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
            )
            BEGIN
                ALTER TABLE dbo.billing_financial_obligations DROP CONSTRAINT FK_bfo_fx_quote;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.check_constraints
                WHERE name = N'CK_bfo_fx_snapshot_consistency'
                  AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
            )
            BEGIN
                ALTER TABLE dbo.billing_financial_obligations DROP CONSTRAINT CK_bfo_fx_snapshot_consistency;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.check_constraints
                WHERE name = N'CK_bfo_settlement_amount_non_negative'
                  AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
            )
            BEGIN
                ALTER TABLE dbo.billing_financial_obligations DROP CONSTRAINT CK_bfo_settlement_amount_non_negative;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.check_constraints
                WHERE name = N'CK_bfo_settlement_currency'
                  AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
            )
            BEGIN
                ALTER TABLE dbo.billing_financial_obligations DROP CONSTRAINT CK_bfo_settlement_currency;
            END;

            IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_rounding_policy') IS NOT NULL
                ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_rounding_policy;

            IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_effective_at') IS NOT NULL
                ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_quote_effective_at;

            IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_source') IS NOT NULL
                ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_quote_source;

            IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_rate') IS NOT NULL
                ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_quote_rate;

            IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_id') IS NOT NULL
                ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_quote_id;

            IF COL_LENGTH(N'dbo.billing_financial_obligations', N'settlement_currency') IS NOT NULL
                ALTER TABLE dbo.billing_financial_obligations DROP COLUMN settlement_currency;

            IF COL_LENGTH(N'dbo.billing_financial_obligations', N'settlement_agreed_amount') IS NOT NULL
                ALTER TABLE dbo.billing_financial_obligations DROP COLUMN settlement_agreed_amount;
        END;

        IF OBJECT_ID(N'dbo.billing_fx_quotes', N'U') IS NOT NULL
            DROP TABLE dbo.billing_fx_quotes;

        IF OBJECT_ID(N'dbo.TR_billing_financial_transfer_movements_insert_guard', N'TR') IS NOT NULL
            EXEC(N'
            CREATE OR ALTER TRIGGER dbo.TR_billing_financial_transfer_movements_insert_guard
            ON dbo.billing_financial_transfer_movements
            AFTER INSERT
            AS
            BEGIN
                SET NOCOUNT ON;

                IF EXISTS (
                    SELECT 1
                    FROM inserted i
                    INNER JOIN dbo.billing_financial_obligations o
                        ON o.id = i.billing_financial_obligation_id
                    WHERE i.currency COLLATE Latin1_General_CI_AS <> o.snapshot_currency COLLATE Latin1_General_CI_AS
                )
                BEGIN
                    THROW 50193, ''Payment movement currency must match obligation snapshot currency.'', 1;
                END;

                IF EXISTS (
                    SELECT 1
                    FROM inserted i
                    INNER JOIN dbo.billing_financial_transfer_movements original
                        ON original.id = i.reversed_movement_id
                    WHERE i.movement_kind = N''REVERSAL''
                      AND (
                            original.movement_kind <> N''PAYMENT''
                            OR original.amount <> i.amount
                            OR original.currency <> i.currency
                            OR original.billing_financial_obligation_id <> i.billing_financial_obligation_id
                      )
                )
                BEGIN
                    THROW 50193, ''Financial transfer reversal must exactly match the original payment amount, currency, and obligation.'', 1;
                END;
            END;
            ');

        IF OBJECT_ID(N'dbo.system_migrations', N'U') IS NOT NULL
        BEGIN
            DELETE FROM dbo.system_migrations
            WHERE migration_name = N'198_billing_fx_quotes_and_obligation_settlement.sql';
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