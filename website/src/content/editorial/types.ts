export type EditorialCategory = "soluciones" | "casos-de-uso" | "recursos";

export type EditorialContextualLink = readonly [href: string, label: string];

export type EditorialPage = {
  category: EditorialCategory;
  slug: string;
  title: string;
  heading: string;
  description: string;
  introduction: string;
  /** Fragmentos de texto y enlaces internos para el párrafo lead (prerender SEO). */
  introductionLinks?: {
    parts: readonly (string | EditorialContextualLink)[];
  };
  problem: string;
  workflow: readonly [string, string, string];
  benefits: readonly [string, string];
  example: string;
  faq: readonly (readonly [string, string])[];
  maintenanceDetails?: {
    coverage: readonly [string, string];
    contextualLinks: readonly [readonly [string, string], readonly [string, string]];
  };
  related: readonly [string, string];
};
