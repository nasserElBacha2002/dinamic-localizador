import assert from "node:assert/strict";
import zlib from "node:zlib";
import { describe, it } from "node:test";
import type { AbsenceType } from "../../types/absence";
import type { CompanyWorkCalendar } from "../../types/absence-calendar";
import {
  toAbsenceTypeListItem,
  toDefaultAbsenceCalendarListItem,
} from "./absence-list-projections";

const gzipSim = (value: unknown) =>
  zlib.gzipSync(Buffer.from(JSON.stringify(value)), { level: 6 }).length;

const raw = (value: unknown) => Buffer.from(JSON.stringify(value)).length;

describe("absence lean list projections (subfase 3)", () => {
  it("C-03 keeps id, version and weekday edit fields", () => {
    const full: CompanyWorkCalendar = {
      id: "cal-1",
      companyId: "co",
      name: "Default",
      isDefault: true,
      timezone: "America/Argentina/Buenos_Aires",
      isActive: true,
      version: 4,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      weekdays: [
        {
          id: "wd-1",
          companyId: "co",
          calendarId: "cal-1",
          dayOfWeek: 1,
          isWorkingDay: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        },
      ],
    };
    const lean = toDefaultAbsenceCalendarListItem(full);
    assert.equal(lean.id, full.id);
    assert.equal(lean.version, 4);
    assert.equal(lean.weekdays[0]?.dayOfWeek, 1);
    assert.equal(lean.weekdays[0]?.isWorkingDay, true);
    assert.equal("createdAt" in lean, false);
    assert.equal("createdAt" in lean.weekdays[0]!, false);
  });

  it("C-04 strips audit but keeps policy fields", () => {
    const full: AbsenceType = {
      id: "t1",
      code: "VACATION",
      name: "Vacaciones",
      description: "Desc",
      requiresApproval: true,
      requiresAttachment: false,
      attachmentPolicy: "OPTIONAL",
      deductsBalance: true,
      allowsHalfDay: true,
      dayCountingMode: "BUSINESS_DAYS",
      calendarId: null,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };
    const lean = toAbsenceTypeListItem(full);
    assert.equal(lean.code, "VACATION");
    assert.equal(lean.description, "Desc");
    assert.equal("createdAt" in lean, false);
  });

  it("payloads shrink vs full audit-heavy shapes", () => {
    const calendarFull = {
      data: {
        id: "cal",
        companyId: "co",
        name: "Calendario",
        isDefault: true,
        timezone: "America/Argentina/Buenos_Aires",
        isActive: true,
        version: 2,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
        weekdays: Array.from({ length: 7 }, (_, dayOfWeek) => ({
          id: `w-${dayOfWeek}`,
          companyId: "co",
          calendarId: "cal",
          dayOfWeek,
          isWorkingDay: dayOfWeek > 0 && dayOfWeek < 6,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        })),
      } satisfies CompanyWorkCalendar,
    };
    const calendarLean = {
      data: toDefaultAbsenceCalendarListItem(calendarFull.data),
    };
    assert.ok(raw(calendarLean) < raw(calendarFull));
    assert.ok(gzipSim(calendarLean) < gzipSim(calendarFull));
  });
});