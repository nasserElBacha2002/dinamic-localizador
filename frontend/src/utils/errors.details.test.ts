import assert from "node:assert/strict";
import { AxiosError, AxiosHeaders } from "axios";
import { describe, it } from "node:test";
import { ApiError, parseApiError } from "./errors";

const axiosErrorWithBody = (status: number, body: unknown): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  const error = new AxiosError("Request failed", "ERR_BAD_REQUEST", config);
  error.response = {
    status,
    statusText: "",
    data: body,
    headers: {},
    config,
  };
  return error;
};

describe("parseApiError conserva error.details (DIN-604)", () => {
  it("copia details del body del backend (409 INSUFFICIENT_ELIGIBLE_EMPLOYEES)", () => {
    const parsed = parseApiError(
      axiosErrorWithBody(409, {
        error: {
          code: "INSUFFICIENT_ELIGIBLE_EMPLOYEES",
          message: "No hay suficientes colaboradores",
          details: { requestedTeamSize: 6, fixedCount: 1, eligibleCount: 4 },
        },
      }),
    );
    assert.equal(parsed.status, 409);
    assert.equal(parsed.code, "INSUFFICIENT_ELIGIBLE_EMPLOYEES");
    assert.deepEqual(parsed.details, { requestedTeamSize: 6, fixedCount: 1, eligibleCount: 4 });
  });

  it("sin details, o con details que no es objeto, queda undefined (compatible hacia atrás)", () => {
    const withoutDetails = parseApiError(
      axiosErrorWithBody(404, { error: { code: "NOT_FOUND", message: "no" } }),
    );
    assert.equal(withoutDetails.details, undefined);
    const arrayDetails = parseApiError(
      axiosErrorWithBody(400, { error: { code: "X", message: "x", details: [1] } }),
    );
    assert.equal(arrayDetails.details, undefined);
    assert.equal(new ApiError("m", "C", 500).details, undefined);
  });

  it("devuelve la misma instancia si ya es ApiError", () => {
    const original = new ApiError("m", "C", 409, { eligibleCount: 2 });
    assert.equal(parseApiError(original), original);
  });
});
