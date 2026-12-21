import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  promotionCalendarStartInstant,
  promotionEffectiveStartOnFromInstant,
} from "./public-promotion-registration-calendar";

describe("public promotion registration calendar", () => {
  it("uses the civil month start in Buenos Aires for mid-month registration", () => {
    const registeredAt = new Date("2027-03-15T18:30:00.000Z");
    assert.equal(promotionEffectiveStartOnFromInstant(registeredAt), "2027-03-01");
  });

  it("maps first day of month registration to the same civil start", () => {
    const registeredAt = new Date("2027-06-01T06:00:00.000Z");
    assert.equal(promotionEffectiveStartOnFromInstant(registeredAt), "2027-06-01");
  });

  it("maps end of month registration to the current civil month start", () => {
    const registeredAt = new Date("2027-01-31T14:00:00.000Z");
    assert.equal(promotionEffectiveStartOnFromInstant(registeredAt), "2027-01-01");
  });

  it("builds a calendar-start instant aligned to Buenos Aires month boundaries", () => {
    const instant = promotionCalendarStartInstant("2027-02-01");
    assert.equal(instant.toISOString(), "2027-02-01T03:00:00.000Z");
  });
});