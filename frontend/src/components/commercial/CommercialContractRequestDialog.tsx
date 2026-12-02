import { Button, Modal, Stack, Text, Textarea } from "@mantine/core";
import { useState } from "react";
import { requestCompanyCommercialContract } from "../../api/company-commercial-contract.api";
import { getApiErrorMessage } from "../../utils/errors";

type CommercialContractRequestDialogProps = {
  opened: boolean;
  companyId: string | null;
  onClose: () => void;
};

export function CommercialContractRequestDialog({
  opened,
  companyId,
  onClose,
}: CommercialContractRequestDialogProps) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (!companyId) {
      setError("No hay una empresa activa para asociar la solicitud.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await requestCompanyCommercialContract(companyId, message.trim() || undefined);
      setSuccess(result.message);
    } catch (submitError) {
      setError(getApiErrorMessage(submitError, "No pudimos enviar la solicitud."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Solicitar contratación" centered>
      <Stack gap="sm">
        <Text size="sm">
          La solicitud queda asociada a tu empresa y a tu usuario. No pedimos tarjeta ni simulamos un cobro. La
          administración comercial puede convertir el trial después.
        </Text>
        <Textarea
          label="Comentario"
          placeholder="Contanos qué necesitás contratar"
          value={message}
          onChange={(event) => setMessage(event.currentTarget.value)}
          maxLength={1000}
          disabled={Boolean(success)}
        />
        {error ? (
          <Text size="sm" c="red">
            {error}
          </Text>
        ) : null}
        {success ? (
          <Text size="sm" c="teal">
            {success}
          </Text>
        ) : (
          <Button loading={loading} onClick={() => void submit()}>
            Enviar solicitud
          </Button>
        )}
      </Stack>
    </Modal>
  );
}
