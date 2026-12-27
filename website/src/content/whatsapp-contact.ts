export const WHATSAPP_CONTACT_URL = "https://wa.me/541139526563";
export const WHATSAPP_CONTACT_PHONE_DISPLAY = "+54 11 3952-6563";
export const WHATSAPP_CONTACT_LABEL = `WhatsApp ${WHATSAPP_CONTACT_PHONE_DISPLAY}`;
export const WHATSAPP_DEMO_CTA_LABEL = "Escribir por WhatsApp";

export type WhatsAppContactLocation = "hero" | "contact" | "footer";

export function whatsappContactLinkHtml(location: WhatsAppContactLocation): string {
  return `<a href="${WHATSAPP_CONTACT_URL}" target="_blank" rel="noopener noreferrer" data-whatsapp-contact="${location}">${WHATSAPP_CONTACT_LABEL}</a>`;
}
