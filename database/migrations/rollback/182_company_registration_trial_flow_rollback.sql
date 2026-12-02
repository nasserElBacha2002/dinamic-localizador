USE dinamic_attendance;
GO

IF EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_company_registration_requests_tax_id_flow'
      AND object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    DROP INDEX IX_company_registration_requests_tax_id_flow ON dbo.company_registration_requests;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_company_registration_requests_status'
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    ALTER TABLE dbo.company_registration_requests DROP CONSTRAINT CK_company_registration_requests_status;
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
    WHERE name = N'CK_company_registration_requests_registration_flow'
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    ALTER TABLE dbo.company_registration_requests
        DROP CONSTRAINT CK_company_registration_requests_registration_flow;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.default_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
      AND COL_NAME(parent_object_id, parent_column_id) = N'registration_flow'
)
BEGIN
    DECLARE @dfRegFlow NVARCHAR(200);
    SELECT @dfRegFlow = name
    FROM sys.default_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
      AND COL_NAME(parent_object_id, parent_column_id) = N'registration_flow';
    EXEC(N'ALTER TABLE dbo.company_registration_requests DROP CONSTRAINT ' + @dfRegFlow);
END;
GO

IF COL_LENGTH(N'dbo.company_registration_requests', N'trial_provisioned_at') IS NOT NULL
    ALTER TABLE dbo.company_registration_requests DROP COLUMN trial_provisioned_at;
GO
IF COL_LENGTH(N'dbo.company_registration_requests', N'email_verified_at') IS NOT NULL
    ALTER TABLE dbo.company_registration_requests DROP COLUMN email_verified_at;
GO
IF COL_LENGTH(N'dbo.company_registration_requests', N'email_verification_token_hash') IS NOT NULL
    ALTER TABLE dbo.company_registration_requests DROP COLUMN email_verification_token_hash;
GO
IF COL_LENGTH(N'dbo.company_registration_requests', N'email_verification_token_expires_at') IS NOT NULL
    ALTER TABLE dbo.company_registration_requests DROP COLUMN email_verification_token_expires_at;
GO
IF COL_LENGTH(N'dbo.company_registration_requests', N'owner_password_hash') IS NOT NULL
    ALTER TABLE dbo.company_registration_requests DROP COLUMN owner_password_hash;
GO
IF COL_LENGTH(N'dbo.company_registration_requests', N'tax_id_normalized') IS NOT NULL
    ALTER TABLE dbo.company_registration_requests DROP COLUMN tax_id_normalized;
GO
IF COL_LENGTH(N'dbo.company_registration_requests', N'registration_flow') IS NOT NULL
    ALTER TABLE dbo.company_registration_requests DROP COLUMN registration_flow;
GO