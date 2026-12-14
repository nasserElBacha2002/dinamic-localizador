import { useState } from "react";
import { trackMarketingEvent } from "../analytics/marketing-events";
import { DEMO_CTA_LABEL, COMMERCIAL_SECTION } from "../content/landing-content";
import { buildOperationsRegistrationUrl, buildOperationsTrialRegistrationUrl } from "../config/operations-app-url";
import type { usePublicCommercialCatalog } from "../hooks/usePublicCommercialCatalog";
import { usePublicTrialRegistration } from "../hooks/usePublicTrialRegistration";
import { rememberSelectedCommercialPlan } from "../content/selected-commercial-plan";
import { useInView } from "../hooks/useInView";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import type { PublicCommercialPlanOffering } from "../types/public-commercial-catalog";
import shared from "../styles/landing-shared.module.css";
import {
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

export function CommercialSection({ catalogQuery }: { catalogQuery: ReturnType<typeof usePublicCommercialCatalog> }) {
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

        <div className={classes.commercialPlansGrid}>
          {catalogQuery.isLoading ? (
            <article className={classes.commercialPlanCard} data-testid="public-plans-loading">
              <TextFallback message="Cargando planes disponibles…" />
            </article>
          ) : null}

          {!catalogQuery.isLoading && (catalogQuery.isError || !catalogQuery.enabled) ? (
            <article className={classes.commercialPlanCard} data-testid="public-plans-unavailable">
              <TextFallback message="Los planes no están disponibles en este momento. Podés solicitar una propuesta comercial." />
            </article>
          ) : null}

          {!catalogQuery.isLoading && !catalogQuery.isError && catalogQuery.data?.plans.length === 0 ? (
            <article className={classes.commercialPlanCard} data-testid="public-plans-empty">
              <TextFallback message="Por el momento no hay ofertas públicas. Contactanos para una propuesta." />
            </article>
          ) : null}

          {catalogQuery.data?.plans.map((offering, index) => (
            <PublicPlanCard
              key={offering.planId}
              offering={offering}
              animationIndex={index}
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

function PlanCommercialHeader({
  offering,
  mode = "default",
}: {
  offering: PublicCommercialPlanOffering;
  mode?: "default" | "trial" | "custom";
}) {
  const isTrial = mode === "trial";
  const badgeLabel = offering.marketingBadge?.trim() || formatPublicPlanKindBadge(offering.planKind);
  const briefDescription =
    mode === "default"
      ? offering.marketingDescription?.trim() || offering.description?.trim() || null
      : null;
  const features = (offering.marketingFeatures ?? []).filter((feature) => {
    if (isTrial) {
      return false;
    }
    if (mode === "custom" && /precio a convenir/i.test(feature)) {
      return false;
    }
    return true;
  });

  return (
    <header className={classes.commercialPlanCardHeader}>
      {!isTrial ? <span className={classes.commercialPlanKindBadge}>{badgeLabel}</span> : null}
      <h3 id={`plan-${offering.planId}`} className={classes.commercialPlanName}>
        {isTrial ? "Prueba gratis" : offering.displayName}
      </h3>
      {!isTrial && offering.marketingDrive?.trim() ? (
        <p className={classes.commercialPlanDrive}>{offering.marketingDrive.trim()}</p>
      ) : null}
      {briefDescription ? (
        <p className={classes.commercialBillingNote}>{briefDescription}</p>
      ) : null}
      {features.length > 0 ? (
        <div className={classes.commercialPlanIncludes}>
          <p className={classes.commercialPlanIncludesTitle}>Incluye</p>
          <ul className={classes.commercialPlanIncludesList}>
            {features.map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </header>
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
  const includeLines = limits
    ? [
        ...(limits.durationDays > 0 ? [`${limits.durationDays} días de prueba gratis`] : []),
        `Hasta ${limits.seatMax} colaboradores`,
        `Hasta ${limits.locationMax} ubicaciones operativas`,
        `Hasta ${limits.whatsappDailyTurns} conversaciones de WhatsApp por día (${limits.whatsappWeeklyTurns} por semana)`,
        `Hasta ${limits.whatsappDailyOutbounds} mensajes de WhatsApp enviados por día (${limits.whatsappWeeklyOutbounds} por semana)`,
      ]
    : [];
  const trialIncludesFallback =
    "Probá Dinamic Operations sin costo, con colaboradores, ubicaciones y WhatsApp incluidos.";
  const priceLabel = price ? formatPublicAmount(price.amount, price.currency) : "US$ 0";

  return (
    <>
      {limits && includeLines.length > 0 ? (
        <div className={classes.commercialPlanIncludes}>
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
  animationIndex,
  trialRegistrationReady,
}: {
  offering: PublicCommercialPlanOffering;
  animationIndex: number;
  trialRegistrationReady: boolean;
}) {
  const offerKind = offering.offerKind ?? (offering.planKind === "CUSTOM" ? "CUSTOM" : "STANDARD");
  const isCustom = offerKind === "CUSTOM";
  const isTrial = offerKind === "TRIAL";

  return (
    <article
      className={classes.commercialPlanCard}
      aria-labelledby={`plan-${offering.planId}`}
      data-testid="public-plan-card"
      data-plan-kind={offering.planKind}
      data-offer-kind={offerKind}
      data-plan-id={offering.planId}
      style={{ animationDelay: `${0.12 + animationIndex * 0.08}s` }}
    >
      <PlanCommercialHeader
        offering={offering}
        mode={isTrial ? "trial" : isCustom ? "custom" : "default"}
      />

      {isTrial ? (
        <TrialOfferBody offering={offering} trialRegistrationReady={trialRegistrationReady} />
      ) : isCustom ? (
        <>
          <div className={classes.commercialPlanCardGrow} aria-hidden="true" />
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
        </>
      ) : (
        <>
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

  return (
    <div
      className={`${classes.commercialTierOfferBlock} ${isFirst ? classes.commercialTierOfferBlockFirst : ""}`}
      role="listitem"
    >
      <div className={classes.commercialTierOfferContent}>
        <p className={classes.commercialTierOfferTitle}>
          {tier.displayName} · {formatSeatCapacity(tier.seatMin, tier.seatMax)}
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
        <a
          className={`${shared.btnPrimary} ${classes.commercialPlanCardCta}`}
          href={buildOperationsRegistrationUrl({
            planId: offering.planId,
            tierId: tier.tierId,
            priceId: selectedPriceId || defaultPriceId,
          })}
          onClick={() =>
            trackMarketingEvent("cta_register_plan_click", {
              location: "commercial_plan",
              planId: offering.planId,
            })
          }
        >
          Elegir este plan
        </a>
      </div>
    </div>
  );
}