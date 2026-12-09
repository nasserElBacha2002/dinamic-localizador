import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getEmployeeOperationalAccess,
  inviteEmployeeOperationalAccess,
  linkEmployeeOperationalAccess,
  revokeEmployeeOperationalAccess,
} from "../api/employee-operational-access.api";
import { useOperationalQueryEnabled } from "./useOperationalQueryEnabled";

/** DIN-595: la key incluye la empresa activa (antes solo el id del colaborador). */
export const employeeOperationalAccessKey = (companyId: string | undefined, employeeId: string) =>
  ["employee-operational-access", companyId ?? "none", employeeId] as const;

export function useEmployeeOperationalAccess(employeeId: string | undefined, enabled: boolean) {
  const { companyId, enabled: companyReady } = useOperationalQueryEnabled(
    Boolean(employeeId && enabled),
  );
  return useQuery({
    queryKey: employeeOperationalAccessKey(companyId, employeeId ?? "none"),
    queryFn: () => getEmployeeOperationalAccess(employeeId!),
    enabled: companyReady,
  });
}

export function useLinkEmployeeOperationalAccess(employeeId: string) {
  const client = useQueryClient();
  const { companyId } = useOperationalQueryEnabled();
  return useMutation({
    mutationFn: (userId: string) => linkEmployeeOperationalAccess(employeeId, userId),
    onSuccess: () => client.invalidateQueries({ queryKey: employeeOperationalAccessKey(companyId, employeeId) }),
  });
}

export function useInviteEmployeeOperationalAccess(employeeId: string) {
  const client = useQueryClient();
  const { companyId } = useOperationalQueryEnabled();
  return useMutation({
    mutationFn: (input: { email: string; inviteeName?: string | null }) =>
      inviteEmployeeOperationalAccess(employeeId, input),
    onSuccess: () => client.invalidateQueries({ queryKey: employeeOperationalAccessKey(companyId, employeeId) }),
  });
}

export function useRevokeEmployeeOperationalAccess(employeeId: string) {
  const client = useQueryClient();
  const { companyId } = useOperationalQueryEnabled();
  return useMutation({
    mutationFn: () => revokeEmployeeOperationalAccess(employeeId),
    onSuccess: () => client.invalidateQueries({ queryKey: employeeOperationalAccessKey(companyId, employeeId) }),
  });
}
