import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { employeeRepository } from "../../repositories/employees/employee.repository";
import { employeeAssignmentQueryRepository } from "../../repositories/employees/employee-assignment-query.repository";
import { employeeOperationsService } from "./employee-operations.service";
import { AppError } from "../../errors/app-error";

describe("employeeOperationsService", () => {
  afterEach(() => mock.restoreAll());

  it("uses the scoped exists check and returns the summary without list requests", async () => {
    const exists = mock.method(employeeRepository, "exists", async () => true);
    const summary = { nextOperation: null, lastOperation: null, activeCount: 7, monthCount: 12 };
    const summarize = mock.method(employeeAssignmentQueryRepository, "summarizeEmployeeOperations", async () => summary);
    const findById = mock.method(employeeRepository, "findById", async () => { throw new Error("heavy read"); });
    const result = await employeeOperationsService.summary("company", "employee", {
      dateFrom: "2026-12-01T00:00:00.000Z", dateTo: "2026-12-31T23:59:59.999Z",
    });
    assert.deepEqual(result, { data: summary });
    assert.deepEqual(exists.mock.calls[0]?.arguments, ["company", "employee"]);
    assert.equal(summarize.mock.calls.length, 1);
    assert.equal(findById.mock.calls.length, 0);
  });

  it("keeps the 404 for both list and summary, without querying operations", async () => {
    mock.method(employeeRepository, "exists", async () => false);
    const list = mock.method(employeeAssignmentQueryRepository, "listEmployeeOperations", async () => ({ rows: [], total: 0 }));
    const summarize = mock.method(employeeAssignmentQueryRepository, "summarizeEmployeeOperations", async () => ({ nextOperation: null, lastOperation: null, activeCount: 0, monthCount: 0 }));
    const isNotFound = (error: unknown) => error instanceof AppError && error.statusCode === 404;
    await assert.rejects(employeeOperationsService.list("company", "employee", { segment: "active", page: 1, limit: 1 }), isNotFound);
    await assert.rejects(employeeOperationsService.summary("company", "employee", {}), isNotFound);
    assert.equal(list.mock.calls.length, 0);
    assert.equal(summarize.mock.calls.length, 0);
  });
});
