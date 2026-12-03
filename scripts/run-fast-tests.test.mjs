import assert from "node:assert/strict";
import { test } from "node:test";
import { discoverInventory, planCommands, selectFastTests } from "./run-fast-tests.mjs";

const inventory = {
  backendUnit: [
    "backend/src/services/attendance/manual-attendance.service.test.ts",
    "backend/src/services/attendance/attendance-reminder.service.test.ts",
    "backend/src/database/bot-session-absence-kind-migration.test.ts",
    "backend/src/test-helpers/integration-test.gating.test.ts",
  ],
  frontendUnit: ["frontend/src/pages/Home.test.tsx"],
  websiteUnit: [
    "website/src/pages/LandingPage.test.tsx",
    "website/src/seo/cleaning-landing-http.integration.test.ts",
  ],
};

test("un cambio de servicio corre los unitarios del directorio y no la integración SQL", () => {
  const selection = selectFastTests(
    ["backend/src/services/attendance/manual-attendance.service.ts"],
    inventory,
  );
  assert.equal(selection.backend.mode, "files");
  assert.deepEqual(selection.backend.files, [
    "backend/src/services/attendance/attendance-reminder.service.test.ts",
    "backend/src/services/attendance/manual-attendance.service.test.ts",
  ]);
  assert.equal(selection.frontend.mode, "skip");
  assert.equal(selection.website.mode, "skip");
  const commands = planCommands(selection);
  assert.equal(commands.length, 1);
  assert.deepEqual(commands[0], {
    prefix: "backend",
    npmArgs: [
      "test",
      "--",
      "src/services/attendance/attendance-reminder.service.test.ts",
      "src/services/attendance/manual-attendance.service.test.ts",
    ],
  });
  assert.equal(JSON.stringify(commands).includes("test:integration"), false);
});

test("editar solo el test de integración no lo ejecuta en la suite rápida", () => {
  const selection = selectFastTests(
    ["backend/src/services/attendance/manual-attendance.integration.test.ts"],
    inventory,
  );
  assert.equal(selection.backend.mode, "files");
  assert.equal(
    selection.backend.files.some((file) => file.endsWith(".integration.test.ts")),
    false,
  );
  assert.match(selection.notes.join("\n"), /integración SQL/);
});

test("website solo no arrastra backend ni frontend", () => {
  const selection = selectFastTests(["website/src/pages/LandingPage.tsx"], inventory);
  assert.equal(selection.backend.mode, "skip");
  assert.equal(selection.frontend.mode, "skip");
  assert.equal(selection.website.mode, "files");
  assert.deepEqual(selection.website.files, ["website/src/pages/LandingPage.test.tsx"]);
});

test("un workflow o el package.json de la raíz corre la unidad de los tres paquetes", () => {
  for (const path of [".github/workflows/quality-gate.yml", "package.json", "scripts/audit/run_full_audit.sh"]) {
    const selection = selectFastTests([path], inventory);
    assert.equal(selection.backend.mode, "all", path);
    assert.equal(selection.frontend.mode, "all", path);
    assert.equal(selection.website.mode, "all", path);
    const commands = planCommands(selection);
    assert.deepEqual(
      commands.map((command) => command.npmArgs),
      [["test"], ["test"], ["test"]],
    );
  }
});

test("una migración corre los unitarios de database y no el resto del backend", () => {
  const selection = selectFastTests(["database/migrations/001_initial_schema.sql"], inventory);
  assert.equal(selection.backend.mode, "files");
  assert.deepEqual(selection.backend.files, [
    "backend/src/database/bot-session-absence-kind-migration.test.ts",
  ]);
  assert.equal(selection.frontend.mode, "skip");
});

test("infra de test del backend corre toda la unidad del paquete", () => {
  const selection = selectFastTests(["backend/src/test-helpers/preload-test-env.ts"], inventory);
  assert.equal(selection.backend.mode, "all");
  assert.equal(selection.frontend.mode, "skip");
});

test("docs y el package del frontend no arrastran al otro paquete", () => {
  const docs = selectFastTests(["README.md", "AGENTS.md", "docs/github-actions.md"], inventory);
  assert.equal(planCommands(docs).length, 0);

  const frontend = selectFastTests(["frontend/package.json"], inventory);
  assert.equal(frontend.frontend.mode, "all");
  assert.equal(frontend.backend.mode, "skip");
  assert.equal(frontend.website.mode, "skip");
});

test("sin cambios no arma comandos", () => {
  const selection = selectFastTests([], inventory);
  assert.equal(planCommands(selection).length, 0);
});

test("el inventario real separa unitarios e integración de backend", () => {
  const real = discoverInventory();
  assert.ok(real.backendUnit.length > 100);
  assert.equal(
    real.backendUnit.some((file) => file.endsWith(".integration.test.ts")),
    false,
  );
  const selection = selectFastTests(
    ["backend/src/services/attendance/manual-attendance.service.ts"],
    real,
  );
  assert.equal(selection.backend.mode, "files");
  assert.ok(
    selection.backend.files.includes(
      "backend/src/services/attendance/manual-attendance.service.test.ts",
    ),
  );
  assert.equal(
    selection.backend.files.some((file) => file.endsWith(".integration.test.ts")),
    false,
  );
  assert.ok(real.websiteUnit.some((file) => file.endsWith("cleaning-landing-http.integration.test.ts")));
});
