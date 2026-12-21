import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  civilRangesOverlap,
  contractPeriodCivilRange,
  contractPeriodOverlapsPromotionCalendar,
  stagesOverlappingCivilRange,
} from "./billing-commercial-promotion-obligation-period";

describe("billing commercial promotion obligation period helpers", () => {
  it("detects civil range overlap and overlapping stages", () => {
    assert.equal(civilRangesOverlap("2027-02-01", "2027-02-28", "2027-02-15", "2027-03-15"), true);
    assert.equal(civilRangesOverlap("2027-04-01", "2027-04-30", "2027-02-01", "2027-03-31"), false);
    const stages = [
      {
        stageOrder: 1,
        stageKind: "TRIAL_NO_COMMITMENT" as const,
        startsOn: "2027-02-01",
        endsOn: "2027-04-30",
        periodCount: 3,
        contractualCommitment: false,
      },
      {
        stageOrder: 2,
        stageKind: "PAID_COMMITMENT" as const,
        startsOn: "2027-05-01",
        endsOn: "2028-04-30",
        periodCount: 12,
        contractualCommitment: true,
      },
    ];
    const trialOverlap = stagesOverlappingCivilRange(stages, "2027-03-01", "2027-03-31");
    assert.equal(trialOverlap.length, 1);
    assert.equal(trialOverlap[0]?.stageKind, "TRIAL_NO_COMMITMENT");
  });

  it("treats promotion calendar end as exclusive for governing overlap", () => {
    assert.equal(
      contractPeriodOverlapsPromotionCalendar({
        periodStartOn: "2028-04-01",
        periodEndOn: "2028-04-30",
        calendarStartOn: "2027-02-01",
        calendarExclusiveEndOn: "2028-05-01",
      }),
      true,
    );
    assert.equal(
      contractPeriodOverlapsPromotionCalendar({
        periodStartOn: "2028-05-01",
        periodEndOn: "2028-05-31",
        calendarStartOn: "2027-02-01",
        calendarExclusiveEndOn: "2028-05-01",
      }),
      false,
    );
  });

  it("maps contract instants to civil dates in promotion time zone", () => {
    const range = contractPeriodCivilRange({
      periodStart: new Date("2027-02-01T03:00:00.000Z"),
      periodEnd: new Date("2027-03-01T03:00:00.000Z"),
      timeZone: "America/Argentina/Buenos_Aires",
    });
    assert.equal(range.startOn, "2027-02-01");
    assert.equal(range.endOn, "2027-02-28");
  });
});