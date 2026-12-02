/*
  Migration: 182_company_registration_trial_flow.sql
  DIN-584 — public trial registration (pre-verification) fields.

  Rollback: rollback/182_company_registration_trial_flow_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'registration_flow') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD registration_flow NVARCHAR(30) NULL
            CONSTRAINT DF_company_registration_requests_registration_flow DEFAULT N'CHECKOUT_SIMULATION';
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'tax_id_normalized') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD tax_id_normalized CHAR(11) NULL;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'owner_password_hash') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD owner_password_hash NVARCHAR(255) NULL;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'email_verification_token_hash') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD email_verification_token_hash CHAR(64) NULL;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'email_verification_token_expires_at') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD email_verification_token_expires_at DATETIME2 NULL;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'email_verified_at') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD email_verified_at DATETIME2 NULL;
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'trial_provisioned_at') IS NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD trial_provisioned_at DATETIME2 NULL;
END;
GO

UPDATE dbo.company_registration_requests
SET registration_flow = N'CHECKOUT_SIMULATION'
WHERE registration_flow IS NULL;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'registration_flow') IS NOT NULL
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ALTER COLUMN registration_flow NVARCHAR(30) NOT NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_company_registration_requests_registration_flow'
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    ALTER TABLE dbo.company_registration_requests
        ADD CONSTRAINT CK_company_registration_requests_registration_flow
            CHECK (registration_flow IN (N'CHECKOUT_SIMULATION', N'FREE_TRIAL'));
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
            N'PENDING_EMAIL_VERIFICATION',
            N'ACTIVATED',
            N'APPROVED',
            N'REJECTED',
            N'CANCELLED'
        ));
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_company_registration_requests_tax_id_flow'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    CREATE INDEX IX_company_registration_requests_tax_id_flow
        ON dbo.company_registration_requests (tax_id_normalized, registration_flow)
        INCLUDE (status, trial_provisioned_at)
        WHERE tax_id_normalized IS NOT NULL;
END;
GO