import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ActiveCompanyRequiredError } from "../api/company-path";
import { ApiError } from "../utils/errors";
import { queryClient, shouldRetryRequest } from "./query-client";

const apiError = (status: number | undefined, code = "SOME_CODE") =>
  new ApiError("error", code, status);

describe("shouldRetryRequest (DIN-593)", () => {
  it("no reintenta 4xx deterministas (400, 401, 403, 404, 409, 422)", () => {
    for (const status of [400, 401, 403, 404, 409, 422]) {
      assert.equal(shouldRetryRequest(0, apiError(status)), false, `status ${status}`);
    }
  });

  it("mantiene un reintento para 408 y 429", () => {
    for (const status of [408, 429]) {
      assert.equal(shouldRetryRequest(0, apiError(status)), true, `status ${status}`);
      assert.equal(shouldRetryRequest(1, apiError(status)), false, `status ${status} segundo fallo`);
    }
  });

  it("mantiene un reintento para 5xx", () => {
    for (const status of [500, 502, 503]) {
      assert.equal(shouldRetryRequest(0, apiError(status)), true, `status ${status}`);
      assert.equal(shouldRetryRequest(1, apiError(status)), false, `status ${status} segundo fallo`);
    }
  });

  it("mantiene un reintento para errores de red (ApiError sin status) y errores desconocidos", () => {
    assert.equal(shouldRetryRequest(0, apiError(undefined, "NETWORK_ERROR")), true);
    assert.equal(shouldRetryRequest(1, apiError(undefined, "NETWORK_ERROR")), false);
    assert.equal(shouldRetryRequest(0, new Error("boom")), true);
    assert.equal(shouldRetryRequest(1, new Error("boom")), false);
  });

  it("sigue sin reintentar errores de empresa activa", () => {
    assert.equal(shouldRetryRequest(0, new ActiveCompanyRequiredError()), false);
    assert.equal(shouldRetryRequest(0, apiError(409, "COMPANY_SELECTION_REQUIRED")), false);
  });

  it("es la política por defecto de queries y mutations del queryClient global", () => {
    const defaults = queryClient.getDefaultOptions();
    assert.equal(defaults.queries?.retry, shouldRetryRequest);
    assert.equal(defaults.mutations?.retry, shouldRetryRequest);
  });
});

describe("queryClient global: cantidad de requests según status (DIN-593)", () => {
  const runQuery = async (key: string, status: number | undefined) => {
    let calls = 0;
    await queryClient
      .fetchQuery({
        queryKey: ["din-593", key],
        queryFn: async () => {
          calls += 1;
          throw apiError(status);
        },
        retryDelay: 0,
      })
      .catch(() => undefined);
    return calls;
  };

  it("403 y 409 se piden una sola vez", async () => {
    assert.equal(await runQuery("403", 403), 1);
    assert.equal(await runQuery("409", 409), 1);
  });

  it("401 se pide una sola vez (no duplica el cierre de sesión del interceptor)", async () => {
    assert.equal(await runQuery("401", 401), 1);
  });

  it("429, 500 y red se piden dos veces (un reintento)", async () => {
    assert.equal(await runQuery("429", 429), 2);
    assert.equal(await runQuery("500", 500), 2);
    assert.equal(await runQuery("network", undefined), 2);
  });

  it("las mutations tampoco reintentan 4xx y mantienen el reintento en 5xx", async () => {
    const runMutation = async (status: number) => {
      let calls = 0;
      const mutation = queryClient.getMutationCache().build(queryClient, {
        mutationFn: async () => {
          calls += 1;
          throw apiError(status);
        },
        retryDelay: 0,
      });
      await mutation.execute(undefined).catch(() => undefined);
      return calls;
    };
    assert.equal(await runMutation(409), 1);
    assert.equal(await runMutation(500), 2);
  });
});
