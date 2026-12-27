import {
  WHATSAPP_CONTACT_LABEL,
  WHATSAPP_CONTACT_PHONE_DISPLAY,
  WHATSAPP_CONTACT_URL,
  WHATSAPP_DEMO_CTA_LABEL,
  type WhatsAppContactLocation,
} from "../content/whatsapp-contact";
import { WhatsAppIcon } from "./WhatsAppIcon";
import waClasses from "./whatsapp-contact-link.module.css";

export type WhatsAppContactVariant = "text" | "heroPill" | "demoFull";

export function WhatsAppContactLink({
  location,
  className,
  variant = "text",
}: {
  location: WhatsAppContactLocation;
  className?: string;
  variant?: WhatsAppContactVariant;
}) {
  const linkProps = {
    href: WHATSAPP_CONTACT_URL,
    target: "_blank" as const,
    rel: "noopener noreferrer",
    "data-whatsapp-contact": location,
  };

  if (variant === "heroPill") {
    return (
      <a
        {...linkProps}
        className={[waClasses.heroPill, className].filter(Boolean).join(" ")}
        aria-label={WHATSAPP_CONTACT_LABEL}
      >
        <WhatsAppIcon className={waClasses.heroIcon} />
        <span>WhatsApp</span>
        <span className={waClasses.heroSep} aria-hidden="true">
          ·
        </span>
        <span className={waClasses.heroPhone}>{WHATSAPP_CONTACT_PHONE_DISPLAY}</span>
      </a>
    );
  }

  if (variant === "demoFull") {
    return (
      <a
        {...linkProps}
        className={[waClasses.demoFull, className].filter(Boolean).join(" ")}
        aria-label={`${WHATSAPP_DEMO_CTA_LABEL} ${WHATSAPP_CONTACT_PHONE_DISPLAY}`}
      >
        <span className={waClasses.demoFullLead}>
          <WhatsAppIcon className={waClasses.demoIcon} />
          <span>{WHATSAPP_DEMO_CTA_LABEL}</span>
        </span>
        <span className={waClasses.demoSep} aria-hidden="true">
          ·
        </span>
        <span className={`${waClasses.demoFullPhone} ${waClasses.heroPhone}`}>
          {WHATSAPP_CONTACT_PHONE_DISPLAY}
        </span>
      </a>
    );
  }

  return (
    <a {...linkProps} className={[waClasses.textLink, className].filter(Boolean).join(" ")}>
      {WHATSAPP_CONTACT_LABEL}
    </a>
  );
}

export function WhatsAppDemoDivider() {
  return <p className={waClasses.demoDivider}>¿Preferís escribirnos directo?</p>;
}