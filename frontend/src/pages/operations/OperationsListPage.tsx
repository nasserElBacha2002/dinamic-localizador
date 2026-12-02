import { useCallback, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { CommercialCreateLink } from "../../components/commercial/CommercialCreateLink";
import { EntityLink } from "../../components/entity-link";
import { ServiceLookupAutocomplete } from "../../components/lookups/ServiceLookupAutocomplete";
import {
  ActionMenu,
  DataTable,
  EntityIdentity,
  FilterBar,
  FilterDateRangeInput,
  FilterSelect,
  mapApiPaginationMeta,
  PageHeader,
  PaginationControls,
  StatusBadge,
  type DataTableColumn,
  type DataTableMobileCardConfig,
} from "../../design-system";
import { useCommercialOperationalPolicy } from "../../hooks/useCommercialOperationalPolicy";
import { useOperations } from "../../hooks/useOperations";
import { useCompanyPermissions } from "../../hooks/useCompanyUsers";
import { useListNavigationState } from "../../hooks/useListNavigationState";
import { useTableUrlState } from "../../hooks/useTableUrlState";
import type { OperationKind, OperationListSortField, OperationStatus, OperationWithService } from "../../types/operation";
import type { DateRangeValue } from "../../types/date-range";
import { terminology } from "../../domain/terminology";
import { getDefaultOperationDateRange, getDateRangeQueryValue } from "../../utils/date-range";
import {
  dateRangeToUrlFields,
  urlFieldsToDateRange,
} from "../../utils/date-range-url";
import {
  dateInputToIsoEnd,
  dateInputToIsoStart,
} from "../../utils/dates";
import { getApiErrorMessage } from "../../utils/errors";
import { navigateWithListContext } from "../../utils/list-navigation";
import { formatOperationScheduleListLabel, operationKindLabels } from "../../utils/operation-schedule-display";
import { getOperationServiceAddress } from "./operations-list-columns";
import { getOperationDisplayName } from "../../utils/operation-display";
import { operationStatusLabels } from "../../utils/labels";
import { operationStatusTone } from "../../utils/operation-status-display";
import { canManageOperationStructure } from "../../utils/operation-permissions";
import {
  buildOperationTableDefaults,
  OPERATION_TABLE_FIELDS,
  shouldOmitOperationTableValue,
} from "./operations-list-table-state";

const OPERATIONS_LIST_PATH = "/operations";

export function OperationsListPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const listNav = useListNavigationState(OPERATIONS_LIST_PATH);
  const permissionsQuery = useCompanyPermissions();
  const canManageOperations = canManageOperationStructure(permissionsQuery.data?.permissions);
  const commercialPolicy = useCommercialOperationalPolicy();
  const [defaultDateRange] = useState<DateRangeValue>(() => getDefaultOperationDateRange());
  const defaultDateFields = useMemo(
    () => dateRangeToUrlFields(defaultDateRange),
    [defaultDateRange],
  );
  const tableDefaults = useMemo(
    () => buildOperationTableDefaults(defaultDateFields),
    [defaultDateFields],
  );
  const shouldOmitFromUrl = useCallback(
    (
      key: keyof typeof tableDefaults,
      value: (typeof tableDefaults)[keyof typeof tableDefaults],
      defaults: typeof tableDefaults,
      state: typeof tableDefaults,
    ) => shouldOmitOperationTableValue(key, value, defaults, state, defaultDateFields),
    [defaultDateFields],
  );

  const table = useTableUrlState({
    defaults: tableDefaults,
    fields: OPERATION_TABLE_FIELDS,
    shouldOmitFromUrl,
  });

  const dateRange = useMemo(
    () =>
      urlFieldsToDateRange({
        datePreset: table.state.datePreset,
        dateFrom: table.state.dateFrom,
        dateTo: table.state.dateTo,
      }),
    [table.state.dateFrom, table.state.datePreset, table.state.dateTo],
  );
  const dateQuery = getDateRangeQueryValue(dateRange);

  const { data, isPending, isError, error } = useOperations({
    page: table.page,
    limit: table.pageSize,
    status: (table.state.status || undefined) as OperationStatus | undefined,
    operationKind: (table.state.operationKind || undefined) as OperationKind | undefined,
    serviceId: table.state.serviceId || undefined,
    dateFrom: dateQuery.from ? dateInputToIsoStart(dateQuery.from) : undefined,
    dateTo: dateQuery.to ? dateInputToIsoEnd(dateQuery.to) : undefined,
    sortBy: table.state.sortBy as OperationListSortField,
    sortDirection: table.state.sortOrder,
  });

  const handleSortChange = (field: string) => {
    table.toggleSorting(field, "asc");
  };

  const handleDateRangeChange = (nextDateRange: DateRangeValue) => {
    table.setState(dateRangeToUrlFields(nextDateRange));
  };

  const statusOptions = useMemo(
    () => [
      { value: "", label: "Todos" },
      ...Object.entries(operationStatusLabels).map(([value, label]) => ({ value, label })),
    ],
    [],
  );

  const operationKindOptions = useMemo(
    () => [
      { value: "", label: "Todos" },
      { value: "ONE_TIME", label: operationKindLabels.ONE_TIME },
      { value: "RECURRING", label: operationKindLabels.RECURRING },
    ],
    [],
  );

  const columns = useMemo<DataTableColumn<OperationWithService>[]>(
    () => [
      {
        key: "serviceName",
        header: terminology.service.singular,
        sortable: true,
        getValue: (row) => getOperationDisplayName(row),
        render: (row) => {
          const name = getOperationDisplayName(row);
          return (
            <EntityLink
              entityType="service"
              entityId={row.serviceId || row.service?.id}
              label={<EntityIdentity name={name} entityType="service" />}
              stopPropagation
            />
          );
        },
      },
      {
        key: "serviceAddress",
        header: "Ubicación",
        sortable: true,
        getValue: (row) => getOperationServiceAddress(row),
      },
      {
        key: "operationKind",
        header: "Tipo",
        sortable: false,
        render: (row) => {
          const kind = row.operationKind ?? "ONE_TIME";
          const label = operationKindLabels[kind as keyof typeof operationKindLabels] ?? kind;
          return (
            <StatusBadge
              label={label}
              tone={kind === "RECURRING" ? "info" : "neutral"}
              variant="light"
            />
          );
        },
      },
      {
        key: "scheduledStart",
        header: "Programación",
        sortable: true,
        getValue: (row) =>
          formatOperationScheduleListLabel(
            row.operationKind ?? "ONE_TIME",
            row.scheduledStart,
            row.scheduledEnd,
            row.scheduleSummary,
          ),
      },
      {
        key: "status",
        header: "Estado",
        sortable: true,
        render: (row) => (
          <StatusBadge
            label={operationStatusLabels[row.status]}
            tone={operationStatusTone(row.status)}
            variant="light"
          />
        ),
      },
      {
        key: "earlyToleranceMinutes",
        header: "Tolerancias",
        sortable: false,
        getValue: (row) => `${row.earlyToleranceMinutes} / ${row.lateToleranceMinutes} min`,
      },
    ],
    [],
  );

  const mobileCard = useMemo<DataTableMobileCardConfig<OperationWithService>>(
    () => ({
      title: (row) => {
        const name = getOperationDisplayName(row);
        return (
          <EntityLink
            entityType="service"
            entityId={row.serviceId || row.service?.id}
            label={<EntityIdentity name={name} entityType="service" />}
            stopPropagation
          />
        );
      },
      subtitle: (row) => getOperationServiceAddress(row),
      status: (row) => (
        <StatusBadge
          label={operationStatusLabels[row.status]}
          tone={operationStatusTone(row.status)}
          variant="light"
        />
      ),
      fields: [
        {
          key: "scheduledStart",
          label: "Programación",
          render: (row) =>
            formatOperationScheduleListLabel(
              row.operationKind ?? "ONE_TIME",
              row.scheduledStart,
              row.scheduledEnd,
              row.scheduleSummary,
            ),
          visibility: "always",
        },
        {
          key: "operationKind",
          label: "Tipo",
          render: (row) =>
            operationKindLabels[(row.operationKind ?? "ONE_TIME") as keyof typeof operationKindLabels] ??
            row.operationKind,
          visibility: "always",
        },
        {
          key: "earlyToleranceMinutes",
          label: "Tolerancias",
          render: (row) => `${row.earlyToleranceMinutes} / ${row.lateToleranceMinutes} min`,
          visibility: "expanded",
        },
      ],
    }),
    [],
  );

  return (
    <>
      <PageHeader
        title={terminology.operation.plural}
        description={`Planificación, cobertura y estado de tus ${terminology.operation.plural.toLowerCase()} operativas.`}
        action={
          canManageOperations ? (
            <ActionMenu
              primary={
                <CommercialCreateLink action="operation" to="/operations/new" state={listNav}>
                  {`Nueva ${terminology.operation.singular.toLowerCase()}`}
                </CommercialCreateLink>
              }
              menuLabel="Más acciones de operaciones"
              items={[
                {
                  key: "import",
                  label: `Importar ${terminology.operation.plural.toLowerCase()}`,
                  disabled: commercialPolicy.blockImports,
                  onClick: () =>
                    navigateWithListContext(
                      navigate,
                      "/imports?entity=operations",
                      OPERATIONS_LIST_PATH,
                      location,
                    ),
                },
              ]}
            />
          ) : undefined
        }
      />

      <FilterBar
        activeFilterCount={table.activeFilterCount}
        onClearFilters={table.resetFilters}
      >
        <FilterBar.Item>
          <FilterSelect
            label="Estado"
            value={table.state.status}
            onChange={(nextValue) => {
              table.setField("status", nextValue);
            }}
            data={statusOptions}
          />
        </FilterBar.Item>

        <FilterBar.Item>
          <FilterDateRangeInput
            value={dateRange}
            onChange={handleDateRangeChange}
            mode="future"
            label="Fecha"
            defaultValue={defaultDateRange}
            allowCustomRange
          />
        </FilterBar.Item>

        <FilterBar.Item>
          <FilterSelect
            label="Tipo de operación"
            value={table.state.operationKind}
            onChange={(nextValue) => {
              table.setField("operationKind", nextValue);
            }}
            data={operationKindOptions}
          />
        </FilterBar.Item>

        <FilterBar.Item>
          <ServiceLookupAutocomplete
            value={table.state.serviceId || null}
            onChange={(id) => {
              table.setField("serviceId", id ?? "");
            }}
          />
        </FilterBar.Item>
      </FilterBar>

      <DataTable
        rows={data?.data ?? []}
        columns={columns}
        getRowKey={(row) => row.id}
        loading={isPending}
        error={isError ? getApiErrorMessage(error) : undefined}
        emptyTitle={`Sin ${terminology.operation.plural.toLowerCase()} en este período`}
        emptyDescription={`Ajustá los filtros o creá una ${terminology.operation.singular.toLowerCase()} para planificar cobertura.`}
        onRowClick={(row) =>
          navigateWithListContext(navigate, `/operations/${row.id}`, OPERATIONS_LIST_PATH, location)
        }
        aria-label={`Listado de ${terminology.operation.plural.toLowerCase()}`}
        sortBy={table.state.sortBy}
        sortDirection={table.state.sortOrder}
        onSortChange={handleSortChange}
        mobileView="cards"
        mobileCard={mobileCard}
        pagination={
          data && data.data.length > 0 ? (
            <PaginationControls
              meta={mapApiPaginationMeta(data.meta)}
              onPageChange={table.onPageChange}
              pageSize={table.pageSize}
              onPageSizeChange={table.onPageSizeChange}
              showPageSizeSelector
            />
          ) : undefined
        }
      />
    </>
  );
}
