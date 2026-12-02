import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  absenceDateRangeToUtcBounds,
  calculateTotalAbsenceDays,
  compareAbsenceDates,
  formatAbsenceDateDisplay,
  getDateIsoInTimezone,
  getOperationDayUtcBounds,
  getUtcOffsetHoursFromTimezone,
  parseAbsenceDateInput,
  parseSpanishDateInput,
} from "./absence-date";

const rangesOverlap = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean =>
  aStart.getTime() <= bEnd.getTime() && bStart.getTime() <= aEnd.getTime();

describe("parseSpanishDateInput", () => {
  it("parses DD/MM/YYYY as day-first", () => {
    assert.deepEqual(parseSpanishDateInput("05/07/2026"), {
      year: 2026,
      month: 7,
      day: 5,
      iso: "2026-07-05",
    });
  });

  it("parses single-digit day and month", () => {
    assert.deepEqual(parseSpanishDateInput("5/7/2026"), {
      year: 2026,
      month: 7,
      day: 5,
      iso: "2026-07-05",
    });
  });

  it("parses end of year", () => {
    assert.deepEqual(parseSpanishDateInput("31/12/2026"), {
      year: 2026,
      month: 12,
      day: 31,
      iso: "2026-12-31",
    });
  });

  it("rejects MM/DD/YYYY style invalid month", () => {
    assert.equal(parseSpanishDateInput("12/31/2026"), null);
  });

  it("rejects invalid calendar dates", () => {
    assert.equal(parseSpanishDateInput("31/02/2026"), null);
    assert.equal(parseSpanishDateInput("00/01/2026"), null);
    assert.equal(parseSpanishDateInput("01/00/2026"), null);
  });

  it("rejects ISO format for Spanish user input", () => {
    assert.equal(parseSpanishDateInput("2026-07-05"), null);
  });
});

describe("parseAbsenceDateInput", () => {
  it("parses DD/MM/YYYY", () => {
    assert.deepEqual(parseAbsenceDateInput("25/06/2026"), {
      year: 2026,
      month: 6,
      day: 25,
      iso: "2026-06-25",
    });
  });

  it("parses YYYY-MM-DD for API input", () => {
    assert.equal(parseAbsenceDateInput("2026-06-25")?.iso, "2026-06-25");
  });

  it("rejects invalid calendar dates", () => {
    assert.equal(parseAbsenceDateInput("31/02/2026"), null);
  });
});

describe("calculateTotalAbsenceDays", () => {
  it("counts single full day", () => {
    assert.equal(
      calculateTotalAbsenceDays({
        startDate: "2026-06-25",
        endDate: "2026-06-25",
        startPeriod: "FULL_DAY",
        endPeriod: "FULL_DAY",
      }),
      1,
    );
  });

  it("counts inclusive multi-day range", () => {
    assert.equal(
      calculateTotalAbsenceDays({
        startDate: "2026-06-25",
        endDate: "2026-06-27",
        startPeriod: "FULL_DAY",
        endPeriod: "FULL_DAY",
      }),
      3,
    );
  });
});

describe("formatAbsenceDateDisplay", () => {
  it("formats ISO date for summary", () => {
    assert.equal(formatAbsenceDateDisplay("2026-06-25"), "25/06/2026");
  });

  it("formats SQL Date objects without leaking English weekday text", () => {
    assert.equal(formatAbsenceDateDisplay(new Date("2026-11-05T00:00:00.000Z")), "05/11/2026");
    assert.equal(formatAbsenceDateDisplay(new Date("2026-11-09T00:00:00.000Z")), "09/11/2026");
  });

  it("does not emit undefined when given a JS Date string", () => {
    const rendered = formatAbsenceDateDisplay("Thu Nov 05 2026 00:00:00 GMT-0300");
    assert.equal(rendered.includes("undefined"), false);
    assert.match(rendered, /^\d{2}\/\d{2}\/\d{4}$/);
  });
});

describe("compareAbsenceDates", () => {
  it("orders dates lexicographically by ISO", () => {
    assert.equal(compareAbsenceDates("2026-06-24", "2026-06-25"), -1);
  });
});

describe("getUtcOffsetHoursFromTimezone", () => {
  it("returns -3 for Argentina operation timezone", () => {
    assert.equal(getUtcOffsetHoursFromTimezone("America/Argentina/Buenos_Aires"), -3);
  });
});

describe("getOperationDayUtcBounds", () => {
  it("returns half-open UTC bounds for a calendar day in Argentina", () => {
    const at = new Date("2026-07-03T12:00:00.000Z");
    const timezone = "America/Argentina/Buenos_Aires";

    assert.equal(getDateIsoInTimezone(at, timezone), "2026-07-03");

    const { dayStartUtc, nextDayStartUtc, dayEndUtc } = getOperationDayUtcBounds(at, timezone);

    assert.equal(dayStartUtc.toISOString(), "2026-07-03T03:00:00.000Z");
    assert.equal(nextDayStartUtc.toISOString(), "2026-07-04T03:00:00.000Z");
    assert.equal(dayEndUtc.toISOString(), "2026-07-04T02:59:59.999Z");
    assert.equal(dayEndUtc.getTime(), nextDayStartUtc.getTime() - 1);
  });
});

describe("absenceDateRangeToUtcBounds", () => {
  const argentinaOffset = -3;

  it("returns civil-day UTC bounds for a single day in Argentina", () => {
    const { startAt, endAt } = absenceDateRangeToUtcBounds(
      "2026-07-03",
      "2026-07-03",
      argentinaOffset,
    );
    assert.equal(startAt.toISOString(), "2026-07-03T03:00:00.000Z");
    assert.equal(endAt.toISOString(), "2026-07-04T02:59:59.999Z");
  });

  it("returns inclusive multi-day civil bounds", () => {
    const timezone = "America/Argentina/Buenos_Aires";
    const offset = getUtcOffsetHoursFromTimezone(timezone);
    const { startAt, endAt } = absenceDateRangeToUtcBounds(
      "2026-06-25",
      "2026-06-27",
      argentinaOffset,
    );
    assert.equal(startAt.toISOString(), "2026-06-25T03:00:00.000Z");
    assert.equal(endAt.toISOString(), "2026-06-28T02:59:59.999Z");

    const firstDay = getOperationDayUtcBounds(new Date("2026-06-25T12:00:00.000Z"), timezone);
    const lastDay = getOperationDayUtcBounds(new Date("2026-06-27T12:00:00.000Z"), timezone);
    const rangeBounds = absenceDateRangeToUtcBounds("2026-06-25", "2026-06-27", offset);
    assert.equal(rangeBounds.startAt.getTime(), firstDay.dayStartUtc.getTime());
    assert.equal(rangeBounds.endAt.getTime(), lastDay.dayEndUtc.getTime());
  });

  it("matches getOperationDayUtcBounds for a single civil day", () => {
    const timezone = "America/Argentina/Buenos_Aires";
    const offset = getUtcOffsetHoursFromTimezone(timezone);
    const dayStart = getOperationDayUtcBounds(
      new Date("2026-07-03T12:00:00.000Z"),
      timezone,
    );
    const { startAt, endAt } = absenceDateRangeToUtcBounds(
      "2026-07-03",
      "2026-07-03",
      offset,
    );
    assert.equal(startAt.getTime(), dayStart.dayStartUtc.getTime());
    assert.equal(endAt.getTime(), dayStart.dayEndUtc.getTime());
  });

  it("overlaps overnight shifts starting after local midnight in UTC", () => {
    const { startAt, endAt } = absenceDateRangeToUtcBounds(
      "2026-08-03",
      "2026-08-03",
      argentinaOffset,
    );
    const overnightStart = new Date("2026-08-04T01:00:00.000Z");
    const overnightEnd = new Date("2026-08-04T09:00:00.000Z");
    assert.equal(rangesOverlap(startAt, endAt, overnightStart, overnightEnd), true);

    const legacyWrongStart = new Date(
      Date.UTC(2026, 7, 3, argentinaOffset, 0, 0, 0),
    );
    const legacyWrongEnd = new Date(
      Date.UTC(2026, 7, 4, argentinaOffset - 1, 59, 59, 999),
    );
    assert.equal(legacyWrongStart.toISOString(), "2026-08-02T21:00:00.000Z");
    assert.equal(legacyWrongEnd.toISOString(), "2026-08-03T20:59:59.999Z");
    assert.equal(
      rangesOverlap(legacyWrongStart, legacyWrongEnd, overnightStart, overnightEnd),
      false,
    );
  });

  it("rejects invalid absence dates", () => {
    assert.throws(
      () => absenceDateRangeToUtcBounds("2026-02-31", "2026-03-01", argentinaOffset),
      /Fechas inválidas/,
    );
  });

  it("rejects start date after end date", () => {
    assert.throws(
      () => absenceDateRangeToUtcBounds("2026-07-05", "2026-07-03", argentinaOffset),
      /La fecha de inicio no puede ser posterior a la fecha de fin/,
    );
  });
});
