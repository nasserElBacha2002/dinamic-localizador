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
        DECLARE @is_integration_ephemeral BIT = 0;
        DECLARE @is_billing_ephemeral BIT = 0;

        IF LEN(@connected_db) = 45
           AND LEFT(@connected_db, 9) = N'din_test_'
           AND TRY_CONVERT(UNIQUEIDENTIFIER, SUBSTRING(@connected_db, 10, 36)) IS NOT NULL
        BEGIN
            SET @is_integration_ephemeral = 1;
        END;

        IF LEN(@connected_db) > 11 AND LEFT(@connected_db, 11) = N'din406_bce_'
        BEGIN
            SET @is_billing_ephemeral = 1;
        END;

        IF @connected_db = N'dinamic_attendance'
           OR (@is_integration_ephemeral = 0 AND @is_billing_ephemeral = 0)
        BEGIN
            THROW 50200, 'Rollback blocked: disposable ephemeral test database required.', 1;
        END;

        IF EXISTS (
            SELECT 1
            FROM dbo.billing_commercial_promotions
            WHERE cancellation_policy_json IS NOT NULL
        )
        BEGIN
            THROW 50200, 'Rollback blocked: configured cancellation policies would be destroyed.', 1;
        END;

        IF COL_LENGTH(N'dbo.billing_commercial_promotions', N'cancellation_policy_json') IS NOT NULL
        BEGIN
            EXEC(N'
CREATE OR ALTER TRIGGER dbo.TR_bcp_guard
ON dbo.billing_commercial_promotions
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (
        SELECT 1 FROM inserted i
        WHERE NOT EXISTS (SELECT 1 FROM deleted d WHERE d.id = i.id) AND i.status <> N''DRAFT''
    ) THROW 50197, ''New commercial promotions must be created as DRAFT.'', 1;
    IF EXISTS (
        SELECT 1 FROM inserted i INNER JOIN deleted d ON d.id = i.id WHERE i.promotion_code <> d.promotion_code
    ) THROW 50197, ''Commercial promotion code is immutable.'', 1;
    IF EXISTS (
        SELECT 1 FROM inserted i INNER JOIN deleted d ON d.id = i.id
        WHERE (
            i.billing_plan_id <> d.billing_plan_id
            OR i.reference_currency <> d.reference_currency
            OR i.reference_monthly_amount <> d.reference_monthly_amount
            OR i.terms_version <> d.terms_version
        )
        AND (d.status <> N''DRAFT'' OR EXISTS (
            SELECT 1 FROM dbo.billing_commercial_promotion_adhesions a WHERE a.promotion_id = d.id))
    ) THROW 50197, ''Promotion economic conditions are immutable after publish or adhesion.'', 1;
END;
            ');

            IF EXISTS (
                SELECT 1 FROM sys.check_constraints
                WHERE name = N'CK_bcp_cancellation_policy_json'
                  AND parent_object_id = OBJECT_ID(N'dbo.billing_commercial_promotions')
            )
            BEGIN
                ALTER TABLE dbo.billing_commercial_promotions
                    DROP CONSTRAINT CK_bcp_cancellation_policy_json;
            END;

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