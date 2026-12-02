# DIN-584 Fase 2D — Implementation report

**Status:** `IMPLEMENTED_WITH_WARNINGS`

## Summary

- Se unificó la comparación de idempotencia en `tryReplayPaidTrialConversion`: validación contractual completa vía `assertExistingTermMatchesSnapshot`, plan/tier de suscripción, y **no replay** si existe suscripción con clave admin pero falta el término contractual.
- Backend: workspace comercial tenant (`GET /companies/:companyId/commercial-workspace`), recordatorios de trial (migración 185, job con dry-run por defecto).
- Frontend/website (2D): administración comercial de alta/modalidades, registro trial autónomo, banner de trial en app, landing con CTA «Probá gratis 15 días» condicionado a disponibilidad pública.

## Files changed (high level)

| Area | Change |
|------|--------|
| `backend/src/utils/billing/trial-paid-conversion-idempotency.ts` | Comparación contractual completa |
| `backend/src/services/billing/commercial-workspace.service.ts` | Workspace trial para UI |
| `backend/src/services/billing/commercial-trial-reminder.*` | Recordatorios before/on expiry |
| `database/migrations/185_*` | Ledger idempotente de envíos |
| `frontend/src/pages/platform/*`, `billing/*` | Onboarding y modalidades admin |
| `frontend/src/pages/registration/TrialCompanyRegistrationPage.tsx` | Registro autónomo |
| `website/src/sections/HeroSection.tsx`, `CommercialSection.tsx` | CTA trial |

## Behavior changes

- Platform admin: crear empresas con modalidad (trial, estándar, custom, exenciones), extender/convertir trial, otorgar/revocar exenciones.
- Landing: CTA de prueba gratuita solo si el backend reporta registro trial disponible; sin tarjeta de crédito.
- App: banner de trial con cupos/días; modo solo lectura al vencer (alineado a backend).
- Job de recordatorios: habilitable por env; **dry-run por defecto** (no SMTP real).

## Database/migration changes

- `185_billing_trial_reminder_deliveries.sql` + rollback.

## API/contract changes

- `GET /api/companies/:companyId/commercial-workspace` (permiso `company:read`).
- Sin cambios breaking en APIs platform billing existentes.

## Tests

| Command | Result |
|---------|--------|
| `backend` `npx tsx --test trial-paid-conversion-idempotency.test.ts commercial-trial-reminder.service.test.ts billing-trial-contract.test.ts` | **pass** (5) |
| `backend` `din-584-backend-corrections-round-4.integration.test.ts` | **skip/fail** — sin DB de integración configurada en este entorno |
| `frontend` targeted CommercialTrial/TrialRegistration/modality/platform-commercial (4 files) | **pass** (8) |
| `frontend` `npm run build` | **pass** |
| `website` `npm run build` | **pass** |
| Full frontend/backend suites | **not run** (per spec — delegar a CI) |

## Validation

- `backend npm run build` → pass
- `frontend npm run build` → pass
- `website npm run build` → pass

## Adversarial review (P0 / P1)

**P0**

- Recordatorios requieren **migración 185** aplicada antes de habilitar worker; sin tabla el job fallará al insertar.
- `PUBLIC_TRIAL_REGISTRATION_ENABLED` sigue en false por defecto: CTA landing visible solo si readiness backend lo permite (correcto para no activar prod).

**P1**

- Job de recordatorios envía a **un** correo por owner activo; empresas multi-owner podrían no notificar a todos.
- Registro trial depende de `EMAIL_TRANSPORT`; en `disabled`/`console` el flujo de verificación ya existía — sin cambio de contrato.
- Suite website DIN-583 editorial puede fallar preexistente; no revalidada en esta fase.
- Capturas de pantalla no generadas automáticamente en este entorno (ver `delivery/DIN-584-phase-2D/screenshots/README.txt`).

## Risks / follow-ups

- Habilitar `BILLING_TRIAL_REMINDER_WORKER_ENABLED` solo tras migración y revisar `BILLING_TRIAL_REMINDER_DRY_RUN=false` en prod con SMTP.
- Ejecutar Round 4 integración en CI con SQL Server efímero.
- QA visual desktop/móvil de `/registro/prueba-gratis`, landing y banner en app.