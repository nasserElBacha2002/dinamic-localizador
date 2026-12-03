import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const migrationsDir = join(process.cwd(), "..", "database", "migrations");

const readMigration = (relativePath: string): string =>
  readFileSync(join(migrationsDir, relativePath), "utf8");

describe("DIN-496 migration 172 rollback and occurrence confirmation", () => {
  const forward172 = readMigration("172_replacement_coverage_notifications.sql");
  const rollback172 = readMigration(
    "rollback/172_replacement_coverage_notifications_rollback.sql",
  );
  const forward187 = readMigration("187_employee_workday_occurrence_confirmation.sql");
  const rollback187 = readMigration(
    "rollback/187_employee_workday_occurrence_confirmation_rollback.sql",
  );
  const handler = readFileSync(
    join(process.cwd(), "src/services/whatsapp/router/assignment-confirmation.handler.ts"),
    "utf8",
  );

  it("rolls migration 172 back only after refusing stored manual-link and absence links", () => {
    const manualGuard = rollback172.indexOf("REPLACEMENT_MANUAL_LINK");
    const absenceGuard = rollback172.indexOf("absence_request_id IS NOT NULL");
    const dropFk = rollback172.indexOf("DROP CONSTRAINT FK_replacement_requests_absence_request");
    const dropColumn = rollback172.indexOf("DROP COLUMN absence_request_id");
    const restoreCheck = rollback172.lastIndexOf("ADD CONSTRAINT CK_waan_alert_type");

    assert.ok(manualGuard > 0);
    assert.ok(absenceGuard > manualGuard);
    assert.ok(dropFk > absenceGuard);
    assert.ok(dropColumn > dropFk);
    assert.ok(restoreCheck > dropColumn);
    assert.match(rollback172, /THROW 50172/);
    assert.doesNotMatch(rollback172, /request_version/);
    assert.doesNotMatch(rollback172, /offer_version/);
    assert.match(forward172, /REPLACEMENT_MANUAL_LINK/);
    assert.match(forward172, /absence_request_id/);
    const restoredList = rollback172.slice(restoreCheck);
    assert.match(restoredList, /N'REPLACEMENT_REQUEST'/);
    assert.doesNotMatch(restoredList, /REPLACEMENT_MANUAL_LINK/);
  });

  it("adds occurrence confirmed_at without copying assignment confirmed_at", () => {
    assert.match(forward187, /ADD confirmed_at DATETIME2 NULL/);
    assert.match(forward187, /CK_employee_workdays_occurrence_confirmation/);
    assert.match(forward187, /confirmed_at IS NULL OR unavailable_at IS NULL/);
    assert.match(forward187, /IX_employee_workdays_confirmed/);
    const forwardSql = forward187.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(forwardSql, /UPDATE\s+dbo\.employee_workdays/i);
    assert.doesNotMatch(forwardSql, /operation_assignments/i);

    const dataGuard = rollback187.indexOf("confirmed_at IS NOT NULL");
    const dropIndex = rollback187.indexOf("DROP INDEX IX_employee_workdays_confirmed");
    const dropCheck = rollback187.indexOf(
      "DROP CONSTRAINT CK_employee_workdays_occurrence_confirmation",
    );
    const dropColumn = rollback187.indexOf("DROP COLUMN confirmed_at");
    assert.ok(dataGuard > 0);
    assert.ok(dropIndex > dataGuard);
    assert.ok(dropCheck > dropIndex);
    assert.ok(dropColumn > dropCheck);
    assert.match(rollback187, /THROW 50187/);
    const rollbackSql = rollback187.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(rollbackSql, /operation_assignments/i);
  });

  it("passes the selected workday into recurring and one-time confirmation", () => {
    assert.match(
      handler,
      /confirmAssignment\(\s*ctx\.companyId,\s*ctx\.employeeId!,\s*selected\.operationId,\s*selected\.employeeWorkdayId,/,
    );
    assert.match(
      handler,
      /confirmAssignment\(\s*companyId,\s*employeeId,\s*operationId,\s*employeeWorkdayId,/,
    );
  });
});
