import { Anchor, Box, Paper, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { AuthPageLogo } from "../../components/brand/AuthPageLogo";
import classes from "../login-page.module.css";
import registration from "./registration.module.css";

export function RegistrationLayout({ children }: { children: ReactNode }) {
  return (
    <Box className={classes.page}>
      <Box className={classes.centeredLayout} data-testid="registration-centered-layout">
        <Box className={`${classes.formPanel} ${registration.panel}`}>
          <Stack w="100%" gap="md">
            <AuthPageLogo />
            <Paper className={`${classes.formCard} ${registration.card}`} withBorder data-testid="registration-form-card">
              <Stack gap="lg">{children}</Stack>
            </Paper>
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}

export function RegistrationLinks({ onViewPlans }: { onViewPlans?: () => void }) {
  return (
    <>
      <Text ta="center" size="sm">
        ¿Ya tenés cuenta?{" "}
        <Anchor component={Link} to="/login">Iniciá sesión</Anchor>
      </Text>
      <Text ta="center" size="sm">
        <Anchor component={Link} to="/registro" onClick={onViewPlans}>Ver planes disponibles</Anchor>
      </Text>
    </>
  );
}
