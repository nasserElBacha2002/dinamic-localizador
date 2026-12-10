import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import React from "react";
import { clearActiveCompanyId, setRuntimeCompanyId } from "../api/company-path";
import { scopedApiClient } from "../api/scoped-client";
import { CompanyContext } from "../context/company-context";
import type { CompanyMembershipSummary } from "../types/company";
import {
  useCreateLocationZone,
  useLocationZoneOptions,
  useLocationZones,
} from "./useLocationZones";

const activeCompany = {
  companyId: "company-1",
  companyName: "Test Co",
  role: "ADMIN",
  isDefault: true,
  status: "ACTIVE",
} satisfies CompanyMembershipSummary;

const isOptionsRequest = (entry: string): boolean => entry.includes('"view":"options"');
const isFullRequest = (entry: string): boolean =>
  entry.startsWith("location-zones?") && !entry.includes('"view"');

describe("useLocationZones DIN-597 cache variants", () => {
  const originalGet = scopedApiClient.get;
  const originalPost = scopedApiClient.post;
  let urls: string[] = [];
  let client: QueryClient;

  beforeEach(() => {
    urls = [];
    setRuntimeCompanyId("company-1");
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    scopedApiClient.get = (async (url: string, config?: { params?: Record<string, unknown> }) => {
      urls.push(`${url}?${JSON.stringify(config?.params ?? {})}`);
      const view = config?.params?.view;
      if (view === "options") {
        return {
          data: {
            data: [
              { id: "z1", name: "A", locality: "CABA", isActive: true },
              { id: "z2", name: "B", locality: null, isActive: false },
            ],
          },
        };
      }
      return {
        data: {
          data: [
            {
              id: "z1",
              name: "A",
              isActive: true,
              associationActive: true,
              geocodingStatus: "PENDING",
            },
          ],
        },
      };
    }) as never;
    scopedApiClient.post = (async () => ({ data: { data: { id: "new-zone" } } })) as never;
  });

  afterEach(() => {
    scopedApiClient.get = originalGet;
    scopedApiClient.post = originalPost;
    client.clear();
    clearActiveCompanyId();
    cleanup();
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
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

  it("keeps separate cache entries for full and options (options first)", async () => {
    const options = renderHook(() => useLocationZoneOptions({ includeInactive: false }), {
      wrapper,
    });
    await waitFor(() => assert.equal(options.result.current.isSuccess, true));

    const full = renderHook(() => useLocationZones({ includeInactive: true }), { wrapper });
    await waitFor(() => assert.equal(full.result.current.isSuccess, true));

    assert.equal(urls.length, 2);
    assert.match(urls[0], /"view":"options"/);
    assert.equal(urls[1]?.includes("view"), false);
    assert.ok("geocodingStatus" in (full.result.current.data?.[0] ?? {}));
    assert.equal(options.result.current.data?.length, 1);
  });

  it("keeps separate cache entries for full and options (full first)", async () => {
    const full = renderHook(() => useLocationZones({ includeInactive: true }), { wrapper });
    await waitFor(() => assert.equal(full.result.current.isSuccess, true));

    const options = renderHook(() => useLocationZoneOptions({ includeInactive: false }), {
      wrapper,
    });
    await waitFor(() => assert.equal(options.result.current.isSuccess, true));

    assert.equal(urls.length, 2);
  });

  it("reuses options cache across remounts", async () => {
    const first = renderHook(() => useLocationZoneOptions({ includeInactive: false }), { wrapper });
    await waitFor(() => assert.equal(first.result.current.isSuccess, true));
    first.unmount();

    const second = renderHook(() => useLocationZoneOptions({ includeInactive: false }), { wrapper });
    await waitFor(() => assert.equal(second.result.current.isSuccess, true));

    assert.equal(urls.filter(isOptionsRequest).length, 1);
  });

  it("reuses full list cache across remounts", async () => {
    const first = renderHook(() => useLocationZones({ includeInactive: true }), { wrapper });
    await waitFor(() => assert.equal(first.result.current.isSuccess, true));
    first.unmount();

    const second = renderHook(() => useLocationZones({ includeInactive: true }), { wrapper });
    await waitFor(() => assert.equal(second.result.current.isSuccess, true));

    assert.equal(urls.filter(isFullRequest).length, 1);
  });

  it("invalidates both full and options with one refetch per variant", async () => {
    const full = renderHook(() => useLocationZones({ includeInactive: true }), { wrapper });
    const options = renderHook(() => useLocationZoneOptions({ includeInactive: false }), {
      wrapper,
    });
    await waitFor(() => assert.equal(full.result.current.isSuccess, true));
    await waitFor(() => assert.equal(options.result.current.isSuccess, true));
    assert.equal(urls.filter(isOptionsRequest).length, 1);
    assert.equal(urls.filter(isFullRequest).length, 1);

    const mutation = renderHook(() => useCreateLocationZone(), { wrapper });
    await mutation.result.current.mutateAsync({ name: "Nueva", locality: null });

    await waitFor(() => {
      assert.equal(urls.filter(isOptionsRequest).length, 2);
      assert.equal(urls.filter(isFullRequest).length, 2);
    });
  });
});