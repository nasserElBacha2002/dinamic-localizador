import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request } from "express";
import { isCommercialOperationalWriteExemptRequest } from "./commercial-operational-write-guard-allowlist";

const req = (method: string, path: string, body?: unknown): Request =>
  ({ method, path, body }) as Request;

describe("commercial operational write guard allowlist", () => {
  it("exempts import preview and absence duration calculation", () => {
    assert.equal(
      isCommercialOperationalWriteExemptRequest(
        req("POST", "/imports/employees/preview", {}),
      ),
      true,
    );
    assert.equal(
      isCommercialOperationalWriteExemptRequest(req("POST", "/absence-requests/calculate", {})),
      true,
    );
  });

  it("exempts manual attendance checkout but not check-in", () => {
    assert.equal(
      isCommercialOperationalWriteExemptRequest(
        req("POST", "/attendance/manual/preview", { kind: "CHECK_IN" }),
      ),
      true,
    );
    assert.equal(
      isCommercialOperationalWriteExemptRequest(
        req("POST", "/attendance/manual", { kind: "CHECK_OUT" }),
      ),
      true,
    );
    assert.equal(
      isCommercialOperationalWriteExemptRequest(
        req("POST", "/attendance/manual", { kind: "CHECK_IN" }),
      ),
      false,
    );
    assert.equal(
      isCommercialOperationalWriteExemptRequest(
        req("PATCH", "/attendance/11111111-1111-1111-1111-111111111111/manual", {
          kind: "CHECK_OUT",
        }),
      ),
      true,
    );
  });

  it("does not exempt import execute", () => {
    assert.equal(
      isCommercialOperationalWriteExemptRequest(req("POST", "/imports/employees/execute", {})),
      false,
    );
  });
});