import { Box, Button, Group, SimpleGrid, Stack } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMemo, useState, useCallback } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useListBackNavigation } from "../../hooks/useListBackNavigation";
import { useCompanyModules } from "../../hooks/useCompanyModules";
import { useCompanyPermissions } from "../../hooks/useCompanyUsers";
import { useCompanySettings } from "../../hooks/useCompanySettings";
import {
  ActionMenu,
  ConfirmDialog,
  EntityPageTitle,
  ErrorState,
  LoadingState,
  MetricCard,
  PageHeader,
  SectionCard,
  StatusBadge,
  type ActionMenuItem,
} from "../../design-system";
import { EntityLink } from "../../components/entity-link";
import { OperationTeamSection } from "../../components/operations/OperationTeamSection";
import layoutClasses from "../../components/operations/operation-detail-layout.module.css";
import {
  useCancelOperation,
  useOperation,
  useOperationWorkdays,
  useReactivateOperation,
} from "../../hooks/useOperations";
import { formatDateTime } from "../../utils/dates";
import { terminology } from "../../domain/terminology";
import { getApiErrorMessage } from "../../utils/errors";
import { getEntityEditPath } from "../../utils/entity-routes";
import { getOperationDisplayName } from "../../utils/operation-display";
import {
  canManageOperationStructure,
  canManageOperationTeams,
} from "../../utils/operation-permissions";
import { isOperationAssignable, isOperationEditable, isOperationReactivatable } from "../../utils/operation-status";
import {
  formatOperationDetailScheduleTitle,
  resolveOperationReferenceDate,
} from "../../utils/operation-detail-display";
import {
  formatRecurringValidity,
  operationKindLabels,
} from "../../utils/operation-schedule-display";
import {
  getOperationalTodayDate,
  pickDefaultTeamWorkday,
  type OperationTeamWorkdaySelection,
} from "../../utils/operation-team-workday";
import { operationStatusLabels } from "../../utils/labels";
import { canAccessModuleRoute } from "../../utils/company-modules";
import { buildOperationAttendanceHref } from "../../utils/statistics-deep-links";
import { operationStatusTone } from "../../utils/operation-status-display";
import { parseOperationCoverageSearchParams, stripOperationCoverageDeepLinkParams } from "../../utils/operation-coverage-deeplink";

const DEFAULT_OPERATION_TIMEZONE = "America/Argentina/Buenos_Aires";

export function OperationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const coverageDeepLink = useMemo(
    () => parseOperationCoverageSearchParams(searchParams),
    [searchParams],
  );
  const navigate = useNavigate();
  const clearCoverageDeepLinkFromUrl = useCallback(() => {
    const current = new URLSearchParams(location.search);
    if (!parseOperationCoverageSearchParams(current)) {
      return;
    }
    const nextParams = stripOperationCoverageDeepLinkParams(current);
    const search = nextParams.toString();
    navigate(
      { pathname: location.pathname, search: search ? `?${search}` : "" },
      { replace: true },
    );
  }, [location.pathname, location.search, navigate]);
  const { goBackToList } = useListBackNavigation("/operations");
  const operationQuery = useOperation(id);
  const companySettingsQuery = useCompanySettings(Boolean(id));
  const modulesQuery = useCompanyModules(Boolean(id));
  const permissionsQuery = useCompanyPermissions();
  const cancelMutation = useCancelOperation();
  const reactivateMutation = useReactivateOperation();

  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [confirmReactivateOpen, setConfirmReactivateOpen] = useState(false);
  const [teamWorkdayOverride, setTeamWorkdayOverride] =
    useState<OperationTeamWorkdaySelection | null>(null);

  const operation = operationQuery.data;
  const isRecurring = operation?.operationKind === "RECURRING";
  const operationalTimezone =
    companySettingsQuery.data?.operationTimezone ?? DEFAULT_OPERATION_TIMEZONE;
  const operationalToday = useMemo(
    () => getOperationalTodayDate(operationalTimezone),
    [operationalTimezone],
  );
  const teamWorkdaysQuery = useOperationWorkdays(
    isRecurring ? operation?.id : undefined,
    { page: 1, limit: 90 },
  );
  const teamWorkdayOptions = useMemo(
    () => teamWorkdaysQuery.data?.data ?? [],
    [teamWorkdaysQuery.data?.data],
  );
  const teamWorkday = useMemo(() => {
    if (!isRecurring) {
      return null;
    }

    if (
      teamWorkdayOverride &&
      teamWorkdayOptions.some((workday) => workday.id === teamWorkdayOverride.workdayId)
    ) {
      return teamWorkdayOverride;
    }

    if (coverageDeepLink?.workDate) {
      const matched = teamWorkdayOptions.find(
        (workday) => workday.workDate === coverageDeepLink.workDate,
      );
      if (matched) {
        return { workdayId: matched.id, workDate: matched.workDate };
      }
    }

    return pickDefaultTeamWorkday(teamWorkdayOptions, operationalToday);
  }, [
    isRecurring,
    teamWorkdayOverride,
    teamWorkdayOptions,
    operationalToday,
    coverageDeepLink,
  ]);

  const showFeedback = (message: string, severity: "success" | "error" = "success") => {
    notifications.show({ color: severity === "error" ? "red" : "green", message });
  };

  const operationWorkDate = useMemo(
    () => (operation ? resolveOperationReferenceDate(operation) : ""),
    [operation],
  );
  if (!id) {
    return <ErrorState message={`${terminology.operation.singular} no encontrada.`} />;
  }

  if (operationQuery.isLoading) {
    return <LoadingState />;
  }

  if (operationQuery.isError || !operation) {
    return (
      <ErrorState
        message={getApiErrorMessage(
          operationQuery.error,
          `${terminology.operation.singular} no encontrada.`,
        )}
      />
    );
  }

  const canManageTeams = canManageOperationTeams(permissionsQuery.data?.permissions);
  const canManageStructure = canManageOperationStructure(permissionsQuery.data?.permissions);
  const canViewAttendance = canAccessModuleRoute(
    modulesQuery.data,
    permissionsQuery.data?.permissions,
    "attendance",
  );
  const canAssign = canManageTeams && isOperationAssignable(operation.status);
  const canEdit = canManageStructure && isOperationEditable(operation.status);
  const canReactivate = canManageStructure && isOperationReactivatable(operation.status);
  const serviceDisplayName = getOperationDisplayName(operation);
  const serviceDetailId = operation.serviceId || operation.service?.id;
  const serviceFieldValue = (
    <EntityLink
      entityType="service"
      entityId={serviceDetailId}
      label={serviceDisplayName}
    />
  );

  const geofenceSummary = operation.service?.allowedRadiusMeters
    ? `${operation.service.allowedRadiusMeters} m · tolerancias ${operation.earlyToleranceMinutes}/${operation.lateToleranceMinutes} min`
    : `Tolerancias ${operation.earlyToleranceMinutes}/${operation.lateToleranceMinutes} min`;

  const operationKindLabel = operationKindLabels[operation.operationKind ?? "ONE_TIME"];
  const scheduleMetric =
    operation.operationKind === "RECURRING"
      ? {
          title: "Vigencia",
          value: operation.schedule
            ? formatRecurringValidity(
                operation.schedule.validFrom,
                operation.schedule.validUntil,
              )
            : "—",
          description: operationKindLabel,
        }
      : {
          title: "Horario",
          value: formatDateTime(operation.scheduledStart),
          description: `Fin ${formatDateTime(operation.scheduledEnd)} · ${operationKindLabel}`,
        };

  const handleCancel = async () => {
    try {
      await cancelMutation.mutateAsync(id);
      setConfirmCancelOpen(false);
      showFeedback(`${terminology.operation.singular} cancelada.`);
    } catch (error) {
      showFeedback(getApiErrorMessage(error), "error");
    }
  };

  const handleReactivate = async () => {
    if (!id) {
      return;
    }
    try {
      await reactivateMutation.mutateAsync(id);
      setConfirmReactivateOpen(false);
      showFeedback("La operación fue reactivada correctamente.");
    } catch (error) {
      showFeedback(getApiErrorMessage(error), "error");
    }
  };

  const headerMenuItems: ActionMenuItem[] = [];
  if (canEdit) {
    headerMenuItems.push({
      key: "edit-page",
      label: "Editar",
      onClick: () => navigate(getEntityEditPath("operations", operation.id)),
    });
  }
  if (canEdit) {
    headerMenuItems.push({
      key: "cancel-operation",
      label: `Cancelar ${terminology.operation.singular.toLowerCase()}`,
      destructive: true,
      onClick: () => setConfirmCancelOpen(true),
    });
  }
  if (canReactivate) {
    headerMenuItems.push({
      key: "reactivate",
      label: "Reactivar operación",
      loading: reactivateMutation.isPending,
      disabled: reactivateMutation.isPending,
      onClick: () => setConfirmReactivateOpen(true),
    });
  }
  return (
    <>
      <PageHeader
        title={<EntityPageTitle name={serviceDisplayName} entityType="operation" />}
        description={`Centro operativo · ${formatOperationDetailScheduleTitle(operation)}`}
        action={
          <ActionMenu
            primary={
              <Group gap="sm" wrap="nowrap">
                {canViewAttendance ? (
                  <Button
                    component={Link}
                    to={buildOperationAttendanceHref(operation.id)}
                    variant="filled"
                  >
                    Ver asistencias
                  </Button>
                ) : null}
                <Button variant="default" onClick={goBackToList}>
                  Volver al listado
                </Button>
              </Group>
            }
            items={headerMenuItems}
            menuLabel="Más acciones de la operación"
          />
        }
      />

      <Stack gap="lg">
        <SectionCard
          title="Resumen operativo"
          description="Estado, programación, servicio y dotación de la operación."
        >
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 6 }} spacing="md">
            <MetricCard
              title="Estado de la operación"
              value={
                <StatusBadge
                  label={operationStatusLabels[operation.status]}
                  tone={operationStatusTone(operation.status)}
                />
              }
              description={operationKindLabel}
            />
            <MetricCard
              title={scheduleMetric.title}
              value={scheduleMetric.value}
              description={scheduleMetric.description}
            />
            <MetricCard
              title={terminology.service.singular}
              value={serviceFieldValue}
              description={operation.service?.address ?? "Sin dirección"}
            />
            <MetricCard
              title="Modo de horario"
              value={
                <StatusBadge
                  label={
                    (operation.scheduleMode ?? "SINGLE") === "MULTI_SHIFT"
                      ? "Multi-turno"
                      : "Horario único"
                  }
                  tone={
                    (operation.scheduleMode ?? "SINGLE") === "MULTI_SHIFT" ? "info" : "neutral"
                  }
                />
              }
              description="Organización de turnos"
            />
            <MetricCard
              title="Dotación asignada"
              value={operation.assignedEmployees.length}
              description="Colaboradores asignados a la operación"
            />
            <MetricCard
              title="Asistencias"
              value={operation.attendanceRecordsCount}
              description={geofenceSummary}
            />
          </SimpleGrid>
        </SectionCard>

        <Box className={layoutClasses.operationDetailLayout}>
          <Box className={layoutClasses.operationalSection}>
            <OperationTeamSection
              operationId={operation.id}
              operationKind={operation.operationKind ?? "ONE_TIME"}
              scheduleMode={operation.scheduleMode ?? "SINGLE"}
              canAssign={canAssign}
              operationWorkDate={operationWorkDate}
              operationalToday={operationalToday}
              workdayOptions={teamWorkdayOptions}
              selectedWorkday={teamWorkday}
              onWorkdayChange={setTeamWorkdayOverride}
              onFeedback={(message, severity) => showFeedback(message, severity)}
              coverageDeepLink={coverageDeepLink}
              onCoverageDeepLinkConsumed={clearCoverageDeepLinkFromUrl}
              allowManualAttendanceCorrections={
                companySettingsQuery.data?.allowManualAttendanceCorrections ?? false
              }
            />
          </Box>
        </Box>
      </Stack>

      <ConfirmDialog
        open={confirmCancelOpen}
        title={`Cancelar ${terminology.operation.singular.toLowerCase()}`}
        description={`¿Confirmás cancelar esta ${terminology.operation.singular.toLowerCase()}? No podrá editarse luego.`}
        confirmLabel={`Cancelar ${terminology.operation.singular.toLowerCase()}`}
        destructive
        loading={cancelMutation.isPending}
        onCancel={() => setConfirmCancelOpen(false)}
        onConfirm={() => void handleCancel()}
      />

      <ConfirmDialog
        open={confirmReactivateOpen}
        title="Reactivar operación"
        description="¿Querés reactivar esta operación? Volverá a estar disponible para su gestión, pero no se reiniciarán automáticamente trabajos o procesamientos cancelados."
        confirmLabel="Reactivar operación"
        loading={reactivateMutation.isPending}
        onCancel={() => setConfirmReactivateOpen(false)}
        onConfirm={() => void handleReactivate()}
      />
    </>
  );
}
