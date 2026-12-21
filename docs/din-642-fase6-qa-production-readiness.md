# DIN-642 — Fase 6: QA integral y preparación para producción

**Rama:** `feat/din-642-promotion-engine` · **PR:** [#267](https://github.com/nasserElBacha2002/dinamic-localizador/pull/267) contra `main`  
**Estado de campaña:** `ARGENTINA_LAUNCH_2027` **no activada** (sin publicación ni seed en producción).

## Recomendación final

**REQUIERE CORRECCIONES** hasta que `backend-integration` en el commit final quede en verde y se completen las evidencias pendientes (QA visual, rollback SQL en efímero, E2E manual del §3).

## Quality Gate (última observación CI, commit remoto previo a fixes locales fase 6)

| Check | Resultado |
|-------|-----------|
| `backend-quality` | pass |
| `frontend-quality` | pass |
| `docker-validation` | pass |
| `security-sast` | pass |
| `audit-artifacts` | pass |
| `backend-integration` | **fail** (2 suites DIN-642; ver §14) |
| `website-quality` | skipped (path filter) |

Corrección **P1 worker (causa raíz):** `computeNextRecurringPeriodCandidates` ya no salta al “piso” del día de `referenceNow` cuando la suscripción aún no tiene obligaciones ni modo recovery; así el worker evalúa períodos desde el aniversario (ene–abr promoción → skip; **mayo 2027** → obligación ARS). Test fase 4A restaurado: assert estricto `obligationCoversCivilMonth(..., "2027-05")`, sin duplicados en el primer run. `reuseBillingPlan: true` en fase 4 round-2. **Commit final:** `350123e845c7f483ff81c6f789140cf588e363fa` (worker mayo 2027: `c7db92d8c87b162aa0252aabfa607d9902c82f4d`).

**Quality Gate (última ejecución observada):** [run 50884221547](https://github.com/nasserElBacha2002/dinamic-localizador/actions/runs/50884221547) — falló por columna `public_website_enabled` sin migración 202 en efímero billing; corregido en `350123e8`.

**Re-ejecutar Quality Gate** tras push del commit final.

## Matriz de pruebas (resumen)

Leyenda: **E** ejecutado con evidencia · **P** pendiente (entorno / manual) · **S** skip local sin `TEST_DB_*`

| Área | Escenario | Estado | Evidencia |
|------|-----------|--------|-----------|
| Motor | Calendario 15 meses (efímero) | E* | `din-642-fase4a-15-months.integration.test.ts` (CI; ajuste worker) |
| Motor | Adhesión, obligaciones, cancelación | E* | `din-642-fase4-round2.integration.test.ts` |
| Registro público | Idempotencia, tokens, despublicación | E/S | `public-company-registration-promotion.*.test.ts` |
| Finanzas | 12 obligaciones USD 300 → ARS | E* | fase 4A + worker (post-fix) |
| Seguridad | Replay / payload / `publicWebsite` bajo lock | E | unit + integración promoción |
| Admin | Navegación 4B | P | checklist manual §8 |
| Website | Campaña / fallback estándar | E (unit) / P (visual) | `website` tests + build |
| Migraciones 197–203 | Forward + rollback | P | ejecutar en efímero dedicado |
| E2E §3 | Superadmin → cliente 16 pasos | P | guion manual + BD efímera |
| QA visual §13 | 14 capturas 1440/390 | P | requiere stack local + promo efímera |

\*Dependen de SQL efímero en CI (`backend-integration`).

## Hallazgos

| ID | Sev | Descripción | Acción |
|----|-----|-------------|--------|
| H-CI-1 | **P1** | `backend-integration` falló: PK `billing_plans` duplicado (round-2) | `reuseBillingPlan: true` en segundo `seedBase` |
| H-CI-2 | **P1** | Worker recurrente: sin candidatos mayo 2027 (salto al piso del día) | **Corregido** en `billing-financial-recurring-obligation-schedule.ts` + test estricto mayo 2027 |
| H-QA-1 | **P2** | Capturas desktop/mobile no generadas en agente | Responsable QA con `website` preview + app local |
| H-QA-2 | **P2** | Rollback migraciones 197–203 no documentado con log | Job efímero + scripts `database/migrations/rollback/` |
| H-QA-3 | **P3** | `website-quality` skipped en CI | Aceptable para ruleset `develop`; opcional path filter |

## Validación local ejecutada (esta iteración fase 6)

| Comando | Resultado |
|---------|-----------|
| `backend npm run build` | pass |
| `frontend npm run build` | pass |
| `website npm test` + `npm run build` | pass (150 pass, 1 skip; build OK — esta iteración) |
| `billing-financial-recurring-obligation-schedule.test.ts` | pass (7; incl. aniversario sin obligaciones previas) |
| `backend npm test -- public-company-registration-promotion.service.test.ts` | pass (3) |
| `backend npm run test:integration` (local) | **skip** — sin `TEST_DB_HOST` |
| `frontend npm run lint` | 2 errors (reglas React compiler, archivos ajenos a DIN-642 panel) |
| `backend npm run lint` | errors preexistentes en utils (no bloquean `backend-quality` según CI) |

## Checklist operativo de despliegue (sin ejecutar)

1. **Migraciones** en orden `197` … `203` sobre staging; verificar `public_website_enabled = 0` por defecto.
2. **Variables:** `PUBLIC_TRIAL_REGISTRATION_ENABLED`, `PUBLIC_TRIAL_VERIFICATION_BASE_URL`, `PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES`, actor `PUBLIC_REGISTRATION_ACTOR_USER_ID` o superadmin activo.
3. **Catálogo:** plan de lanzamiento (`seed` solo en BD desechable); **no** auto-publicar `ARGENTINA_LAUNCH_2027`.
4. **Promoción:** crear borrador → etapas → política de cancelación **aprobada comercialmente** → publicar (`ACTIVE`) → **luego** `public-website` enabled.
5. **FX:** fuente y cotizaciones según decisión comercial (tests usan cotizaciones simuladas).
6. **Correo:** SMTP/transport verificado antes de habilitar registro promocional.
7. **Smoke post-deploy:** `GET /api/public/commercial/launch-promotion` → `available: false` hasta activación manual; registro trial estándar intacto.
8. **Monitoreo:** logs de registro promocional, adhesiones, worker recurrente, errores `PUBLIC_PROMOTION_*`.
9. **Desactivación:** pausar promoción + `public-website` false; no borrar adhesiones activas.
10. **Rollback app:** revert deploy; **rollback SQL** solo si no hay adhesiones reales (ver rollbacks 202/203).

## Riesgos residuales

- Política de cancelación Argentina 2027 y fuente FX: **pendiente aprobación comercial** (no inferir en código/docs públicos).
- CI `backend-integration` debe ser la prueba de regresión principal del calendario y finanzas promocionales.
- QA visual y E2E administrativo siguen siendo gate humano antes de autorizar campaña.

## Referencias

- Fase 5 integración pública: [din-642-fase5-public-integration.md](./din-642-fase5-public-integration.md)
- Navegación admin 4B: [din-642-fase4b-navigation.md](./din-642-fase4b-navigation.md)
- Artefactos git de revisión: `review/din-642-fase6-qa-*`