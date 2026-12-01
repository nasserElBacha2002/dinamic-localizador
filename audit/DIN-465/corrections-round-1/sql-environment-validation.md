# SQL environment validation (CR-01)

| Check | Result |
|-------|--------|
| Docker daemon | **RUNNING** |
| Container | `dinamic-attendance-sqlserver-test` (disposable image, port **1436**) |
| `@@SERVERNAME` | `7fa23c3eba1e` (matches `TEST_SQL_ALLOWED_SERVER_NAME`) |
| Prod `dinamic-attendance-sqlserver` (1435) | **Not used** for tests |
| `backend/.env.test` | Created from `.env.test.example` (gitignored; not in ZIP) |
| Ephemeral DB pattern | `din_test_<uuid>` provisioned by integration orchestrator |
| Teardown | Database destroyed after suite (`teardown OK` in log) |

Commands:

```bash
docker run -d --name dinamic-attendance-sqlserver-test \
  -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD='***' -p 1436:1433 \
  mcr.microsoft.com/mssql/server:2022-latest

cd backend && set -a && source .env.test && set +a && npm run test:integration
```

See `sql-integration-run.log` (909 tests, 0 fail).