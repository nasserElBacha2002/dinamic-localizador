import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Loader,
  Pagination,
  Paper,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  formatFinancialAmount,
  formatFinancialStatus,
  financialStatusTone,
} from "../platform/billing/billing-financial-labels";
import {
  useCompanyFinancialPortalAuthScope,
  useCompanyFinancialPortalBankInstructions,
  useCompanyFinancialPortalObligationDetail,
  useCompanyFinancialPortalObligations,
  useCompanyFinancialPortalSummary,
} from "../../hooks/useCompanyFinancialPortal";
import { useCompanyCommercialWorkspace } from "../../hooks/useCompanyCommercialWorkspace";
import { useCompany } from "../../hooks/useCompany";
import { CompanyFinancialPortalPromotionSection } from "./CompanyFinancialPortalPromotionSection";
import { formatPromotionStatus } from "../platform/billing/commercial-promotion-labels";
import { getApiErrorMessage } from "../../utils/errors";

const OBLIGATIONS_PAGE_SIZE = 10;

function formatPromotionPortalStatus(
  summary: NonNullable<
    import("../../types/billing-financial-client").BillingFinancialClientCompanySummary["promotionSummary"]
  >,
): string {
  const status = summary.adhesionStatus ? formatPromotionStatus(summary.adhesionStatus) : "—";
  if (summary.acceptanceRequired) {
    return `${status} · aceptación pendiente`;
  }
  if (summary.acceptanceRecorded) {
    return `${status} · aceptación registrada`;
  }
  return status;
}

export function CompanyFinancialPortalPage() {
  const authScope = useCompanyFinancialPortalAuthScope();
  const scopeKey = `${authScope[2]}:${authScope[4]}`;

  return <CompanyFinancialPortalPageContent key={scopeKey} />;
}

function CompanyFinancialPortalPageContent() {
  const queryClient = useQueryClient();
  const authScope = useCompanyFinancialPortalAuthScope();
  const [page, setPage] = useState(1);
  const [selectedObligationId, setSelectedObligationId] = useState<string | null>(null);

  const { activeCompany } = useCompany();
  const activeCompanyId = activeCompany?.companyId ?? null;
  const workspaceQuery = useCompanyCommercialWorkspace();
  const summaryQuery = useCompanyFinancialPortalSummary();
  const obligationsQuery = useCompanyFinancialPortalObligations({
    limit: OBLIGATIONS_PAGE_SIZE,
    offset: (page - 1) * OBLIGATIONS_PAGE_SIZE,
  });
  const obligationDetailQuery = useCompanyFinancialPortalObligationDetail(selectedObligationId);
  const bankQuery = useCompanyFinancialPortalBankInstructions();

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["company-commercial-workspace"] });
    void queryClient.invalidateQueries({ queryKey: authScope });
  };

  const loading =
    workspaceQuery.isLoading ||
    summaryQuery.isLoading ||
    obligationsQuery.isLoading ||
    bankQuery.isLoading;

  const totalObligations = obligationsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalObligations / OBLIGATIONS_PAGE_SIZE));
  const paginationPage =
    obligationsQuery.data === undefined ? page : Math.min(page, totalPages);

  useEffect(() => {
    if (obligationsQuery.data && page > totalPages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clamp page when result set shrinks
      setPage(totalPages);
    }
  }, [obligationsQuery.data, page, totalPages]);

  if (loading) {
    return (
      <Group justify="center" py="xl">
        <Loader size="sm" />
        <Text size="sm" c="dimmed">
          Cargando información financiera…
        </Text>
      </Group>
    );
  }

  const error = summaryQuery.error ?? obligationsQuery.error ?? bankQuery.error;
  if (error) {
    const detail = getApiErrorMessage(error);
    return (
      <Alert color="red" title="No pudimos cargar el portal financiero">
        <Stack gap="xs">
          <Text size="sm">Reintentá en unos minutos o contactá a soporte comercial.</Text>
          {import.meta.env.DEV && detail ? (
            <Text size="xs" c="dimmed" ff="monospace">
              {detail}
            </Text>
          ) : null}
        </Stack>
      </Alert>
    );
  }

  const bankAccounts = bankQuery.data?.accounts ?? [];
  const obligations = obligationsQuery.data?.items ?? [];
  const policy = workspaceQuery.data?.billingPolicy;
  const contract = summaryQuery.data?.contractSummary;
  const detail = obligationDetailQuery.data;

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <Stack gap={4}>
          <Title order={2}>Plan y facturación</Title>
          <Text size="sm" c="dimmed">
            Plan contratado, obligaciones pendientes e instrucciones para pagar por transferencia bancaria.
          </Text>
          <Anchor component={Link} to="/settings/company" size="sm">
            Volver a configuración de empresa
          </Anchor>
        </Stack>
        <Button size="xs" variant="light" onClick={refreshAll} data-testid="financial-portal-refresh">
          Actualizar
        </Button>
      </Group>

      {activeCompanyId ? <CompanyFinancialPortalPromotionSection companyId={activeCompanyId} /> : null}

      {contract || policy ? (
        <Paper withBorder p="md" radius="md">
          <Stack gap="xs">
            <Text fw={600}>Plan y condiciones contratadas</Text>
            {summaryQuery.data?.promotionSummary ? (
              <Text size="sm" c="dimmed">
                Promoción: {summaryQuery.data.promotionSummary.promotionDisplayName ?? "—"} (
                {summaryQuery.data.promotionSummary.promotionCode ?? "—"}) ·{" "}
                {formatPromotionPortalStatus(summaryQuery.data.promotionSummary)}
              </Text>
            ) : null}
            {contract ? (
              <>
                <Text size="sm">
                  {contract.planDisplayName ?? "Plan contratado"}
                  {contract.tierDisplayName ? ` · ${contract.tierDisplayName}` : ""}
                </Text>
                <Text size="sm">
                  Importe acordado:{" "}
                  {formatFinancialAmount(contract.agreedAmount, contract.currency)} ·{" "}
                  {contract.billingPeriod === "MONTHLY" ? "Mensual" : "Anual"}
                </Text>
                {contract.commercialBenefitKind ? (
                  <Text size="sm" c="dimmed">
                    Beneficio vigente: {contract.commercialBenefitKind}
                  </Text>
                ) : null}
              </>
            ) : null}
            {policy ? (
              <Text size="sm" c="dimmed">
                Modalidad comercial: {policy.commercialModality ?? "STANDARD"}
                {policy.requiresPayment
                  ? " · Sujeto a obligaciones de pago."
                  : " · Sin obligaciones de pago activas."}
              </Text>
            ) : null}
          </Stack>
        </Paper>
      ) : null}

      {(summaryQuery.data?.byCurrency ?? []).map((row) => (
        <Paper key={row.currency} withBorder p="md" radius="md">
          <Stack gap="xs">
            <Text fw={600}>Resumen ({row.currency})</Text>
            <Text size="sm">Obligaciones: {row.obligationCount}</Text>
            <Text size="sm">
              Importe emitido: {formatFinancialAmount(row.totalOriginalAmount, row.currency)}
            </Text>
            <Text size="sm">
              Abonado neto: {formatFinancialAmount(row.totalNetPaidAmount, row.currency)}
            </Text>
            <Text size="sm">
              Saldo pendiente: {formatFinancialAmount(row.totalPendingBalance, row.currency)}
            </Text>
            {row.nextFutureDueAt ? (
              <Text size="sm">
                Próximo vencimiento:{" "}
                {new Date(row.nextFutureDueAt).toLocaleString("es-AR", {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </Text>
            ) : null}
            {row.earliestOverdueDueAt ? (
              <Text size="sm" c="red">
                Obligación vencida desde:{" "}
                {new Date(row.earliestOverdueDueAt).toLocaleString("es-AR", {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </Text>
            ) : null}
            {row.totalOverduePendingBalance !== "0" && row.totalOverduePendingBalance !== "0.000000" ? (
              <Text size="sm" c="red">
                Vencido: {formatFinancialAmount(row.totalOverduePendingBalance, row.currency)}
              </Text>
            ) : null}
          </Stack>
        </Paper>
      ))}

      <Paper withBorder p="md" radius="md">
        <Title order={4} mb="sm">
          Obligaciones
        </Title>
        {obligations.length === 0 ? (
          <Text size="sm" c="dimmed">
            No hay obligaciones financieras registradas para esta empresa.
          </Text>
        ) : (
          <Stack gap="md">
            <Table.ScrollContainer minWidth={520}>
              <Table striped highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Período</Table.Th>
                    <Table.Th>Importe</Table.Th>
                    <Table.Th>Vencimiento</Table.Th>
                    <Table.Th>Estado</Table.Th>
                    <Table.Th>Saldo</Table.Th>
                    <Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {obligations.map((row) => (
                    <Table.Tr key={row.obligation.id}>
                      <Table.Td>
                        {new Date(row.obligation.contractPeriodStart).toLocaleDateString("es-AR")} –{" "}
                        {new Date(row.obligation.contractPeriodEnd).toLocaleDateString("es-AR")}
                      </Table.Td>
                      <Table.Td>{formatFinancialAmount(row.originalAmount, row.currency)}</Table.Td>
                      <Table.Td>
                        {new Date(row.dueAt).toLocaleString("es-AR", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </Table.Td>
                      <Table.Td>
                        <Badge color={financialStatusTone(row.status)} variant="light">
                          {formatFinancialStatus(row.status)}
                        </Badge>
                      </Table.Td>
                      <Table.Td>{formatFinancialAmount(row.pendingBalance, row.currency)}</Table.Td>
                      <Table.Td>
                        <Button
                          size="compact-xs"
                          variant="subtle"
                          onClick={() => setSelectedObligationId(row.obligation.id)}
                        >
                          Ver detalle
                        </Button>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {totalPages > 1 ? (
              <Group justify="center">
                <Pagination value={paginationPage} onChange={setPage} total={totalPages} />
              </Group>
            ) : null}
          </Stack>
        )}
      </Paper>

      {selectedObligationId ? (
        <Paper withBorder p="md" radius="md" data-testid="financial-portal-obligation-detail">
          <Group justify="space-between" mb="sm">
            <Title order={4}>Detalle de obligación</Title>
            <Button size="compact-xs" variant="subtle" onClick={() => setSelectedObligationId(null)}>
              Cerrar
            </Button>
          </Group>
          {obligationDetailQuery.isLoading ? (
            <Loader size="sm" />
          ) : detail ? (
            <Stack gap="sm">
              <Text size="sm">
                Saldo pendiente:{" "}
                {formatFinancialAmount(detail.balance.pendingBalance, detail.balance.currency)}
              </Text>
              <Text size="sm">
                Abonado neto: {formatFinancialAmount(detail.balance.netPaidAmount, detail.balance.currency)}
              </Text>
              <Title order={5}>Historial de pagos y reversiones</Title>
              {detail.movements.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Sin movimientos registrados.
                </Text>
              ) : (
                <Table.ScrollContainer minWidth={480}>
                  <Table striped>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>Tipo</Table.Th>
                        <Table.Th>Importe</Table.Th>
                        <Table.Th>Fecha</Table.Th>
                        <Table.Th>Referencia</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {detail.movements.map((movement) => (
                        <Table.Tr key={movement.id}>
                          <Table.Td>
                            {movement.movementKind === "PAYMENT" ? "Pago" : "Reversión"}
                            {movement.isReversed ? " (revertido)" : ""}
                          </Table.Td>
                          <Table.Td>
                            {formatFinancialAmount(movement.amount, movement.currency)}
                          </Table.Td>
                          <Table.Td>
                            {new Date(movement.effectiveAt).toLocaleString("es-AR", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </Table.Td>
                          <Table.Td>{movement.bankTransferReference ?? "—"}</Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </Table.ScrollContainer>
              )}
            </Stack>
          ) : (
            <Text size="sm" c="dimmed">
              No pudimos cargar el detalle de la obligación.
            </Text>
          )}
        </Paper>
      ) : null}

      {bankAccounts.length > 0 ? (
        <Stack gap="md">
          {bankAccounts.map((bank) => (
            <Paper key={bank.currency} withBorder p="md" radius="md">
              <Title order={4} mb="sm">
                Transferencia ({bank.currency})
              </Title>
              <Stack gap={4}>
                <Text size="sm">
                  Titular: {bank.holderName} · {bank.bankName}
                </Text>
                <Text size="sm">
                  {bank.accountType}: {bank.accountNumber}
                </Text>
                {bank.alias ? <Text size="sm">Alias: {bank.alias}</Text> : null}
                {bank.additionalInstructions ? (
                  <Text size="sm" c="dimmed">
                    {bank.additionalInstructions}
                  </Text>
                ) : null}
              </Stack>
            </Paper>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}