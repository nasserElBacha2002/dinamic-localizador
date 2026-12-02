/*
  Migration: 184_billing_permanent_exemption_revocations.sql
  DIN-584 — auditable permanent exemption revocation without mutating immutable exemption rows.

  Rollback: rollback/184_billing_permanent_exemption_revocations_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_company_permanent_exemption_revocations', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_company_permanent_exemption_revocations (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_company_permanent_exemption_revocations PRIMARY KEY
            CONSTRAINT DF_bce_perm_revocation_id DEFAULT NEWID(),
        company_id UNIQUEIDENTIFIER NOT NULL,
        exemption_id UNIQUEIDENTIFIER NOT NULL,
        revocation_reason NVARCHAR(500) NOT NULL,
        revoked_at DATETIME2 NOT NULL,
        revoked_by_user_id UNIQUEIDENTIFIER NULL,
        admin_request_idempotency_digest CHAR(64) NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_bce_perm_revocation_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_bce_perm_revocation_company
            FOREIGN KEY (company_id) REFERENCES dbo.companies (id),
        CONSTRAINT FK_bce_perm_revocation_exemption
            FOREIGN KEY (exemption_id) REFERENCES dbo.billing_company_exemptions (id),
        CONSTRAINT FK_bce_perm_revocation_user
            FOREIGN KEY (revoked_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT CK_bce_perm_revocation_reason
            CHECK (LEN(LTRIM(RTRIM(revocation_reason))) >= 1)
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_bce_perm_revocation_exemption'
      AND object_id = OBJECT_ID(N'dbo.billing_company_permanent_exemption_revocations')
)
BEGIN
    CREATE UNIQUE INDEX UX_bce_perm_revocation_exemption
        ON dbo.billing_company_permanent_exemption_revocations (exemption_id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bce_perm_revocation_company'
      AND object_id = OBJECT_ID(N'dbo.billing_company_permanent_exemption_revocations')
)
BEGIN
    CREATE INDEX IX_bce_perm_revocation_company
        ON dbo.billing_company_permanent_exemption_revocations (company_id, revoked_at DESC);
END;
GO