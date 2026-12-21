import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { listBillingFxQuotes, registerBillingFxQuote } from "../../../api/billing-commercial-promotion.api";
import { DataTable, LoadingState, SectionCard, type DataTableColumn } from "../../../design-system";
import { useAuth } from "../../../hooks/useAuth";
import { billingCommercialPromotionAuthScope } from "../../../hooks/billing-commercial-promotion-query-keys";
import { getApiErrorMessage } from "../../../utils/errors";
import type { BillingFxQuoteListItem } from "../../../api/billing-commercial-promotion.api";

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
}

export function CompanyFinancialFxQuotesSection() {
  const { user } = useAuth();
  const auth = billingCommercialPromotionAuthScope(user?.id, Boolean(user?.isPlatformAdmin), null);
  const queryClient = useQueryClient();
  const quotesQuery = useQuery({
    queryKey: [...auth, "platform-billing-fx-quotes"] as const,
    queryFn: () => listBillingFxQuotes({ limit: 50, offset: 0 }),
    enabled: Boolean(user?.isPlatformAdmin),
  });

  const [registerOpen, setRegisterOpen] = useState(false);
  const [fromCurrency, setFromCurrency] = useState("USD");
  const [toCurrency, setToCurrency] = useState("ARS");
  const [rate, setRate] = useState("");
  const [source, setSource] = useState("MANUAL");
  const [effectiveAt, setEffectiveAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const columns: DataTableColumn<BillingFxQuoteListItem>[] = [
    {
      key: "pair",
      header: "Par",
      render: (row) => `${row.fromCurrency} → ${row.toCurrency}`,
    },
    {
      key: "rate",
      header: "Cotización",
      render: (row) => row.rate,
    },
    {
      key: "source",
      header: "Fuente",
      render: (row) => row.source,
    },
    {
      key: "when",
      header: "Vigencia",
      render: (row) => formatDateTime(row.effectiveAt),
    },
  ];

  const handleRegister = async () => {
    setRegisterError(null);
    setSaving(true);
    try {
      await registerBillingFxQuote({
        fromCurrency: fromCurrency.trim().toUpperCase(),
        toCurrency: toCurrency.trim().toUpperCase(),
        rate: rate.trim(),
        source: source.trim() || "MANUAL",
        effectiveAt: new Date(effectiveAt).toISOString(),
      });
      await queryClient.invalidateQueries({ queryKey: [...auth, "platform-billing-fx-quotes"] });
      setRegisterOpen(false);
      notifications.show({ color: "green", message: "Cotización registrada." });
    } catch (error) {
      setRegisterError(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
  <>
    <SectionCard
      title="Cotizaciones FX"
      description="Historial de cotizaciones para liquidación en moneda local. No reemplaza el monto contractual."
      action={
        <Button size="sm" onClick={() => setRegisterOpen(true)}>
          Registrar cotización
        </Button>
      }
    >
      {quotesQuery.isPending ? (
        <LoadingState />
      ) : (
        <DataTable
          columns={columns}
          rows={quotesQuery.data?.items ?? []}
          getRowKey={(row) => row.id}
          emptyTitle="Sin cotizaciones registradas."
        />
      )}
    </SectionCard>

    <Modal opened={registerOpen} onClose={() => setRegisterOpen(false)} title="Registrar cotización">
      <Stack gap="sm">
        <TextInput label="Moneda origen" value={fromCurrency} onChange={(e) => setFromCurrency(e.currentTarget.value)} />
        <TextInput label="Moneda liquidación" value={toCurrency} onChange={(e) => setToCurrency(e.currentTarget.value)} />
        <TextInput label="Tasa (hasta 8 decimales)" value={rate} onChange={(e) => setRate(e.currentTarget.value)} />
        <TextInput label="Fuente" value={source} onChange={(e) => setSource(e.currentTarget.value)} />
        <TextInput
          label="Vigente desde"
          type="datetime-local"
          value={effectiveAt}
          onChange={(e) => setEffectiveAt(e.currentTarget.value)}
        />
        {registerError ? (
          <Text size="sm" c="red">
            {registerError}
          </Text>
        ) : null}
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setRegisterOpen(false)}>
            Cancelar
          </Button>
          <Button loading={saving} onClick={() => void handleRegister()}>
            Guardar
          </Button>
        </Group>
      </Stack>
    </Modal>
  </>
  );
}