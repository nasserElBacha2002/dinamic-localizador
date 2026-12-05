import { Button, Group, Stack, Text, TextInput } from "@mantine/core";
import { Link as RouterLink } from "react-router";
import { useMemo, useState } from "react";
import {
  DataTable,
  ErrorState,
  FilterBar,
  FilterSelect,
  LoadingState,
  PageHeader,
  PaginationControls,
  StatusBadge,
  type DataTableColumn,
} from "../../../design-system";
import { useAuth } from "../../../hooks/useAuth";
import { useDebouncedValue } from "../../../hooks/useDebouncedValue";
import { useMarketingBlogArticles } from "../../../hooks/useMarketingBlog";
import type { MarketingBlogArticle, MarketingBlogPublicationStatus } from "../../../types/marketing-blog";
import { getApiErrorMessage } from "../../../utils/errors";
import { formatDateTime } from "../../../utils/dates";
import { publicationStatusLabel } from "./marketing-blog-ui";

const PAGE_SIZE = 20;

const statusOptions = Object.entries(publicationStatusLabel).map(([value, label]) => ({
  value,
  label,
}));

export function MarketingBlogArticlesPage() {
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<MarketingBlogPublicationStatus | "">("");
  const debouncedSearch = useDebouncedValue(search, 300);

  const query = useMarketingBlogArticles(
    {
      limit: PAGE_SIZE,
      offset,
      slugPrefix: debouncedSearch.trim() || undefined,
      publicationStatus: status || undefined,
    },
    isPlatformAdmin,
  );

  const columns = useMemo<DataTableColumn<MarketingBlogArticle>[]>(
    () => [
      { key: "slug", header: "Slug", render: (row) => row.slug },
      {
        key: "publicationStatus",
        header: "Estado",
        render: (row) => (
          <StatusBadge tone="neutral" label={publicationStatusLabel[row.publicationStatus]} />
        ),
      },
      {
        key: "updatedAt",
        header: "Actualizado",
        render: (row) => formatDateTime(row.updatedAt),
      },
      {
        key: "actions",
        header: "",
        render: (row) => (
          <Button component={RouterLink} to={`/platform/marketing/blog/articles/${row.id}`} size="xs" variant="light">
            Editar
          </Button>
        ),
      },
    ],
    [],
  );

  if (!isPlatformAdmin) {
    return <ErrorState message="Solo un superadministrador de plataforma puede gestionar el blog." />;
  }

  if (query.isLoading) {
    return <LoadingState message="Cargando artículos..." />;
  }

  if (query.isError) {
    return <ErrorState message={getApiErrorMessage(query.error)} />;
  }

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  return (
    <Stack gap="md">
      <PageHeader
        title="Blog de marketing"
        description="Gestor privado de artículos y credenciales del bot de integración."
        action={
          <Group>
            <Button component={RouterLink} to="/platform/marketing/blog/credentials" variant="default">
              Credenciales del bot
            </Button>
            <Button component={RouterLink} to="/platform/marketing/blog/articles/new">
              Nuevo artículo
            </Button>
          </Group>
        }
      />
      <FilterBar>
        <TextInput
          label="Buscar por slug"
          placeholder="prefijo-del-slug"
          value={search}
          onChange={(event) => {
            setOffset(0);
            setSearch(event.currentTarget.value);
          }}
        />
        <FilterSelect
          label="Estado de publicación"
          value={status}
          onChange={(value) => {
            setOffset(0);
            setStatus((value as MarketingBlogPublicationStatus | "") ?? "");
          }}
          data={[{ value: "", label: "Todos" }, ...statusOptions]}
        />
      </FilterBar>
      {items.length === 0 ? <Text c="dimmed">No hay artículos para los filtros seleccionados.</Text> : null}
      <DataTable columns={columns} rows={items} getRowKey={(row) => row.id} />
      <PaginationControls
        meta={{
          page: Math.floor(offset / PAGE_SIZE) + 1,
          pageSize: PAGE_SIZE,
          totalItems: total,
          totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
        }}
        onPageChange={(page) => setOffset((page - 1) * PAGE_SIZE)}
      />
    </Stack>
  );
}