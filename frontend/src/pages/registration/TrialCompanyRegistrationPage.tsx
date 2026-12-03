import {
  Alert,
  Anchor,
  Box,
  Button,
  Loader,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  getPublicTrialRegistrationOffer,
  getPublicTrialRegistrationStatus,
  resendPublicTrialVerification,
  submitPublicTrialRegistration,
  verifyPublicTrialRegistration,
} from "../../api/public-trial-registration.api";
import { trackTrialSignUp } from "../../analytics/trial-sign-up";
import { AuthPageLogo } from "../../components/brand/AuthPageLogo";
import { FormErrorAlert } from "../../design-system";
import type { PublicTrialRegistrationOffer } from "../../types/public-trial-registration";
import { getApiErrorMessage } from "../../utils/errors";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../../utils/password-policy";
import classes from "../login-page.module.css";

type TrialStep = "intro" | "company" | "owner" | "pending" | "verify" | "done" | "unavailable";

const TIMEZONE_OPTIONS = [{ value: "America/Argentina/Buenos_Aires", label: "Argentina (Buenos Aires)" }];

export function TrialCompanyRegistrationPage() {
  const [searchParams] = useSearchParams();
  const verifyToken = searchParams.get("token") ?? "";
  const requestId = searchParams.get("requestId") ?? "";

  const [step, setStep] = useState<TrialStep>("intro");
  const [offer, setOffer] = useState<PublicTrialRegistrationOffer | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [defaultTimezone] = useState(TIMEZONE_OPTIONS[0].value);
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerEmailMasked, setOwnerEmailMasked] = useState("");
  const [pendingRequestId, setPendingRequestId] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const registrationRequestKeyRef = useRef(crypto.randomUUID());
  const activatedSignUpSentRef = useRef(false);

  const reportActivatedSignUp = () => {
    if (activatedSignUpSentRef.current) {
      return;
    }
    activatedSignUpSentRef.current = true;
    try {
      trackTrialSignUp();
    } catch (error) {
      console.error("No se pudo medir sign_up", error);
    }
  };

  const bootstrap = useCallback(async () => {
    setIsBusy(true);
    setErrorMessage(null);
    try {
      const status = await getPublicTrialRegistrationStatus();
      if (!status.enabled || !status.available) {
        setStep("unavailable");
        return;
      }
      if (verifyToken) {
        setStep("verify");
        return;
      }
      const loadedOffer = await getPublicTrialRegistrationOffer();
      setOffer(loadedOffer);
      setStep("company");
    } catch (error) {
      setStep("unavailable");
      setErrorMessage(getApiErrorMessage(error, "El registro de prueba no está disponible."));
    } finally {
      setIsBusy(false);
    }
  }, [verifyToken]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        void bootstrap();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [bootstrap]);

  const onSubmitCompanyOwner = async () => {
    const name = companyName.trim();
    const owner = ownerName.trim();
    const email = ownerEmail.trim();
    if (!name) {
      setErrorMessage("Ingresá el nombre de la empresa.");
      return;
    }
    if (!owner) {
      setErrorMessage("Ingresá el nombre del administrador.");
      return;
    }
    if (!email) {
      setErrorMessage("Ingresá un email válido.");
      return;
    }
    setIsBusy(true);
    setErrorMessage(null);
    try {
      const result = await submitPublicTrialRegistration({
        registrationRequestKey: registrationRequestKeyRef.current,
        company: { name, defaultTimezone },
        owner: { name: owner, email },
        companyWebsite: honeypot,
      });
      if (result.status === "ACTIVATED") {
        setStep("done");
        setSuccessMessage("Tu cuenta ya está activa.");
        reportActivatedSignUp();
        return;
      }
      setPendingRequestId(result.requestId);
      setOwnerEmailMasked(result.ownerEmailMasked ?? "");
      setStep("pending");
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "No pudimos registrar la solicitud."));
    } finally {
      setIsBusy(false);
    }
  };

  const onResend = async () => {
    setIsResending(true);
    setErrorMessage(null);
    try {
      await resendPublicTrialVerification({
        email: ownerEmail.trim(),
        registrationRequestId: pendingRequestId || requestId || undefined,
      });
      setSuccessMessage("Si el correo es válido, reenviamos las instrucciones.");
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setIsResending(false);
    }
  };

  const onVerify = async () => {
    if (!verifyToken) {
      setErrorMessage("Falta el token de verificación.");
      return;
    }
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      setErrorMessage(`La contraseña debe tener entre ${PASSWORD_MIN_LENGTH} y ${PASSWORD_MAX_LENGTH} caracteres.`);
      return;
    }
    if (password !== passwordConfirmation) {
      setErrorMessage("La confirmación de contraseña no coincide.");
      return;
    }
    setIsBusy(true);
    setErrorMessage(null);
    try {
      const result = await verifyPublicTrialRegistration({
        verificationToken: verifyToken,
        registrationRequestId: requestId || pendingRequestId || undefined,
        owner: { password, passwordConfirmation },
      });
      if (result.status !== "ACTIVATED") {
        setErrorMessage("No pudimos confirmar que la cuenta haya quedado activada.");
        return;
      }
      setSuccessMessage(result.message);
      setStep("done");
      reportActivatedSignUp();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "No pudimos activar la prueba."));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Box className={classes.page}>
      <Box className={classes.centeredLayout}>
        <Box className={classes.formPanel} style={{ maxWidth: 520, width: "100%" }}>
          <Stack w="100%" gap="md">
            <AuthPageLogo />
            <Paper className={classes.formCard} radius="lg" withBorder p="xl">
              <Stack gap="lg">
                <Title order={2}>Prueba gratuita</Title>
                {offer ? (
                  <Text size="sm" c="dimmed">
                    {offer.planDisplayName} · {offer.durationDays} días · hasta {offer.seatMax ?? "∞"} usuarios
                  </Text>
                ) : null}

                {isBusy && step === "intro" ? <Loader /> : null}

                {step === "unavailable" ? (
                  <Alert color="yellow" title="Registro no disponible">
                    {errorMessage ?? "El registro de prueba gratuita no está habilitado en este momento."}
                  </Alert>
                ) : null}

                {errorMessage ? <FormErrorAlert message={errorMessage} /> : null}
                {successMessage ? (
                  <Alert color="green" title="Listo">
                    {successMessage}
                  </Alert>
                ) : null}

                {step === "company" || step === "owner" ? (
                  <Stack gap="md">
                    <TextInput
                      label="Nombre de la empresa"
                      value={companyName}
                      onChange={(event) => setCompanyName(event.currentTarget.value)}
                      disabled={step !== "company" && step !== "owner"}
                    />
                    <TextInput
                      label="Nombre del administrador"
                      value={ownerName}
                      onChange={(event) => setOwnerName(event.currentTarget.value)}
                    />
                    <TextInput
                      label="Email del administrador"
                      type="email"
                      value={ownerEmail}
                      onChange={(event) => setOwnerEmail(event.currentTarget.value)}
                    />
                    <TextInput
                      label="Sitio web"
                      value={honeypot}
                      onChange={(event) => setHoneypot(event.currentTarget.value)}
                      style={{ display: "none" }}
                      tabIndex={-1}
                      autoComplete="off"
                      aria-hidden
                    />
                    <Button fullWidth loading={isBusy} onClick={() => void onSubmitCompanyOwner()}>
                      Solicitar prueba
                    </Button>
                  </Stack>
                ) : null}

                {step === "pending" ? (
                  <Stack gap="md">
                    <Alert color="blue" title="Verificá tu correo">
                      Enviamos un enlace a {ownerEmailMasked || "tu correo"}. Abrilo para definir tu contraseña y activar la prueba.
                    </Alert>
                    <Button variant="light" loading={isResending} onClick={() => void onResend()}>
                      Reenviar correo
                    </Button>
                  </Stack>
                ) : null}

                {step === "verify" ? (
                  <Stack gap="md">
                    <Text size="sm">Definí la contraseña de tu usuario administrador para activar la prueba.</Text>
                    <PasswordInput label="Contraseña" value={password} onChange={(event) => setPassword(event.currentTarget.value)} />
                    <PasswordInput
                      label="Confirmar contraseña"
                      value={passwordConfirmation}
                      onChange={(event) => setPasswordConfirmation(event.currentTarget.value)}
                    />
                    <Button loading={isBusy} onClick={() => void onVerify()}>
                      Activar prueba
                    </Button>
                    <TextInput
                      label="Email para reenviar"
                      type="email"
                      value={ownerEmail}
                      onChange={(event) => setOwnerEmail(event.currentTarget.value)}
                    />
                    <Button variant="light" loading={isResending} onClick={() => void onResend()}>
                      Reenviar correo
                    </Button>
                  </Stack>
                ) : null}

                {step === "done" ? (
                  <Stack gap="sm">
                    <Text>Ya podés ingresar a Dinamic Operations con tu correo y contraseña.</Text>
                    <Anchor component={Link} to="/login">
                      Ir al login
                    </Anchor>
                  </Stack>
                ) : null}

                <Text ta="center" size="sm">
                  <Anchor component={Link} to="/login" c="dimmed">
                    ¿Ya tenés cuenta? Ingresá
                  </Anchor>
                </Text>
              </Stack>
            </Paper>
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}