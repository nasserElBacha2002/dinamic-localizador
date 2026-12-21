import {
  Alert,
  Button,
  Group,
  Pagination,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useCallback, useEffect, useMemo, useState } from "react";
import { dateInputToIsoEnd, dateInputToIsoStart } from "../../../utils/dates";
import {
  DataTable,
  EntityIdentity,
  ErrorState,
  LoadingState,
  SectionCard,
  StatusBadge,
  type DataTableColumn,
} from "../../../design-system";
import {
  useCompanyFinancialObligations,
  useCompanyFinancialSummary,
  useFinancialObligationDetail,
  useFinancialObligations,
  useRegisterFinancialPayment,
  useRegisterFinancialReversal,
} from "../../../hooks/useBillingFinancialAdmin";
import type {
  BillingFinancialMovement,
  BillingFinancialObligationListItem,
  BillingFinancialObligationStatus,
} from "../../../types/billing-financial-admin";
import { getApiErrorMessage } from "../../../utils/errors";
import { formatCommercialTermSummary } from "./company-commercial-labels";
import { RegisterFinancialPaymentDialog, ReverseFinancialPaymentDialog } from "./CompanyFinancialDialogs";
import { financialStatusTone, formatFinancialAmount, formatFinancialStatus } from "./billing-financial-labels";
import {
  parseFinancialPaymentResource,
  parseFinancialReversalResource,
} from "./company-financial-bound-retry";
import {
  financialUncertainBound,
  shouldMountFinancialDialog,
} from "./company-financial-dialog-scope";
import { useAuth } from "../../../hooks/useAuth";
import { useBillingFinancialMutationIntent } from "./use-billing-financial-mutation-intent";
import type { RegisterFinancialPaymentInput, RegisterFinancialReversalInput } from "../../../types/billing-financial-admin";
import { CompanyFinancialFxQuotesSection } from "./CompanyFinancialFxQuotesSection";

const STATUS_OPTIONS: Array<{ value: BillingFinancialObligationStatus; label: string }> = [
  { value: "PENDING", label: "Pendiente" },
  { value: "PARTIAL", label: "Parcial" },
  { value: "PAID", label: "Pagada" },
  { value: "OVERDUE", label: "Vencida" },
];

const PAGE_SIZE = 20;

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
}

type Props = {
  companyId?: string | null;
  showCompanyColumn?: boolean;
  companyFilterOptions?: Array<{ value: string; label: string }>;
  onCompanyFilterChange?: (companyId: string | null) => void;
};

export function CompanyFinancialAdminSection({
  companyId = null,
  showCompanyColumn = false,
  companyFilterOptions,
  onCompanyFilterChange,
}: Props) {
  const { user } = useAuth();
  const financialIntentAuth = useMemo(
    () => ({
      userId: user?.id,
      isPlatformAdmin: Boolean(user?.isPlatformAdmin),
    }),
    [user?.id, user?.isPlatformAdmin],
  );

  const [statusFilter, setStatusFilter] = useState<BillingFinancialObligationStatus | null>(null);
  const [currencyFilter, setCurrencyFilter] = useState("");
  const [dueAtFromLocal, setDueAtFromLocal] = useState("");
  const [dueAtToLocal, setDueAtToLocal] = useState("");
  const [companyFilter, setCompanyFilter] = useState<string | null>(companyId);
  const urlControlledCompanyFilter = onCompanyFilterChange != null;
  const [page, setPage] = useState(1);
  const [selectedItem, setSelectedItem] = useState<BillingFinancialObligationListItem | null>(null);
  const [paymentItem, setPaymentItem] = useState<BillingFinancialObligationListItem | null>(null);
  const [reversalPayment, setReversalPayment] = useState<BillingFinancialMovement | null>(null);

  const paymentIntent = useBillingFinancialMutationIntent("payment");
  const reversalIntent = useBillingFinancialMutationIntent("reversal");

  const effectiveCompanyId = urlControlledCompanyFilter ? companyId : companyId ?? companyFilter;
  const paymentUncertainBound = financialUncertainBound(
    effectiveCompanyId,
    paymentIntent,
    "REGISTER_FINANCIAL_PAYMENT",
    financialIntentAuth,
  );
  const reversalUncertainBound = financialUncertainBound(
    effectiveCompanyId,
    reversalIntent,
    "REGISTER_FINANCIAL_REVERSAL",
    financialIntentAuth,
  );

  const resetCompanyScopedUi = useCallback(() => {
    setSelectedItem(null);
    setPaymentItem(null);
    setReversalPayment(null);
    setPage(1);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- drop stale empresa UI when scope changes via URL or selector
    resetCompanyScopedUi();
  }, [effectiveCompanyId, resetCompanyScopedUi]);

  const resetFiltersPage = () => setPage(1);

  const listFilterQuery = useMemo(
    () => ({
      currency: currencyFilter.trim() ? currencyFilter.trim().toUpperCase() : undefined,
      status: statusFilter ?? undefined,
      dueAtFrom: dueAtFromLocal.trim() ? dateInputToIsoStart(dueAtFromLocal.trim()) : undefined,
      dueAtTo: dueAtToLocal.trim() ? dateInputToIsoEnd(dueAtToLocal.trim()) : undefined,
    }),
    [statusFilter, currencyFilter, dueAtFromLocal, dueAtToLocal],
  );

  const listQuery = useMemo(
    () => ({
      ...listFilterQuery,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
    [listFilterQuery, page],
  );

  const platformListQuery = useFinancialObligations(
    {
      ...listQuery,
      companyId: effectiveCompanyId ?? undefined,
    },
    !companyId,
  );
  const companyListQuery = useCompanyFinancialObligations(effectiveCompanyId, listQuery, Boolean(companyId));

  const obligationsQuery = companyId ? companyListQuery : platformListQuery;
  const totalPages = Math.max(1, Math.ceil((obligationsQuery.data?.total ?? 0) / PAGE_SIZE));
  const paginationPage =
    obligationsQuery.data === undefined ? page : Math.min(page, totalPages);

  useEffect(() => {
    if (obligationsQuery.data && page > totalPages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clamp page when filters shrink result set
      setPage(totalPages);
    }
  }, [obligationsQuery.data, page, totalPages]);

  const summaryQuery = useCompanyFinancialSummary(effectiveCompanyId, Boolean(effectiveCompanyId));
  const detailQuery = useFinancialObligationDetail(
    selectedItem?.companyId ?? null,
    selectedItem?.obligation.id ?? null,
    Boolean(selectedItem),
  );

  const paymentRecoveryIds = useMemo(() => {
    if (paymentItem || !paymentUncertainBound) {
      return null;
    }
    return parseFinancialPaymentResource(paymentUncertainBound.resourceId);
  }, [paymentItem, paymentUncertainBound]);

  const reversalRecoveryIds = useMemo(() => {
    if (reversalPayment || !reversalUncertainBound) {
      return null;
    }
    return parseFinancialReversalResource(reversalUncertainBound.resourceId);
  }, [reversalPayment, reversalUncertainBound]);

  const paymentRecoveryDetailQuery = useFinancialObligationDetail(
    paymentRecoveryIds?.companyId ?? null,
    paymentRecoveryIds?.obligationId ?? null,
    Boolean(paymentRecoveryIds),
  );

  const reversalRecoveryDetailQuery = useFinancialObligationDetail(
    reversalRecoveryIds?.companyId ?? null,
    reversalRecoveryIds?.obligationId ?? null,
    Boolean(reversalRecoveryIds),
  );

  const paymentDialogItem = useMemo((): BillingFinancialObligationListItem | null => {
    if (paymentItem) {
      return paymentItem;
    }
    if (!paymentUncertainBound) {
      return null;
    }
    const obligationId = paymentUncertainBound.resourceId.split(":")[1];
    if (!obligationId) {
      return null;
    }
    const fromList = obligationsQuery.data?.items.find((row) => row.obligation.id === obligationId);
    if (fromList) {
      return fromList;
    }
    if (selectedItem?.obligation.id === obligationId) {
      return selectedItem;
    }
    const recovered = paymentRecoveryDetailQuery.data;
    if (recovered) {
      return {
        companyId: recovered.companyId,
        companyName: recovered.companyName,
        obligation: recovered.obligation,
        originalAmount: recovered.balance.originalAmount,
        netPaidAmount: recovered.balance.netPaidAmount,
        pendingBalance: recovered.balance.pendingBalance,
        currency: recovered.balance.currency,
        dueAt: recovered.balance.dueAt,
        status: recovered.balance.status,
        isOverdue: recovered.balance.isOverdue,
      };
    }
    return null;
  }, [
    paymentItem,
    paymentUncertainBound,
    obligationsQuery.data?.items,
    selectedItem,
    paymentRecoveryDetailQuery.data,
  ]);

  const reversalDialogPayment = useMemo((): BillingFinancialMovement | null => {
    if (reversalPayment) {
      return reversalPayment;
    }
    if (!reversalUncertainBound) {
      return null;
    }
    const parsed = parseFinancialReversalResource(reversalUncertainBound.resourceId);
    if (!parsed) {
      return null;
    }
    const fromRecovery = reversalRecoveryDetailQuery.data?.movements?.find(
      (movement) => movement.id === parsed.paymentMovementId,
    );
    if (fromRecovery) {
      return fromRecovery;
    }
    if (selectedItem?.obligation.id === parsed.obligationId) {
      return (
        detailQuery.data?.movements?.find((movement) => movement.id === parsed.paymentMovementId) ??
        null
      );
    }
    return null;
  }, [
    reversalPayment,
    reversalUncertainBound,
    reversalRecoveryDetailQuery.data?.movements,
    selectedItem?.obligation.id,
    detailQuery.data?.movements,
  ]);

  const reversalDialogCompanyId =
    reversalRecoveryIds?.companyId ?? selectedItem?.companyId ?? null;
  const reversalDialogObligationId =
    reversalRecoveryIds?.obligationId ?? selectedItem?.obligation.id ?? null;

  const mountPaymentDialog = shouldMountFinancialDialog(
    Boolean(paymentItem),
    effectiveCompanyId,
    "REGISTER_FINANCIAL_PAYMENT",
    paymentIntent,
    financialIntentAuth,
  );
  const paymentDialogOpen =
    Boolean(paymentItem) || paymentUncertainBound?.operation === "REGISTER_FINANCIAL_PAYMENT";

  const mountReversalDialog = shouldMountFinancialDialog(
    Boolean(reversalPayment),
    effectiveCompanyId,
    "REGISTER_FINANCIAL_REVERSAL",
    reversalIntent,
    financialIntentAuth,
  );
  const reversalDialogOpen =
    Boolean(reversalPayment) || reversalUncertainBound?.operation === "REGISTER_FINANCIAL_REVERSAL";

  const registerPaymentMutation = useRegisterFinancialPayment();
  const registerReversalMutation = useRegisterFinancialReversal();

  const columns = useMemo<DataTableColumn<BillingFinancialObligationListItem>[]>(() => {
    const base: DataTableColumn<BillingFinancialObligationListItem>[] = [];
    if (showCompanyColumn || !companyId) {
      base.push({
        key: "company",
        header: "Empresa",
        render: (row) => <EntityIdentity name={row.companyName} entityType="company" />,
      });
    }
    base.push(
      {
        key: "period",
        header: "Período contractual",
        render: (row) => (
          <Text size="sm">
            {formatDateTime(row.obligation.contractPeriodStart)} →{" "}
            {formatDateTime(row.obligation.contractPeriodEnd)}
          </Text>
        ),
      },
      {
        key: "original",
        header: "Importe original",
        getValue: (row) => formatFinancialAmount(row.originalAmount, row.currency),
      },
      {
        key: "paid",
        header: "Abonado neto",
        getValue: (row) => formatFinancialAmount(row.netPaidAmount, row.currency),
      },
      {
        key: "pending",
        header: "Saldo pendiente",
        getValue: (row) => formatFinancialAmount(row.pendingBalance, row.currency),
      },
      {
        key: "due",
        header: "Vencimiento",
        getValue: (row) => formatDateTime(row.dueAt),
      },
      {
        key: "status",
        header: "Estado",
        render: (row) => (
          <StatusBadge
            label={formatFinancialStatus(row.status)}
            tone={financialStatusTone(row.status)}
          />
        ),
      },
      {
        key: "actions",
        header: "Acciones",
        render: (row) => (
          <Group gap="xs" wrap="wrap">
            <Button size="xs" variant="light" onClick={() => setSelectedItem(row)}>
              Detalle
            </Button>
            <Button
              size="xs"
              variant="light"
              color="brand"
              disabled={row.status === "PAID"}
              onClick={() => {
                setPaymentItem(row);
              }}
            >
              Registrar pago
            </Button>
          </Group>
        ),
      },
    );
    return base;
  }, [companyId, showCompanyColumn]);

  const handleRegisterPayment = async (target: {
    companyId: string;
    obligationId: string;
    body: RegisterFinancialPaymentInput;
  }) => {
    const result = await registerPaymentMutation.mutateAsync(target);
    notifications.show({
      color: result.idempotentReplay ? "yellow" : "green",
      message: result.idempotentReplay
        ? "Pago idempotente (reintento equivalente)."
        : "Pago registrado correctamente.",
    });
  };

  const handleRegisterReversal = async (target: {
    companyId: string;
    obligationId: string;
    paymentMovementId: string;
    body: RegisterFinancialReversalInput;
  }) => {
    const result = await registerReversalMutation.mutateAsync(target);
    notifications.show({
      color: result.idempotentReplay ? "yellow" : "green",
      message: result.idempotentReplay
        ? "Reversión idempotente (reintento equivalente)."
        : "Reversión registrada correctamente.",
    });
  };

  return (
    <Stack gap="md">
      {effectiveCompanyId ? (
        <SectionCard title="Resumen financiero" description="Totales por moneda (sin mezclar divisas).">
          {summaryQuery.isPending ? <LoadingState /> : null}
          {summaryQuery.isError ? (
            <ErrorState message={getApiErrorMessage(summaryQuery.error)} />
          ) : null}
          {!summaryQuery.isPending && !summaryQuery.isError ? (
            <Stack gap="md">
              {(summaryQuery.data?.byCurrency ?? []).length === 0 ? (
                <Text c="dimmed">No hay obligaciones financieras para esta empresa.</Text>
              ) : (
                summaryQuery.data?.byCurrency.map((entry) => (
                  <SimpleGrid key={entry.currency} cols={{ base: 1, sm: 2, md: 3 }} spacing="md">
                    <Stack gap={4}>
                      <Text size="xs" c="dimmed">
                        Moneda {entry.currency}
                      </Text>
                      <Text fw={600}>Emitidas: {formatFinancialAmount(entry.totalOriginalAmount, entry.currency)}</Text>
                      <Text>Abonado neto: {formatFinancialAmount(entry.totalNetPaidAmount, entry.currency)}</Text>
                      <Text>Pendiente: {formatFinancialAmount(entry.totalPendingBalance, entry.currency)}</Text>
                      <Text c="red">
                        Deuda vencida: {formatFinancialAmount(entry.totalOverduePendingBalance, entry.currency)}
                      </Text>
                    </Stack>
                    <Stack gap={4}>
                      <Text size="xs" c="dimmed">
                        Obligaciones por estado
                      </Text>
                      <Text size="sm">Pendiente: {entry.statusCounts.PENDING}</Text>
                      <Text size="sm">Parcial: {entry.statusCounts.PARTIAL}</Text>
                      <Text size="sm">Pagada: {entry.statusCounts.PAID}</Text>
                      <Text size="sm">Vencida: {entry.statusCounts.OVERDUE}</Text>
                    </Stack>
                  </SimpleGrid>
                ))
              )}
            </Stack>
          ) : null}
        </SectionCard>
      ) : null}

      <SectionCard
        title="Obligaciones financieras"
        description="Pagos por transferencia bancaria y saldos contractuales."
      >
        <Stack gap="sm" mb="md">
          <Group align="flex-end" grow wrap="wrap">
            {companyFilterOptions && (urlControlledCompanyFilter || !companyId) ? (
              <Select
                label="Empresa"
                placeholder="Todas"
                clearable
                data={companyFilterOptions}
                value={urlControlledCompanyFilter ? companyId : companyFilter}
                onChange={(value) => {
                  const nextCompanyId = typeof value === "string" ? value : null;
                  resetCompanyScopedUi();
                  if (urlControlledCompanyFilter) {
                    onCompanyFilterChange?.(nextCompanyId);
                  } else {
                    setCompanyFilter(nextCompanyId);
                    onCompanyFilterChange?.(nextCompanyId);
                  }
                }}
              />
            ) : null}
            <Select
              label="Estado financiero"
              placeholder="Todos"
              clearable
              data={STATUS_OPTIONS}
              value={statusFilter}
              onChange={(value) => {
                resetFiltersPage();
                setStatusFilter((value as BillingFinancialObligationStatus | null) ?? null);
              }}
            />
            <TextInput
              label="Moneda"
              placeholder="USD"
              value={currencyFilter}
              onChange={(event) => {
                resetFiltersPage();
                setCurrencyFilter(event.currentTarget.value);
              }}
              maxLength={3}
            />
            <TextInput
              label="Vencimiento desde"
              type="date"
              value={dueAtFromLocal}
              onChange={(event) => {
                resetFiltersPage();
                setDueAtFromLocal(event.currentTarget.value);
              }}
            />
            <TextInput
              label="Vencimiento hasta"
              type="date"
              value={dueAtToLocal}
              onChange={(event) => {
                resetFiltersPage();
                setDueAtToLocal(event.currentTarget.value);
              }}
            />
          </Group>
        </Stack>

        {obligationsQuery.isPending ? <LoadingState /> : null}
        {!obligationsQuery.isPending ? (
          <>
            <DataTable
              rows={obligationsQuery.data?.items ?? []}
              columns={columns}
              getRowKey={(row) => row.obligation.id}
              error={obligationsQuery.isError ? getApiErrorMessage(obligationsQuery.error) : undefined}
              emptyTitle="Sin obligaciones"
              emptyDescription="No hay obligaciones que coincidan con los filtros."
              aria-label="Obligaciones financieras"
            />
            {(obligationsQuery.data?.total ?? 0) > PAGE_SIZE ? (
              <Group justify="center" mt="md">
                <Pagination value={paginationPage} onChange={setPage} total={totalPages} />
              </Group>
            ) : null}
          </>
        ) : null}
      </SectionCard>

      {selectedItem ? (
        <SectionCard
          title="Detalle financiero"
          description={`${selectedItem.companyName} · obligación ${selectedItem.obligation.id}`}
          action={
            <Button size="xs" variant="subtle" onClick={() => setSelectedItem(null)}>
              Cerrar
            </Button>
          }
        >
          {detailQuery.isPending ? <LoadingState /> : null}
          {detailQuery.isError ? <ErrorState message={getApiErrorMessage(detailQuery.error)} /> : null}
          {detailQuery.data ? (
            <Stack gap="md">
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                <Text>
                  Saldo pendiente:{" "}
                  {formatFinancialAmount(detailQuery.data.balance.pendingBalance, detailQuery.data.balance.currency)}
                </Text>
                <Text>
                  Estado: {formatFinancialStatus(detailQuery.data.balance.status)}
                </Text>
              </SimpleGrid>

              <Text fw={600}>Condiciones contractuales históricas</Text>
              <Stack gap="xs">
                {detailQuery.data.contractualTermsHistory.map((term) => (
                  <Text key={term.id} size="sm">
                    {formatCommercialTermSummary(term)} · {formatDateTime(term.effectiveFrom)} →{" "}
                    {formatDateTime(term.effectiveTo)}
                  </Text>
                ))}
              </Stack>

              <Text fw={600}>Historial de movimientos</Text>
              {detailQuery.data.movements.length === 0 ? (
                <Text c="dimmed">Sin pagos ni reversiones.</Text>
              ) : (
                <Stack gap="sm">
                  {detailQuery.data.movements.map((movement) => (
                    <Alert
                      key={movement.id}
                      color={movement.movementKind === "REVERSAL" ? "yellow" : "blue"}
                      title={
                        movement.movementKind === "PAYMENT"
                          ? "Pago"
                          : "Reversión compensatoria"
                      }
                    >
                      <Stack gap={2}>
                        <Text size="sm">
                          {formatFinancialAmount(movement.amount, movement.currency)} ·{" "}
                          {formatDateTime(movement.effectiveAt)}
                        </Text>
                        <Text size="xs" c="dimmed">
                          Referencia: {movement.bankTransferReference ?? "—"} · Observaciones:{" "}
                          {movement.notes ?? "—"}
                        </Text>
                        {movement.movementKind === "REVERSAL" && movement.reversalReason ? (
                          <Text size="xs" c="dimmed">
                            Motivo: {movement.reversalReason}
                          </Text>
                        ) : null}
                        {movement.reversedPayment ? (
                          <Text size="xs" c="dimmed">
                            Pago revertido: {formatFinancialAmount(movement.reversedPayment.amount, movement.reversedPayment.currency)} ·{" "}
                            {formatDateTime(movement.reversedPayment.effectiveAt)} ·{" "}
                            {movement.reversedPayment.bankTransferReference ?? "sin referencia"}
                          </Text>
                        ) : null}
                        <Text size="xs" c="dimmed">
                          Actor:{" "}
                          {movement.recordedByUserName
                            ? `${movement.recordedByUserName} (${movement.recordedByUserEmail ?? movement.recordedByUserId})`
                            : movement.recordedByUserId}
                        </Text>
                        {movement.movementKind === "PAYMENT" && !movement.isReversed ? (
                          <Button
                            size="xs"
                            variant="light"
                            color="danger"
                            onClick={() => {
                              setReversalPayment(movement);
                            }}
                          >
                            Revertir pago
                          </Button>
                        ) : null}
                      </Stack>
                    </Alert>
                  ))}
                </Stack>
              )}
            </Stack>
          ) : null}
        </SectionCard>
      ) : null}

      {user?.isPlatformAdmin ? <CompanyFinancialFxQuotesSection /> : null}

      {paymentUncertainBound && !paymentItem ? (
        <Alert color="yellow" title="Pago con resultado incierto">
          Hay un registro de pago pendiente de confirmación para esta empresa. Reabrí el diálogo desde la
          obligación correspondiente o reintentá si ya estaba abierto.
        </Alert>
      ) : null}

      {mountPaymentDialog ? (
        <RegisterFinancialPaymentDialog
          open={paymentDialogOpen}
          item={paymentDialogItem}
          intent={paymentIntent}
          intentSessionKey={financialIntentAuth.userId ?? "anonymous"}
          loading={registerPaymentMutation.isPending}
          onClose={() => setPaymentItem(null)}
          onConfirm={handleRegisterPayment}
        />
      ) : null}

      {mountReversalDialog ? (
        <ReverseFinancialPaymentDialog
          open={reversalDialogOpen}
          payment={reversalDialogPayment}
          companyId={reversalDialogCompanyId}
          obligationId={reversalDialogObligationId}
          intent={reversalIntent}
          intentSessionKey={financialIntentAuth.userId ?? "anonymous"}
          loading={registerReversalMutation.isPending}
          onClose={() => setReversalPayment(null)}
          onConfirm={handleRegisterReversal}
        />
      ) : null}
    </Stack>
  );
}