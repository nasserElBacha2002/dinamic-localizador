import { Alert, Button, Group, Text } from "@mantine/core";
import { Link } from "react-router";

export function CommercialTrialOnboardingPanel() {
  return (
    <Alert color="teal" title="Empezá a configurar tu prueba" data-testid="trial-onboarding-panel">
      <Text size="sm" mb="sm">
        Cargá tus primeros empleados y servicios para probar la operación.
      </Text>
      <Group>
        <Button component={Link} to="/employees" variant="light" size="xs">
          Empleados
        </Button>
        <Button component={Link} to="/services" variant="light" size="xs">
          Servicios
        </Button>
      </Group>
    </Alert>
  );
}