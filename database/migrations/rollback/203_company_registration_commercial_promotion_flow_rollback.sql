/*
  Rollback: 203_company_registration_commercial_promotion_flow_rollback.sql
*/

SET NOCOUNT ON;
SET XACT_ABORT ON;

BEGIN TRANSACTION;

IF EXISTS (
    SELECT 1
    FROM dbo.company_registration_requests
    WHERE registration_flow = N'COMMERCIAL_PROMOTION'
)
BEGIN
    RAISERROR(N'Cannot rollback: COMMERCIAL_PROMOTION registration rows exist.', 16, 1);
    ROLLBACK TRANSACTION;
    RETURN;
END;

IF EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE name = N'CK_company_registration_requests_registration_flow'
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
)
BEGIN
    ALTER TABLE dbo.company_registration_requests
        DROP CONSTRAINT CK_company_registration_requests_registration_flow;
END;

ALTER TABLE dbo.company_registration_requests
    ADD CONSTRAINT CK_company_registration_requests_registration_flow
        CHECK (registration_flow IN (
            N'CHECKOUT_SIMULATION',
            N'CHECKOUT_BANK_TRANSFER',
            N'FREE_TRIAL'
        ));

COMMIT;