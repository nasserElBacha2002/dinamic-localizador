/*
  Migration: 193_billing_financial_persistence.sql
  DIN-634 Fase 1.1 — Financial obligations and bank-transfer payment movements (persistence only).

  Additive only. No backfills, balances, or retroactive debt.
  Issued obligations and movements are immutable (corrections via compensatory reversals only).

  Rollback: rollback/193_billing_financial_persistence_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_subscriptions', N'U') IS NULL
    OR OBJECT_ID(N'dbo.billing_subscription_terms', N'U') IS NULL
BEGIN
    THROW 50193, 'Precondition failed: billing subscription schema missing before 193.', 1;
END;
GO

/* Composite FK parents (idempotent). */
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_billing_subscriptions_company_id'
      AND object_id = OBJECT_ID(N'dbo.billing_subscriptions')
)
BEGIN
    CREATE UNIQUE INDEX UQ_billing_subscriptions_company_id
        ON dbo.billing_subscriptions (company_id, id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_billing_subscription_terms_subscription_id'
      AND object_id = OBJECT_ID(N'dbo.billing_subscription_terms')
)
BEGIN
    CREATE UNIQUE INDEX UQ_billing_subscription_terms_subscription_id
        ON dbo.billing_subscription_terms (billing_subscription_id, id);
END;
GO

/* ---- billing_financial_obligations ---- */

IF OBJECT_ID(N'dbo.billing_financial_obligations', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_financial_obligations (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_financial_obligations PRIMARY KEY
            CONSTRAINT DF_billing_financial_obligations_id DEFAULT NEWID(),
        company_id UNIQUEIDENTIFIER NOT NULL,
        billing_subscription_id UNIQUEIDENTIFIER NOT NULL,
        billing_subscription_term_id UNIQUEIDENTIFIER NOT NULL,
        contract_period_start DATETIME2 NOT NULL,
        contract_period_end DATETIME2 NOT NULL,
        snapshot_agreed_amount DECIMAL(18, 6) NOT NULL,
        snapshot_currency CHAR(3) NOT NULL,
        due_at DATETIME2 NOT NULL,
        created_by_user_id UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_billing_financial_obligations_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_bfo_company
            FOREIGN KEY (company_id) REFERENCES dbo.companies (id),
        CONSTRAINT FK_bfo_subscription_company
            FOREIGN KEY (company_id, billing_subscription_id)
            REFERENCES dbo.billing_subscriptions (company_id, id),
        CONSTRAINT FK_bfo_term_subscription
            FOREIGN KEY (billing_subscription_id, billing_subscription_term_id)
            REFERENCES dbo.billing_subscription_terms (billing_subscription_id, id),
        CONSTRAINT FK_bfo_created_by_user
            FOREIGN KEY (created_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT CK_bfo_snapshot_currency
            CHECK (snapshot_currency LIKE '[A-Z][A-Z][A-Z]'),
        CONSTRAINT CK_bfo_snapshot_amount_non_negative
            CHECK (snapshot_agreed_amount >= 0),
        CONSTRAINT CK_bfo_contract_period_range
            CHECK (contract_period_end > contract_period_start)
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_bfo_company_subscription_contract_period'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    CREATE UNIQUE INDEX UX_bfo_company_subscription_contract_period
        ON dbo.billing_financial_obligations (
            company_id,
            billing_subscription_id,
            contract_period_start,
            contract_period_end
        );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bfo_company_due_at'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    CREATE INDEX IX_bfo_company_due_at
        ON dbo.billing_financial_obligations (company_id, due_at);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bfo_subscription_term'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    CREATE INDEX IX_bfo_subscription_term
        ON dbo.billing_financial_obligations (
            billing_subscription_id,
            billing_subscription_term_id,
            contract_period_start DESC
        );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_bfo_company_id'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    CREATE UNIQUE INDEX UQ_bfo_company_id
        ON dbo.billing_financial_obligations (company_id, id);
END;
GO

/* ---- billing_financial_transfer_movements ---- */

IF OBJECT_ID(N'dbo.billing_financial_obligations', N'U') IS NULL
BEGIN
    THROW 50193, 'Precondition failed: billing_financial_obligations missing before movements.', 1;
END;
GO

IF OBJECT_ID(N'dbo.billing_financial_transfer_movements', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_financial_transfer_movements (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_financial_transfer_movements PRIMARY KEY
            CONSTRAINT DF_bftm_id DEFAULT NEWID(),
        company_id UNIQUEIDENTIFIER NOT NULL,
        billing_financial_obligation_id UNIQUEIDENTIFIER NOT NULL,
        movement_kind NVARCHAR(30) NOT NULL,
        amount DECIMAL(18, 6) NOT NULL,
        currency CHAR(3) NOT NULL,
        effective_at DATETIME2 NOT NULL,
        bank_transfer_reference NVARCHAR(200) NULL,
        notes NVARCHAR(500) NULL,
        idempotency_key NVARCHAR(128) NOT NULL,
        reversed_movement_id UNIQUEIDENTIFIER NULL,
        reversal_reason NVARCHAR(500) NULL,
        recorded_by_user_id UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_bftm_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_bftm_company
            FOREIGN KEY (company_id) REFERENCES dbo.companies (id),
        CONSTRAINT FK_bftm_obligation_company
            FOREIGN KEY (company_id, billing_financial_obligation_id)
            REFERENCES dbo.billing_financial_obligations (company_id, id),
        CONSTRAINT FK_bftm_recorded_by_user
            FOREIGN KEY (recorded_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT CK_bftm_currency
            CHECK (currency LIKE '[A-Z][A-Z][A-Z]'),
        CONSTRAINT CK_bftm_amount_positive
            CHECK (amount > 0),
        CONSTRAINT CK_bftm_movement_kind
            CHECK (movement_kind IN (N'PAYMENT', N'REVERSAL')),
        CONSTRAINT CK_bftm_manual_actor_required
            CHECK (
                recorded_by_user_id IS NOT NULL
                AND movement_kind IN (N'PAYMENT', N'REVERSAL')
            ),
        CONSTRAINT CK_bftm_reversal_fields
            CHECK (
                (movement_kind = N'REVERSAL'
                    AND reversed_movement_id IS NOT NULL
                    AND reversal_reason IS NOT NULL
                    AND LEN(LTRIM(RTRIM(reversal_reason))) >= 1)
                OR (movement_kind = N'PAYMENT'
                    AND reversed_movement_id IS NULL
                    AND reversal_reason IS NULL)
            ),
        CONSTRAINT UQ_bftm_company_idempotency
            UNIQUE (company_id, idempotency_key)
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_bftm_company_id'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_transfer_movements')
)
BEGIN
    CREATE UNIQUE INDEX UQ_bftm_company_id
        ON dbo.billing_financial_transfer_movements (company_id, id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE name = N'FK_bftm_reversed_movement_company'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_transfer_movements')
)
BEGIN
    ALTER TABLE dbo.billing_financial_transfer_movements
        ADD CONSTRAINT FK_bftm_reversed_movement_company
            FOREIGN KEY (company_id, reversed_movement_id)
            REFERENCES dbo.billing_financial_transfer_movements (company_id, id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_bftm_company_reversed_movement'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_transfer_movements')
)
BEGIN
    CREATE UNIQUE INDEX UX_bftm_company_reversed_movement
        ON dbo.billing_financial_transfer_movements (company_id, reversed_movement_id)
        WHERE reversed_movement_id IS NOT NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bftm_obligation_effective'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_transfer_movements')
)
BEGIN
    CREATE INDEX IX_bftm_obligation_effective
        ON dbo.billing_financial_transfer_movements (
            company_id,
            billing_financial_obligation_id,
            effective_at DESC,
            created_at DESC
        );
END;
GO

IF OBJECT_ID(N'dbo.TR_billing_financial_obligations_immutable', N'TR') IS NULL
BEGIN
    EXEC(N'
    CREATE TRIGGER dbo.TR_billing_financial_obligations_immutable
    ON dbo.billing_financial_obligations
    AFTER UPDATE, DELETE
    AS
    BEGIN
        SET NOCOUNT ON;

        IF EXISTS (SELECT 1 FROM deleted)
        BEGIN
            THROW 50193, ''Billing financial obligations cannot be modified or removed; use compensatory payment movements only.'', 1;
        END;
    END;
    ');
END;
GO

IF OBJECT_ID(N'dbo.TR_billing_financial_transfer_movements_immutable', N'TR') IS NULL
BEGIN
    EXEC(N'
    CREATE TRIGGER dbo.TR_billing_financial_transfer_movements_immutable
    ON dbo.billing_financial_transfer_movements
    AFTER UPDATE, DELETE
    AS
    BEGIN
        SET NOCOUNT ON;

        IF EXISTS (SELECT 1 FROM deleted)
        BEGIN
            THROW 50193, ''Billing financial transfer movements cannot be modified or removed; post a compensatory reversal instead.'', 1;
        END;
    END;
    ');
END;
GO

IF OBJECT_ID(N'dbo.TR_billing_financial_transfer_movements_insert_guard', N'TR') IS NULL
BEGIN
    EXEC(N'
    CREATE TRIGGER dbo.TR_billing_financial_transfer_movements_insert_guard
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
            WHERE i.currency <> o.snapshot_currency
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
END;
GO