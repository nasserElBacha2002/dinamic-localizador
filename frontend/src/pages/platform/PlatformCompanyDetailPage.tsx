import { Alert, Anchor, Button, Group, Stack, Tabs, Text } from "@mantine/core";
import { useCallback, useMemo } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { EntityIdentity, ErrorState, LoadingState, PageHeader, SectionCard, StatusBadge } from "../../design-system";
import { useCompany } from "../../hooks/useCompany";
import { usePlatformCompanies } from "../../hooks/usePlatformCompanies";
import { getApiErrorMessage } from "../../utils/errors";
import { CompanyCommercialPage } from "./billing/CompanyCommercialPage";
import { CompanyFinancialAdminSection } from "./billing/CompanyFinancialAdminSection";
import {
  PLATFORM_COMPANY_DETAIL_TAB_LABELS,
  buildCommercialManagementHref,
  parsePlatformCompanyDetailTab,
  type PlatformCompanyDetailTab,
} from "./billing/commercial-management-routes";

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Activa",
  INACTIVE: "Inactiva",
  SUSPENDED: "Suspendida",
  PENDING_DELETION: "Baja programada",
  DELETING: "Eliminando",
  DELETED: "Eliminada",
  DELETION_FAILED: "Fallo de eliminación",
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
}

export function PlatformCompanyDetailPage() {
  const { companyId = "" } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parsePlatformCompanyDetailTab(searchParams.get("tab"));
  const companiesQuery = usePlatformCompanies();
  const { companies: memberships, selectCompany } = useCompany();

  const company = useMemo(
    () => companiesQuery.data?.find((row) => row.id === companyId) ?? null,
    [companiesQuery.data, companyId],
  );

  const hasMembership = memberships.some((membership) => membership.companyId === companyId);

  const setTab = useCallback(
    (nextTab: PlatformCompanyDetailTab) => {
      setSearchParams((current) => {
        const params = new URLSearchParams(current);
        params.set("tab", nextTab);
        return params;
      });
    },
    [setSearchParams],
  );

  const openScopedSettings = useCallback(
    (path: "/settings/company" | "/settings/users") => {
      if (!hasMembership || !companyId) {
        return;
      }
      selectCompany(companyId);
      navigate(path);
    },
    [companyId, hasMembership, navigate, selectCompany],
  );

  if (!companyId) {
    return <ErrorState title="Empresa no indicada" message="Falta el identificador en la URL." />;
  }

  if (companiesQuery.isLoading) {
    return <LoadingState message="Cargando empresa..." />;
  }

  if (companiesQuery.isError) {
    return (
      <ErrorState title="Error al cargar empresa" message={getApiErrorMessage(companiesQuery.error)} />
    );
  }

  if (!company) {
    return <ErrorState title="Empresa no encontrada" message="No existe en el listado de plataforma." />;
  }

  return (
    <Stack gap="lg">
      <PageHeader
        title={company.name}
        description="Administración de plataforma por empresa."
        breadcrumb={
          <Anchor component={Link} to="/platform/companies" size="sm">
            Volver a empresas
          </Anchor>
        }
        action={
          <Button
            component={Link}
            variant="light"
            to={buildCommercialManagementHref({ tab: "subscriptions", companyId })}
          >
            Abrir en gestión comercial
          </Button>
        }
      />

      <Tabs value={tab} keepMounted={false} onChange={(value) => setTab(parsePlatformCompanyDetailTab(value))}>
        <Tabs.List>
          {(Object.keys(PLATFORM_COMPANY_DETAIL_TAB_LABELS) as PlatformCompanyDetailTab[]).map((key) => (
            <Tabs.Tab key={key} value={key}>
              {PLATFORM_COMPANY_DETAIL_TAB_LABELS[key]}
            </Tabs.Tab>
          ))}
        </Tabs.List>

        <Tabs.Panel value="general" pt="md">
          <SectionCard title="Datos generales">
            <Stack gap="sm">
              <EntityIdentity name={company.name} entityType="company" />
              <Group gap="sm">
                <Text size="sm">Estado:</Text>
                <StatusBadge label={STATUS_LABEL[company.status] ?? company.status} tone="neutral" />
              </Group>
              <Text size="sm">Zona horaria: {company.defaultTimezone}</Text>
              <Text size="sm">
                Dueño:{" "}
                {company.ownerEmail
                  ? `${company.ownerName ? `${company.ownerName} · ` : ""}${company.ownerEmail}`
                  : "—"}
              </Text>
              <Text size="sm">Creada: {formatDate(company.createdAt)}</Text>
              <Text size="sm">Actualizada: {formatDate(company.updatedAt)}</Text>
              {company.deactivatedAt ? (
                <Text size="sm">Desactivada: {formatDate(company.deactivatedAt)}</Text>
              ) : null}
              {company.deactivationReason ? (
                <Text size="sm">Motivo de baja: {company.deactivationReason}</Text>
              ) : null}
            </Stack>
          </SectionCard>
        </Tabs.Panel>

        <Tabs.Panel value="settings" pt="md">
          {hasMembership ? (
            <Stack gap="md">
              <Text size="sm" c="dimmed">
                La configuración operativa se administra con el contexto de empresa activo.
              </Text>
              <Button variant="light" onClick={() => openScopedSettings("/settings/company")}>
                Abrir configuración de empresa
              </Button>
            </Stack>
          ) : (
            <Alert color="yellow" title="Sin membresía en esta empresa">
              No tenés una membresía operativa en esta empresa. La configuración detallada requiere acceso como
              usuario de la misma o una ampliación futura de API de plataforma.
            </Alert>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="users" pt="md">
          {hasMembership ? (
            <Stack gap="md">
              <Text size="sm" c="dimmed">
                Los usuarios se gestionan desde el módulo de empresa con permiso correspondiente.
              </Text>
              <Button variant="light" onClick={() => openScopedSettings("/settings/users")}>
                Abrir usuarios de empresa
              </Button>
            </Stack>
          ) : (
            <Alert color="yellow" title="Sin membresía en esta empresa">
              No podés administrar usuarios hasta contar con membresía en esta empresa.
            </Alert>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="contract" pt="md">
          <CompanyCommercialPage
            embedded
            initialCompanyId={companyId}
            showFinancialTab={false}
            showPageHeader={false}
            lockCompanySelection
          />
        </Tabs.Panel>

        <Tabs.Panel value="finance" pt="md">
          <CompanyFinancialAdminSection companyId={companyId} />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}