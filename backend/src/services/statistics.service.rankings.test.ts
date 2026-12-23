import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { companyOperationalSettingsService } from "./companies/company-operational-settings.service";
import { statisticsRepository } from "../repositories/statistics.repository";
import { statisticsService } from "./statistics.service";
import { DEFAULT_COMPANY_OPERATIONAL_SETTINGS } from "../constants/company-settings";
import { statisticsFiltersSchema } from "../schemas/statistics.schema";

describe("general statistics rankings", () => {
  afterEach(() => mock.restoreAll());

  it("uses one time context for all four ranks and preserves partial results", async () => {
    const settings = mock.method(companyOperationalSettingsService, "getCompanyOperationalSettings", async () => ({
      companyId: "company", ...DEFAULT_COMPANY_OPERATIONAL_SETTINGS,
    }));
    const employee = mock.method(statisticsRepository, "getByEmployee", async () => ({ data: [], total: 1 }));
    const operation = mock.method(statisticsRepository, "getByOperation", async () => ({ data: [], total: 2 }));
    const service = mock.method(statisticsRepository, "getByService", async () => { throw new Error("rank unavailable"); });
    const filters = statisticsFiltersSchema.parse({});
    const result = await statisticsService.getGeneralRankings("company", filters);
    assert.equal(settings.mock.calls.length, 1);
    assert.equal(employee.mock.calls.length, 2);
    assert.equal(operation.mock.calls.length, 1);
    assert.equal(service.mock.calls.length, 1);
    const calls = [...employee.mock.calls, ...operation.mock.calls, ...service.mock.calls].map((call) => call.arguments);
    assert.deepEqual(calls.map((args) => [args[1].rankingMode, args[2], args[3], args[4], args[5]]), [
      ["attention_employees", 1, 10, "incidentCount", "desc"],
      ["late_employees", 1, 10, "lateWorkdays", "desc"],
      ["low_coverage_operations", 1, 10, "coverageRate", "asc"],
      ["incident_services", 1, 10, "incidentCount", "desc"],
    ]);
    assert.ok(calls.every((args) => args[6] === calls[0]?.[6]));
    assert.equal(result.data.attentionEmployees?.meta.total, 1);
    assert.equal(result.data.lowCoverageOperations?.meta.total, 2);
    assert.equal(result.data.incidentServices, null);
  });
});
