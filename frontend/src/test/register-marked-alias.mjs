import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const markedEntry = join(frontendRoot, "node_modules/marked/lib/marked.esm.js");

register("./marked-alias-hook.mjs", import.meta.url, {
  data: { markedEntry },
});