import { GTAG_BOOT_SOURCE, GTAG_SCRIPT_SRC } from "./gtag-snippet";

type BootRunner = (targetWindow: Window & typeof globalThis, storage: Storage) => void;

/** Ejecuta el mismo snippet que el HTML e inserta gtag.js después, para tests y paridad. */
export function installGtagSnippet(): void {
  const execute = new Function("window", "localStorage", GTAG_BOOT_SOURCE) as BootRunner;
  execute(window, localStorage);
  if (document.querySelector('script[data-dop-gtag="1"]')) {
    return;
  }
  const script = document.createElement("script");
  script.async = true;
  script.dataset.dopGtag = "1";
  script.src = GTAG_SCRIPT_SRC;
  document.head.appendChild(script);
}

export function resetGtagSnippetForTests(): void {
  if (typeof window !== "undefined") {
    window.dataLayer = undefined;
    delete window.gtag;
  }
  if (typeof document !== "undefined") {
    document.querySelectorAll("script[data-dop-gtag], script[data-dop-gtag-loader]").forEach((node) => {
      node.remove();
    });
  }
}
