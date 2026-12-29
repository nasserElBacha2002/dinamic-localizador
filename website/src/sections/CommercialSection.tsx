import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import { useState } from "react";
import { trackMarketingEvent } from "../analytics/marketing-events";
import { DEMO_CTA_LABEL, COMMERCIAL_SECTION } from "../content/landing-content";
import { buildOperationsRegistrationUrl, buildOperationsTrialRegistrationUrl } from "../config/operations-app-url";
import type { usePublicCommercialCatalog } from "../hooks/usePublicCommercialCatalog";
import { usePublicTrialRegistration } from "../hooks/usePublicTrialRegistration";
import { formatTrialOfferOneLiner, trialIncludeLines } from "../content/trial-includes";
import { rememberSelectedCommercialPlan } from "../content/selected-commercial-plan";
import { useInView } from "../hooks/useInView";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import type { PublicCommercialPlanOffering } from "../types/public-commercial-catalog";
import shared from "../styles/landing-shared.module.css";
import {
  formatFreeMonths,
  formatPublicAmount,
  formatPublicBillingPeriod,
  formatPublicPlanKindBadge,
  formatPublicPriceKind,
  formatSeatCapacity,
} from "../utils/public-commercial-labels";
import classes from "./sections.module.css";

function CommercialStepIcon({ kind }: { kind: "platform" | "guide" | "launch" }) {
  return (
    <span className={classes.commercialStepIcon} aria-hidden="true">
      {kind === "platform" ? (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75">
          <rect x="3" y="4" width="18" height="14" rx="2" />
          <path d="M8 20h8" strokeLinecap="round" />
        </svg>
      ) : null}
      {kind === "guide" ? (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75">
          <path d="M4 6h16M4 12h10M4 18h14" strokeLinecap="round" />
        </svg>
      ) : null}
      {kind === "launch" ? (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75">
          <path d="M5 17l7-7 7 7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M12 10V4" strokeLinecap="round" />
        </svg>
      ) : null}
    </span>
  );
}

export function CommercialSection({
  catalogQuery,
  promotion,
}: {
  catalogQuery: ReturnType<typeof usePublicCommercialCatalog>;
  promotion: PublicLaunchPromotion | null;
}) {
  const plans = catalogQuery.data?.plans ?? [];
  const { eyebrow, title, lead, steps } = COMMERCIAL_SECTION;
  const reducedMotion = usePrefersReducedMotion();
  const { ref, inView } = useInView<HTMLElement>({ threshold: 0.18, once: true });
  const trialRegistration = usePublicTrialRegistration();

  return (
    <section
      ref={ref}
      id="comercial"
      className={`${shared.section} ${classes.commercialSection}`}
      aria-labelledby="commercial-title"
      data-testid="commercial-section"
      data-in-view={inView ? "true" : "false"}
      data-reduced={reducedMotion ? "true" : "false"}
    >
      <div className={shared.sectionInner}>
        <header className={classes.commercialIntro}>
          <p className={shared.eyebrow}>{eyebrow}</p>
          <h2 id="commercial-title" className={shared.title}>
            {title}
          </h2>
          <p className={`${shared.lead} ${classes.commercialLead}`}>{lead}</p>
        </header>

        <ol className={classes.commercialSteps} aria-label="Proceso de incorporación">
          {steps.map((step, index) => (
            <li key={step.id} className={classes.commercialStep}>
              <CommercialStepIcon kind={step.icon} />
              <div className={classes.commercialStepBody}>
                <h3 className={classes.commercialStepTitle}>{step.title}</h3>
                <p className={classes.commercialStepDescription}>{step.description}</p>
              </div>
              {index < steps.length - 1 ? (
                <span className={classes.commercialStepDivider} aria-hidden="true" />
              ) : null}
            </li>
          ))}
        </ol>

        <div className={classes.planGridV2} data-count={plans.length}>
          {catalogQuery.isLoading ? (
            <article className={classes.commercialPlanCard} data-testid="public-plans-loading">
              <TextFallback message="Cargando planes disponibles…" />
            </article>
          ) : null}

          {!catalogQuery.isLoading && (catalogQuery.isError || !catalogQuery.enabled) ? (
            <CommercialCatalogDemoFallback
              testId="public-plans-unavailable"
              message="Los planes no están disponibles en este momento. Podés solicitar una propuesta comercial."
            />
          ) : null}

          {!catalogQuery.isLoading && !catalogQuery.isError && catalogQuery.data?.plans.length === 0 ? (
            <CommercialCatalogDemoFallback
              testId="public-plans-empty"
              message="Por el momento no hay ofertas públicas. Contactanos para una propuesta."
            />
          ) : null}

          {plans.map((offering) => (
            <PublicPlanCard
              key={offering.planId}
              offering={offering}
              promotion={promotion?.billingPlanId?.toLowerCase() === offering.planId.toLowerCase() ? promotion : null}
              trialRegistrationReady={trialRegistration.ready}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function TextFallback({ message }: { message: string }) {
  return <p className={classes.commercialBillingNote}>{message}</p>;
}

function CommercialCatalogDemoFallback({ testId, message }: { testId: string; message: string }) {
  return (
    <article className={classes.commercialPlanCard} data-testid={testId} data-plan-kind="CUSTOM">
      <TextFallback message={message} />
      <footer className={classes.commercialPlanCardFooter}>
        <a
          className={`${shared.btnPrimary} ${classes.commercialPlanCardCta}`}
          href="#solicitar-demo"
          data-testid="commercial-catalog-demo-fallback"
          onClick={() =>
            trackMarketingEvent("cta_demo_click", {
              location: "commercial_custom_plan",
            })
          }
        >
          {DEMO_CTA_LABEL}
        </a>
      </footer>
    </article>
  );
}

function PlanCommercialHeader({
  offering,
  mode = "default",
  promotion,
  monthly,
}: {
  offering: PublicCommercialPlanOffering;
  mode?: "default" | "trial" | "custom";
  promotion: PublicLaunchPromotion | null;
  monthly: boolean;
}) {
  const isTrial = mode === "trial";
  const freeMonths = promotion && formatFreeMonths(promotion.stages);
  const badgeLabel = monthly
    ? "Plan mensual"
    : offering.marketingBadge?.trim() || formatPublicPlanKindBadge(offering.planKind);
  const briefDescription = mode === "default" && !monthly && !promotion
    ? offering.marketingDescription?.trim() || offering.description?.trim()
    : null;
  const features = isTrial ? [] : (offering.marketingFeatures ?? []).filter(
    (feature) => !/borrador de referencia/i.test(feature) &&
      (mode !== "custom" || !/precio a convenir/i.test(feature)),
  );

  return (
    <>
      <header className={classes.commercialPlanCardHeader}>
        {promotion ? (
          <span className={classes.promotionCardBadge}>
            <span aria-hidden="true">●</span>{" "}PROMOCIÓN ACTIVA{freeMonths ? ` · ${freeMonths.toUpperCase()}` : ""}
          </span>
        ) : !isTrial ? (
          <span className={classes.commercialPlanKindBadge}>{badgeLabel}</span>
        ) : null}
        <h3 id={`plan-${offering.planId}`} className={classes.commercialPlanName}>
          {isTrial ? "Prueba gratis" : offering.displayName}
        </h3>
        {promotion ? <p className={classes.commercialBillingNote}>{promotion.displayName}</p> : null}
        {!promotion && !isTrial && offering.marketingDrive?.trim() ? (
          <p className={classes.commercialPlanDrive}>{offering.marketingDrive.trim()}</p>
        ) : null}
        {briefDescription && !/borrador de referencia/i.test(briefDescription) ? (
          <p className={classes.commercialBillingNote}>{briefDescription}</p>
        ) : null}
      </header>
      {features.length > 0 && !monthly && !promotion ? (
        <PlanFeatures features={features} />
      ) : null}
    </>
  );
}

function PlanFeatures({ features }: { features: string[] }) {
  if (!features.length) return null;

  return (
    <ul className={classes.commercialFeatureList} aria-label="Incluye">
      {features.map((feature) => <li key={feature}>{feature}</li>)}
    </ul>
  );
}

function TrialOfferBody({
  offering,
  trialRegistrationReady,
}: {
  offering: PublicCommercialPlanOffering;
  trialRegistrationReady: boolean;
}) {
  const limits = offering.trialLimits;
  const showCta = trialRegistrationReady && limits?.registrationAvailable === true;
  const price = offering.tiers[0]?.priceOptions[0];
  const includeLines = limits ? trialIncludeLines(limits) : [];
  const trialIncludesFallback =
    "Probá Dinamic Operations sin costo, con colaboradores, ubicaciones y registro de asistencia por WhatsApp incluidos.";
  const priceLabel = price ? formatPublicAmount(price.amount, price.currency) : "US$ 0";

  return (
    <>
      {limits ? (
        <p className={classes.commercialTrialOneLiner} data-testid="commercial-trial-offer-line">
          {formatTrialOfferOneLiner(limits.durationDays)}
        </p>
      ) : null}
      {limits && includeLines.length > 0 ? (
        <div className={classes.commercialPlanIncludes} data-testid="commercial-trial-includes">
          <p className={classes.commercialPlanIncludesTitle}>Incluye</p>
          <ul className={classes.commercialPlanIncludesList}>
            {includeLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {!limits ? (
        <p className={classes.commercialBillingNote}>{trialIncludesFallback}</p>
      ) : null}
      <footer className={classes.commercialPlanCardFooter}>
        <p className={classes.commercialCustomPriceLabel}>Precio: {priceLabel}</p>
        {showCta ? (
          <a
            className={`${shared.btnPrimary} ${classes.commercialPlanCardCta}`}
            href={buildOperationsTrialRegistrationUrl()}
            data-testid="trial-registration-cta"
            onClick={() => trackMarketingEvent("cta_trial_click", { location: "commercial", planId: offering.planId })}
          >
            Probá gratis
          </a>
        ) : (
          <p className={classes.commercialBillingNote}>El registro de la prueba no está disponible en este momento.</p>
        )}
      </footer>
    </>
  );
}

function PublicPlanCard({
  offering,
  promotion,
  trialRegistrationReady,
}: {
  offering: PublicCommercialPlanOffering;
  promotion: PublicLaunchPromotion | null;
  trialRegistrationReady: boolean;
}) {
  const offerKind = offering.offerKind ?? (offering.planKind === "CUSTOM" ? "CUSTOM" : "STANDARD");
  const isCustom = offerKind === "CUSTOM";
  const isTrial = offerKind === "TRIAL";
  const tier = offering.tiers.length === 1 ? offering.tiers[0] : undefined;
  const price = tier?.priceOptions.length === 1 ? tier.priceOptions[0] : undefined;
  const monthly = !isTrial && !isCustom && tier && price?.billingPeriod === "MONTHLY" && !price.promotional
    ? { tier, price }
    : null;

  return (
    <article
      className={promotion ? `${classes.commercialPlanCard} ${classes["commercialPlanCard--promo-active"]}` : classes.commercialPlanCard}
      aria-labelledby={`plan-${offering.planId}`}
      data-testid="public-plan-card"
      data-plan-kind={offering.planKind}
      data-offer-kind={offerKind}
      data-plan-id={offering.planId}
      data-promo-active={promotion ? "true" : undefined}
    >
      {promotion || monthly ? (
        <>
          {/* Con un solo plan la tarjeta ocupa todo el ancho: primary (izquierda) y secondary (derecha) en desktop. */}
          <div className={classes.planCardPrimary}>
            <PlanCommercialHeader
              offering={offering}
              promotion={promotion}
              monthly={Boolean(monthly)}
            />
            {promotion ? (
              <PromotionPlanOffer promotion={promotion} />
            ) : monthly ? (
              <>
                <p className={classes.planPrice}>
                  <strong>{formatPublicAmount(monthly.price.amount, monthly.price.currency, "code")}</strong> / mes
                </p>
                <p className={classes.commercialBillingNote}>
                  {monthly.price.currency === "USD"
                    ? "Pagás por transferencia en pesos según la cotización vigente."
                    : "Pagás por transferencia bancaria."}
                </p>
                <footer className={classes.commercialPlanCardFooter}>
                  <PlanRegistrationLink offering={offering} tierId={monthly.tier.tierId} priceId={monthly.price.priceId} />
                </footer>
              </>
            ) : null}
          </div>
          <div className={classes.planCardSecondary}>
            {promotion ? (
              <PromotionPlanDetails promotion={promotion} offering={offering} />
            ) : monthly ? (
              <PlanFeatures features={getPlanFeatures(offering, monthly.tier.seatMax)} />
            ) : null}
          </div>
        </>
      ) : (
        <>
          <PlanCommercialHeader
            offering={offering}
            promotion={null}
            monthly={false}
            mode={isTrial ? "trial" : isCustom ? "custom" : "default"}
          />
          {isTrial ? (
            <TrialOfferBody offering={offering} trialRegistrationReady={trialRegistrationReady} />
          ) : isCustom ? (
            <footer className={classes.commercialPlanCardFooter}>
              <p className={classes.commercialCustomPriceLabel}>Precio: A convenir</p>
              <a
                className={`${shared.btnPrimary} ${classes.commercialPlanCardCta}`}
                href="#solicitar-demo"
                data-plan-id={offering.planId}
                onClick={() => {
                  rememberSelectedCommercialPlan(offering.planId);
                  trackMarketingEvent("cta_demo_click", {
                    location: "commercial_custom_plan",
                    planId: offering.planId,
                  });
                }}
              >
                {DEMO_CTA_LABEL}
              </a>
            </footer>
          ) : (
            <div className={classes.commercialPlanCardBody}>
              <div className={classes.commercialTierStack} role="list" aria-label="Escalones disponibles">
                {offering.tiers.map((tier, tierIndex) => (
                  <CommercialTierOfferBlock
                    key={tier.tierId}
                    offering={offering}
                    tier={tier}
                    isFirst={tierIndex === 0}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </article>
  );
}

function CommercialTierOfferBlock({
  offering,
  tier,
  isFirst,
}: {
  offering: Pick<PublicCommercialPlanOffering, "planId">;
  tier: PublicCommercialPlanOffering["tiers"][number];
  isFirst: boolean;
}) {
  const defaultPriceId = tier.priceOptions[0]?.priceId ?? "";
  const [selectedPriceId, setSelectedPriceId] = useState(defaultPriceId);
  const capacity = formatSeatCapacity(tier.seatMin, tier.seatMax);
  const tierTitle = tier.displayName && !tier.displayName.toLowerCase().includes(capacity.toLowerCase())
    ? `${tier.displayName} · ${capacity}`
    : capacity;

  return (
    <div
      className={`${classes.commercialTierOfferBlock} ${isFirst ? classes.commercialTierOfferBlockFirst : ""}`}
      role="listitem"
    >
      <div className={classes.commercialTierOfferContent}>
        <p className={classes.commercialTierOfferTitle}>
          {tierTitle}
        </p>
        <ul className={classes.commercialTierOfferPrices} role="radiogroup" aria-label="Precio y periodicidad">
          {tier.priceOptions.map((price) => {
            const inputId = `price-${offering.planId}-${tier.tierId}-${price.priceId}`;
            return (
              <li key={price.priceId}>
                <label className={classes.commercialPriceOptionLabel} htmlFor={inputId}>
                  <input
                    id={inputId}
                    type="radio"
                    name={`tier-price-${tier.tierId}`}
                    value={price.priceId}
                    checked={selectedPriceId === price.priceId}
                    onChange={() => setSelectedPriceId(price.priceId)}
                  />
                  <span className={classes.commercialPriceVisible}>
                    {formatPublicAmount(price.amount, price.currency)} · {formatPublicBillingPeriod(price.billingPeriod)}
                  </span>
                  {price.promotional ? (
                    <span className={classes.commercialPromoBadge}>{formatPublicPriceKind(price.priceKind)}</span>
                  ) : null}
                </label>
              </li>
            );
          })}
        </ul>
      </div>
      <div className={classes.commercialTierOfferActions}>
        <PlanRegistrationLink offering={offering} tierId={tier.tierId} priceId={selectedPriceId || defaultPriceId} />
      </div>
    </div>
  );
}

function PlanRegistrationLink({
  offering,
  tierId,
  priceId,
}: {
  offering: Pick<PublicCommercialPlanOffering, "planId">;
  tierId: string;
  priceId: string;
}) {
  return (
    <a
      className={`${shared.btnPrimary} ${classes.commercialPlanCardCta}`}
      href={buildOperationsRegistrationUrl({ planId: offering.planId, tierId, priceId })}
      onClick={() => trackMarketingEvent("cta_register_plan_click", {
        location: "commercial_plan",
        planId: offering.planId,
      })}
    >
      Elegir este plan
    </a>
  );
}

function getPlanFeatures(offering: PublicCommercialPlanOffering, seatMax?: number | null) {
  const features = (offering.marketingFeatures ?? []).filter((feature) =>
    !/borrador de referencia|colaboradores/i.test(feature),
  );
  if (!features.length && offering.planCode === "LANZAMIENTO") {
    features.push("Todas las funcionalidades incluidas", "Soporte incluido", "Puesta en marcha guiada");
  }
  if (seatMax === null) {
    features.unshift("Sin límite de colaboradores ni ubicaciones");
  } else if (seatMax !== undefined) {
    features.unshift(formatSeatCapacity(1, seatMax));
  }
  return features;
}

function PromotionPlanOffer({
  promotion,
}: {
  promotion: PublicLaunchPromotion;
}) {
  const promotionCurrencyDisplay =
    promotion.referenceCurrency.trim().toUpperCase() === "ARS" ? "symbol" : "code";
  const monthlyPrice = formatPublicAmount(
    promotion.referenceMonthlyAmount,
    promotion.referenceCurrency,
    promotionCurrencyDisplay,
  );
  const freeMonths = formatFreeMonths(promotion.stages);
  const paidMonths = promotion.stages
    .filter((stage) => stage.stageKind === "PAID_COMMITMENT")
    .reduce((total, stage) => total + stage.periodCount, 0);

  return (
    <>
      <p className={classes.promotionPrice}>
        <strong>{freeMonths ?? `${monthlyPrice} / mes`}</strong>
        {freeMonths && paidMonths > 0 ? <span>después, {monthlyPrice} / mes</span> : null}
      </p>
      <footer className={classes.commercialPlanCardFooter}>
        <a
          className={`${shared.btnPrimary} ${classes.commercialPlanCardCta}`}
          href={promotion.registrationPath}
          onClick={() => trackMarketingEvent("cta_launch_promotion_click", {
            location: "commercial_plan",
            promotionCode: promotion.promotionCode,
          })}
        >
          Elegir este plan
        </a>
        <p className={classes.promotionMicrocopy}>Aplica promo {promotion.displayName}</p>
      </footer>
    </>
  );
}

function PromotionPlanDetails({
  promotion,
  offering,
}: {
  promotion: PublicLaunchPromotion;
  offering: PublicCommercialPlanOffering;
}) {
  const promotionCurrencyDisplay =
    promotion.referenceCurrency.trim().toUpperCase() === "ARS" ? "symbol" : "code";
  const monthlyPrice = formatPublicAmount(
    promotion.referenceMonthlyAmount,
    promotion.referenceCurrency,
    promotionCurrencyDisplay,
  );
  const paidMonths = promotion.stages
    .filter((stage) => stage.stageKind === "PAID_COMMITMENT")
    .reduce((total, stage) => total + stage.periodCount, 0);
  const paidCommitment = `${paidMonths} ${paidMonths === 1 ? "mes pago" : "meses pagos"}`;
  const features = getPlanFeatures(offering, offering.tiers.length === 1 ? offering.tiers[0].seatMax : undefined);

  return (
    <>
            <ol className={classes.promotionStages} aria-label="Etapas de la promoción" role="list">
        {promotion.stages.map((stage, index) => {
          const firstMonth = promotion.stages.slice(0, index)
            .reduce((months, previous) => months + previous.periodCount, 1);
          const lastMonth = firstMonth + stage.periodCount - 1;
          const monthLabel = firstMonth === lastMonth
            ? `Mes ${firstMonth}`
            : `Meses ${firstMonth} ${lastMonth === firstMonth + 1 ? "y" : "a"} ${lastMonth}`;
          let kicker = monthLabel;
          let title = stage.summary;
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
              kicker = `Después · ${stage.periodCount} ${stage.periodCount === 1 ? "mes pago" : "meses pagos"}`;
              title = `${monthlyPrice}/mes`;
              detail = promotion.settlementNote;
              break;
          }
          return (
            <li key={stage.stageOrder}>
              <span className={classes.promotionStageNumber} aria-hidden="true">{index + 1}</span>
              <div>
                <span className={classes.promotionStageKicker}>{kicker.toUpperCase()}</span>
                <strong>{title}</strong>
                {detail ? <p>{detail}</p> : null}
              </div>
            </li>
          );
        })}
      </ol>
      {features.length > 0 ? (
        <div>
          <p className={classes.promotionFeaturesTitle}>DIFERENCIALES</p>
          <PlanFeatures features={features} />
        </div>
      ) : null}
    </>
  );
}
