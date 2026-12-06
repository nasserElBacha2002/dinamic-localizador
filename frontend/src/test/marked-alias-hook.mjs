import { pathToFileURL } from "node:url";

/** Resolves `marked` imports when loading shared marketing markdown under Node tests. */
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "marked" && context.parentURL?.includes("/shared/marketing-blog-markdown")) {
    return {
      url: pathToFileURL(context.data.markedEntry).href,
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}