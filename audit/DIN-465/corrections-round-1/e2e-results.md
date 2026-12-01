# E2E results (CR-03)

| Harness | Status | Notes |
|---------|--------|-------|
| `validate-public-registration-e2e.ts` | **NOT_EXECUTED** | Requires live DB session; not invoked in Round 1 |
| Public checkout integration | **PASS (in suite)** | Covered by companies/billing ephemeral + HTTP tests in 909 run |
| Browser `/registro` | **NOT_EXECUTED** | No Playwright/Cypress project in repo |

Pending: run e2e script after `npm run test:integration` provisioning or add CI job.