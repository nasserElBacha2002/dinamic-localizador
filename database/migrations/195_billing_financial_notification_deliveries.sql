/*
  Migration: 195_billing_financial_notification_deliveries.sql
  DIN-634 Fase 4.2 — Auditable persistence for financial email notifications.

  Additive only. No backfills.
  Rollback: rollback/195_billing_financial_notification_deliveries_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_financial_obligations', N'U') IS NULL
    OR OBJECT_ID(N'dbo.billing_financial_transfer_movements', N'U') IS NULL
BEGIN
    THROW 50195, 'Precondition failed: financial obligations/movements missing before 195.', 1;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_bfo_company_id'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    THROW 50195, 'Precondition failed: UQ_bfo_company_id missing before 195 notification FKs.', 1;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_bftm_company_id'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_transfer_movements')
)
BEGIN
    THROW 50195, 'Precondition failed: UQ_bftm_company_id missing before 195 notification FKs.', 1;
END;
GO

IF OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_financial_notification_deliveries (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_financial_notification_deliveries PRIMARY KEY
            CONSTRAINT DF_bfnd_id DEFAULT NEWID(),
        company_id UNIQUEIDENTIFIER NOT NULL,
        billing_financial_obligation_id UNIQUEIDENTIFIER NULL,
        billing_financial_transfer_movement_id UNIQUEIDENTIFIER NULL,
        notification_kind NVARCHAR(60) NOT NULL,
        recipient_email NVARCHAR(255) NOT NULL,
        scheduled_at DATETIME2 NOT NULL,
        delivery_status NVARCHAR(20) NOT NULL
            CONSTRAINT DF_bfnd_delivery_status DEFAULT N'PENDING',
        attempt_count INT NOT NULL
            CONSTRAINT DF_bfnd_attempt_count DEFAULT 0,
        next_attempt_at DATETIME2 NULL,
        lease_owner NVARCHAR(100) NULL,
        lease_expires_at DATETIME2 NULL,
        processing_claim_id UNIQUEIDENTIFIER NULL,
        sent_at DATETIME2 NULL,
        deduplication_key CHAR(64) NOT NULL,
        event_movement_amount NVARCHAR(40) NULL,
        event_net_paid_amount NVARCHAR(40) NULL,
        event_pending_balance NVARCHAR(40) NULL,
        last_error_code NVARCHAR(80) NULL,
        last_error_message NVARCHAR(500) NULL,
        email_transport NVARCHAR(20) NULL,
        email_message_id NVARCHAR(255) NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_bfnd_created_at DEFAULT SYSUTCDATETIME(),
        updated_at DATETIME2 NOT NULL
            CONSTRAINT DF_bfnd_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_bfnd_company
            FOREIGN KEY (company_id) REFERENCES dbo.companies (id),
        CONSTRAINT FK_bfnd_obligation_company
            FOREIGN KEY (company_id, billing_financial_obligation_id)
            REFERENCES dbo.billing_financial_obligations (company_id, id),
        CONSTRAINT FK_bfnd_movement_company
            FOREIGN KEY (company_id, billing_financial_transfer_movement_id)
            REFERENCES dbo.billing_financial_transfer_movements (company_id, id),
        CONSTRAINT CK_bfnd_notification_kind
            CHECK (notification_kind IN (
                N'PAID_CONTRACT_CONFIRMATION',
                N'NEW_OBLIGATION',
                N'DUE_REMINDER_BEFORE',
                N'DUE_REMINDER_ON',
                N'PAYMENT_PARTIAL',
                N'PAYMENT_COMPLETE',
                N'PAYMENT_REVERSAL'
            )),
        CONSTRAINT CK_bfnd_delivery_status
            CHECK (delivery_status IN (
                N'PENDING',
                N'PROCESSING',
                N'SENT',
                N'FAILED',
                N'CANCELLED',
                N'UNCERTAIN'
            )),
        CONSTRAINT CK_bfnd_attempt_count_non_negative
            CHECK (attempt_count >= 0),
        CONSTRAINT CK_bfnd_kind_requires_obligation
            CHECK (
                billing_financial_obligation_id IS NOT NULL
                OR notification_kind NOT IN (
                    N'PAID_CONTRACT_CONFIRMATION',
                    N'NEW_OBLIGATION',
                    N'DUE_REMINDER_BEFORE',
                    N'DUE_REMINDER_ON',
                    N'PAYMENT_PARTIAL',
                    N'PAYMENT_COMPLETE',
                    N'PAYMENT_REVERSAL'
                )
            ),
        CONSTRAINT CK_bfnd_payment_kind_requires_movement
            CHECK (
                notification_kind NOT IN (N'PAYMENT_PARTIAL', N'PAYMENT_COMPLETE', N'PAYMENT_REVERSAL')
                OR billing_financial_transfer_movement_id IS NOT NULL
            )
    );
END;
GO

IF OBJECT_ID(N'dbo.TR_bfnd_references_guard', N'TR') IS NULL
BEGIN
    EXEC(N'
    CREATE TRIGGER dbo.TR_bfnd_references_guard
    ON dbo.billing_financial_notification_deliveries
    AFTER INSERT, UPDATE
    AS
    BEGIN
        SET NOCOUNT ON;

        IF EXISTS (
            SELECT 1
            FROM inserted i
            INNER JOIN dbo.billing_financial_transfer_movements m
                ON m.id = i.billing_financial_transfer_movement_id
            WHERE i.billing_financial_transfer_movement_id IS NOT NULL
              AND (
                  m.company_id <> i.company_id
                  OR m.billing_financial_obligation_id IS NULL
                  OR m.billing_financial_obligation_id <> i.billing_financial_obligation_id
              )
        )
        BEGIN
            THROW 50195, ''Notification delivery movement does not belong to the obligation and company.'', 1;
        END;

        IF EXISTS (
            SELECT 1
            FROM inserted i
            INNER JOIN dbo.billing_financial_transfer_movements m
                ON m.id = i.billing_financial_transfer_movement_id
            WHERE i.notification_kind IN (N''PAYMENT_PARTIAL'', N''PAYMENT_COMPLETE'')
              AND m.movement_kind <> N''PAYMENT''
        )
        BEGIN
            THROW 50195, ''Payment notification requires a PAYMENT movement.'', 1;
        END;

        IF EXISTS (
            SELECT 1
            FROM inserted i
            INNER JOIN dbo.billing_financial_transfer_movements m
                ON m.id = i.billing_financial_transfer_movement_id
            WHERE i.notification_kind = N''PAYMENT_REVERSAL''
              AND m.movement_kind <> N''REVERSAL''
        )
        BEGIN
            THROW 50195, ''Reversal notification requires a REVERSAL movement.'', 1;
        END;
    END;
    ');
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_bfnd_deduplication_key'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_notification_deliveries')
)
BEGIN
    CREATE UNIQUE INDEX UX_bfnd_deduplication_key
        ON dbo.billing_financial_notification_deliveries (deduplication_key);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bfnd_pending_scheduled'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_notification_deliveries')
)
BEGIN
    CREATE INDEX IX_bfnd_pending_scheduled
        ON dbo.billing_financial_notification_deliveries (
            delivery_status,
            scheduled_at,
            next_attempt_at
        )
        INCLUDE (company_id, notification_kind);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bfnd_company_created'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_notification_deliveries')
)
BEGIN
    CREATE INDEX IX_bfnd_company_created
        ON dbo.billing_financial_notification_deliveries (company_id, created_at DESC);
END;
GO