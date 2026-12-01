# Acceptance matrix — Round 1

| Criterion | Status | Evidence |
|-----------|--------|----------|
| SQL Server real | **PASS** | sql-integration-run.log 909/909 |
| Concurrency scenarios | **PARTIAL** | extended + concurrency + policy integration tests in suite; see concurrency-tests.log |
| Migration 175 rollback/redo | **PASS** | migration-175-commercial-seat-quota.integration.test.ts |
| Full upgrade ladder 1–8 | **PARTIAL** | phase3-clean-migration-runner + billing migrations in suite; pre-406 dedicated DB not rebuilt |
| Operational regression | **PARTIAL** | din-465-operational-regression.integration.test.ts + full integration |
| Permissions / SQL | **PARTIAL** | billing-commercial-catalog.ephemeral.integration.test.ts + seat HTTP unit tests |
| Checkout conflict UX | **PASS** | CR-05 code + checkout-flow tests |
| Full diff from BASE | **PASS** | full-diff-from-original-base.txt |
| E2E browser | **NOT_EXECUTED** | validate-public-registration-e2e.ts not run (requires provisioned session) |
| Backend lint | **PASS exit 0** | 45 pre-existing errors (unchanged vs initial audit) |

**Overall:** INTEGRATION_VALIDATED not assigned — E2E browser + explicit pre-406 upgrade lab remain.