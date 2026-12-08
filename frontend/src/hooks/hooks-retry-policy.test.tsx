import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import React from "react";
import { clearActiveCompanyId, setRuntimeCompanyId } from "../api/company-path";
import { scopedApiClient } from "../api/scoped-client";
import { CompanyContext } from "../context/company-context";
import type { CompanyMembershipSummary } from "../types/company";
import { ApiError } from "../utils/errors";
import { queryClient, shouldRetryRequest } from "../lib/query-client";
import { useClients } from "./useClients";
import { useCompanySettings } from "./useCompanySettings";

const activeCompany = {
  companyId: "company-1",
  companyName: "Test Co",
  role: "ADMIN",
  isDefault: true,
  status: "ACTIVE",
} satisfies CompanyMembershipSummary;

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <CompanyContext.Provider
        value={{
          companies: [activeCompany],
          activeCompany,
          isLoading: false,
          isReady: true,
          requiresSelection: false,
          hasNoCompanies: false,
          selectCompany: () => {},
          refreshCompanies: async () => {},
          clearActiveCompany: () => {},
        }}
      >
        {children}
      </CompanyContext.Provider>
    </QueryClientProvider>
  );
}

describe("DIN-604: hooks representativos respetan la política global de reintentos", () => {
  const originalGet = scopedApiClient.get;
  const originalRetryDelay = queryClient.getDefaultOptions().queries?.retryDelay;

  beforeEach(() => {
    // Solo acelera el reintento; la política (shouldRetryRequest) no cambia.
    queryClient.setDefaultOptions({
      queries: { ...queryClient.getDefaultOptions().queries, retryDelay: 0 },
    });
  });

  afterEach(() => {
    scopedApiClient.get = originalGet;
    queryClient.setDefaultOptions({
      queries: { ...queryClient.getDefaultOptions().queries, retryDelay: originalRetryDelay },
    });
    queryClient.clear();
    clearActiveCompanyId();
    cleanup();
  });

  const countCalls = async (
    useHook: () => { isError: boolean },
    status: number | undefined,
  ): Promise<number> => {
    setRuntimeCompanyId("company-1");
    let calls = 0;
    scopedApiClient.get = (async () => {
      calls += 1;
      throw new ApiError("falló", status === undefined ? "NETWORK_ERROR" : "ERR", status);
    }) as typeof scopedApiClient.get;
    const view = renderHook(() => useHook(), { wrapper });
    await waitFor(() => assert.equal(view.result.current.isError, true));
    view.unmount();
    return calls;
  };

  for (const [name, useHook] of [
    ["useCompanySettings", () => useCompanySettings(true)],
    ["useClients", () => useClients()],
  ] as const) {
    it(`${name}: 403, 404 y 409 se piden una sola vez`, async () => {
      for (const status of [403, 404, 409]) {
        queryClient.clear();
        assert.equal(await countCalls(useHook, status), 1, `${name} status ${status}`);
      }
    });

    it(`${name}: 429, 500 y red mantienen un reintento`, async () => {
      for (const status of [429, 500, undefined]) {
        queryClient.clear();
        assert.equal(await countCalls(useHook, status), 2, `${name} status ${status}`);
      }
    });
  }
});

describe("DIN-604: ninguna query de la app pisa la política global con un retry propio", () => {
  const srcRoot = join(import.meta.dirname, "..");

  const listFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        return entry === "test" ? [] : listFiles(full);
      }
      return /\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry) ? [full] : [];
    });

  it("solo quedan retry: false (deliberado) o shouldRetryRequest", () => {
    const offenders: string[] = [];
    for (const file of listFiles(srcRoot)) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        const match = /^\s*retry:\s*(.+?),?\s*$/.exec(line);
        if (!match) {
          return;
        }
        const value = match[1]!.replace(/,$/, "").trim();
        const allowed =
          value === "false" ||
          value === "shouldRetryRequest" ||
          value === "isTestRuntime ? false : shouldRetryRequest";
        if (!allowed) {
          offenders.push(`${file.slice(srcRoot.length + 1)}:${index + 1}: retry: ${value}`);
        }
      });
    }
    assert.deepEqual(offenders, []);
    assert.equal(queryClient.getDefaultOptions().queries?.retry, shouldRetryRequest);
  });
});
