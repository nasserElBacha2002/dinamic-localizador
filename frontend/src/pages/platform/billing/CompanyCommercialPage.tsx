import { Alert, Anchor, Button, Group, Stack, Tabs, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { getCompanyFinancialSuspensions } from "../../../api/billing-financial-admin.api";
import { PlatformCompanyLookupAutocomplete } from "../../../components/lookups/PlatformCompanyLookupAutocomplete";
import {
  DataTable,
  ErrorState,
  LoadingState,
  PageHeader,
  SectionCard,
  StatusBadge,
  type DataTableColumn,
} from "../../../design-system";
import {
  useCompanyCommercialBenefits,
  useCompanyCommercialContracts,
  useCompanyCommercialPolicy,
  useConvertCompanyTrial,
  useCreateNegotiatedAgreement,
  useExtendCompanyTrial,
  useExtendTemporaryExemption,
  useGrantPermanentExemption,
  useGrantTemporaryExemption,
  useModifyContractualTerms,
  useRegisterCommercialBenefit,
  useRevokePermanentExemption,
  useRevokeTemporaryExemption,
} from "../../../hooks/useBillingCompanyCommercial";
import { useCommercialCatalog } from "../../../hooks/useBillingCommercialCatalog";
import { useAuth } from "../../../hooks/useAuth";
import { billingFinancialAuthScope, billingFinancialQueryKeys } from "../../../hooks/billing-financial-query-keys";
import type { BillingPlanCatalogEntry } from "../../../types/billing-commercial-catalog";
import type {
  BillingSubscription,
  BillingSubscriptionTerm,
  CommercialBenefitView,
} from "../../../types/billing-company-commercial";
import { getApiErrorMessage } from "../../../utils/errors";
import {
  formatBillingPeriod,
  formatCatalogAmount,
  formatPlanKind,
  formatPriceKind,
  formatSeatCapacity,
} from "./commercial-catalog-labels";
import {
  COMPANY_COMMERCIAL_NOTICE,
  benefitLifecycleTone,
  formatBenefitKind,
  formatBenefitLifecycle,
  formatCommercialTermSummary,
  formatSubscriptionStatus,
  subscriptionStatusTone,
} from "./company-commercial-labels";
import {
  CreateNegotiatedAgreementDialog,
  ModifyContractualTermsDialog,
  RegisterCommercialBenefitDialog,
} from "./CompanyCommercialDialogs";
import {
  ConvertTrialDialog,
  ExtendTrialDialog,
  GrantPermanentExemptionDialog,
  GrantTemporaryExemptionDialog,
  RevokePermanentExemptionDialog,
  RevokeTemporaryExemptionDialog,
} from "./CompanyCommercialModalityDialogs";
import {
  formatCommercialModality,
  formatOperationalRestriction,
} from "./company-commercial-modality-labels";
import { useCompanyCommercialMutationIntent } from "./use-company-commercial-mutation-intent";
import { runCatalogMutation } from "./catalog-mutation-run";
import {
  companyCommercialResourceId,
  describeCompanyCommercialBoundResource,
  parseCompanyCommercialResourceId,
  retryBoundCompanyCommercialMutation,
} from "./company-commercial-bound-mutation";
import {
  companyCommercialUncertainBound,
  resolveSubscriptionTerms,
  resolveSubscriptionLabel,
  shouldMountCompanyCommercialDialog,
} from "./company-commercial-dialog-scope";
import { CompanyFinancialAdminSection } from "./CompanyFinancialAdminSection";
import {
  CompanyCommercialPromotionBenefitsHint,
  CompanyCommercialPromotionHistoryPanel,
  CompanyCommercialPromotionSection,
} from "./CompanyCommercialPromotionSection";
import { buildPlatformCompanyDetailHref } from "./commercial-management-routes";

export type CompanyCommercialPageProps = {
  embedded?: boolean;
  initialCompanyId?: string | null;
  onCompanyIdChange?: (companyId: string | null) => void;
  showFinancialTab?: boolean;
  showPageHeader?: boolean;
  lockCompanySelection?: boolean;
};

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
}

function resolvePlanLabel(catalog: BillingPlanCatalogEntry[], planId: string | null | undefined): string {
  if (!planId) return "—";
  const plan = catalog.find((entry) => entry.id === planId);
  return plan ? `${plan.displayName} (${formatPlanKind(plan.planKind)})` : planId;
}

function resolveTierLabel(
  catalog: BillingPlanCatalogEntry[],
  planId: string | null | undefined,
  tierId: string | null | undefined,
): string {
  if (!tierId) return "—";
  const plan = catalog.find((entry) => entry.id === planId);
  const tier = plan?.tiers.find((entry) => entry.id === tierId);
  return tier ? `${tier.displayName} (${tier.tierCode})` : tierId;
}

export function CompanyCommercialPage({
  embedded = false,
  initialCompanyId = null,
  onCompanyIdChange,
  showFinancialTab = true,
  showPageHeader = true,
  lockCompanySelection = false,
}: CompanyCommercialPageProps = {}) {
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const urlControlled = embedded && (onCompanyIdChange != null || lockCompanySelection);
  const [standaloneCompanyId, setStandaloneCompanyId] = useState<string | null>(null);
  const companyId = urlControlled ? initialCompanyId : standaloneCompanyId;

  const handleCompanyChange = useCallback(
    (nextCompanyId: string | null) => {
      if (urlControlled) {
        onCompanyIdChange?.(nextCompanyId);
        return;
      }
      setStandaloneCompanyId(nextCompanyId);
    },
    [onCompanyIdChange, urlControlled],
  );

  const catalogQuery = useCommercialCatalog(undefined, isPlatformAdmin);
  const contractsQuery = useCompanyCommercialContracts(companyId, isPlatformAdmin);
  const policyQuery = useCompanyCommercialPolicy(companyId, isPlatformAdmin);
  const benefitsQuery = useCompanyCommercialBenefits(companyId, isPlatformAdmin);
  const financialSuspensionsQuery = useQuery({
    queryKey: billingFinancialQueryKeys.suspensions(
      billingFinancialAuthScope(user?.id, isPlatformAdmin),
      companyId,
    ),
    queryFn: () => getCompanyFinancialSuspensions(companyId!),
    enabled: Boolean(companyId) && isPlatformAdmin,
  });

  const createAgreementMutation = useCreateNegotiatedAgreement();
  const modifyTermsMutation = useModifyContractualTerms();
  const registerBenefitMutation = useRegisterCommercialBenefit();
  const extendTrialMutation = useExtendCompanyTrial();
  const convertTrialMutation = useConvertCompanyTrial();
  const grantPermanentMutation = useGrantPermanentExemption();
  const grantTemporaryMutation = useGrantTemporaryExemption();
  const extendTemporaryMutation = useExtendTemporaryExemption();
  const revokeTemporaryMutation = useRevokeTemporaryExemption();
  const revokePermanentMutation = useRevokePermanentExemption();
  const mutationIntent = useCompanyCommercialMutationIntent();

  const [createOpen, setCreateOpen] = useState(false);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [benefitOpen, setBenefitOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [reviseError, setReviseError] = useState<string | null>(null);
  const [benefitError, setBenefitError] = useState<string | null>(null);
  const [extendTrialOpen, setExtendTrialOpen] = useState(false);
  const [convertTrialOpen, setConvertTrialOpen] = useState(false);
  const [grantPermanentOpen, setGrantPermanentOpen] = useState(false);
  const [grantTemporaryOpen, setGrantTemporaryOpen] = useState(false);
  const [extendTemporaryOpen, setExtendTemporaryOpen] = useState(false);
  const [revokeTemporaryOpen, setRevokeTemporaryOpen] = useState(false);
  const [revokePermanentOpen, setRevokePermanentOpen] = useState(false);
  const [modalityError, setModalityError] = useState<string | null>(null);

  const catalog = useMemo(() => catalogQuery.data ?? [], [catalogQuery.data]);
  const contracts = contractsQuery.data;
  const billingPolicy = policyQuery.data ?? contracts?.billingPolicy;
  const benefits = benefitsQuery.data;
  const commercialModality = billingPolicy?.commercialModality;

  const clearCreateError = useCallback(() => setCreateError(null), []);
  const clearReviseError = useCallback(() => setReviseError(null), []);
  const clearBenefitError = useCallback(() => setBenefitError(null), []);

  const resetCompanyScopedVisualState = useCallback(() => {
    setCreateOpen(false);
    setReviseOpen(false);
    setBenefitOpen(false);
    setCreateError(null);
    setReviseError(null);
    setBenefitError(null);
    setExtendTrialOpen(false);
    setConvertTrialOpen(false);
    setGrantPermanentOpen(false);
    setGrantTemporaryOpen(false);
    setExtendTemporaryOpen(false);
    setRevokeTemporaryOpen(false);
    setRevokePermanentOpen(false);
    setModalityError(null);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- drop stale empresa UI when scope changes via URL or lookup
    resetCompanyScopedVisualState();
  }, [companyId, resetCompanyScopedVisualState]);

  const companySelectionLocked = lockCompanySelection || mutationIntent.isIntentLocked();
  const uncertainBound = companyCommercialUncertainBound(companyId, mutationIntent);

  const uncertainSubscriptionId = useMemo(() => {
    if (!uncertainBound) {
      return null;
    }
    if (
      uncertainBound.operation === "MODIFY_CONTRACTUAL_TERMS" ||
      uncertainBound.operation === "REGISTER_COMMERCIAL_BENEFIT"
    ) {
      return parseCompanyCommercialResourceId(uncertainBound.resourceId).subscriptionId;
    }
    return null;
  }, [uncertainBound]);

  const reviseDialogSubscriptionId =
    uncertainSubscriptionId ?? contracts?.currentSubscription?.id ?? "";
  const benefitDialogSubscriptionId = reviseDialogSubscriptionId;

  const reviseDialogTerms = useMemo(() => {
    if (!contracts || !reviseDialogSubscriptionId) {
      return null;
    }
    return resolveSubscriptionTerms(contracts, reviseDialogSubscriptionId);
  }, [contracts, reviseDialogSubscriptionId]);

  const benefitDialogTerms = useMemo(() => {
    if (!contracts || !benefitDialogSubscriptionId) {
      return null;
    }
    return resolveSubscriptionTerms(contracts, benefitDialogSubscriptionId);
  }, [contracts, benefitDialogSubscriptionId]);

  const mountReviseDialog =
    Boolean(companyId) &&
    Boolean(reviseDialogSubscriptionId) &&
    shouldMountCompanyCommercialDialog(reviseOpen, companyId, "MODIFY_CONTRACTUAL_TERMS", mutationIntent);

  const mountBenefitDialog =
    Boolean(companyId) &&
    Boolean(benefitDialogSubscriptionId) &&
    shouldMountCompanyCommercialDialog(benefitOpen, companyId, "REGISTER_COMMERCIAL_BENEFIT", mutationIntent);

  const reviseDialogOpen =
    reviseOpen || uncertainBound?.operation === "MODIFY_CONTRACTUAL_TERMS";
  const benefitDialogOpen =
    benefitOpen || uncertainBound?.operation === "REGISTER_COMMERCIAL_BENEFIT";
  const createDialogOpen =
    createOpen || uncertainBound?.operation === "CREATE_NEGOTIATED_AGREEMENT";

  const boundCommercialHooks = useMemo(
    () => ({
      intent: mutationIntent,
      companyId: companyId ?? "",
      createAgreement: (input: Parameters<typeof createAgreementMutation.mutateAsync>[0]["input"]) => {
        if (!companyId) {
          throw new Error("Empresa requerida");
        }
        return createAgreementMutation.mutateAsync({ companyId, input });
      },
      modifyTerms: (subscriptionId: string, input: Parameters<typeof modifyTermsMutation.mutateAsync>[0]["input"]) => {
        if (!companyId) {
          throw new Error("Empresa requerida");
        }
        return modifyTermsMutation.mutateAsync({ companyId, subscriptionId, input });
      },
      registerBenefit: (subscriptionId: string, input: Parameters<typeof registerBenefitMutation.mutateAsync>[0]["input"]) => {
        if (!companyId) {
          throw new Error("Empresa requerida");
        }
        return registerBenefitMutation.mutateAsync({ companyId, subscriptionId, input });
      },
    }),
    [companyId, createAgreementMutation, modifyTermsMutation, mutationIntent, registerBenefitMutation],
  );

  const retryCommercialBound = useCallback(
    async (
      bound: Parameters<typeof retryBoundCompanyCommercialMutation>[0],
      setError: (message: string | null) => void,
      onSuccess: () => void,
      scope: { operation: "CREATE_NEGOTIATED_AGREEMENT" | "MODIFY_CONTRACTUAL_TERMS" | "REGISTER_COMMERCIAL_BENEFIT"; resourceId: string },
    ) => {
      const ok = await retryBoundCompanyCommercialMutation(
        bound,
        { ...boundCommercialHooks, setError },
        scope,
      );
      if (ok) {
        onSuccess();
      }
    },
    [boundCommercialHooks],
  );

  const subscriptionColumns: DataTableColumn<BillingSubscription>[] = useMemo(
    () => [
      {
        key: "status",
        header: "Estado",
        render: (row) => (
          <StatusBadge tone={subscriptionStatusTone(row.subscriptionStatus)} label={formatSubscriptionStatus(row.subscriptionStatus)} />
        ),
      },
      {
        key: "plan",
        header: "Plan",
        render: (row) => resolvePlanLabel(catalog, row.billingPlanId),
      },
      {
        key: "tier",
        header: "Escalón",
        render: (row) => resolveTierLabel(catalog, row.billingPlanId, row.billingPlanTierId),
      },
      {
        key: "vigencia",
        header: "Vigencia",
        render: (row) => (
          <Stack gap={2}>
            <Text size="sm">Desde {formatDateTime(row.effectiveFrom)}</Text>
            <Text size="xs" c="dimmed">
              Hasta {formatDateTime(row.effectiveTo)}
            </Text>
          </Stack>
        ),
      },
    ],
    [catalog],
  );

  const termHistoryColumns: DataTableColumn<BillingSubscriptionTerm>[] = useMemo(
    () => [
      {
        key: "subscription",
        header: "Suscripción",
        render: (row) => (
          <Text size="sm" title={row.billingSubscriptionId}>
            {resolveSubscriptionLabel(contracts, row.billingSubscriptionId)}
          </Text>
        ),
      },
      {
        key: "condiciones",
        header: "Condiciones",
        render: (row) => (
          <Text size="sm">{formatCommercialTermSummary(row)}</Text>
        ),
      },
      {
        key: "referencia",
        header: "Referencia",
        render: (row) => <Text size="sm">{row.commercialReference?.trim() || "—"}</Text>,
      },
      {
        key: "estado",
        header: "Estado del término",
        render: (row) =>
          row.cancelledAt ? (
            <StatusBadge tone="danger" label="Cancelado" />
          ) : (
            <StatusBadge tone="neutral" label="Vigente en historial" />
          ),
      },
      {
        key: "vigencia",
        header: "Vigencia",
        render: (row) => (
          <Text size="sm">
            {formatDateTime(row.effectiveFrom)} → {formatDateTime(row.effectiveTo)}
          </Text>
        ),
      },
      {
        key: "registro",
        header: "Registro",
        render: (row) => (
          <Stack gap={2}>
            <Text size="sm">{formatDateTime(row.createdAt)}</Text>
            <Text size="xs" c="dimmed">
              {row.createdByUserId ?? "—"}
            </Text>
          </Stack>
        ),
      },
    ],
    [contracts],
  );

  const benefitColumns: DataTableColumn<CommercialBenefitView>[] = useMemo(
    () => [
      {
        key: "estado",
        header: "Estado",
        render: (row) => (
          <StatusBadge tone={benefitLifecycleTone(row.status)} label={formatBenefitLifecycle(row.status)} />
        ),
      },
      {
        key: "tipo",
        header: "Tipo",
        render: (row) => formatBenefitKind(row.kind),
      },
      {
        key: "economico",
        header: "Efecto económico",
        render: (row) => (
          <Stack gap={2}>
            <Text size="sm">Base {formatCatalogAmount(row.baseAmount, row.currency)}</Text>
            <Text size="sm">Final {formatCatalogAmount(row.finalAmount, row.currency)}</Text>
            <Text size="xs" c="dimmed">
              Contrato {formatCatalogAmount(row.agreedAmount, row.currency)}
            </Text>
          </Stack>
        ),
      },
      {
        key: "vigencia",
        header: "Vigencia",
        render: (row) => (
          <Text size="sm">
            {formatDateTime(row.effectiveFrom)} → {formatDateTime(row.effectiveTo)}
          </Text>
        ),
      },
      {
        key: "motivo",
        header: "Motivo",
        render: (row) => row.reason,
      },
      {
        key: "sucesor",
        header: "Continuidad",
        render: (row) =>
          row.lacksAgreedSuccessor ? (
            <StatusBadge tone="warning" label="Sin sucesor acordado" />
          ) : (
            <Text size="sm" c="dimmed">
              —
            </Text>
          ),
      },
    ],
    [],
  );


  if (!isPlatformAdmin) {
    return <ErrorState title="Sin permisos" message="Esta sección es solo para administradores de plataforma." />;
  }

  const loading = Boolean(companyId) && (contractsQuery.isLoading || benefitsQuery.isLoading);
  const catalogComparison = contracts?.catalogComparison;

  return (
    <Stack gap="lg">
      {showPageHeader ? (
        <PageHeader
          title="Suscripciones y contratos"
          description="Administración comercial por empresa: suscripciones, revisiones contractuales y beneficios."
        />
      ) : null}
      <Alert color="blue">{COMPANY_COMMERCIAL_NOTICE}</Alert>
      {uncertainBound ? (
        <Alert color="yellow" title="Solicitud comercial sin resultado confirmado">
          Podés reintentar {describeCompanyCommercialBoundResource(uncertainBound)} con el mismo payload y clave
          administrativa, aunque la suscripción vigente haya cambiado.
        </Alert>
      ) : null}

      <SectionCard>
        <Stack gap="md">
          <PlatformCompanyLookupAutocomplete
            value={companyId}
            onChange={handleCompanyChange}
            disabled={companySelectionLocked}
            helperText={
              companySelectionLocked
                ? "Hay una solicitud comercial pendiente. Finalizala o reintentá antes de cambiar de empresa."
                : undefined
            }
            required
          />
          {!companyId ? (
            <Text c="dimmed" size="sm">
              Escribí el nombre de una empresa para consultar su información comercial.
            </Text>
          ) : embedded ? (
            <Anchor component={Link} to={buildPlatformCompanyDetailHref(companyId, "contract")} size="sm">
              Abrir ficha de empresa
            </Anchor>
          ) : null}
        </Stack>
      </SectionCard>

      {companyId && loading ? <LoadingState message="Cargando información comercial..." /> : null}

      {companyId && contractsQuery.isError ? (
        <ErrorState title="Error al cargar contratos" message={getApiErrorMessage(contractsQuery.error)} />
      ) : null}

      {companyId && contracts && !loading ? (
        <Stack gap="lg">
          <SectionCard
            title="Política comercial"
            action={
              companyId ? (
                <Group>
                  {commercialModality === "TRIAL" ? (
                    <>
                      <Button variant="light" onClick={() => setExtendTrialOpen(true)}>
                        Extender prueba
                      </Button>
                      <Button variant="default" onClick={() => setConvertTrialOpen(true)}>
                        Convertir prueba
                      </Button>
                    </>
                  ) : null}
                  {!contracts.billingPolicy.isExempt ? (
                    <>
                      <Button variant="light" onClick={() => setGrantTemporaryOpen(true)}>
                        Exención temporal
                      </Button>
                      <Button variant="default" onClick={() => setGrantPermanentOpen(true)}>
                        Exención permanente
                      </Button>
                    </>
                  ) : contracts.billingPolicy.isExempt ? (
                    <Group>
                      <Button variant="light" onClick={() => setExtendTemporaryOpen(true)}>
                        Extender exención temporal
                      </Button>
                      <Button color="red" variant="light" onClick={() => setRevokeTemporaryOpen(true)}>
                        Revocar exención temporal
                      </Button>
                      <Button color="red" onClick={() => setRevokePermanentOpen(true)}>
                        Revocar exención permanente
                      </Button>
                    </Group>
                  ) : null}
                </Group>
              ) : undefined
            }
          >
            <Stack gap="xs">
              <Text size="sm">Modalidad: {formatCommercialModality(commercialModality)}</Text>
              <Text size="sm">
                Restricción operativa: {formatOperationalRestriction(billingPolicy?.operationalRestriction)}
              </Text>
              {billingPolicy?.trialStartedAt ? (
                <Text size="sm">Prueba desde: {formatDateTime(billingPolicy.trialStartedAt)}</Text>
              ) : null}
              {billingPolicy?.trialEndsAt ? (
                <Text size="sm">Prueba hasta: {formatDateTime(billingPolicy.trialEndsAt)}</Text>
              ) : null}
              <Text size="sm">
                Exenta: {contracts.billingPolicy.isExempt ? "Sí" : "No"}
                {contracts.billingPolicy.exemptionReason ? ` — ${contracts.billingPolicy.exemptionReason}` : ""}
              </Text>
              <Text size="sm">Plan personalizado: {contracts.isCustomPlan ? "Sí" : "No"}</Text>
            </Stack>
          </SectionCard>

          <SectionCard title="Suspensiones financieras por mora">
            {financialSuspensionsQuery.isLoading ? (
              <LoadingState message="Cargando suspensiones..." />
            ) : financialSuspensionsQuery.isError ? (
              <ErrorState
                title="Error al cargar suspensiones"
                message={getApiErrorMessage(financialSuspensionsQuery.error)}
              />
            ) : (
              <Stack gap="xs">
                <Text size="sm">
                  Episodio abierto (registro): {financialSuspensionsQuery.data?.active ? "Sí" : "No"}
                  {financialSuspensionsQuery.data?.active?.startedAt
                    ? ` — desde ${formatDateTime(financialSuspensionsQuery.data.active.startedAt)}`
                    : ""}
                </Text>
                <Text size="sm">
                  Restricción operativa efectiva:{" "}
                  {policyQuery.data?.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED"
                    ? "Suspendido por mora"
                    : policyQuery.data?.operationalRestriction ?? "—"}
                </Text>
                {financialSuspensionsQuery.data?.active?.obligations.length ? (
                  <Stack gap={4}>
                    <Text size="sm" fw={500}>
                      Snapshots causales del episodio abierto
                    </Text>
                    {financialSuspensionsQuery.data.active.obligations.map((row) => (
                      <Text key={row.obligationId} size="xs" c="dimmed">
                        {row.snapshotCurrency} {row.snapshotPendingBalance} · vence{" "}
                        {formatDateTime(row.snapshotDueAt)}
                      </Text>
                    ))}
                  </Stack>
                ) : null}
                <Text size="sm">
                  Histórico: {financialSuspensionsQuery.data?.history.length ?? 0} registro(s)
                </Text>
                {financialSuspensionsQuery.data?.history
                  .filter((row) => row.resolvedAt != null)
                  .slice(0, 5)
                  .map((row) => (
                    <Text key={row.id} size="xs" c="dimmed">
                      Resuelta {formatDateTime(row.resolvedAt!)} — causa {row.resolutionCause ?? "—"}
                    </Text>
                  ))}
              </Stack>
            )}
          </SectionCard>

          <SectionCard
            title="Suscripción vigente"
            action={
              <Group>
                <Button variant="default" onClick={() => setCreateOpen(true)}>
                  Nuevo acuerdo
                </Button>
                <Button onClick={() => setReviseOpen(true)} disabled={!contracts.currentSubscription || !contracts.currentTerms}>
                  Revisar condiciones
                </Button>
                <Button variant="light" onClick={() => setBenefitOpen(true)} disabled={!contracts.currentSubscription}>
                  Registrar beneficio
                </Button>
              </Group>
            }
          >
            {contracts.currentSubscription && contracts.currentTerms ? (
              <Stack gap="sm">
                <Group gap="sm">
                  <StatusBadge
                    tone={subscriptionStatusTone(contracts.currentSubscription.subscriptionStatus)}
                    label={formatSubscriptionStatus(contracts.currentSubscription.subscriptionStatus)}
                  />
                  <Text size="sm">
                    {resolvePlanLabel(catalog, contracts.currentSubscription.billingPlanId)} ·{" "}
                    {resolveTierLabel(
                      catalog,
                      contracts.currentSubscription.billingPlanId,
                      contracts.currentSubscription.billingPlanTierId,
                    )}
                  </Text>
                </Group>
                <Text size="sm">{formatCommercialTermSummary(contracts.currentTerms)}</Text>
                <Text size="xs" c="dimmed">
                  Vigente desde {formatDateTime(contracts.currentTerms.effectiveFrom)}
                  {contracts.currentTerms.effectiveTo
                    ? ` hasta ${formatDateTime(contracts.currentTerms.effectiveTo)}`
                    : " (sin fin definido)"}
                </Text>
              </Stack>
            ) : (
              <Text c="dimmed">No hay suscripción comercial vigente para esta empresa.</Text>
            )}

            {catalogComparison ? (
              <Stack gap="xs" mt="md">
                <Text fw={600} size="sm">
                  Comparación con catálogo vigente
                </Text>
                <Text size="sm">
                  Contrato: {formatCatalogAmount(catalogComparison.agreedAmount, catalogComparison.currency)} · Catálogo:{" "}
                  {catalogComparison.catalogAmount
                    ? formatCatalogAmount(catalogComparison.catalogAmount, catalogComparison.currency)
                    : "sin precio vigente"}
                </Text>
                <Text size="sm">
                  Capacidad contratada: {formatSeatCapacity(contracts.currentTerms?.seatMin ?? 1, catalogComparison.agreedSeatMax)} ·
                  Catálogo:{" "}
                  {catalogComparison.catalogSeatMax == null
                    ? "ilimitado"
                    : formatSeatCapacity(1, catalogComparison.catalogSeatMax)}
                </Text>
                {(catalogComparison.amountDiffersFromCatalog || catalogComparison.seatCapacityDiffersFromCatalog) && (
                  <Alert color="yellow" title="Diferencias con el catálogo">
                    Importe o capacidad distintos del catálogo público ({formatBillingPeriod(catalogComparison.billingPeriod)} ·{" "}
                    {formatPriceKind(catalogComparison.priceKind)}).
                  </Alert>
                )}
              </Stack>
            ) : null}
          </SectionCard>

          <Tabs defaultValue="subscriptions">
            <Tabs.List>
              <Tabs.Tab value="subscriptions">Suscripciones</Tabs.Tab>
              <Tabs.Tab value="history">Historial contractual</Tabs.Tab>
              <Tabs.Tab value="benefits">Beneficios</Tabs.Tab>
              {showFinancialTab ? <Tabs.Tab value="financial">Finanzas</Tabs.Tab> : null}
            </Tabs.List>

            <Tabs.Panel value="subscriptions" pt="md">
              <Stack gap="md">
                <CompanyCommercialPromotionSection key={companyId} companyId={companyId} />
                <DataTable
                  columns={subscriptionColumns}
                  rows={contracts.subscriptions}
                  getRowKey={(row) => row.id}
                  emptyTitle="Sin suscripciones registradas."
                />
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="history" pt="md">
              <Stack gap="md">
                <CompanyCommercialPromotionHistoryPanel companyId={companyId} />
                <DataTable
                  columns={termHistoryColumns}
                  rows={contracts.termsHistory}
                  getRowKey={(row) => row.id}
                  emptyTitle="Sin revisiones registradas."
                />
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="benefits" pt="md">
              {benefitsQuery.isError ? (
                <ErrorState title="Error al cargar beneficios" message={getApiErrorMessage(benefitsQuery.error)} />
              ) : (
                <Stack gap="md">
                  <CompanyCommercialPromotionBenefitsHint companyId={companyId} />
                  <Group gap="sm">
                    <StatusBadge tone="success" label={`Vigentes: ${benefits?.active.length ?? 0}`} />
                    <StatusBadge tone="warning" label={`Futuros: ${benefits?.future.length ?? 0}`} />
                    <StatusBadge tone="neutral" label={`Vencidos: ${benefits?.ended.length ?? 0}`} />
                    {(benefits?.withoutAgreedSuccessor.length ?? 0) > 0 ? (
                      <StatusBadge
                        tone="warning"
                        label={`Sin sucesor: ${benefits?.withoutAgreedSuccessor.length}`}
                      />
                    ) : null}
                  </Group>
                  {(benefits?.withoutAgreedSuccessor.length ?? 0) > 0 ? (
                    <Alert color="yellow" title="Beneficios sin sucesor acordado">
                      Hay beneficios vencidos o cerrados sin una condición contractual que continúe la cadena acordada.
                    </Alert>
                  ) : null}
                  <DataTable
                    columns={benefitColumns}
                    rows={benefits?.history ?? []}
                    getRowKey={(row) => row.termId}
                    emptyTitle="Sin beneficios comerciales registrados."
                  />
                </Stack>
              )}
            </Tabs.Panel>

            {showFinancialTab ? (
              <Tabs.Panel value="financial" pt="md">
                <CompanyFinancialAdminSection companyId={companyId} />
              </Tabs.Panel>
            ) : null}
          </Tabs>
        </Stack>
      ) : null}

      {companyId ? (
        <CreateNegotiatedAgreementDialog
          open={createDialogOpen}
          loading={createAgreementMutation.isPending}
          errorMessage={createError}
          onClearError={clearCreateError}
          onClose={() => setCreateOpen(false)}
          intent={mutationIntent}
          companyId={companyId}
          catalog={catalog}
          onSubmit={async (payload) => {
            if (!companyId) return;
            const result = await runCatalogMutation(mutationIntent, setCreateError, () =>
              createAgreementMutation.mutateAsync({ companyId, input: payload }),
            );
            if (!result.ok) {
              return;
            }
            setCreateOpen(false);
            notifications.show({ color: "green", title: "Acuerdo registrado", message: "Se creó la suscripción comercial." });
          }}
          onRetryBound={(bound) =>
            void retryCommercialBound(
              bound,
              setCreateError,
              () => {
                setCreateOpen(false);
                notifications.show({ color: "green", title: "Acuerdo registrado", message: "Se creó la suscripción comercial." });
              },
              { operation: "CREATE_NEGOTIATED_AGREEMENT", resourceId: companyCommercialResourceId(companyId) },
            )
          }
        />
      ) : null}

      {mountReviseDialog ? (
        <ModifyContractualTermsDialog
          open={reviseDialogOpen}
          loading={modifyTermsMutation.isPending}
          errorMessage={reviseError}
          onClearError={clearReviseError}
          onClose={() => setReviseOpen(false)}
          intent={mutationIntent}
          companyId={companyId!}
          currentTerms={reviseDialogTerms}
          subscriptionId={reviseDialogSubscriptionId}
          onSubmit={async (payload) => {
            const { subscriptionId } = parseCompanyCommercialResourceId(
              companyCommercialResourceId(companyId!, reviseDialogSubscriptionId),
            );
            if (!subscriptionId) {
              return;
            }
            const result = await runCatalogMutation(mutationIntent, setReviseError, () =>
              modifyTermsMutation.mutateAsync({ companyId: companyId!, subscriptionId, input: payload }),
            );
            if (!result.ok) {
              return;
            }
            setReviseOpen(false);
            notifications.show({ color: "green", title: "Revisión aplicada", message: "Se versionaron las condiciones contractuales." });
          }}
          onRetryBound={(bound) =>
            void retryCommercialBound(
              bound,
              setReviseError,
              () => {
                setReviseOpen(false);
                notifications.show({ color: "green", title: "Revisión aplicada", message: "Se versionaron las condiciones contractuales." });
              },
              {
                operation: "MODIFY_CONTRACTUAL_TERMS",
                resourceId: bound.resourceId,
              },
            )
          }
        />
      ) : null}

      {mountBenefitDialog ? (
        <RegisterCommercialBenefitDialog
          open={benefitDialogOpen}
          loading={registerBenefitMutation.isPending}
          errorMessage={benefitError}
          onClearError={clearBenefitError}
          onClose={() => setBenefitOpen(false)}
          intent={mutationIntent}
          companyId={companyId!}
          subscriptionId={benefitDialogSubscriptionId}
          currentTerms={benefitDialogTerms}
          onSubmit={async (payload) => {
            const { subscriptionId } = parseCompanyCommercialResourceId(
              companyCommercialResourceId(companyId!, benefitDialogSubscriptionId),
            );
            if (!subscriptionId) {
              return;
            }
            const result = await runCatalogMutation(mutationIntent, setBenefitError, () =>
              registerBenefitMutation.mutateAsync({ companyId: companyId!, subscriptionId, input: payload }),
            );
            if (!result.ok) {
              return;
            }
            setBenefitOpen(false);
            notifications.show({ color: "green", title: "Beneficio registrado", message: "Se registró el beneficio comercial." });
          }}
          onRetryBound={(bound) =>
            void retryCommercialBound(
              bound,
              setBenefitError,
              () => {
                setBenefitOpen(false);
                notifications.show({ color: "green", title: "Beneficio registrado", message: "Se registró el beneficio comercial." });
              },
              {
                operation: "REGISTER_COMMERCIAL_BENEFIT",
                resourceId: bound.resourceId,
              },
            )
          }
        />
      ) : null}

      {companyId ? (
        <>
          <ExtendTrialDialog
            open={extendTrialOpen}
            loading={extendTrialMutation.isPending}
            errorMessage={modalityError}
            onClose={() => setExtendTrialOpen(false)}
            companyId={companyId}
            intent={mutationIntent}
            onSubmit={async (input) => {
              const result = await runCatalogMutation(mutationIntent, setModalityError, () =>
                extendTrialMutation.mutateAsync({ companyId, input }),
              );
              if (result.ok) {
                setExtendTrialOpen(false);
                notifications.show({ color: "green", title: "Prueba extendida", message: "Se actualizó el fin de la prueba." });
              }
            }}
          />
          <ConvertTrialDialog
            open={convertTrialOpen}
            loading={convertTrialMutation.isPending}
            errorMessage={modalityError}
            onClose={() => setConvertTrialOpen(false)}
            companyId={companyId}
            catalog={catalog}
            intent={mutationIntent}
            onSubmit={async (input) => {
              const result = await runCatalogMutation(mutationIntent, setModalityError, () =>
                convertTrialMutation.mutateAsync({ companyId, input }),
              );
              if (result.ok) {
                setConvertTrialOpen(false);
                notifications.show({ color: "green", title: "Conversión aplicada", message: "Se convirtió la modalidad comercial." });
              }
            }}
          />
          <GrantPermanentExemptionDialog
            open={grantPermanentOpen}
            loading={grantPermanentMutation.isPending}
            errorMessage={modalityError}
            onClose={() => setGrantPermanentOpen(false)}
            onSubmit={async (input) => {
              setModalityError(null);
              try {
                await grantPermanentMutation.mutateAsync({ companyId, input });
                setGrantPermanentOpen(false);
                notifications.show({ color: "green", message: "Exención permanente otorgada." });
              } catch (error) {
                setModalityError(getApiErrorMessage(error));
              }
            }}
          />
          <GrantTemporaryExemptionDialog
            open={grantTemporaryOpen}
            loading={grantTemporaryMutation.isPending}
            errorMessage={modalityError}
            onClose={() => setGrantTemporaryOpen(false)}
            onSubmit={async (input) => {
              setModalityError(null);
              try {
                await grantTemporaryMutation.mutateAsync({ companyId, input });
                setGrantTemporaryOpen(false);
                notifications.show({ color: "green", message: "Exención temporal otorgada." });
              } catch (error) {
                setModalityError(getApiErrorMessage(error));
              }
            }}
          />
          <GrantTemporaryExemptionDialog
            open={extendTemporaryOpen}
            title="Extender exención temporal"
            loading={extendTemporaryMutation.isPending}
            errorMessage={modalityError}
            onClose={() => setExtendTemporaryOpen(false)}
            onSubmit={async (input) => {
              setModalityError(null);
              try {
                await extendTemporaryMutation.mutateAsync({ companyId, input });
                setExtendTemporaryOpen(false);
                notifications.show({ color: "green", message: "Exención temporal extendida." });
              } catch (error) {
                setModalityError(getApiErrorMessage(error));
              }
            }}
          />
          <RevokeTemporaryExemptionDialog
            open={revokeTemporaryOpen}
            loading={revokeTemporaryMutation.isPending}
            errorMessage={modalityError}
            onClose={() => setRevokeTemporaryOpen(false)}
            onConfirm={async () => {
              setModalityError(null);
              try {
                await revokeTemporaryMutation.mutateAsync({ companyId });
                setRevokeTemporaryOpen(false);
                notifications.show({ color: "yellow", message: "Exención temporal revocada." });
              } catch (error) {
                setModalityError(getApiErrorMessage(error));
              }
            }}
          />
          <RevokePermanentExemptionDialog
            open={revokePermanentOpen}
            loading={revokePermanentMutation.isPending}
            errorMessage={modalityError}
            onClose={() => setRevokePermanentOpen(false)}
            companyId={companyId}
            intent={mutationIntent}
            onSubmit={async (input) => {
              const result = await runCatalogMutation(mutationIntent, setModalityError, () =>
                revokePermanentMutation.mutateAsync({ companyId, input }),
              );
              if (result.ok) {
                setRevokePermanentOpen(false);
                notifications.show({ color: "yellow", message: "Exención permanente revocada." });
              }
            }}
          />
        </>
      ) : null}
    </Stack>
  );
}