import { attendancePages } from "./attendance";
import { guidePages } from "./guides";
import { operationsPages } from "./operations";
import { useCasePages } from "./use-cases";
import type { EditorialCategory, EditorialPage } from "./types";

export { EDITORIAL_INDEX_PATH } from "./index-path";

export const editorialCategories = {
  soluciones: "Soluciones",
  "casos-de-uso": "Casos de uso",
  recursos: "Guías operativas",
} satisfies Record<EditorialCategory, string>;

export const editorialPages: readonly EditorialPage[] = [
  ...attendancePages,
  ...operationsPages,
  ...useCasePages,
  ...guidePages,
];

export function editorialPath(page: EditorialPage) {
  return `/${page.category}/${page.slug}/`;
}
