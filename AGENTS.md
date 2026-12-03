# Agentes

La convención de servicios del backend está en [backend/AGENTS.md](backend/AGENTS.md). Este archivo dice cómo correr tests sin disparar la integración SQL en cada iteración.

## Iteración

En la raíz, `npm test` es el comando por defecto para devs y agentes. Compara el árbol contra el ancestro más cercano entre `main` y `develop` (commits de la rama, staged, unstaged y untracked) y corre solo unitarios del área tocada.

No corre `*.integration.test.ts`. Esa suite son 173 archivos contra SQL Server (el conteo estático de `test(` / `it(` da unos 900 casos). Queda en `npm run test:integration` y en `npm run test:all`.

Si no hay archivos cambiados, `npm test` no ejecuta suites y termina en cero. Para la unidad completa de los tres paquetes: `npm run test:unit`.

| Script | Cuándo |
|--------|--------|
| `npm test` | Cada iteración. Unidad del área tocada. |
| `npm run test:unit` | Unidad completa de backend, frontend y website, sin SQL. |
| `npm run test:integration` | Integración SQL completa. CI y, si hace falta, justo antes del merge. |
| `npm run test:all` | `test:unit` y después `test:integration`. |

`cd backend && npm test` sin argumentos no es el atajo rápido: es la suite unitaria completa del backend, la misma que corre el job `backend-quality`. Para un archivo:

```bash
cd backend && npm test -- src/services/attendance/manual-attendance.service.test.ts
```

Equivalente con el runner de Node (no hay Vitest en este repo):

```bash
cd backend && npx tsx --import ./src/test-helpers/preload-test-env.ts --test --test-concurrency=1 --test-force-exit src/services/attendance/manual-attendance.service.test.ts
```

Frontend y website aceptan el mismo patrón. Sin argumentos corren toda la suite del paquete, que es lo que usa CI:

```bash
cd frontend && npm test -- src/pages/SomePage.test.tsx
cd website && npm test -- src/pages/LandingPage.test.tsx
```

Un solo archivo de integración, con `TEST_DB_*` y SQL desechable:

```bash
cd backend && npm run test:integration -- src/services/attendance/manual-attendance.integration.test.ts
```

Sin argumentos, `test:integration` corre todos los `*.integration.test.ts`. No lo uses en cada iteración.

`npm test -- ruta` en la raíz también acota por esos paths, sin mirar git. `npm test -- --dry-run` muestra el plan y no ejecuta.

Qué cuenta como área:

- Un `.ts` de `backend/src/` corre los `*.test.ts` unitarios del mismo directorio. Los `*.integration.test.ts` de al lado no entran.
- `database/` corre los unitarios de `backend/src/database/`.
- `frontend/src/` y `website/src/` corren los tests del mismo directorio, incluidos los pocos `*.integration.test.ts` del website que no usan SQL.
- `backend/src/test-helpers/`, `backend/src/config/`, `backend/scripts/` o el `package.json` del paquete corren la unidad completa de ese paquete.
- `package.json` o `package-lock.json` de la raíz, `scripts/**` o `.github/workflows/**` corren la unidad de los tres paquetes, y en CI disparan todos los jobs. Siguen sin correr la integración en el `npm test` local.

## CI

Los workflows de deploy no cambian. El filtro está en `quality-gate.yml` y `pr-validation.yml` (`dorny/paths-filter`).

No hay app mobile. Las áreas son backend, frontend, website, database, scripts compartidos y workflows.

| Job | Corre cuando cambian | Si no hay match |
|-----|----------------------|-----------------|
| `changes` | Siempre. Solo calcula paths. | No aplica. |
| `backend-quality` | `backend/**`, `database/**`, o compartido | El job igual termina en éxito, sin typecheck ni tests. |
| `frontend-quality` | `frontend/**` o compartido | Igual: éxito sin lint, build ni tests. |
| `website-quality` | `website/**` o compartido | El job se saltea. No es un check requerido. |
| `backend-integration` | `backend/**`, `database/**`, o compartido | Se saltea. Sigue siendo `npm run test:integration` sin argumentos cuando corre. |
| `audit-artifacts` | backend, frontend, website, database, `scripts/**`, `audit/**` o compartido, y los quality que correspondan en verde | Se saltea. |
| `docker-validation` | Compose, `.env.example`, Dockerfiles, nginx de las imágenes, `.github/workflows/**` | El job igual termina en éxito, sin `docker compose config`. |

Compartido, y por eso dispara todo lo de arriba que mira `shared`: `package.json`, `package-lock.json`, `scripts/**`, `.github/workflows/**`.

`backend-quality` ejecuta `npm test` dentro de `backend/` (unidad completa, no el selector de la raíz). `frontend-quality` y `website-quality` hacen lo mismo en su paquete. `backend-integration` ejecuta la integración completa.

### Checks requeridos

El ruleset `develop` (id 18313058) exige estos checks de GitHub Actions:

- `docker-validation`
- `backend-quality`
- `frontend-quality`

No exige `website-quality`, `backend-integration`, `audit-artifacts` ni `changes`.

Esos tres nombres no se saltean: si el path no corresponde, el job publica éxito. Un check requerido en estado skipped queda pending y bloquea el merge a `develop`.

El ruleset `main` (id 18178427) no exige status checks. Pide PR, prohíbe force-push y borrar la rama.

Los workflows de deploy siguen con sus propios `paths` y no son checks de esos rulesets.
