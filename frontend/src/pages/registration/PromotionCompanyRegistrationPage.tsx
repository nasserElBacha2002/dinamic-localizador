import {
  Alert,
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
  getPublicPromotionRegistrationOffer,
  getPublicPromotionVerificationContext,
  resendPublicPromotionVerification,
  submitPublicPromotionRegistration,
  verifyPublicPromotionRegistration,
  type PublicPromotionRegistrationOffer,
} from "../../api/public-promotion-registration.api";
import { AuthPageLogo } from "../../components/brand/AuthPageLogo";
import { FormErrorAlert } from "../../design-system";
import { getApiErrorMessage } from "../../utils/errors";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../../utils/password-policy";
import classes from "../login-page.module.css";

type Step = "intro" | "company" | "owner" | "pending" | "verify" | "done" | "unavailable";

const DEFAULT_TIMEZONE = "America/Argentina/Buenos_Aires";

export function PromotionCompanyRegistrationPage() {
  const [searchParams] = useSearchParams();
  const promotionCode = (searchParams.get("promotionCode") ?? "").trim().toUpperCase();
  const verifyToken = searchParams.get("token") ?? "";
  const requestId = searchParams.get("requestId") ?? "";

  const [step, setStep] = useState<Step>("intro");
  const [offer, setOffer] = useState<PublicPromotionRegistrationOffer | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [companyTaxId, setCompanyTaxId] = useState("");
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
  const registrationRequestKeyRef = useRef(crypto.randomUUID());

  const bootstrap = useCallback(async () => {
    setIsBusy(true);
    setErrorMessage(null);
    try {
      let resolvedPromotionCode = promotionCode;
      if (verifyToken) {
        const context = await getPublicPromotionVerificationContext({
          token: verifyToken,
          registrationRequestId: requestId || undefined,
        });
        if (context.alreadyProvisioned && context.companyId) {
          setStep("done");
          setSuccessMessage("Tu empresa ya está activa.");
          return;
        }
        resolvedPromotionCode = (context.promotionCode ?? promotionCode).toUpperCase();
        setPendingRequestId(context.requestId);
      }
      if (!resolvedPromotionCode) {
        setStep("unavailable");
        return;
      }
      const loaded = await getPublicPromotionRegistrationOffer(resolvedPromotionCode);
      setOffer(loaded);
      if (verifyToken) {
        setStep("verify");
      } else {
        setStep("intro");
      }
    } catch {
      setStep("unavailable");
    } finally {
      setIsBusy(false);
    }
  }, [promotionCode, verifyToken, requestId]);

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

  const onSubmitCompany = async () => {
    if (!offer) return;
    setIsBusy(true);
    setErrorMessage(null);
    try {
      const result = await submitPublicPromotionRegistration({
        registrationRequestKey: registrationRequestKeyRef.current,
        promotionCode,
        company: {
          name: companyName.trim(),
          defaultTimezone: DEFAULT_TIMEZONE,
          taxId: companyTaxId.trim() || undefined,
        },
        owner: { name: ownerName.trim(), email: ownerEmail.trim() },
        companyWebsite: honeypot,
      });
      setPendingRequestId(String(result.requestId ?? ""));
      setOwnerEmailMasked(String(result.ownerEmailMasked ?? ""));
      setStep("pending");
      setSuccessMessage(String(result.message ?? ""));
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "No pudimos enviar la solicitud."));
    } finally {
      setIsBusy(false);
    }
  };

  const onVerify = async () => {
    setIsBusy(true);
    setErrorMessage(null);
    try {
      await verifyPublicPromotionRegistration({
        verificationToken: verifyToken,
        registrationRequestId: requestId || pendingRequestId || undefined,
        owner: { password, passwordConfirmation },
      });
      setStep("done");
      setSuccessMessage("Tu empresa quedó activa con la promoción. El primer mes es sin compromiso.");
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, "No pudimos verificar tu correo."));
    } finally {
      setIsBusy(false);
    }
  };

  if (isBusy && step === "intro" && !offer) {
    return (
      <Box className={classes.page}>
        <Loader />
      </Box>
    );
  }

  return (
    <Box className={classes.page}>
      <Paper className={classes.card} radius="md" p="xl" withBorder>
        <AuthPageLogo />
        <Title order={2} mt="md">
          Adhesión promocional
        </Title>
        {offer ? (
          <Text size="sm" c="dimmed" mt="xs">
            {offer.promotion.displayName} ({offer.promotion.promotionCode})
            {offer.promotion.description ? ` — ${offer.promotion.description}` : ""}
          </Text>
        ) : null}
        <Box mt="md">
          <FormErrorAlert message={errorMessage} />
        </Box>
        {successMessage ? (
          <Alert color="green" mt="md">
            {successMessage}
          </Alert>
        ) : null}

        {step === "unavailable" ? (
          <Stack mt="lg">
            <Text>Esta promoción no está disponible en este momento.</Text>
            <Button component={Link} to="/registro/prueba-gratis" variant="light">
              Ver prueba gratuita estándar
            </Button>
          </Stack>
        ) : null}

        {step === "intro" && offer ? (
          <Stack mt="lg">
            <ul>
              {offer.promotion.stages.map((stage, index) => (
                <li key={`${index}-${stage.summary}`}>
                  <Text size="sm">{stage.summary}</Text>
                </li>
              ))}
            </ul>
            <Button onClick={() => setStep("company")}>Continuar solicitud</Button>
          </Stack>
        ) : null}

        {step === "company" ? (
          <Stack mt="lg">
            <TextInput label="Nombre de la empresa" value={companyName} onChange={(e) => setCompanyName(e.target.value)} required />
            <TextInput
              label="CUIT"
              description="Opcional. Si lo ingresás, validamos el formato argentino como en el registro estándar."
              value={companyTaxId}
              onChange={(e) => setCompanyTaxId(e.target.value)}
              autoComplete="off"
            />
            <TextInput label="Sitio web (dejar vacío)" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} style={{ display: "none" }} tabIndex={-1} autoComplete="off" />
            <Button onClick={() => setStep("owner")} disabled={!companyName.trim()}>
              Siguiente
            </Button>
          </Stack>
        ) : null}

        {step === "owner" ? (
          <Stack mt="lg">
            <TextInput label="Tu nombre" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
            <TextInput label="Email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} required type="email" />
            <Button loading={isBusy} onClick={() => void onSubmitCompany()}>
              Enviar verificación
            </Button>
          </Stack>
        ) : null}

        {step === "pending" ? (
          <Stack mt="lg">
            <Text size="sm">
              Enviamos un correo a {ownerEmailMasked || "tu bandeja"}. Abrí el enlace para activar la empresa.
            </Text>
            <Button
              variant="light"
              loading={isBusy}
              onClick={async () => {
                setIsBusy(true);
                try {
                  await resendPublicPromotionVerification({
                    email: ownerEmail,
                    registrationRequestId: pendingRequestId || undefined,
                  });
                  setSuccessMessage("Si el correo es válido, reenviamos las instrucciones.");
                } catch (error) {
                  setErrorMessage(getApiErrorMessage(error, "No pudimos reenviar el correo."));
                } finally {
                  setIsBusy(false);
                }
              }}
            >
              Reenviar correo
            </Button>
          </Stack>
        ) : null}

        {step === "verify" ? (
          <Stack mt="lg">
            <PasswordInput label="Contraseña" value={password} onChange={(e) => setPassword(e.target.value)} minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} required />
            <PasswordInput label="Confirmar contraseña" value={passwordConfirmation} onChange={(e) => setPasswordConfirmation(e.target.value)} required />
            <Button loading={isBusy} onClick={() => void onVerify()}>
              Activar empresa
            </Button>
          </Stack>
        ) : null}

        {step === "done" ? (
          <Button component={Link} to="/login" mt="lg">
            Ir a iniciar sesión
          </Button>
        ) : null}
      </Paper>
    </Box>
  );
}