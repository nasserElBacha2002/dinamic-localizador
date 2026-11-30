import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import { parseStrictCommercialInstant } from "./commercial-instant";

describe("parseStrictCommercialInstant", () => {
  it("accepts UTC instants with milliseconds", () => {
    const value = parseStrictCommercialInstant("2027-01-15T00:00:00.000Z");
    assert.equal(value.toISOString(), "2027-01-15T00:00:00.000Z");
  });

  it("rejects date-only values", () => {
    assert.throws(
      () => parseStrictCommercialInstant("2027-01-15"),
      (error: unknown) => error instanceof AppError && error.code === "BILLING_INVALID_INSTANT",
    );
  });

  it("rejects instants without explicit timezone", () => {
    assert.throws(
      () => parseStrictCommercialInstant("2027-01-15T00:00:00"),
      (error: unknown) => error instanceof AppError && error.code === "BILLING_INVALID_INSTANT",
    );
  });

  it("rejects impossible calendar dates", () => {
    assert.throws(
      () => parseStrictCommercialInstant("2027-02-30T00:00:00.000Z"),
      (error: unknown) => error instanceof AppError && error.code === "BILLING_INVALID_INSTANT",
    );
  });
});