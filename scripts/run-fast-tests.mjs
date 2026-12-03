#!/usr/bin/env node
/**
 * Suite rápida de iteración (npm test en la raíz).
 * Corre tests unitarios del área tocada. No corre la integración SQL.
 */
import { readdirSync, realpathSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(fileURLToPath(new URL(".", import.meta.url)), "..");

export const toPosix = (value) => value.replaceAll("\\", "/").replace(/^\.\//, "");

const isBackendUnitTest = (path) =>
  path.startsWith("backend/") && path.endsWith(".test.ts") && !path.endsWith(".integration.test.ts");

const isBackendSqlIntegration = (path) =>
  path.startsWith("backend/") && path.endsWith(".integration.test.ts");

const isPackageTest = (path, prefix) =>
  path.startsWith(`${prefix}/`) && (path.endsWith(".test.ts") || path.endsWith(".test.tsx"));

const sourceExtensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".css"];

const isSourceLike = (path) => sourceExtensions.some((ext) => path.endsWith(ext));

const sameDirectoryTests = (path, unitFiles) => {
  const slash = path.lastIndexOf("/");
  if (slash < 0) return [];
  const dir = path.slice(0, slash + 1);
  return unitFiles.filter((file) => file.startsWith(dir) && !file.slice(dir.length).includes("/"));
};

const testsForSource = (path, unitFiles) => {
  const colocated = sameDirectoryTests(path, unitFiles);
  if (colocated.length > 0) return colocated;
  const slash = path.lastIndexOf("/");
  const base = slash < 0 ? path : path.slice(slash + 1);
  const stem = base.replace(/\.(tsx|ts|jsx|js|mjs|cjs|css)$/, "");
  return unitFiles.filter(
    (file) => file.endsWith(`/${stem}.test.ts`) || file.endsWith(`/${stem}.test.tsx`),
  );
};

const matchesConfig = (rel, names) => names.includes(rel);

const backendWantsAll = (path) => {
  if (!path.startsWith("backend/") || isBackendUnitTest(path)) return false;
  const rel = path.slice("backend/".length);
  if (matchesConfig(rel, ["package.json", "package-lock.json"])) return true;
  if (rel.startsWith("scripts/")) return true;
  if (rel.startsWith("src/test-helpers/") && !isBackendSqlIntegration(path)) return true;
  if (rel.startsWith("src/config/")) return true;
  if (/^tsconfig.*\.json$/.test(rel)) return true;
  if (/^eslint\.config\./.test(rel)) return true;
  return false;
};

const packageWantsAll = (path, prefix) => {
  if (!path.startsWith(`${prefix}/`) || isPackageTest(path, prefix)) return false;
  const rel = path.slice(prefix.length + 1);
  if (matchesConfig(rel, ["package.json", "package-lock.json", "index.html"])) return true;
  if (rel.startsWith("src/test/")) return true;
  if (/^tsconfig.*\.json$/.test(rel)) return true;
  if (/^(vite|eslint|postcss)\.config\./.test(rel)) return true;
  return false;
};

const isSharedTrigger = (path) =>
  path === "package.json" ||
  path === "package-lock.json" ||
  path.startsWith("scripts/") ||
  path.startsWith(".github/workflows/");

const skip = (reason) => ({ mode: "skip", files: [], reason });
const all = (reason) => ({ mode: "all", files: [], reason });
const filesOf = (files, reason) => ({
  mode: "files",
  files: [...new Set(files)].sort(),
  reason,
});

const selectBackend = (paths, inventory, notes) => {
  const relevant = paths.filter((path) => path.startsWith("backend/") || path.startsWith("database/"));
  if (relevant.length === 0) return skip("sin cambios de backend");
  if (relevant.some(backendWantsAll)) return all("infra de backend");

  const selected = [];
  for (const path of relevant) {
    if (path.startsWith("database/")) {
      const databaseTests = inventory.backendUnit.filter((file) =>
        file.startsWith("backend/src/database/"),
      );
      if (databaseTests.length === 0) {
        notes.push(`${path}: sin tests unitarios de database/. La integración SQL corre en CI.`);
      }
      selected.push(...databaseTests);
      continue;
    }
    if (isBackendSqlIntegration(path)) {
      notes.push(`${path}: la integración SQL no entra en npm test. Usá npm run test:integration -- ${path.slice("backend/".length)}`);
      selected.push(...sameDirectoryTests(path, inventory.backendUnit));
      continue;
    }
    if (isBackendUnitTest(path)) {
      selected.push(path);
      continue;
    }
    if (path.startsWith("backend/src/") && isSourceLike(path)) {
      const found = testsForSource(path, inventory.backendUnit);
      if (found.length === 0) {
        notes.push(`${path}: sin test unitario asociado. La integración SQL, si existe, corre en CI.`);
      }
      selected.push(...found);
      continue;
    }
    notes.push(`${path}: no dispara la suite unitaria de backend.`);
  }

  if (selected.length === 0) return skip("sin tests unitarios para los archivos de backend tocados");
  return filesOf(selected, "área de backend");
};

const selectUiPackage = (paths, inventory, prefix, notes) => {
  const unitFiles = prefix === "frontend" ? inventory.frontendUnit : inventory.websiteUnit;
  const relevant = paths.filter((path) => path.startsWith(`${prefix}/`));
  if (relevant.length === 0) return skip(`sin cambios de ${prefix}`);
  if (relevant.some((path) => packageWantsAll(path, prefix))) return all(`infra de ${prefix}`);

  const selected = [];
  for (const path of relevant) {
    if (isPackageTest(path, prefix)) {
      selected.push(path);
      continue;
    }
    if (path.startsWith(`${prefix}/src/`) && (isSourceLike(path) || path.endsWith(".json"))) {
      const found = testsForSource(path, unitFiles);
      if (found.length === 0) notes.push(`${path}: sin test del paquete en el mismo directorio.`);
      selected.push(...found);
      continue;
    }
    notes.push(`${path}: no dispara la suite de ${prefix}.`);
  }

  if (selected.length === 0) return skip(`sin tests para los archivos de ${prefix} tocados`);
  return filesOf(selected, `área de ${prefix}`);
};

export const selectFastTests = (changedPaths, inventory) => {
  const notes = [];
  const paths = [...new Set(changedPaths.map(toPosix).filter(Boolean))].sort();
  if (paths.length === 0) {
    notes.push(
      "No hay archivos cambiados respecto de la base. No se corren tests. La suite unitaria completa es npm run test:unit y la integración es npm run test:integration.",
    );
    return {
      backend: skip("sin cambios"),
      frontend: skip("sin cambios"),
      website: skip("sin cambios"),
      notes,
    };
  }

  if (paths.some(isSharedTrigger)) {
    notes.push(
      "Cambio en paquete compartido, scripts o workflows: suite unitaria de backend, frontend y website. La integración SQL completa queda en npm run test:integration.",
    );
    return {
      backend: all("compartido"),
      frontend: all("compartido"),
      website: all("compartido"),
      notes,
    };
  }

  return {
    backend: selectBackend(paths, inventory, notes),
    frontend: selectUiPackage(paths, inventory, "frontend", notes),
    website: selectUiPackage(paths, inventory, "website", notes),
    notes,
  };
};

export const planCommands = (selection) => {
  const commands = [];
  for (const prefix of ["backend", "frontend", "website"]) {
    const area = selection[prefix];
    if (!area || area.mode === "skip") continue;
    if (area.mode === "all") {
      commands.push({ prefix, npmArgs: ["test"] });
      continue;
    }
    const relativeFiles = area.files.map((file) => {
      const marker = `${prefix}/`;
      return file.startsWith(marker) ? file.slice(marker.length) : file;
    });
    commands.push({ prefix, npmArgs: ["test", "--", ...relativeFiles] });
  }
  return commands;
};

export const discoverInventory = (root = repoRoot) => {
  const collect = (dir, accept) => {
    const acc = [];
    const walkFrom = (current) => {
      for (const name of readdirSync(current)) {
        const path = join(current, name);
        if (statSync(path).isDirectory()) {
          if (name === "node_modules" || name === "dist") continue;
          walkFrom(path);
          continue;
        }
        const rel = toPosix(relative(root, path));
        if (accept(rel, name)) acc.push(rel);
      }
    };
    walkFrom(dir);
    return acc.sort();
  };

  return {
    backendUnit: collect(join(root, "backend", "src"), (rel) => isBackendUnitTest(rel)),
    frontendUnit: collect(
      join(root, "frontend", "src"),
      (rel) => rel.startsWith("frontend/") && (rel.endsWith(".test.ts") || rel.endsWith(".test.tsx")),
    ),
    websiteUnit: collect(
      join(root, "website", "src"),
      (rel) => rel.startsWith("website/") && (rel.endsWith(".test.ts") || rel.endsWith(".test.tsx")),
    ),
  };
};

const git = (args) =>
  spawnSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
  });

const closestBase = () => {
  const refs = ["origin/main", "main", "origin/develop", "develop"];
  let best = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const ref of refs) {
    const baseResult = git(["merge-base", "HEAD", ref]);
    const base = baseResult.status === 0 ? baseResult.stdout.trim() : "";
    if (!base) continue;
    const countResult = git(["rev-list", "--count", `${base}..HEAD`]);
    if (countResult.status !== 0) continue;
    const distance = Number(countResult.stdout.trim());
    if (!Number.isFinite(distance) || distance >= bestDistance) continue;
    best = base;
    bestDistance = distance;
  }
  return best;
};

const addLines = (target, text) => {
  for (const line of (text ?? "").split("\n")) {
    const path = toPosix(line.trim());
    if (path) target.add(path);
  }
};

export const changedPathsFromGit = () => {
  const paths = new Set();
  const base = closestBase();
  if (base) {
    const diff = git(["diff", "--name-only", base]);
    if (diff.status === 0) addLines(paths, diff.stdout);
  } else {
    const diff = git(["diff", "--name-only", "HEAD"]);
    if (diff.status === 0) addLines(paths, diff.stdout);
    const staged = git(["diff", "--name-only", "--cached"]);
    if (staged.status === 0) addLines(paths, staged.stdout);
  }
  const untracked = git(["ls-files", "--others", "--exclude-standard"]);
  if (untracked.status === 0) addLines(paths, untracked.stdout);
  return [...paths].sort();
};

const sameFile = (left, right) => {
  try {
    return realpathSync(resolve(left)) === realpathSync(resolve(right));
  } catch {
    return resolve(left) === resolve(right);
  }
};

const invokedDirectly =
  Boolean(process.argv[1]) && sameFile(process.argv[1], fileURLToPath(import.meta.url));

const main = () => {
  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  const dryRun = args.includes("--dry-run");
  const explicit = args.filter((arg) => arg !== "--dry-run");
  const changed = explicit.length > 0 ? explicit.map(toPosix) : changedPathsFromGit();
  const selection = selectFastTests(changed, discoverInventory());
  const commands = planCommands(selection);

  console.log(`[test] archivos considerados: ${changed.length}`);
  for (const note of selection.notes) console.log(`[test] ${note}`);
  for (const prefix of ["backend", "frontend", "website"]) {
    const area = selection[prefix];
    if (area.mode === "skip") {
      console.log(`[test] ${prefix}: omitido (${area.reason})`);
      continue;
    }
    if (area.mode === "all") {
      console.log(`[test] ${prefix}: suite unitaria completa del paquete (${area.reason})`);
      continue;
    }
    console.log(`[test] ${prefix}: ${area.files.length} archivo(s) (${area.reason})`);
    for (const file of area.files) console.log(`[test]   ${file}`);
  }
  if (commands.length === 0) {
    console.log("[test] nada que ejecutar. La integración SQL no corre en este script.");
    process.exit(0);
  }
  console.log("[test] la integración SQL completa no corre acá. CI y npm run test:all sí la corren.");

  if (dryRun) {
    for (const command of commands) {
      console.log(`[test] dry-run: npm --prefix ${command.prefix} ${command.npmArgs.join(" ")}`);
    }
    process.exit(0);
  }

  for (const command of commands) {
    const result = spawnSync("npm", ["--prefix", command.prefix, ...command.npmArgs], {
      cwd: repoRoot,
      stdio: "inherit",
      env: process.env,
    });
    if (result.error) {
      console.error(result.error);
      process.exit(1);
    }
    if (result.status !== 0) process.exit(result.status === null ? 1 : result.status);
  }
};

if (invokedDirectly) main();
