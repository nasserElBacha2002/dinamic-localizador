import {
  Alert,
  Badge,
  Group,
  Button,
  Loader,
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
import { FormErrorAlert } from "../../design-system";
import { getApiErrorMessage } from "../../utils/errors";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../../utils/password-policy";
import { formatPublicAmount } from "./public-commercial-labels";
import { RegistrationLayout, RegistrationLinks } from "./RegistrationLayout";
import classes from "./registration.module.css";
import { buildPromotionRegistrationAttribution } from "./promotion-registration-attribution";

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
  const [isBusy, setIsBusy] = useState(true);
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
      const attribution = buildPromotionRegistrationAttribution(searchParams);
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
        attribution,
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

  const loadingOffer = isBusy && step === "intro" && !offer;
  const visibleOffer = step === "unavailable" ? null : offer;

  return (
    <RegistrationLayout>
      <Stack gap="xs">
        <Group className={classes.promotionContext} justify="space-between" wrap="nowrap" gap="xs">
          <Text size="xs" fw={700} c="dimmed">REGISTRO · ADHESIÓN PROMOCIONAL</Text>
          {visibleOffer ? (
            <Badge className={classes.promotionCode}>{visibleOffer.promotion.promotionCode}</Badge>
          ) : null}
        </Group>
        <Title order={2}>Adhesión promocional</Title>
        {step === "intro" && visibleOffer ? (
          <Text size="sm" c="dimmed">
            Revisá las condiciones de la promoción antes de continuar con el registro.
          </Text>
        ) : null}
      </Stack>
      {loadingOffer ? <Loader aria-label="Cargando promoción" /> : null}
      {errorMessage ? <FormErrorAlert message={errorMessage} /> : null}
      {successMessage ? (
        <Alert color="green">
          {successMessage}
        </Alert>
      ) : null}

      {step === "unavailable" ? (
        <Stack>
          <Text>Esta promoción no está disponible en este momento.</Text>
          <Button component={Link} to="/registro/prueba-gratis" variant="light" fullWidth>
            Ver prueba gratuita estándar
          </Button>
        </Stack>
      ) : null}

      {step === "intro" && visibleOffer ? (
        <>
          <PromotionOffer offer={visibleOffer} />
          <Stack gap="xs">
            <Button color="#ff6a00" radius={8} size="sm" fullWidth onClick={() => setStep("company")}>
              Continuar solicitud
            </Button>
            <Text ta="center" size="xs" c="dimmed">En el paso siguiente completás los datos de tu empresa. Antes de confirmar vas a ver y aceptar las condiciones de la promoción.</Text>
          </Stack>
        </>
      ) : null}

      {step === "company" ? (
        <Stack>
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
        <Stack>
          <TextInput label="Tu nombre" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
          <TextInput label="Email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} required type="email" />
          <Button loading={isBusy} onClick={() => void onSubmitCompany()}>
            Enviar verificación
          </Button>
        </Stack>
      ) : null}

      {step === "pending" ? (
        <Stack>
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
        <Stack>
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
      <RegistrationLinks />
    </RegistrationLayout>
  );
}

function PromotionOffer({ offer }: { offer: PublicPromotionRegistrationOffer }) {
  const { promotion } = offer;
  const freeMonths = promotion.stages
    .filter((stage) => stage.stageKind === "TRIAL_NO_COMMITMENT" || stage.stageKind === "BONIFIED")
    .reduce((total, stage) => total + stage.periodCount, 0);
  const paidMonths = promotion.stages
    .filter((stage) => stage.stageKind === "PAID_COMMITMENT")
    .reduce((total, stage) => total + stage.periodCount, 0);
  const paidCommitment = `${paidMonths} ${paidMonths === 1 ? "mes pago" : "meses pagos"}`;
  const currencyDisplay = offer.currency.trim().toUpperCase() === "ARS" ? "symbol" : "code";
  const monthlyPrice = formatPublicAmount(offer.amount, offer.currency, currencyDisplay);

  return (
    <Stack className={classes.promotionOffer} gap="sm">
      <Group justify="space-between" gap="xs">
        <div>
          <Title order={3} size="h5">{offer.planDisplayName}</Title>
          <Text size="sm" c="dimmed">{promotion.displayName}</Text>
        </div>
        {freeMonths > 0 ? (
          <Badge color="green" variant="light">
            {`${freeMonths} ${freeMonths === 1 ? "mes gratis" : "meses gratis"}`}
          </Badge>
        ) : null}
      </Group>
      <ol className={classes.promotionStages} aria-label="Etapas de la promoción" role="list">
        {promotion.stages.map((stage, index) => {
          const firstMonth = promotion.stages.slice(0, index)
            .reduce((months, previous) => months + previous.periodCount, 1);
          const lastMonth = firstMonth + stage.periodCount - 1;
          let label = firstMonth === lastMonth
            ? `Mes ${firstMonth}`
            : `Meses ${firstMonth} ${lastMonth === firstMonth + 1 ? "y" : "a"} ${lastMonth}`;
          let title: string | null = null;
          let detail: string | null = null;
          switch (stage.stageKind) {
            case "TRIAL_NO_COMMITMENT":
              title = "Prueba gratis sin compromiso";
              break;
            case "BONIFIED":
              title = `100 % ${stage.periodCount === 1 ? "bonificado" : "bonificados"} al continuar`;
              detail = paidMonths > 0 ? `Gratis si aceptás el compromiso comercial de ${paidCommitment}.` : null;
              break;
            case "PAID_COMMITMENT":
              label = `Después · ${stage.periodCount} ${stage.periodCount === 1 ? "mes pago" : "meses pagos"}`;
              title = `${monthlyPrice}/mes`;
              detail = promotion.settlementNote;
              break;
          }
          return (
            <li key={stage.stageOrder}>
              <span className={classes.promotionStageNumber} aria-hidden="true">{index + 1}</span>
              <div>
                <Text size="xs" fw={700} className={classes.promotionStageLabel}>{label}</Text>
                {title ? <Text size="sm" fw={600}>{title}</Text> : null}
                {detail ? <Text size="xs" c="dimmed">{detail}</Text> : null}
              </div>
            </li>
          );
        })}
      </ol>
      <div>
        <Text size="sm">
          {offer.seatMax === null
            ? "Sin límite de colaboradores ni ubicaciones"
            : `Hasta ${offer.seatMax} colaboradores`}
        </Text>
        <Text size="sm">Todas las funcionalidades y soporte incluidos</Text>
      </div>
    </Stack>
  );
}
