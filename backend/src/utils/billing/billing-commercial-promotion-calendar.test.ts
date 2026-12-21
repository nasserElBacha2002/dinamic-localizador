import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BILLING_COMMERCIAL_PROMOTION_TIMEZONE } from "../../constants/billing-commercial-promotion";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "../../services/billing/billing-commercial-promotion-argentina-2027.fixture";
import {
  addCalendarMonths,
  buildPromotionCalendar,
  calendarDateInTimeZone,
  parseCivilDate,
  resolvePromotionStage,
} from "./billing-commercial-promotion-calendar";

const argentinaCalendar = (effectiveStartOn: string) =>
  buildPromotionCalendar({
    effectiveStartOn,
    stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
    timeZone: BILLING_COMMERCIAL_PROMOTION_TIMEZONE,
  });

describe("commercial promotion calendar", () => {
  it("does not hardcode the Argentina campaign length", () => {
    const source = readFileSync(
      join(process.cwd(), "src/utils/billing/billing-commercial-promotion-calendar.ts"),
      "utf8",
    );
    assert.equal(source.includes("ARGENTINA"), false);
    assert.equal(source.includes("periodCount: 12"), false);
    assert.equal(/\b15\b/.test(source), false);
    assert.match(source, /% 12/);
  });

  it("maps the February 2027 launch across fifteen calendar months", () => {
    const calendar = argentinaCalendar("2027-02-01");
    assert.deepEqual(
      calendar.stages.map((stage) => ({
        stageKind: stage.stageKind,
        startsOn: stage.startsOn,
        endsOn: stage.endsOn,
      })),
      [
        { stageKind: "TRIAL_NO_COMMITMENT", startsOn: "2027-02-01", endsOn: "2027-03-01" },
        { stageKind: "BONIFIED", startsOn: "2027-03-01", endsOn: "2027-05-01" },
        { stageKind: "PAID_COMMITMENT", startsOn: "2027-05-01", endsOn: "2028-05-01" },
      ],
    );
    assert.equal(calendar.paidPeriodStartsOn, "2027-05-01");
    assert.equal(calendar.commitmentEndsOn, "2028-05-01");
    assert.equal(calendar.calendarEndsOn, "2028-05-01");
    assert.equal(calendar.timeZone, "America/Argentina/Buenos_Aires");
  });

  it("uses exact stage boundaries", () => {
    const calendar = argentinaCalendar("2027-02-01");
    const at = (calendarDate: string) => resolvePromotionStage({ calendar, calendarDate });
    assert.equal(at("2027-01-31").position, "BEFORE_START");
    assert.equal(at("2027-02-01").stage?.stageKind, "TRIAL_NO_COMMITMENT");
    assert.equal(at("2027-02-28").stage?.stageKind, "TRIAL_NO_COMMITMENT");
    assert.equal(at("2027-03-01").stage?.stageKind, "BONIFIED");
    assert.equal(at("2027-04-30").stage?.stageKind, "BONIFIED");
    assert.equal(at("2027-05-01").stage?.stageKind, "PAID_COMMITMENT");
    assert.equal(at("2028-04-30").stage?.stageKind, "PAID_COMMITMENT");
    assert.equal(at("2028-05-01").position, "AFTER_END");
    assert.equal(at("2028-05-01").stage, null);
  });

  it("crosses December into January", () => {
    const calendar = argentinaCalendar("2027-12-01");
    assert.equal(calendar.stages[0].endsOn, "2028-01-01");
    assert.equal(calendar.stages[1].startsOn, "2028-01-01");
    assert.equal(calendar.stages[1].endsOn, "2028-03-01");
    assert.equal(calendar.paidPeriodStartsOn, "2028-03-01");
    assert.equal(calendar.commitmentEndsOn, "2029-03-01");
  });

  it("clamps February in leap and non-leap years", () => {
    assert.equal(addCalendarMonths("2027-01-31", 1), "2027-02-28");
    assert.equal(addCalendarMonths("2028-01-31", 1), "2028-02-29");
    assert.equal(addCalendarMonths("2024-02-29", 12), "2025-02-28");
    assert.equal(addCalendarMonths("2027-12-01", 1), "2028-01-01");
    assert.throws(() => parseCivilDate("2027-02-29"), /no existe|inválida|fecha/i);
    assert.equal(parseCivilDate("2028-02-29").day, 29);
  });

  it("resolves instants with the Buenos Aires calendar date", () => {
    const calendar = argentinaCalendar("2027-02-01");
    const beforeMay = resolvePromotionStage({
      calendar,
      instant: new Date("2027-05-01T02:59:59.999Z"),
    });
    const atMay = resolvePromotionStage({
      calendar,
      instant: new Date("2027-05-01T03:00:00.000Z"),
    });
    assert.equal(calendarDateInTimeZone(new Date("2027-05-01T02:59:59.999Z"), calendar.timeZone), "2027-04-30");
    assert.equal(beforeMay.stage?.stageKind, "BONIFIED");
    assert.equal(calendarDateInTimeZone(new Date("2027-05-01T03:00:00.000Z"), calendar.timeZone), "2027-05-01");
    assert.equal(atMay.stage?.stageKind, "PAID_COMMITMENT");
    assert.equal(
      resolvePromotionStage({
        calendar,
        instant: new Date("2027-02-01T02:59:59.999Z"),
      }).position,
      "BEFORE_START",
    );
  });

  it("keeps the effective start independent from a caller-supplied order of stages", () => {
    const reversed = [...ARGENTINA_LAUNCH_2027_FIXTURE.stages].reverse();
    const calendar = buildPromotionCalendar({
      effectiveStartOn: "2027-02-01",
      stages: reversed,
    });
    assert.equal(calendar.stages[0].stageKind, "TRIAL_NO_COMMITMENT");
    assert.equal(calendar.effectiveStartOn, "2027-02-01");
  });
});
