# DIN-642 — Fase 5: integración pública Argentina 2027

## Resumen

La campaña se consume desde el motor de promociones existente. El sitio público (`website/`), el registro (`/registro/promocion`) y la administración (`PATCH …/public-website`) **no** activan ni publican la promoción por sí solos: requieren promoción **ACTIVE**, ventana de adhesión vigente, política de cancelación aprobada (no `UNDEFINED`) y `public_website_enabled = 1` explícito. El CTA en marketing solo se muestra si además el registro de prueba está operativo (`usePublicTrialRegistration`), para garantizar que el canal de registro público funciona.

## API pública

| Endpoint | Uso |
|----------|-----|
| `GET /api/public/commercial/launch-promotion` | Landing y página `/lanzamiento-argentina-2027/`: oferta autorizada o `{ available: false }` |
| `GET /api/public/commercial/promotion-registration/offer?promotionCode=` | Oferta server-side para el formulario |
| `POST /api/public/commercial/promotion-registration-requests` | Alta pendiente de verificación (idempotencia por `registrationRequestKey` antes de revalidar el motor) |
| `GET …/promotion-registration/verify-context` | Bootstrap de verificación (expiración de token + replay de activados dentro de `PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES`) |
| `POST …/promotion-registration-requests/verify` | Provisiona empresa, suscripción y adhesión (`COMMERCIAL_PROMOTION`) |

## Flujo de registro y adhesión

```mermaid
sequenceDiagram
  participant Web as website/landing
  participant API as API pública
  participant Motor as Motor promociones
  participant Reg as Registro email
  participant Portal as Plan y facturación

  Web->>API: GET launch-promotion
  API->>Motor: ACTIVE + public_website + ventana + cancelación
  Motor-->>Web: etapas (API), precio USD, CTA /registro/promocion
  Web->>Reg: Solicitud con promotionCode (+ CUIT opcional)
  Reg->>API: submit (idempotencia; motor solo en solicitud nueva)
  API-->>Reg: PENDING_EMAIL_VERIFICATION
  Reg->>API: verify-context / verify + contraseña
  API->>Motor: assertAdhesionProvisionEligible (requirePublicWebsite) + createAdhesion
  API-->>Reg: ACTIVATED (replay idempotente post-provisión)
  Portal->>Motor: adhesión / aceptación fase 3–4
```

## Transacciones y elegibilidad (revisión ronda 3)

- `assertAdhesionProvisionEligibleInTransaction`: lee la promoción sin `UPDLOCK` previo; en verificación exige `requirePublicWebsite: true` para nuevas adhesiones; las reactivaciones idempotentes omiten re-provisión vía `trial_provisioned_at` y replay de token consumido.
- `createAdhesion` usa `enlistedTransaction` y el orden canónico de bloqueos comerciales (empresa → promoción catálogo).
- Clave de adhesión: `derivePromotionAdhesionIdempotencyKey('promo-reg', [registrationRequestKey])` (límite 128 del motor).

## Tokens y solicitudes pendientes

- Pendiente: `status = PENDING_EMAIL_VERIFICATION` y sin `trial_provisioned_at`.
- Activada: `trial_provisioned_at` + `company_id`; replay acotado por `PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES` en `verify`, `verify-context` y reenvío (no lista pendientes por email si el token expiró).
- Los tokens no se registran en analytics (`trackMarketingEvent` filtra PII); el código de campaña sí puede enviarse como `promotion_code` en GA4.

## Base de datos

- `202_billing_commercial_promotion_public_website.sql` — `public_website_enabled` (default 0).
- `203_company_registration_commercial_promotion_flow.sql` — flujo `COMMERCIAL_PROMOTION`.

## Administración

1. Catálogo → Promociones: crear/editar (plantilla Argentina 2027 **sin** preseleccionar política de cancelación).
2. Publicar cuando corresponda.
3. **Sitio web público**: columna “estado efectivo” (ACTIVE + flag) vs visibilidad configurada; habilitar vía modal con validación server-side (`assertPromotionConditionsAcceptable`) y auditoría `DRAFT_UPDATED` con `payloadJson.auditKind = PUBLIC_WEBSITE`.

## Marketing (`website/`)

- `LaunchOfferHero` / `PublicLaunchOfferSlot`: datos desde `GET launch-promotion` (sin duplicar etapas en copy estático).
- CTA dispara `cta_launch_promotion_click` en GA4.
- Rutas: home, `/software-empresas-limpieza/`; `/lanzamiento-argentina-2027/` redirige con 302 a `/#planes` (nginx del website).
- FAQ + JSON-LD (15 ítems): diferencia prueba estándar 15 días vs adhesión Argentina 2027.

## Pruebas

- Unitarios/HTTP: servicios públicos, rutas, marketing-events, rutas de marketing.
- Integración SQL efímera: `public-company-registration-promotion.integration.test.ts` (submit/verify, despublicación entre submit y verify, tokens vencidos, auditoría `PUBLIC_WEBSITE`, idempotencia de submit).
- Ejecutar en CI/local con `TEST_DB_*` y `INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED=true`.

## Operación

No hay seed ni migración que active `ARGENTINA_LAUNCH_2027`. No deployar ni encender campaña en producción desde esta fase.

## Portal cliente

`CompanyFinancialPortalPromotionSection` (fases 3–4). El registro promocional no registra aceptación contractual implícita.