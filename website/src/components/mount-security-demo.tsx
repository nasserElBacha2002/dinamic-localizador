import { createRoot } from "react-dom/client";
import { DemoRequestForm } from "./DemoRequestForm";

export function mountSecurityDemo(container: HTMLElement): void {
  createRoot(container).render(<DemoRequestForm defaultIndustry="seguridad_privada" />);
}
