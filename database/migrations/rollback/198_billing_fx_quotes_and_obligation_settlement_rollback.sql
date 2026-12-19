/*
  Rollback: 198_billing_fx_quotes_and_obligation_settlement_rollback.sql
*/

USE dinamic_attendance;
GO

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
    BEGIN
        ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_rounding_policy;
    END;

    IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_effective_at') IS NOT NULL
    BEGIN
        ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_quote_effective_at;
    END;

    IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_source') IS NOT NULL
    BEGIN
        ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_quote_source;
    END;

    IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_rate') IS NOT NULL
    BEGIN
        ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_quote_rate;
    END;

    IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_id') IS NOT NULL
    BEGIN
        ALTER TABLE dbo.billing_financial_obligations DROP COLUMN fx_quote_id;
    END;

    IF COL_LENGTH(N'dbo.billing_financial_obligations', N'settlement_currency') IS NOT NULL
    BEGIN
        ALTER TABLE dbo.billing_financial_obligations DROP COLUMN settlement_currency;
    END;

    IF COL_LENGTH(N'dbo.billing_financial_obligations', N'settlement_agreed_amount') IS NOT NULL
    BEGIN
        ALTER TABLE dbo.billing_financial_obligations DROP COLUMN settlement_agreed_amount;
    END;
END;
GO

IF OBJECT_ID(N'dbo.billing_fx_quotes', N'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.billing_fx_quotes;
END;
GO