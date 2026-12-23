import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { statisticsController } from "./statistics.controller";
import { statisticsService } from "../services/statistics.service";
import type { Request, Response } from "express";

describe("statistics summary controller projection", () => {
  afterEach(() => mock.restoreAll());

  it("omits only duplicated previousPeriod and keeps export fields and exceptions", async () => {
    const data = {
      previousPeriod: { scheduledWorkdays: 7 },
      scheduledWorkdays: 12,
      presentWorkdays: 10,
      companyTimeZone: "America/Argentina/Buenos_Aires",
      companyLocalDate: "2026-12-23",
      actionExceptions: [{ key: "late", count: 2 }],
      comparison: { attendanceRate: { delta: 2 } },
      workedMinutes: 60,
    } as unknown as Awaited<ReturnType<typeof statisticsService.getSummary>>["data"];
    mock.method(statisticsService, "getSummary", async () => ({ data }));
    let payload: unknown;
    const response = { status: () => ({ json: (value: unknown) => { payload = value; } }) };
    await statisticsController.summary({ companyId: "company", validatedQuery: {} } as unknown as Request, response as unknown as Response);
    const { previousPeriod: _previous, ...expected } = data;
    assert.deepEqual(payload, { data: expected });
    assert.ok(data.previousPeriod);
  });
});
