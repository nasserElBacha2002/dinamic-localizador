import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "../database/connection";
import type { IntegrationFixtureTracker } from "./integration-cleanup";
import { insertOperationalLocationFixture } from "./operational-location-fixture";

export type CommercialOperationalWorkdayContext = {
  employeeId: string;
  operationId: string;
  employeeWorkdayId: string;
  start: Date;
  end: Date;
};

export async function resolveFirstOperationalLocationId(companyId: string): Promise<string> {
  const result = await getPool()
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .query(`
      SELECT TOP 1 id FROM operational_locations
      WHERE company_id = @companyId AND active = 1
      ORDER BY created_at ASC
    `);
  const serviceId = String(result.recordset[0]?.id ?? "");
  if (serviceId) {
    return serviceId;
  }
  return insertOperationalLocationFixture({
    companyId,
    name: `Ops loc ${randomUUID().slice(0, 8)}`,
    latitude: -34.6037,
    longitude: -58.3816,
  });
}

export async function createCommercialOperationalWorkday(
  companyId: string,
  employeeId: string,
  fixtures: IntegrationFixtureTracker,
  serviceId?: string,
  schedule?: { scheduledStart?: Date; scheduledEnd?: Date },
): Promise<CommercialOperationalWorkdayContext> {
  const pool = getPool();
  const locationId = serviceId ?? (await resolveFirstOperationalLocationId(companyId));
  const start = schedule?.scheduledStart ?? new Date(Date.now() - 2 * 60 * 60 * 1000);
  const end = schedule?.scheduledEnd ?? new Date(start.getTime() + 8 * 60 * 60 * 1000);

  const operationInsert = await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("serviceId", sql.UniqueIdentifier, locationId)
    .input("scheduledStart", sql.DateTime2, start)
    .input("scheduledEnd", sql.DateTime2, end)
    .query(`
      INSERT INTO scheduled_operations (
        company_id, service_id, operation_kind, scheduled_start, scheduled_end,
        early_tolerance_minutes, late_tolerance_minutes, status
      )
      OUTPUT INSERTED.id
      VALUES (
        @companyId, @serviceId, N'ONE_TIME', @scheduledStart, @scheduledEnd,
        120, 120, N'SCHEDULED'
      )
    `);
  const operationId = String(operationInsert.recordset[0].id);
  fixtures.trackOperation(companyId, operationId);

  const workdayInsert = await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("operationId", sql.UniqueIdentifier, operationId)
    .input("scheduledStart", sql.DateTime2, start)
    .input("scheduledEnd", sql.DateTime2, end)
    .query(`
      INSERT INTO operation_workdays (
        company_id, operation_id, work_date, expected_start_at, expected_end_at,
        early_tolerance_minutes, late_tolerance_minutes, schedule_version, status
      )
      OUTPUT INSERTED.id
      VALUES (
        @companyId, @operationId, CAST(@scheduledStart AS DATE),
        @scheduledStart, @scheduledEnd, 120, 120, 1, 'ACTIVE'
      )
    `);
  const operationWorkdayId = String(workdayInsert.recordset[0].id);

  const workDate = start.toISOString().slice(0, 10);
  const assignmentInsert = await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("operationId", sql.UniqueIdentifier, operationId)
    .input("employeeId", sql.UniqueIdentifier, employeeId)
    .input("workDate", sql.Date, workDate)
    .query(`
      INSERT INTO operation_assignments (
        id, company_id, operation_id, employee_id, valid_from, valid_until
      )
      OUTPUT INSERTED.id
      VALUES (NEWID(), @companyId, @operationId, @employeeId, @workDate, DATEADD(day, 2, @workDate))
    `);
  const assignmentId = String(assignmentInsert.recordset[0].id);

  const ewInsert = await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
    .input("employeeId", sql.UniqueIdentifier, employeeId)
    .input("assignmentId", sql.UniqueIdentifier, assignmentId)
    .query(`
      INSERT INTO employee_workdays (
        company_id, operation_workday_id, employee_id, operation_assignment_id,
        expectation_status
      )
      OUTPUT INSERTED.id
      VALUES (
        @companyId, @operationWorkdayId, @employeeId, @assignmentId, N'EXPECTED'
      )
    `);
  const employeeWorkdayId = String(ewInsert.recordset[0].id);

  return { employeeId, operationId, employeeWorkdayId, start, end };
}

export function uniqueCommercialPhone(): string {
  return `+54911${randomUUID().replace(/\D/g, "").slice(0, 8)}`;
}