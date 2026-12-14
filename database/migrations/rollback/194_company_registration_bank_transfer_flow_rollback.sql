/*
  Rollback: 194_company_registration_bank_transfer_flow_rollback.sql
  DIN-634 Fase 3 — DISPOSABLE DATABASES ONLY.

  Blocks rollback when CHECKOUT_BANK_TRANSFER registration requests exist.

  Connection context must be din_test_<uuid> or din406_bce_<digits> (see ephemeral-database-names.ts).
*/

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_company_registration_requests_registration_flow'
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
    OR OBJECT_ID(N'dbo.company_registration_requests', N'U') IS NOT NULL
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
            THROW 50194, 'Rollback blocked: disposable ephemeral test database required (not dinamic_attendance or protected databases).', 1;
        END;

        DECLARE @bank_transfer_rows INT = 0;
        IF OBJECT_ID(N'dbo.company_registration_requests', N'U') IS NOT NULL
        BEGIN
            SELECT @bank_transfer_rows = COUNT(*)
            FROM dbo.company_registration_requests WITH (TABLOCKX, HOLDLOCK)
            WHERE registration_flow = N'CHECKOUT_BANK_TRANSFER';
        END;

        IF @bank_transfer_rows > 0
        BEGIN
            THROW 50194, 'Rollback blocked: CHECKOUT_BANK_TRANSFER registration requests exist.', 1;
        END;

        IF EXISTS (
            SELECT 1 FROM sys.check_constraints
            WHERE name = N'CK_company_registration_requests_registration_flow'
              AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
        )
        BEGIN
            ALTER TABLE dbo.company_registration_requests
                DROP CONSTRAINT CK_company_registration_requests_registration_flow;
        END;

        ALTER TABLE dbo.company_registration_requests
            ADD CONSTRAINT CK_company_registration_requests_registration_flow
                CHECK (registration_flow IN (N'CHECKOUT_SIMULATION', N'FREE_TRIAL'));

        IF OBJECT_ID(N'dbo.system_migrations', N'U') IS NOT NULL
        BEGIN
            DELETE FROM dbo.system_migrations
            WHERE migration_name = N'194_company_registration_bank_transfer_flow.sql';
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