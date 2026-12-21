/*
  Rollback: 201_billing_commercial_promotion_subscription_link_rollback.sql
  DISPOSABLE DATABASES ONLY.
*/

IF COL_LENGTH(N'dbo.billing_commercial_promotion_adhesions', N'billing_subscription_id') IS NOT NULL
    OR EXISTS (
        SELECT 1 FROM dbo.system_migrations
        WHERE migration_name = N'201_billing_commercial_promotion_subscription_link.sql'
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
            FROM dbo.billing_commercial_promotion_adhesions
            WHERE billing_subscription_id IS NOT NULL
        )
        BEGIN
            THROW 50201, 'Rollback blocked: contractual subscription links exist on promotion adhesions.', 1;
        END;

        IF EXISTS (
            SELECT 1
            FROM dbo.billing_commercial_promotion_adhesion_events
            WHERE event_type = N'CANCELLATION_REQUESTED'
        )
        BEGIN
            THROW 50201, 'Rollback blocked: cancellation request audit events exist.', 1;
        END;

        IF OBJECT_ID(N'dbo.tr_bcpa_subscription_company_guard', N'TR') IS NOT NULL
            DROP TRIGGER dbo.tr_bcpa_subscription_company_guard;

        IF EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE name = N'UQ_bcpa_open_subscription'
              AND object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions')
        )
            DROP INDEX UQ_bcpa_open_subscription ON dbo.billing_commercial_promotion_adhesions;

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
                        N'CANCELLED',
                        N'LIFECYCLE_RECONCILED',
                        N'CANCELLATION_ASSESSED'
                    )
                );

        IF EXISTS (
            SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_bcpa_billing_subscription'
        )
            ALTER TABLE dbo.billing_commercial_promotion_adhesions DROP CONSTRAINT FK_bcpa_billing_subscription;

        IF EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE name = N'IX_bcpa_company_subscription'
              AND object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions')
        )
            DROP INDEX IX_bcpa_company_subscription ON dbo.billing_commercial_promotion_adhesions;

        IF COL_LENGTH(N'dbo.billing_commercial_promotion_adhesions', N'billing_subscription_id') IS NOT NULL
            ALTER TABLE dbo.billing_commercial_promotion_adhesions DROP COLUMN billing_subscription_id;

        DELETE FROM dbo.system_migrations
        WHERE migration_name = N'201_billing_commercial_promotion_subscription_link.sql';

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO