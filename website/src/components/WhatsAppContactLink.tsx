import {
  WHATSAPP_CONTACT_LABEL,
  WHATSAPP_CONTACT_URL,
  type WhatsAppContactLocation,
} from "../content/whatsapp-contact";

export function WhatsAppContactLink({ location, className }: {
  location: WhatsAppContactLocation;
  className?: string;
}) {
  return (
    <a
      className={className}
      href={WHATSAPP_CONTACT_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-whatsapp-contact={location}
    >
      {WHATSAPP_CONTACT_LABEL}
    </a>
  );
}
