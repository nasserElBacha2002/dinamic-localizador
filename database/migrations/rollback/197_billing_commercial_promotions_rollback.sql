/*
  Rollback: 197_billing_commercial_promotions_rollback.sql
  DIN-642 Fase 1 — DISPOSABLE DATABASES ONLY.
*/

IF OBJECT_ID(N'dbo.billing_commercial_promotions', N'U') IS NOT NULL
    OR OBJECT_ID(N'dbo.billing_commercial_promotion_stages', N'U') IS NOT NULL
    OR OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions', N'U') IS NOT NULL
    OR OBJECT_ID(N'dbo.fn_billing_promotion_adhesion_first_status', N'FN') IS NOT NULL
    OR EXISTS (
        SELECT 1 FROM dbo.system_migrations
        WHERE migration_name = N'197_billing_commercial_promotions.sql'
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
            THROW 50197, 'Rollback blocked: disposable ephemeral test database required (not dinamic_attendance or protected databases).', 1;
        END;

        DECLARE @promotion_rows INT = 0;
        DECLARE @adhesion_rows INT = 0;
        DECLARE @acceptance_rows INT = 0;

        IF OBJECT_ID(N'dbo.billing_commercial_promotions', N'U') IS NOT NULL
        BEGIN
            SELECT @promotion_rows = COUNT(*)
            FROM dbo.billing_commercial_promotions WITH (TABLOCKX, HOLDLOCK);
        END;

        IF OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions', N'U') IS NOT NULL
        BEGIN
            SELECT @adhesion_rows = COUNT(*)
            FROM dbo.billing_commercial_promotion_adhesions WITH (TABLOCKX, HOLDLOCK);
        END;

        IF OBJECT_ID(N'dbo.billing_commercial_promotion_acceptances', N'U') IS NOT NULL
        BEGIN
            SELECT @acceptance_rows = COUNT(*)
            FROM dbo.billing_commercial_promotion_acceptances WITH (TABLOCKX, HOLDLOCK);
        END;

        IF @promotion_rows > 0 OR @adhesion_rows > 0 OR @acceptance_rows > 0
        BEGIN
            THROW 50197, 'Rollback blocked: commercial promotions or adhesions contain data.', 1;
        END;

        IF OBJECT_ID(N'dbo.TR_bcpae_immutable', N'TR') IS NOT NULL DROP TRIGGER dbo.TR_bcpae_immutable;
        IF OBJECT_ID(N'dbo.TR_bcpe_immutable', N'TR') IS NOT NULL DROP TRIGGER dbo.TR_bcpe_immutable;
        IF OBJECT_ID(N'dbo.TR_bcpx_immutable', N'TR') IS NOT NULL DROP TRIGGER dbo.TR_bcpx_immutable;
        IF OBJECT_ID(N'dbo.TR_bcpas_immutable', N'TR') IS NOT NULL DROP TRIGGER dbo.TR_bcpas_immutable;
        IF OBJECT_ID(N'dbo.TR_bcpa_update_guard', N'TR') IS NOT NULL DROP TRIGGER dbo.TR_bcpa_update_guard;
        IF OBJECT_ID(N'dbo.TR_bcpa_insert_guard', N'TR') IS NOT NULL DROP TRIGGER dbo.TR_bcpa_insert_guard;
        IF OBJECT_ID(N'dbo.TR_bcps_frozen', N'TR') IS NOT NULL DROP TRIGGER dbo.TR_bcps_frozen;
        IF OBJECT_ID(N'dbo.TR_bcp_guard', N'TR') IS NOT NULL DROP TRIGGER dbo.TR_bcp_guard;

        IF OBJECT_ID(N'dbo.fn_billing_promotion_adhesion_next_status', N'FN') IS NOT NULL
            DROP FUNCTION dbo.fn_billing_promotion_adhesion_next_status;
        IF OBJECT_ID(N'dbo.fn_billing_promotion_adhesion_last_status', N'FN') IS NOT NULL
            DROP FUNCTION dbo.fn_billing_promotion_adhesion_last_status;
        IF OBJECT_ID(N'dbo.fn_billing_promotion_adhesion_first_status', N'FN') IS NOT NULL
            DROP FUNCTION dbo.fn_billing_promotion_adhesion_first_status;

        IF OBJECT_ID(N'dbo.billing_commercial_promotion_adhesion_events', N'U') IS NOT NULL
            DROP TABLE dbo.billing_commercial_promotion_adhesion_events;
        IF OBJECT_ID(N'dbo.billing_commercial_promotion_events', N'U') IS NOT NULL
            DROP TABLE dbo.billing_commercial_promotion_events;
        IF OBJECT_ID(N'dbo.billing_commercial_promotion_acceptances', N'U') IS NOT NULL
            DROP TABLE dbo.billing_commercial_promotion_acceptances;
        IF OBJECT_ID(N'dbo.billing_commercial_promotion_adhesion_stages', N'U') IS NOT NULL
            DROP TABLE dbo.billing_commercial_promotion_adhesion_stages;
        IF OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions', N'U') IS NOT NULL
            DROP TABLE dbo.billing_commercial_promotion_adhesions;
        IF OBJECT_ID(N'dbo.billing_commercial_promotion_stages', N'U') IS NOT NULL
            DROP TABLE dbo.billing_commercial_promotion_stages;
        IF OBJECT_ID(N'dbo.billing_commercial_promotions', N'U') IS NOT NULL
            DROP TABLE dbo.billing_commercial_promotions;

        IF OBJECT_ID(N'dbo.system_migrations', N'U') IS NOT NULL
        BEGIN
            DELETE FROM dbo.system_migrations
            WHERE migration_name = N'197_billing_commercial_promotions.sql';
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
