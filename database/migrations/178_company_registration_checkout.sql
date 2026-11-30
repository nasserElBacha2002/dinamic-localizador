/*
  Migration: 178_company_registration_checkout.sql
  DIN-464 Fase 4 — checkout simulation, request digest, activation linkage.

  Rollback: rollback/178_company_registration_checkout_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'request_digest') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD request_digest CHAR(64) NULL;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'company_id') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD company_id UNIQUEIDENTIFIER NULL;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'billing_subscription_id') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD billing_subscription_id UNIQUEIDENTIFIER NULL;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'simulation_outcome') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD simulation_outcome NVARCHAR(20) NULL;
END;
GO

UPDATE dbo.company_registration_requests
SET request_digest = CONVERT(CHAR(64), HASHBYTES('SHA2_256', idempotency_key), 2)
WHERE request_digest IS NULL;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'request_digest') IS NOT NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ALTER COLUMN request_digest CHAR(64) NOT NULL;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_company_registration_requests_status'
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    ALTER TABLE dbo.company_registration_requests
        DROP CONSTRAINT CK_company_registration_requests_status;
END;
GO

ALTER TABLE dbo.company_registration_requests
    ADD CONSTRAINT CK_company_registration_requests_status
        CHECK (status IN (
            N'PENDING_REVIEW',
            N'ACTIVATED',
            N'APPROVED',
            N'REJECTED',
            N'CANCELLED'
        ));
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_company_registration_requests_simulation_outcome'
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    ALTER TABLE dbo.company_registration_requests
        DROP CONSTRAINT CK_company_registration_requests_simulation_outcome;
END;
GO

ALTER TABLE dbo.company_registration_requests
    ADD CONSTRAINT CK_company_registration_requests_simulation_outcome
        CHECK (
            simulation_outcome IS NULL
            OR simulation_outcome IN (N'APPROVED', N'REJECTED', N'CANCELLED')
        );
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_company_registration_requests_request_digest'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    CREATE INDEX IX_company_registration_requests_request_digest
        ON dbo.company_registration_requests (request_digest)
        INCLUDE (idempotency_key, status, created_at);
END;
GO