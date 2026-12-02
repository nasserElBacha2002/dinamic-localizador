/*
  Migration: 185_billing_trial_reminder_deliveries.sql
  DIN-584 — idempotent trial expiry reminder delivery ledger.

  Rollback: rollback/185_billing_trial_reminder_deliveries_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_trial_reminder_deliveries', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_trial_reminder_deliveries (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_trial_reminder_deliveries PRIMARY KEY
            CONSTRAINT DF_billing_trial_reminder_deliveries_id DEFAULT NEWID(),
        company_id UNIQUEIDENTIFIER NOT NULL,
        billing_subscription_term_id UNIQUEIDENTIFIER NOT NULL,
        reminder_kind NVARCHAR(40) NOT NULL,
        trial_ends_at DATETIME2 NOT NULL,
        recipient_email NVARCHAR(255) NOT NULL,
        deduplication_key NVARCHAR(200) NOT NULL,
        delivery_status NVARCHAR(20) NOT NULL
            CONSTRAINT DF_billing_trial_reminder_deliveries_status DEFAULT N'SENT',
        email_transport NVARCHAR(20) NULL,
        email_message_id NVARCHAR(255) NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_billing_trial_reminder_deliveries_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_billing_trial_reminder_deliveries_company
            FOREIGN KEY (company_id) REFERENCES dbo.companies (id),
        CONSTRAINT FK_billing_trial_reminder_deliveries_term
            FOREIGN KEY (billing_subscription_term_id) REFERENCES dbo.billing_subscription_terms (id),
        CONSTRAINT CK_billing_trial_reminder_deliveries_kind
            CHECK (reminder_kind IN (N'BEFORE_EXPIRY', N'ON_EXPIRY')),
        CONSTRAINT CK_billing_trial_reminder_deliveries_status
            CHECK (delivery_status IN (N'RESERVED', N'SENT', N'UNCERTAIN'))
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_billing_trial_reminder_deliveries_dedup'
      AND object_id = OBJECT_ID(N'dbo.billing_trial_reminder_deliveries')
)
BEGIN
    CREATE UNIQUE INDEX UX_billing_trial_reminder_deliveries_dedup
        ON dbo.billing_trial_reminder_deliveries (deduplication_key);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_billing_trial_reminder_deliveries_company'
      AND object_id = OBJECT_ID(N'dbo.billing_trial_reminder_deliveries')
)
BEGIN
    CREATE INDEX IX_billing_trial_reminder_deliveries_company
        ON dbo.billing_trial_reminder_deliveries (company_id, created_at DESC);
END;
GO