import assert from "node:assert/strict";
import { mock, test } from "node:test";

const useQuery = mock.fn((options: unknown) => options);

mock.module("@tanstack/react-query", {
  namedExports: {
    useQuery,
    useMutation: mock.fn(),
    useQueryClient: mock.fn(),
  },
});

mock.module("./useOperationalQueryEnabled", {
  namedExports: {
    useOperationalQueryEnabled: (enabled: boolean) => ({ companyId: "company-1", enabled }),
  },
});

const { useOperationAttendanceSummary } = await import("./useOperations");

test("attendance summary polls every minute only in the foreground and refetches on focus", () => {
  useOperationAttendanceSummary("operation-1");

  const [options] = useQuery.mock.calls.at(-1)!.arguments;
  assert.partialDeepStrictEqual(options, {
    enabled: true,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
});

test("attendance summary does not poll when disabled", () => {
  useOperationAttendanceSummary("operation-1", {}, false);

  const [options] = useQuery.mock.calls.at(-1)!.arguments;
  assert.partialDeepStrictEqual(options, { enabled: false, refetchInterval: false });
});
