import { employeeAssignmentQueryRepository } from "../../repositories/employees/employee-assignment-query.repository";
import { employeeRepository } from "../../repositories/employees/employee.repository";
import type {
  EmployeeOperationsSummaryQuery,
  ListEmployeeOperationsQuery,
} from "../../schemas/employee.schema";
import type { EmployeeAssignedOperation } from "../../types/employee-assignment-query";
import { AppError } from "../../errors/app-error";
import { buildPaginationMeta, getPagination } from "../../utils/pagination";

export const employeeOperationsService = {
  async summary(companyId: string, employeeId: string, query: EmployeeOperationsSummaryQuery) {
    if (!await employeeRepository.exists(companyId, employeeId)) {
      throw new AppError(404, "EMPLOYEE_NOT_FOUND", "Empleado no encontrado");
    }
    return { data: await employeeAssignmentQueryRepository.summarizeEmployeeOperations(
      companyId,
      employeeId,
      new Date(),
      query.dateFrom ? new Date(query.dateFrom) : null,
      query.dateTo ? new Date(query.dateTo) : null,
    ) };
  },

  async list(
    companyId: string,
    employeeId: string,
    query: ListEmployeeOperationsQuery,
  ): Promise<{
    data: EmployeeAssignedOperation[];
    meta: ReturnType<typeof buildPaginationMeta>;
  }> {
    const exists = await employeeRepository.exists(companyId, employeeId);
    if (!exists) {
      throw new AppError(404, "EMPLOYEE_NOT_FOUND", "Empleado no encontrado");
    }

    const pagination = getPagination(query.page, query.limit);
    const at = new Date();
    const dateFrom = query.dateFrom ? new Date(query.dateFrom) : null;
    const dateTo = query.dateTo ? new Date(query.dateTo) : null;

    const result = await employeeAssignmentQueryRepository.listEmployeeOperations(
      companyId,
      employeeId,
      query.segment,
      at,
      pagination,
      dateFrom,
      dateTo,
    );

    return {
      data: result.rows,
      meta: buildPaginationMeta(query.page, query.limit, result.total),
    };
  },
};
