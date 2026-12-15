import {
  Alert,
  Anchor,
  Box,
  Button,
  Checkbox,
  Group,
  Loader,
  List,
  Paper,
  PasswordInput,
  Radio,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  completePublicRegistrationAccess,
  resendPublicRegistrationVerification,
  submitPublicCompanyRegistrationCheckout,
  toConfirmedCommercialReview,
  validatePublicCommercialOffer,
} from "../../api/public-commercial.api";
import type { PublicCompanyRegistrationCheckoutResult } from "../../types/public-commercial";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../../utils/password-policy";
import { AuthPageLogo } from "../../components/brand/AuthPageLogo";
import { FormErrorAlert } from "../../design-system";
import { usePublicCommercialCatalog } from "../../hooks/usePublicCommercialCatalog";
import { usePublicRegistrationCheckoutCapabilities } from "../../hooks/usePublicRegistrationCheckoutCapabilities";
import type {
  PublicCommercialPlanOffering,
  PublicCommercialPriceOption,
  ValidatedPublicCommercialOffer,
} from "../../types/public-commercial";
import { getApiErrorCode, getApiErrorMessage } from "../../utils/errors";
import { resolvePublicRegistrationConflict } from "./public-registration-conflict";
import { resolveCheckoutOfferRefresh } from "./public-registration-checkout-flow";
import classes from "../login-page.module.css";
import {
  formatPublicAmount,
  formatPublicBillingPeriod,
  formatPublicPriceKind,
  formatSeatCapacity,
} from "./public-commercial-labels";

type RegistrationStep = "plan" | "company" | "owner" | "review" | "checkout" | "done";

const TIMEZONE_OPTIONS = [{ value: "America/Argentina/Buenos_Aires", label: "Argentina (Buenos Aires)" }];

function findPriceOption(
  plans: PublicCommercialPlanOffering[],
  planId: string,
  tierId: string,
  priceId: string,
): PublicCommercialPriceOption | null {
  const plan = plans.find((row) => row.planId === planId);
  const tier = plan?.tiers.find((row) => row.tierId === tierId);
  return tier?.priceOptions.find((row) => row.priceId === priceId) ?? null;
}

export function CompanyRegistrationPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const catalogQuery = usePublicCommercialCatalog();
  const checkoutCapabilitiesQuery = usePublicRegistrationCheckoutCapabilities();

  const [step, setStep] = useState<RegistrationStep>("plan");
  const [companyName, setCompanyName] = useState("");
  const [defaultTimezone, setDefaultTimezone] = useState(TIMEZONE_OPTIONS[0].value);
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [ownerPasswordConfirmation, setOwnerPasswordConfirmation] = useState("");
  const [companyWebsite, setCompanyWebsite] = useState("");
  const [validatedOffer, setValidatedOffer] = useState<ValidatedPublicCommercialOffer | null>(null);
  const [checkoutResult, setCheckoutResult] = useState<PublicCompanyRegistrationCheckoutResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isValidatingOffer, setIsValidatingOffer] = useState(false);
  const [acceptedRegistrationTerms, setAcceptedRegistrationTerms] = useState(false);
  const [acceptedTermsFingerprint, setAcceptedTermsFingerprint] = useState<string | null>(null);

  const registrationRequestKeyRef = useRef(crypto.randomUUID());
  const lastSimulationOutcomeRef = useRef<"APPROVED" | "REJECTED" | "CANCELLED">("APPROVED");

  const planId = searchParams.get("planId") ?? "";
  const tierId = searchParams.get("tierId") ?? "";
  const priceId = searchParams.get("priceId") ?? "";

  const hasCatalogSelection = Boolean(planId && tierId && priceId);

  const selectedPreview = useMemo(() => {
    if (!catalogQuery.data || !hasCatalogSelection) {
      return null;
    }
    return findPriceOption(catalogQuery.data.plans, planId, tierId, priceId);
  }, [catalogQuery.data, hasCatalogSelection, planId, tierId, priceId]);

  const syncSelection = useCallback(
    (next: { planId: string; tierId: string; priceId: string }) => {
      const params = new URLSearchParams(searchParams);
      params.set("planId", next.planId);
      params.set("tierId", next.tierId);
      params.set("priceId", next.priceId);
      registrationRequestKeyRef.current = crypto.randomUUID();
      setValidatedOffer(null);
      setSearchParams(params, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const runOfferValidation = async (): Promise<ValidatedPublicCommercialOffer | null> => {
    if (!hasCatalogSelection) {
      setErrorMessage("Seleccioná un plan y sus condiciones comerciales.");
      return null;
    }
    setIsValidatingOffer(true);
    setErrorMessage(null);
    try {
      const offer = await validatePublicCommercialOffer({
        billingPlanId: planId,
        billingPlanTierId: tierId,
        billingPlanPriceId: priceId,
      });
      setValidatedOffer(offer);
      return offer;
    } catch (error) {
      setValidatedOffer(null);
      const resolution = resolvePublicRegistrationConflict(getApiErrorCode(error));
      if (resolution?.action === "restart_plan") {
        setStep("plan");
      }
      setErrorMessage(
        resolution?.userMessage ??
          getApiErrorMessage(error, "Las condiciones comerciales ya no están disponibles."),
      );
      return null;
    } finally {
      setIsValidatingOffer(false);
    }
  };

  const onContinueFromCompany = () => {
    const name = companyName.trim();
    if (!name) {
      setErrorMessage("Ingresá el nombre de la empresa.");
      return;
    }
    setErrorMessage(null);
    setStep("owner");
  };

  const onContinueFromOwner = async () => {
    const name = ownerName.trim();
    const email = ownerEmail.trim();
    if (!name) {
      setErrorMessage("Ingresá el nombre del administrador.");
      return;
    }
    if (!email) {
      setErrorMessage("Ingresá un email válido.");
      return;
    }
    if (ownerPassword.length < PASSWORD_MIN_LENGTH || ownerPassword.length > PASSWORD_MAX_LENGTH) {
      setErrorMessage(`La contraseña debe tener entre ${PASSWORD_MIN_LENGTH} y ${PASSWORD_MAX_LENGTH} caracteres.`);
      return;
    }
    if (ownerPassword !== ownerPasswordConfirmation) {
      setErrorMessage("La confirmación de contraseña no coincide.");
      return;
    }
    const offerChecked = await runOfferValidation();
    if (!offerChecked) {
      setStep("plan");
      return;
    }
    setErrorMessage(null);
    setStep("review");
  };

  const onContinueToCheckout = async () => {
    let offer = validatedOffer;
    if (!offer) {
      offer = await runOfferValidation();
      if (!offer) {
        return;
      }
    }
    setErrorMessage(null);
    setStep("checkout");
  };

  const checkoutCapabilities = checkoutCapabilitiesQuery.data;
  const checkoutCapabilitiesReady =
    checkoutCapabilitiesQuery.isSuccess && Boolean(checkoutCapabilities?.checkoutEnabled);
  const bankTransferMode =
    checkoutCapabilitiesReady && checkoutCapabilities?.paymentModality === "BANK_TRANSFER";
  const simulationMode =
    checkoutCapabilitiesReady && checkoutCapabilities?.paymentModality === "SIMULATION";
  const checkoutUnavailable =
    checkoutCapabilitiesQuery.isError ||
    (checkoutCapabilitiesQuery.isSuccess && !checkoutCapabilities?.checkoutEnabled);

  const bankInstructionsForOffer =
    bankTransferMode && validatedOffer
      ? (checkoutCapabilities?.bankInstructions?.find(
          (row) => row.currency === validatedOffer.currency.toUpperCase(),
        ) ?? null)
      : null;

  const registrationTermsFingerprint = checkoutCapabilities?.registrationTermsFingerprint ?? null;
  const termsAcceptedForCurrentOffer =
    acceptedRegistrationTerms &&
    acceptedTermsFingerprint !== null &&
    registrationTermsFingerprint !== null &&
    acceptedTermsFingerprint === registrationTermsFingerprint;

  useEffect(() => {
    setAcceptedRegistrationTerms(false);
    setAcceptedTermsFingerprint(null);
  }, [
    registrationTermsFingerprint,
    validatedOffer?.amount,
    validatedOffer?.currency,
    validatedOffer?.billingPeriod,
    validatedOffer?.validatedAt,
  ]);

  const previewInitialDueAt = (validatedAtIso: string): string | null => {
    const days = checkoutCapabilities?.initialObligationDueCalendarDays;
    if (days == null) {
      return null;
    }
    const due = new Date(validatedAtIso);
    if (Number.isNaN(due.getTime())) {
      return null;
    }
    due.setUTCDate(due.getUTCDate() + days);
    return due.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
  };

  const onSubmitCheckout = async (simulationOutcome?: "APPROVED" | "REJECTED" | "CANCELLED") => {
    if (simulationOutcome) {
      lastSimulationOutcomeRef.current = simulationOutcome;
    }
    let offer = validatedOffer;
    if (!offer) {
      offer = await runOfferValidation();
      if (!offer) {
        return;
      }
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await submitPublicCompanyRegistrationCheckout({
        registrationRequestKey: registrationRequestKeyRef.current,
        company: { name: companyName.trim(), defaultTimezone },
        owner: {
          name: ownerName.trim(),
          email: ownerEmail.trim(),
          password: ownerPassword,
          passwordConfirmation: ownerPasswordConfirmation,
        },
        commercialSelection: {
          billingPlanId: offer.billingPlanId,
          billingPlanTierId: offer.billingPlanTierId,
          billingPlanPriceId: offer.billingPlanPriceId,
        },
        confirmedCommercialReview: toConfirmedCommercialReview(offer),
        checkoutChannel: bankTransferMode ? "BANK_TRANSFER" : "CHECKOUT_SIMULATION",
        simulationOutcome: bankTransferMode ? undefined : simulationOutcome ?? "APPROVED",
        acceptedRegistrationTerms: bankTransferMode ? termsAcceptedForCurrentOffer : undefined,
        acceptedRegistrationTermsVersion: bankTransferMode
          ? acceptedTermsFingerprint ?? undefined
          : undefined,
        companyWebsite,
      });
      setSuccessMessage(result.message);
      setCheckoutResult(result);
      setResendNotice(null);
      setStep("done");
    } catch (error) {
      const resolution = resolvePublicRegistrationConflict(getApiErrorCode(error));
      if (resolution?.action === "restart_plan") {
        setValidatedOffer(null);
        setStep("plan");
        setErrorMessage(resolution.userMessage);
        return;
      }
      if (resolution?.action === "refresh_offer") {
        setValidatedOffer(null);
        const refreshed = await runOfferValidation();
        const refreshOutcome = resolveCheckoutOfferRefresh(resolution, refreshed);
        if (refreshOutcome.kind === "refreshed") {
          setStep("review");
          setErrorMessage(refreshOutcome.userMessage);
          return;
        }
        if (refreshOutcome.kind === "validation_failed") {
          return;
        }
      }
      setErrorMessage(getApiErrorMessage(error, "No pudimos completar el checkout."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderPlanSelection = () => {
    if (catalogQuery.isLoading) {
      return (
        <Group justify="center" py="xl">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">
            Cargando planes disponibles…
          </Text>
        </Group>
      );
    }
    if (catalogQuery.isError) {
      return (
        <Alert color="red" title="No pudimos cargar los planes">
          Revisá tu conexión e intentá de nuevo en unos minutos.
        </Alert>
      );
    }
    const plans = (catalogQuery.data?.plans ?? []).filter((plan) => plan.planKind === "STANDARD");
    if (plans.length === 0) {
      return (
        <Alert color="gray" title="Sin planes disponibles">
          Por el momento no hay ofertas públicas para nuevas contrataciones. Contactanos para una propuesta.
        </Alert>
      );
    }

    return (
      <Stack gap="md">
        {plans.map((plan) => (
          <Paper key={plan.planId} withBorder p="md" radius="md">
            <Stack gap="sm">
              <div>
                <Text fw={700}>{plan.displayName}</Text>
                {plan.description ? (
                  <Text size="sm" c="dimmed">
                    {plan.description}
                  </Text>
                ) : null}
              </div>
              {plan.tiers.map((tier) => (
                <Stack key={tier.tierId} gap={6}>
                  <Text size="sm" fw={600}>
                    {tier.displayName} · {formatSeatCapacity(tier.seatMin, tier.seatMax)}
                  </Text>
                  <Radio.Group
                    value={tier.tierId === tierId ? priceId : ""}
                    onChange={(value) => {
                      const option = tier.priceOptions.find((row) => row.priceId === value);
                      if (!option) {
                        return;
                      }
                      syncSelection({ planId: plan.planId, tierId: tier.tierId, priceId: option.priceId });
                    }}
                  >
                    <Stack gap={6}>
                      {tier.priceOptions.map((option) => (
                        <Radio
                          key={option.priceId}
                          value={option.priceId}
                          label={
                            <Text size="sm">
                              {formatPublicAmount(option.amount, option.currency)} ·{" "}
                              {formatPublicBillingPeriod(option.billingPeriod)}
                              {option.promotional ? ` · ${formatPublicPriceKind(option.priceKind)}` : ""}
                            </Text>
                          }
                        />
                      ))}
                    </Stack>
                  </Radio.Group>
                </Stack>
              ))}
            </Stack>
          </Paper>
        ))}
        <Button
          disabled={!hasCatalogSelection}
          onClick={() => {
            setErrorMessage(null);
            setStep("company");
          }}
        >
          Continuar
        </Button>
      </Stack>
    );
  };

  const reviewOffer = validatedOffer;
  const previewPlan = catalogQuery.data?.plans.find((row) => row.planId === planId);

  return (
    <Box className={classes.page}>
      <Box className={classes.centeredLayout}>
        <Box className={classes.formPanel} style={{ maxWidth: 560, width: "100%" }}>
          <Stack w="100%" gap="md">
            <AuthPageLogo />
            <Paper className={classes.formCard} radius="lg" withBorder p="xl">
              <Stack gap="lg">
                <div>
                  <Title order={2}>Registrá tu empresa</Title>
                  <Text c="dimmed" size="sm" mt={4}>
                    Elegí un plan, completá los datos y confirmá el alta{" "}
                    {bankTransferMode
                      ? "por transferencia bancaria."
                      : "con el checkout simulado (entornos de prueba)."}
                  </Text>
                </div>

                <FormErrorAlert message={errorMessage} />

                {step === "plan" ? renderPlanSelection() : null}

                {step === "company" ? (
                  <Stack gap="md">
                    <TextInput
                      label="Nombre de la empresa"
                      value={companyName}
                      onChange={(event) => {
                        setCompanyName(event.currentTarget.value);
                      }}
                      autoFocus
                    />
                    <Select
                      label="Zona horaria"
                      data={TIMEZONE_OPTIONS}
                      value={defaultTimezone}
                      onChange={(value) => {
                        if (value) {
                          setDefaultTimezone(value);
                        }
                      }}
                    />
                    <Group justify="space-between">
                      <Button variant="default" onClick={() => setStep("plan")}>
                        Volver
                      </Button>
                      <Button onClick={onContinueFromCompany}>Continuar</Button>
                    </Group>
                  </Stack>
                ) : null}

                {step === "owner" ? (
                  <Stack gap="md">
                    <TextInput
                      label="Nombre del administrador"
                      value={ownerName}
                      onChange={(event) => {
                        setOwnerName(event.currentTarget.value);
                      }}
                      autoFocus
                    />
                    <TextInput
                      label="Email del administrador"
                      type="email"
                      value={ownerEmail}
                      onChange={(event) => {
                        setOwnerEmail(event.currentTarget.value);
                      }}
                    />
                    <PasswordInput
                      label="Contraseña"
                      autoComplete="new-password"
                      value={ownerPassword}
                      onChange={(event) => {
                        setOwnerPassword(event.currentTarget.value);
                      }}
                      description={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres.`}
                    />
                    <PasswordInput
                      label="Confirmar contraseña"
                      autoComplete="new-password"
                      value={ownerPasswordConfirmation}
                      onChange={(event) => {
                        setOwnerPasswordConfirmation(event.currentTarget.value);
                      }}
                    />
                    <TextInput
                      label="Sitio web"
                      value={companyWebsite}
                      onChange={(event) => {
                        setCompanyWebsite(event.currentTarget.value);
                      }}
                      style={{ display: "none" }}
                      tabIndex={-1}
                      autoComplete="off"
                    />
                    <Group justify="space-between">
                      <Button variant="default" onClick={() => setStep("company")}>
                        Volver
                      </Button>
                      <Button loading={isValidatingOffer} onClick={onContinueFromOwner}>
                        Revisar solicitud
                      </Button>
                    </Group>
                  </Stack>
                ) : null}

                {step === "review" ? (
                  <Stack gap="md">
                    <Alert color="blue" title="Condiciones comerciales">
                      <Stack gap={4}>
                        <Text size="sm">
                          Plan: {reviewOffer?.planDisplayName ?? previewPlan?.displayName ?? "—"}
                        </Text>
                        <Text size="sm">
                          Escalón: {reviewOffer?.tierDisplayName ?? "—"} ·{" "}
                          {formatSeatCapacity(reviewOffer?.seatMin ?? 0, reviewOffer?.seatMax ?? null)}
                        </Text>
                        <Text size="sm">
                          Precio:{" "}
                          {reviewOffer
                            ? `${formatPublicAmount(reviewOffer.amount, reviewOffer.currency)} · ${formatPublicBillingPeriod(reviewOffer.billingPeriod)}`
                            : selectedPreview
                              ? `${formatPublicAmount(selectedPreview.amount, selectedPreview.currency)} · ${formatPublicBillingPeriod(selectedPreview.billingPeriod)}`
                              : "—"}
                        </Text>
                        {reviewOffer?.promotional ? (
                          <Text size="sm" c="orange">
                            Incluye condición promocional vigente
                          </Text>
                        ) : null}
                      </Stack>
                    </Alert>
                    <Text size="sm" c="dimmed">
                      Empresa: {companyName.trim()} · Administrador: {ownerName.trim()} ({ownerEmail.trim()})
                    </Text>
                    <Text size="xs" c="dimmed">
                      Confirmás las condiciones vigentes al continuar. Si el plan cambia, tendrás que revisarlo de
                      nuevo.
                    </Text>
                    <Group justify="space-between">
                      <Button variant="default" onClick={() => setStep("owner")}>
                        Volver
                      </Button>
                      <Button loading={isValidatingOffer} onClick={onContinueToCheckout}>
                        Ir al checkout
                      </Button>
                    </Group>
                  </Stack>
                ) : null}

                {step === "checkout" ? (
                  <Stack gap="md">
                    {checkoutCapabilitiesQuery.isLoading ? (
                      <Group justify="center" py="md">
                        <Loader size="sm" />
                        <Text size="sm" c="dimmed">
                          Cargando modalidad de checkout…
                        </Text>
                      </Group>
                    ) : null}
                    {checkoutUnavailable ? (
                      <Alert color="orange" title="Checkout no disponible">
                        El alta de planes pagos no está habilitada en este entorno. Podés usar la prueba gratuita o
                        contactar a soporte comercial.
                      </Alert>
                    ) : null}
                    {reviewOffer ? (
                      <Alert color="blue" title="Resumen comercial">
                        <Stack gap={4}>
                          <Text size="sm">
                            Plan: {reviewOffer.planDisplayName} ·{" "}
                            {formatPublicAmount(reviewOffer.amount, reviewOffer.currency)} ·{" "}
                            {formatPublicBillingPeriod(reviewOffer.billingPeriod)}
                          </Text>
                          <Text size="sm">
                            Modalidad:{" "}
                            {bankTransferMode ? "Transferencia bancaria" : "Checkout simulado (sin pago)"}
                          </Text>
                          {bankTransferMode && reviewOffer.validatedAt ? (
                            <Text size="sm">
                              Vencimiento del primer pago (estimado):{" "}
                              {previewInitialDueAt(reviewOffer.validatedAt) ?? "—"}
                            </Text>
                          ) : null}
                        </Stack>
                      </Alert>
                    ) : null}
                    {bankTransferMode && bankInstructionsForOffer ? (
                      <Alert color="gray" title="Instrucciones de transferencia">
                        <Stack gap={4}>
                          <Text size="sm">
                            Titular: {bankInstructionsForOffer.holderName} · {bankInstructionsForOffer.bankName}
                          </Text>
                          <Text size="sm">
                            {bankInstructionsForOffer.accountType}: {bankInstructionsForOffer.accountNumber}
                          </Text>
                          {bankInstructionsForOffer.alias ? (
                            <Text size="sm">Alias: {bankInstructionsForOffer.alias}</Text>
                          ) : null}
                          {bankInstructionsForOffer.additionalInstructions ? (
                            <Text size="sm" c="dimmed">
                              {bankInstructionsForOffer.additionalInstructions}
                            </Text>
                          ) : null}
                        </Stack>
                      </Alert>
                    ) : null}
                    {bankTransferMode && !bankInstructionsForOffer && checkoutCapabilitiesReady ? (
                      <Alert color="red" title="Moneda sin cuenta bancaria">
                        No hay instrucciones de transferencia para la moneda del plan seleccionado.
                      </Alert>
                    ) : null}
                    {bankTransferMode ? (
                      <>
                        <Text size="sm">{checkoutCapabilities?.registrationTermsText}</Text>
                        <Checkbox
                          checked={termsAcceptedForCurrentOffer}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            setAcceptedRegistrationTerms(checked);
                            setAcceptedTermsFingerprint(
                              checked ? registrationTermsFingerprint : null,
                            );
                          }}
                          label="Acepto los términos comerciales indicados"
                        />
                        <Button
                          fullWidth
                          loading={isSubmitting}
                          disabled={!termsAcceptedForCurrentOffer || !bankInstructionsForOffer}
                          onClick={() => {
                            void onSubmitCheckout();
                          }}
                        >
                          Confirmar alta por transferencia
                        </Button>
                      </>
                    ) : simulationMode ? (
                      <>
                        <Alert color="yellow" title="Checkout simulado (sin pago)">
                          Elegí el resultado para probar el alta automática. No se solicitan datos de pago.
                        </Alert>
                        <Stack gap="sm">
                          <Button
                            fullWidth
                            color="green"
                            loading={isSubmitting}
                            onClick={() => {
                              void onSubmitCheckout("APPROVED");
                            }}
                          >
                            Simular compra aprobada
                          </Button>
                          <Button
                            fullWidth
                            variant="default"
                            loading={isSubmitting}
                            onClick={() => {
                              void onSubmitCheckout("REJECTED");
                            }}
                          >
                            Simular rechazo
                          </Button>
                          <Button
                            fullWidth
                            variant="outline"
                            color="gray"
                            loading={isSubmitting}
                            onClick={() => {
                              void onSubmitCheckout("CANCELLED");
                            }}
                          >
                            Simular cancelación
                          </Button>
                        </Stack>
                        <Button
                          variant="subtle"
                          disabled={isSubmitting}
                          onClick={() => {
                            void onSubmitCheckout(lastSimulationOutcomeRef.current);
                          }}
                        >
                          Reintentar última simulación
                        </Button>
                      </>
                    ) : null}
                    <Button variant="default" onClick={() => setStep("review")}>
                      Volver a revisión
                    </Button>
                  </Stack>
                ) : null}

                {step === "done" ? (
                  <Stack gap="md">
                    <Alert color="green" title="Checkout completado">
                      {successMessage ??
                        "Recibimos tu solicitud de registro. Te contactaremos para los próximos pasos."}
                    </Alert>
                    {checkoutResult?.status === "ACTIVATED" && checkoutResult.initialObligationDueAt ? (
                      <Alert color="blue" title="Vencimiento del primer pago">
                        <Text size="sm">
                          Fecha de vencimiento acordada:{" "}
                          {new Date(checkoutResult.initialObligationDueAt).toLocaleString("es-AR", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </Text>
                      </Alert>
                    ) : null}
                    {checkoutResult?.status === "ACTIVATED" && checkoutResult.pendingSteps?.length ? (
                      <Alert color="blue" title="Próximos pasos">
                        <List size="sm" spacing="xs">
                          {checkoutResult.pendingSteps.map((stepLabel) => (
                            <List.Item key={stepLabel}>{stepLabel}</List.Item>
                          ))}
                        </List>
                        {checkoutResult.ownerEmailMasked ? (
                          <Text size="sm" mt="sm">
                            Enviamos la verificación a {checkoutResult.ownerEmailMasked}.
                          </Text>
                        ) : null}
                      </Alert>
                    ) : null}
                    {checkoutResult?.status === "ACTIVATED" ? (
                      <Button
                        variant="light"
                        loading={isResending}
                        onClick={() => {
                          void (async () => {
                            setIsResending(true);
                            setResendNotice(null);
                            try {
                              const result = await resendPublicRegistrationVerification({
                                email: ownerEmail.trim(),
                                registrationRequestId: checkoutResult.requestId,
                              });
                              setResendNotice(result.message);
                            } catch (error) {
                              setErrorMessage(getApiErrorMessage(error, "No pudimos reenviar el correo."));
                            } finally {
                              setIsResending(false);
                            }
                          })();
                        }}
                      >
                        Reenviar correo de verificación
                      </Button>
                    ) : null}
                    {resendNotice ? (
                      <Text size="sm" c="dimmed">
                        {resendNotice}
                      </Text>
                    ) : null}
                    {checkoutResult?.status === "REJECTED" || checkoutResult?.status === "CANCELLED" ? (
                      <Alert color="gray">
                        No se creó ninguna empresa ni cuenta habilitada para este resultado.
                      </Alert>
                    ) : null}
                    <Button
                      variant="subtle"
                      onClick={() => {
                        void (async () => {
                          if (
                            ownerPassword.length < PASSWORD_MIN_LENGTH ||
                            ownerPassword !== ownerPasswordConfirmation
                          ) {
                            setErrorMessage(
                              "Definí la contraseña en el paso anterior antes de completar una activación pendiente.",
                            );
                            return;
                          }
                          try {
                            const result = await completePublicRegistrationAccess({
                              email: ownerEmail.trim(),
                              password: ownerPassword,
                              passwordConfirmation: ownerPasswordConfirmation,
                              registrationRequestId: checkoutResult?.requestId,
                            });
                            setSuccessMessage(result.message);
                            setCheckoutResult({
                              requestId: result.registrationRequestId,
                              status: "ACTIVATED",
                              message: result.message,
                              pendingSteps: result.pendingSteps,
                              ownerEmailMasked: result.ownerEmailMasked,
                            });
                            setResendNotice(
                              result.emailResent
                                ? "Reenviamos el correo de verificación."
                                : "Si el correo sigue sin llegar, podés reenviarlo nuevamente.",
                            );
                          } catch (error) {
                            setErrorMessage(
                              getApiErrorMessage(error, "No pudimos completar la activación pendiente."),
                            );
                          }
                        })();
                      }}
                    >
                      Completar activación pendiente (contrataciones anteriores)
                    </Button>
                    <Button component={Link} to="/login">
                      Ir al inicio de sesión
                    </Button>
                  </Stack>
                ) : null}

                <Text ta="center" size="sm">
                  ¿Ya tenés cuenta?{" "}
                  <Anchor component={Link} to="/login">
                    Iniciá sesión
                  </Anchor>
                </Text>
                <Text ta="center" size="sm">
                  <Anchor
                    component="button"
                    type="button"
                    onClick={() => {
                      setStep("plan");
                      navigate("/registro");
                    }}
                  >
                    Ver planes disponibles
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