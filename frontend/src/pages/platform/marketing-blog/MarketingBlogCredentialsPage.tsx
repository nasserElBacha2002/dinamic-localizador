import { Alert, Button, Card, Group, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { Link as RouterLink } from "react-router";
import { DataTable, ErrorState, LoadingState, PageHeader, StatusBadge, type DataTableColumn } from "../../../design-system";
import { useAuth } from "../../../hooks/useAuth";
import { useMarketingBlogCredentials, useMarketingBlogMutations } from "../../../hooks/useMarketingBlog";
import type { MarketingBlogCredentialSummary } from "../../../types/marketing-blog";
import { getApiErrorMessage } from "../../../utils/errors";
import { formatDateTime } from "../../../utils/dates";
import { credentialStatusLabel } from "./marketing-blog-ui";

export function MarketingBlogCredentialsPage() {
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const query = useMarketingBlogCredentials(isPlatformAdmin);
  const mutations = useMarketingBlogMutations();
  const [name, setName] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const isMutationPending =
    mutations.createCredential.isPending ||
    mutations.revokeCredential.isPending ||
    mutations.rotateCredential.isPending;

  if (!isPlatformAdmin) {
    return <ErrorState message="Solo un superadministrador de plataforma puede gestionar credenciales." />;
  }

  if (query.isLoading) {
    return <LoadingState message="Cargando credenciales..." />;
  }

  if (query.isError) {
    return <ErrorState message={getApiErrorMessage(query.error)} />;
  }

  const rows = query.data ?? [];

  const statusTone = (status: MarketingBlogCredentialSummary["status"]) => {
    if (status === "ACTIVE") {
      return "success" as const;
    }
    if (status === "EXPIRED") {
      return "warning" as const;
    }
    return "neutral" as const;
  };

  const columns: DataTableColumn<MarketingBlogCredentialSummary>[] = [
    { key: "name", header: "Nombre", render: (row) => row.name },
    { key: "keyPrefix", header: "Prefijo", render: (row) => row.keyPrefix },
    {
      key: "status",
      header: "Estado",
      render: (row) => (
        <StatusBadge tone={statusTone(row.status)} label={credentialStatusLabel[row.status]} />
      ),
    },
    {
      key: "expiresAt",
      header: "Expira",
      render: (row) => (row.expiresAt ? formatDateTime(row.expiresAt) : "Sin vencimiento"),
    },
    {
      key: "actions",
      header: "",
      render: (row) =>
        row.status === "ACTIVE" ? (
          <Group gap="xs">
            <Button
              size="xs"
              variant="light"
              disabled={isMutationPending}
              onClick={() => {
                if (!window.confirm(`¿Rotar la credencial ${row.name}?`)) {
                  return;
                }
                void mutations.rotateCredential
                  .mutateAsync({ credentialId: row.id })
                  .then((result) => {
                    setRevealedKey(result.apiKey);
                    notifications.show({ color: "green", message: "Credencial rotada." });
                  })
                  .catch((error) => notifications.show({ color: "red", message: getApiErrorMessage(error) }));
              }}
            >
              Rotar
            </Button>
            <Button
              size="xs"
              color="red"
              variant="light"
              disabled={isMutationPending}
              onClick={() => {
                if (!window.confirm(`¿Revocar la credencial ${row.name}?`)) {
                  return;
                }
                void mutations.revokeCredential
                  .mutateAsync(row.id)
                  .then(() => notifications.show({ color: "green", message: "Credencial revocada." }))
                  .catch((error) => notifications.show({ color: "red", message: getApiErrorMessage(error) }));
              }}
            >
              Revocar
            </Button>
          </Group>
        ) : null,
    },
  ];

  const expiresAtIso = expiresAt.trim()
    ? new Date(expiresAt).toISOString()
    : null;

  return (
    <Stack gap="md">
      <PageHeader
        title="Credenciales del bot"
        description="Creación, expiración, rotación y revocación de claves de integración."
        action={
          <Button component={RouterLink} to="/platform/marketing/blog" variant="default">
            Volver al blog
          </Button>
        }
      />
      {revealedKey ? (
        <Alert color="yellow" title="Clave generada (se muestra solo ahora)">
          <Text ff="monospace" size="sm">
            {revealedKey}
          </Text>
        </Alert>
      ) : null}
      <Card withBorder p="md">
        <Stack gap="sm">
          <Group align="flex-end" grow>
            <TextInput
              label="Nombre de la credencial"
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              disabled={isMutationPending}
            />
            <TextInput
              label="Expiración (opcional)"
              type="datetime-local"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.currentTarget.value)}
              disabled={isMutationPending}
            />
          </Group>
          <Button
            w="fit-content"
            disabled={isMutationPending || !name.trim()}
            onClick={() => {
              const trimmed = name.trim();
              if (!trimmed) {
                return;
              }
              void mutations.createCredential
                .mutateAsync({ name: trimmed, expiresAt: expiresAtIso })
                .then((result) => {
                  setName("");
                  setExpiresAt("");
                  setRevealedKey(result.apiKey);
                  notifications.show({ color: "green", message: "Credencial creada." });
                })
                .catch((error) => notifications.show({ color: "red", message: getApiErrorMessage(error) }));
            }}
          >
            Crear credencial
          </Button>
        </Stack>
      </Card>
      <DataTable columns={columns} rows={rows} getRowKey={(row) => row.id} />
    </Stack>
  );
}