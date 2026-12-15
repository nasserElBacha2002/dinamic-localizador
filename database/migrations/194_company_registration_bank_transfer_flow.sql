/*
  Migration: 194_company_registration_bank_transfer_flow.sql
  DIN-634 Fase 3 — CHECKOUT_BANK_TRANSFER registration flow.

  Rollback: rollback/194_company_registration_bank_transfer_flow_rollback.sql
*/

SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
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

COMMIT TRANSACTION;
GO