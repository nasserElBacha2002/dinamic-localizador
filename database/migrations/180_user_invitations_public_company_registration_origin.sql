/*
  Migration: 180_user_invitations_public_company_registration_origin.sql
  DIN-464 — allow PUBLIC_COMPANY_REGISTRATION invitation origin for public checkout owners.

  Rollback: rollback/180_user_invitations_public_company_registration_origin_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.user_invitations', N'U') IS NOT NULL
BEGIN
    IF EXISTS (
        SELECT 1 FROM sys.check_constraints
        WHERE name = N'CK_user_invitations_origin'
          AND parent_object_id = OBJECT_ID(N'dbo.user_invitations')
    )
    BEGIN
        ALTER TABLE dbo.user_invitations
            DROP CONSTRAINT CK_user_invitations_origin;
    END;

    ALTER TABLE dbo.user_invitations
        ADD CONSTRAINT CK_user_invitations_origin
            CHECK (
                origin IN (
                    N'MANUAL',
                    N'COMPANY_CREATE',
                    N'RESEND',
                    N'ADMIN',
                    N'PUBLIC_COMPANY_REGISTRATION'
                )
            );
END;
GO