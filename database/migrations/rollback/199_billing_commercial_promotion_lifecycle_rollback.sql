/*
  Rollback: 199_billing_commercial_promotion_lifecycle_rollback.sql
  DIN-642 Fase 3 — DISPOSABLE DATABASES ONLY.
*/

IF COL_LENGTH(N'dbo.billing_commercial_promotion_adhesions', N'commitment_started_on') IS NOT NULL
    OR EXISTS (
        SELECT 1 FROM dbo.system_migrations
        WHERE migration_name = N'199_billing_commercial_promotion_lifecycle.sql'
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
            THROW 50199, 'Rollback blocked: disposable ephemeral test database required.', 1;
        END;

        IF EXISTS (
            SELECT 1
            FROM dbo.billing_commercial_promotion_adhesion_events
            WHERE event_type IN (N'LIFECYCLE_RECONCILED', N'CANCELLATION_ASSESSED')
        )
        BEGIN
            THROW 50199, 'Rollback blocked: lifecycle adhesion events would be destroyed.', 1;
        END;

        IF EXISTS (
            SELECT 1
            FROM dbo.billing_commercial_promotion_adhesions
            WHERE commitment_started_on IS NOT NULL
        )
        BEGIN
            THROW 50199, 'Rollback blocked: contractual commitment start dates would be destroyed.', 1;
        END;

        IF EXISTS (
            SELECT 1 FROM sys.check_constraints
            WHERE name = N'CK_bcpae_event_type'
              AND parent_object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesion_events')
        )
        BEGIN
            ALTER TABLE dbo.billing_commercial_promotion_adhesion_events DROP CONSTRAINT CK_bcpae_event_type;
        END;

        ALTER TABLE dbo.billing_commercial_promotion_adhesion_events
            ADD CONSTRAINT CK_bcpae_event_type
                CHECK (
                    event_type IN (
                        N'CREATED',
                        N'STATUS_CHANGED',
                        N'ACCEPTANCE_RECORDED',
                        N'CANCELLED'
                    )
                );

        IF EXISTS (
            SELECT 1 FROM sys.check_constraints
            WHERE name = N'CK_bcpa_commitment_started'
              AND parent_object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions')
        )
        BEGIN
            ALTER TABLE dbo.billing_commercial_promotion_adhesions DROP CONSTRAINT CK_bcpa_commitment_started;
        END;

        IF COL_LENGTH(N'dbo.billing_commercial_promotion_adhesions', N'commitment_started_on') IS NOT NULL
        BEGIN
            ALTER TABLE dbo.billing_commercial_promotion_adhesions DROP COLUMN commitment_started_on;
        END;

        IF EXISTS (
            SELECT 1 FROM dbo.system_migrations
            WHERE migration_name = N'199_billing_commercial_promotion_lifecycle.sql'
        )
        BEGIN
            DELETE FROM dbo.system_migrations
            WHERE migration_name = N'199_billing_commercial_promotion_lifecycle.sql';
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