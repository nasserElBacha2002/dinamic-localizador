/**
 * Production presence aligned with statistics: a real attendance row that is
 * operationally accepted. Simulation and REJECTED do not anchor a workday.
 * Callers must pass fixed SQL expressions, never request input.
 */
export const PRODUCTION_ATTENDANCE_MATCH_SQL = `
  ar.is_simulation = 0
  AND ar.validation_status IN (N'VALID', N'PENDING_REVIEW')
`;

export const productionAttendanceExistsForEmployeeWorkdaySql = (
  employeeWorkdayIdSql: string,
  companyIdSql: string,
): string => `
  EXISTS (
    SELECT 1
    FROM attendance_records ar
    WHERE ar.employee_workday_id = ${employeeWorkdayIdSql}
      AND ar.company_id = ${companyIdSql}
      AND ${PRODUCTION_ATTENDANCE_MATCH_SQL}
  )
`;

export const productionAttendanceExistsForOperationWorkdaySql = (
  operationWorkdayIdSql: string,
  companyIdSql: string,
): string => `
  EXISTS (
    SELECT 1
    FROM employee_workdays ew_att
    INNER JOIN attendance_records ar
      ON ar.employee_workday_id = ew_att.id
     AND ar.company_id = ew_att.company_id
     AND ${PRODUCTION_ATTENDANCE_MATCH_SQL}
    WHERE ew_att.company_id = ${companyIdSql}
      AND ew_att.operation_workday_id = ${operationWorkdayIdSql}
  )
`;

export const justifiedExpectationExistsForOperationWorkdaySql = (
  operationWorkdayIdSql: string,
  companyIdSql: string,
): string => `
  EXISTS (
    SELECT 1
    FROM employee_workdays ew_just
    WHERE ew_just.company_id = ${companyIdSql}
      AND ew_just.operation_workday_id = ${operationWorkdayIdSql}
      AND ew_just.expectation_status = N'JUSTIFIED'
  )
`;
