/*
  Migration: 177_company_registration_requests.sql
  DIN-464 Fase 4 — public company registration requests (pending admin approval).

  Rollback: rollback/177_company_registration_requests_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.company_registration_requests', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.company_registration_requests (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_company_registration_requests PRIMARY KEY
            CONSTRAINT DF_company_registration_requests_id DEFAULT NEWID(),
        status NVARCHAR(40) NOT NULL
            CONSTRAINT DF_company_registration_requests_status DEFAULT N'PENDING_REVIEW',
        company_name NVARCHAR(200) NOT NULL,
        default_timezone NVARCHAR(80) NOT NULL,
        owner_name NVARCHAR(150) NOT NULL,
        owner_email_normalized NVARCHAR(255) NOT NULL,
        billing_plan_id UNIQUEIDENTIFIER NOT NULL,
        billing_plan_tier_id UNIQUEIDENTIFIER NOT NULL,
        billing_plan_price_id UNIQUEIDENTIFIER NOT NULL,
        agreed_amount DECIMAL(18, 6) NOT NULL,
        currency CHAR(3) NOT NULL,
        billing_period NVARCHAR(20) NOT NULL,
        price_kind NVARCHAR(20) NOT NULL,
        seat_min INT NOT NULL,
        seat_max INT NULL,
        commercial_snapshot NVARCHAR(MAX) NOT NULL,
        idempotency_key NVARCHAR(128) NOT NULL,
        offer_validated_at DATETIME2 NOT NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_company_registration_requests_created_at DEFAULT SYSUTCDATETIME(),
        updated_at DATETIME2 NOT NULL
            CONSTRAINT DF_company_registration_requests_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_company_registration_requests_status
            CHECK (status IN (N'PENDING_REVIEW', N'APPROVED', N'REJECTED', N'CANCELLED')),
        CONSTRAINT CK_company_registration_requests_billing_period
            CHECK (billing_period IN (N'MONTHLY', N'YEARLY')),
        CONSTRAINT CK_company_registration_requests_price_kind
            CHECK (price_kind IN (N'REGULAR', N'PROMOTIONAL'))
    );
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'UX_company_registration_requests_idempotency'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    CREATE UNIQUE INDEX UX_company_registration_requests_idempotency
        ON dbo.company_registration_requests (idempotency_key);
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_company_registration_requests_owner_email_status'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    CREATE INDEX IX_company_registration_requests_owner_email_status
        ON dbo.company_registration_requests (owner_email_normalized, status)
        INCLUDE (company_name, created_at);
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_company_registration_requests_company_name_status'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    CREATE INDEX IX_company_registration_requests_company_name_status
        ON dbo.company_registration_requests (company_name, status)
        INCLUDE (owner_email_normalized, created_at);
END;
GO