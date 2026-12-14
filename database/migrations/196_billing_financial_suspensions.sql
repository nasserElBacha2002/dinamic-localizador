/*
  Migration: 196_billing_financial_suspensions.sql
  DIN-634 Fase 5 — Financial suspension by delinquency (persistence).

  Additive only. No backfills.
  Rollback: rollback/196_billing_financial_suspensions_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_financial_obligations', N'U') IS NULL
    OR OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') IS NULL
BEGIN
    THROW 50196, 'Precondition failed: financial obligations/notifications missing before 196.', 1;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_bfo_company_id'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_obligations')
)
BEGIN
    THROW 50196, 'Precondition failed: UQ_bfo_company_id missing before 196 suspension FKs.', 1;
END;
GO

IF OBJECT_ID(N'dbo.billing_financial_suspensions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_financial_suspensions (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_financial_suspensions PRIMARY KEY
            CONSTRAINT DF_bfs_id DEFAULT NEWID(),
        company_id UNIQUEIDENTIFIER NOT NULL,
        suspension_cause NVARCHAR(40) NOT NULL,
        origin NVARCHAR(30) NOT NULL,
        started_at DATETIME2 NOT NULL,
        resolved_at DATETIME2 NULL,
        resolution_cause NVARCHAR(40) NULL,
        admin_actor_user_id UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_bfs_created_at DEFAULT SYSUTCDATETIME(),
        updated_at DATETIME2 NOT NULL
            CONSTRAINT DF_bfs_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_bfs_company
            FOREIGN KEY (company_id) REFERENCES dbo.companies (id),
        CONSTRAINT FK_bfs_admin_actor
            FOREIGN KEY (admin_actor_user_id) REFERENCES dbo.users (id),
        CONSTRAINT CK_bfs_suspension_cause
            CHECK (suspension_cause IN (N'AUTOMATIC_DELINQUENCY')),
        CONSTRAINT CK_bfs_origin
            CHECK (origin IN (N'AUTOMATIC_SYSTEM', N'ADMIN_MANUAL')),
        CONSTRAINT CK_bfs_resolution_cause
            CHECK (
                resolution_cause IS NULL
                OR resolution_cause IN (N'AUTOMATIC_DEBT_CLEARED', N'ADMIN_MANUAL')
            ),
        CONSTRAINT CK_bfs_resolved_requires_resolution
            CHECK (
                (resolved_at IS NULL AND resolution_cause IS NULL)
                OR (resolved_at IS NOT NULL AND resolution_cause IS NOT NULL)
            )
    );
END;
GO

IF OBJECT_ID(N'dbo.billing_financial_suspension_obligations', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_financial_suspension_obligations (
        suspension_id UNIQUEIDENTIFIER NOT NULL,
        company_id UNIQUEIDENTIFIER NOT NULL,
        obligation_id UNIQUEIDENTIFIER NOT NULL,
        snapshot_pending_balance DECIMAL(18, 6) NOT NULL,
        snapshot_currency CHAR(3) NOT NULL,
        snapshot_due_at DATETIME2 NOT NULL,
        CONSTRAINT PK_billing_financial_suspension_obligations
            PRIMARY KEY (suspension_id, obligation_id),
        CONSTRAINT FK_bfso_suspension
            FOREIGN KEY (suspension_id) REFERENCES dbo.billing_financial_suspensions (id),
        CONSTRAINT FK_bfso_obligation_company
            FOREIGN KEY (company_id, obligation_id)
            REFERENCES dbo.billing_financial_obligations (company_id, id)
    );
END;
GO

IF OBJECT_ID(N'dbo.billing_financial_suspension_worker_cursors', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_financial_suspension_worker_cursors (
        worker_name NVARCHAR(100) NOT NULL
            CONSTRAINT PK_billing_financial_suspension_worker_cursors PRIMARY KEY,
        last_company_id UNIQUEIDENTIFIER NULL,
        updated_at DATETIME2 NOT NULL
            CONSTRAINT DF_bfswc_updated_at DEFAULT SYSUTCDATETIME()
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_bfs_open_automatic_delinquency'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_suspensions')
)
BEGIN
    CREATE UNIQUE INDEX UX_bfs_open_automatic_delinquency
        ON dbo.billing_financial_suspensions (company_id)
        WHERE resolved_at IS NULL AND suspension_cause = N'AUTOMATIC_DELINQUENCY';
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bfs_company_started'
      AND object_id = OBJECT_ID(N'dbo.billing_financial_suspensions')
)
BEGIN
    CREATE INDEX IX_bfs_company_started
        ON dbo.billing_financial_suspensions (company_id, started_at DESC);
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_bfnd_notification_kind'
      AND parent_object_id = OBJECT_ID(N'dbo.billing_financial_notification_deliveries')
)
BEGIN
    ALTER TABLE dbo.billing_financial_notification_deliveries
        DROP CONSTRAINT CK_bfnd_notification_kind;
END;
GO

ALTER TABLE dbo.billing_financial_notification_deliveries
    ADD CONSTRAINT CK_bfnd_notification_kind
        CHECK (notification_kind IN (
            N'PAID_CONTRACT_CONFIRMATION',
            N'NEW_OBLIGATION',
            N'DUE_REMINDER_BEFORE',
            N'DUE_REMINDER_ON',
            N'PAYMENT_PARTIAL',
            N'PAYMENT_COMPLETE',
            N'PAYMENT_REVERSAL',
            N'SUSPENSION_PROXIMITY',
            N'SUSPENSION_APPLIED',
            N'SUSPENSION_RESOLVED'
        ));
GO