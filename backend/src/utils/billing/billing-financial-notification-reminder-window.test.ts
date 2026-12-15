import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeReminderDaysUntilDue,
  isDueReminderBeforeInWindow,
  isDueReminderOnInWindow,
} from "./billing-financial-notification-reminder-window";

describe("billing financial notification reminder window", () => {
  it("allows DUE_REMINDER_ON only on the due Argentina calendar day", () => {
    const due = new Date("2030-05-10T15:00:00.000Z");
    assert.equal(isDueReminderOnInWindow(due, new Date("2030-05-10T18:00:00.000Z")), true);
    assert.equal(isDueReminderOnInWindow(due, new Date("2030-05-11T15:00:00.000Z")), false);
  });

  it("computes whole Argentina calendar days until due", () => {
    const due = new Date("2030-05-10T15:00:00.000Z");
    assert.equal(computeReminderDaysUntilDue(due, new Date("2030-05-07T15:00:00.000Z")), 3);
    assert.equal(computeReminderDaysUntilDue(due, new Date("2030-05-10T18:00:00.000Z")), null);
  });

  it("bounds DUE_REMINDER_BEFORE to lead days before due in Argentina", () => {
    const due = new Date("2030-05-10T15:00:00.000Z");
    assert.equal(isDueReminderBeforeInWindow(due, new Date("2030-05-09T15:00:00.000Z"), 3), true);
    assert.equal(isDueReminderBeforeInWindow(due, new Date("2030-05-10T15:00:00.000Z"), 3), false);
    assert.equal(isDueReminderBeforeInWindow(due, new Date("2030-05-01T15:00:00.000Z"), 3), false);
  });
});