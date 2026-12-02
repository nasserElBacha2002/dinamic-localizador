/*
  Rollback: 177_company_registration_requests_rollback.sql
  DIN-464 Fase 4 — drops public registration request ledger (only if empty).
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.company_registration_requests', N'U') IS NOT NULL
BEGIN
    IF EXISTS (SELECT 1 FROM dbo.company_registration_requests)
    BEGIN
        THROW 50177, 'Rollback blocked: company_registration_requests contains data.', 1;
    END;
    DROP TABLE dbo.company_registration_requests;
END;
GO