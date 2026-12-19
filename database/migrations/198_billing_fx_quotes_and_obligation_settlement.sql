/*
  Migration: 198_billing_fx_quotes_and_obligation_settlement.sql
  DIN-642 Fase 2 — FX quotes and obligation settlement snapshots.

  Additive. No production quote seeds. Existing obligations backfill settlement = contract.
  Rollback: rollback/198_billing_fx_quotes_and_obligation_settlement_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_financial_obligations', N'U') IS NULL
BEGIN
    THROW 50198, 'Precondition failed: billing_financial_obligations missing before 198.', 1;
END;
GO

IF OBJECT_ID(N'dbo.users', N'U') IS NULL
BEGIN
    THROW 50198, 'Precondition failed: users missing before 198.', 1;
END;
GO

/* ---- billing_fx_quotes ---- */

IF OBJECT_ID(N'dbo.billing_fx_quotes', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_fx_quotes (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_fx_quotes PRIMARY KEY
            CONSTRAINT DF_bfxq_id DEFAULT NEWID(),
        from_currency CHAR(3) NOT NULL,
        to_currency CHAR(3) NOT NULL,
        rate DECIMAL(18, 8) NOT NULL,
        source NVARCHAR(64) NOT NULL,
        effective_at DATETIME2 NOT NULL,
        created_by_user_id UNIQUEIDENTIFIER NULL,
        adjustment_reason NVARCHAR(500) NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_bfxq_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_bfxq_created_by FOREIGN KEY (created_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT CK_bfxq_from_currency CHECK (from_currency LIKE '[A-Z][A-Z][A-Z]'),
        CONSTRAINT CK_bfxq_to_currency CHECK (to_currency LIKE '[A-Z][A-Z][A-Z]'),
        CONSTRAINT CK_bfxq_currencies_distinct CHECK (from_currency <> to_currency),
        CONSTRAINT CK_bfxq_rate_positive CHECK (rate > 0),
        CONSTRAINT CK_bfxq_source CHECK (LEN(source) BETWEEN 1 AND 64)
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bfxq_pair_effective'
      AND object_id = OBJECT_ID(N'dbo.billing_fx_quotes')
)
BEGIN
    CREATE INDEX IX_bfxq_pair_effective
        ON dbo.billing_fx_quotes (from_currency, to_currency, effective_at DESC, created_at DESC);
END;
GO

/* ---- billing_financial_obligations settlement columns ---- */

IF COL_LENGTH(N'dbo.billing_financial_obligations', N'settlement_agreed_amount') IS NULL
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD settlement_agreed_amount DECIMAL(18, 6) NULL;
END;
GO

IF COL_LENGTH(N'dbo.billing_financial_obligations', N'settlement_currency') IS NULL
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD settlement_currency CHAR(3) NULL;
END;
GO

IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_id') IS NULL
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD fx_quote_id UNIQUEIDENTIFIER NULL;
END;
GO

IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_rate') IS NULL
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD fx_quote_rate DECIMAL(18, 8) NULL;
END;
GO

IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_source') IS NULL
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD fx_quote_source NVARCHAR(64) NULL;
END;
GO

IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_quote_effective_at') IS NULL
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD fx_quote_effective_at DATETIME2 NULL;
END;
GO

IF COL_LENGTH(N'dbo.billing_financial_obligations', N'fx_rounding_policy') IS NULL
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD fx_rounding_policy NVARCHAR(40) NULL;
END;
GO

UPDATE dbo.billing_financial_obligations
SET
    settlement_agreed_amount = snapshot_agreed_amount,
    settlement_currency = snapshot_currency
WHERE settlement_agreed_amount IS NULL
   OR settlement_currency IS NULL;
GO

IF EXISTS (
    SELECT 1
    FROM dbo.billing_financial_obligations
    WHERE settlement_agreed_amount IS NULL OR settlement_currency IS NULL
)
BEGIN
    THROW 50198, 'Backfill failed: settlement columns still null on obligations.', 1;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_bfo_settlement_currency'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD CONSTRAINT CK_bfo_settlement_currency
            CHECK (settlement_currency LIKE '[A-Z][A-Z][A-Z]');
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_bfo_settlement_amount_non_negative'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD CONSTRAINT CK_bfo_settlement_amount_non_negative
            CHECK (settlement_agreed_amount >= 0);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_bfo_fx_snapshot_consistency'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD CONSTRAINT CK_bfo_fx_snapshot_consistency
            CHECK (
                (
                    fx_quote_id IS NULL
                    AND fx_quote_rate IS NULL
                    AND fx_quote_source IS NULL
                    AND fx_quote_effective_at IS NULL
                    AND fx_rounding_policy IS NULL
                    AND settlement_agreed_amount = snapshot_agreed_amount
                    AND settlement_currency = snapshot_currency
                )
                OR (
                    fx_quote_id IS NOT NULL
                    AND fx_quote_rate IS NOT NULL
                    AND fx_quote_source IS NOT NULL
                    AND fx_quote_effective_at IS NOT NULL
                )
            );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE name = N'FK_bfo_fx_quote'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ADD CONSTRAINT FK_bfo_fx_quote
            FOREIGN KEY (fx_quote_id) REFERENCES dbo.billing_fx_quotes (id);
END;
GO

IF EXISTS (
    SELECT 1
    FROM sys.columns
    WHERE object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
      AND name = N'settlement_agreed_amount'
      AND is_nullable = 1
)
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ALTER COLUMN settlement_agreed_amount DECIMAL(18, 6) NOT NULL;
END;
GO

IF EXISTS (
    SELECT 1
    FROM sys.columns
    WHERE object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
      AND name = N'settlement_currency'
      AND is_nullable = 1
)
BEGIN
    ALTER TABLE dbo.billing_financial_obligations
        ALTER COLUMN settlement_currency CHAR(3) NOT NULL;
END;
GO