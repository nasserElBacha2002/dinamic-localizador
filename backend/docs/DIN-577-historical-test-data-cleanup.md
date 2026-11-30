# DIN-577 — Limpieza de datos históricos de tests

## Causa

Antes de DIN-462 (PR #188), `preload-test-env.ts` cargaba `backend/.env` y el guard exigía `DB_NAME=dinamic_attendance`. Las suites de integración escribían empresas fixture en la base de desarrollo (`Billing Policy Co …`, `Billing Sub Co …`, `Seat Quota Co …`, `Exemption Repo Co …`, `Cat Co A/B …`, `Default LZ Co …`, `Zones Corr …`, `LZ Conc A/B …`, `Integration Test Co …`, `Backfill Co …`, dueños `@test.local` / `@integration.test`).

DIN-462 aisló las corridas nuevas en `din_test_<uuid>`. DIN-503 no barrió esas filas ni cerró el guard: `connection.ts` solo lo aplicaba con `RUN_DB_INTEGRATION_TESTS=true`, y si la sesión no era efímera `describeDatabaseIntegration` saltaba la suite. Los scripts existentes solo cubrían `Integration Test Co%` y `Backfill Co%`.

## Qué cambió

- `backend/.env.test.example` y el servicio `sqlserver-test` de `docker-compose.yml` (perfil `integration-test`, puerto host `1436`, volumen desechable). La base efímera `din_test_<uuid>` se mantiene.
- `npm run test:integration` aborta si falta `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER` o `TEST_DB_PASSWORD`. No salta suites.
- Con `NODE_ENV=test` o el runner de tests activo, `connection.ts` rechaza cualquier base que no sea `din_test_<uuid>` o `din406_bce_<dígitos>`. `dinamic_attendance`, `master`, `msdb`, `tempdb` y `model` quedan bloqueadas.
- Las suites de billing cierran fixtures en `try/finally` y un barrido por prefijo corre al final. Después de la corrida, el runner falla si queda alguna empresa fixture.
- Un test estático exige que toda empresa creada por un test de integración use un prefijo de ese barrido.

## Script de limpieza

Desde `backend/`, contra el `DB_*` de `backend/.env` (la base de desarrollo, no la efímera):

```bash
npm run cleanup:historical-test-data
npm run cleanup:historical-test-data -- --execute
```

Sin flags es dry-run: imprime servidor, nombre de base, conteo por prefijo, ids y nombres. Marca como sospechosa una empresa con un miembro o invitación de un dominio real, y no la borra. También cuenta como fixture `phase2.reviewer.<uuid>@example.com` y los otros locales `phase2.*` que crea el test de fase 2, siempre con UUID en `example.com`. Una empresa cuyo nombre es exactamente el que genera el test (`Phase1Tenant <dígitos>-<6 base36>`, igual para `Phase2Audit`) y no tiene miembros ni invitaciones se puede borrar.

`--execute` borra, con `deleteCompanyCascade`, las empresas que sí califican, sus invitaciones y membresías, los usuarios `@test.local` / `@integration.test` que no quedan en otra empresa, y los planes `COMM-*` que ya no tienen suscripción ni términos. Cada empresa va en su propia transacción: un error se registra y la corrida sigue. Si una empresa fixture tiene una exención permanente abierta (`is_permanent = 1` y `expires_at` nulo), el dry-run lo cuenta y `--execute` la salta (`skipped permanent exemption`) sin desactivar el trigger. Rechaza `din_test_*`, `din406_bce_*`, `master` y `NODE_ENV=production`.

Para borrar también esas empresas fixture hace falta el OK explícito de Nasser y el flag, que desactiva `TR_billing_company_exemptions_immutable` solo el tiempo de borrar las exenciones de esa empresa y lo vuelve a habilitar en un `finally`:

```bash
npm run cleanup:historical-test-data -- --execute --include-permanent-exemption-fixtures
```

El flag no toca empresas protegidas (`PROTECTED_STRATEGIC_COMPANY_EXEMPTIONS`) ni empresas que no son fixture. Al final se comprueba que el trigger quedó habilitado.

Correr `--execute` contra una base real exige un backup previo y la aprobación de Nasser. El script no reemplaza ese backup.
