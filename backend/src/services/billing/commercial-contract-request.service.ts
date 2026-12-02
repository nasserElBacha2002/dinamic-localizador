import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { getRateLimitStore } from "../../middleware/rate-limit";
import { companyRepository } from "../../repositories/companies/company.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import { normalizeEmail } from "../../utils/password";
import { sendEmail } from "../email.service";
import {
  MARKETING_DEMO_DELIVERY_FAILED_CODE,
  MARKETING_DEMO_DELIVERY_UNCERTAIN_CODE,
  classifyMarketingSmtpResult,
  isDefinitiveMarketingDeliveryError,
} from "../marketing/demo-lead-smtp-outcome";
import { billingPolicyService } from "./billing-policy.service";

const SUCCESS_MESSAGE = "Recibimos tu solicitud de contratación. El equipo comercial va a continuar con tu empresa actual.";

const FAILED_MESSAGE = "No pudimos enviar tu solicitud en este momento. Probá de nuevo en unos minutos.";

const UNCERTAIN_MESSAGE =
  "No pudimos confirmar el envío de tu solicitud. Esperá unos minutos antes de intentar de nuevo.";

export const commercialContractRequestMailer = {
  send: sendEmail,
};

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const dedupKey = (companyId: string, userId: string): string =>
  `commercial-contract:${companyId.toLowerCase()}:${userId.toLowerCase()}`;

async function releaseDedup(key: string): Promise<void> {
  const store = getRateLimitStore();
  if (store.release) {
    await store.release(key);
  }
}

export const commercialContractRequestService = {
  async submit(input: { companyId: string; actorUserId: string; message?: string }): Promise<{
    message: string;
    delivered: boolean;
  }> {
    const policy = await billingPolicyService.getCompanyBillingPolicy(input.companyId);
    if (policy.commercialModality !== "TRIAL" && policy.commercialModality !== "TRIAL_EXPIRED_READ_ONLY") {
      throw new AppError(
        409,
        "COMMERCIAL_CONTRACT_NOT_APPLICABLE",
        "La solicitud de contratación desde la prueba solo está disponible para una prueba activa o vencida.",
      );
    }

    const recipient = env.MARKETING_DEMO_LEAD_TO?.trim();
    if (!recipient) {
      throw new AppError(
        503,
        "MARKETING_DEMO_UNAVAILABLE",
        "El envío de solicitudes no está disponible en este momento. Probá más tarde.",
      );
    }

    const [company, actor] = await Promise.all([
      companyRepository.findById(input.companyId),
      userRepository.findById(input.actorUserId),
    ]);
    if (!company || !actor) {
      throw new AppError(404, "COMMERCIAL_CONTRACT_ACTOR_NOT_FOUND", "No encontramos la empresa o el usuario.");
    }

    const key = dedupKey(input.companyId, input.actorUserId);
    const windowMs = env.MARKETING_DEMO_DEDUP_WINDOW_MINUTES * 60_000;
    const slot = await getRateLimitStore().hit(key, windowMs, 1);
    if (!slot.allowed) {
      throw new AppError(
        409,
        "COMMERCIAL_CONTRACT_DUPLICATE",
        "Ya recibimos una solicitud de contratación reciente para esta empresa.",
      );
    }

    const companyName = company.name;
    const actorName = actor.name;
    const actorEmail = normalizeEmail(actor.email);
    const message = input.message?.trim() ?? "";
    const subject = `Solicitud de contratación — ${companyName.replace(/[\r\n]+/g, " ")}`;
    const text = [
      "Solicitud de contratación desde una empresa en prueba.",
      `Empresa: ${companyName}`,
      `Empresa id: ${company.id}`,
      `Modalidad: ${policy.commercialModality}`,
      `Usuario: ${actorName}`,
      `Usuario id: ${actor.id}`,
      `Email: ${actorEmail}`,
      message ? `Mensaje: ${message}` : "Mensaje: (sin comentario)",
      "No incluye datos de pago.",
    ].join("\n");
    const html = `<p>Solicitud de contratación desde una empresa en prueba.</p>
<ul>
<li>Empresa: ${escapeHtml(companyName)}</li>
<li>Empresa id: ${escapeHtml(company.id)}</li>
<li>Modalidad: ${escapeHtml(policy.commercialModality)}</li>
<li>Usuario: ${escapeHtml(actorName)}</li>
<li>Usuario id: ${escapeHtml(actor.id)}</li>
<li>Email: ${escapeHtml(actorEmail)}</li>
<li>Mensaje: ${escapeHtml(message || "(sin comentario)")}</li>
</ul>
<p>No incluye datos de pago. La conversión se gestiona desde la administración comercial.</p>`;

    try {
      let result;
      try {
        result = await commercialContractRequestMailer.send({
          to: normalizeEmail(recipient),
          subject,
          text,
          html,
        });
      } catch (error) {
        console.error("[commercial-contract] smtp transport error", {
          code: "COMMERCIAL_CONTRACT_SMTP_THROW",
          companyId: company.id,
        });
        void error;
        throw new AppError(503, MARKETING_DEMO_DELIVERY_UNCERTAIN_CODE, UNCERTAIN_MESSAGE);
      }

      const outcome = classifyMarketingSmtpResult(result);
      if (outcome.kind === "accepted") {
        return { message: SUCCESS_MESSAGE, delivered: true };
      }
      throw new AppError(502, MARKETING_DEMO_DELIVERY_FAILED_CODE, FAILED_MESSAGE);
    } catch (error) {
      if (error instanceof AppError && isDefinitiveMarketingDeliveryError(error.code)) {
        await releaseDedup(key);
      }
      throw error;
    }
  },
};
