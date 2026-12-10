import { Component, type ErrorInfo, type ReactNode } from "react";
import { ErrorState } from "../../../design-system";

type Props = {
  children: ReactNode;
};

type State = {
  error: Error | null;
};

export class MarketingBlogEditorErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      "Marketing blog editor render error",
      error?.stack ?? error?.message ?? error,
      info.componentStack,
    );
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <ErrorState
          title="No se pudo mostrar el editor"
          message="Ocurrió un error al renderizar el formulario del artículo. Recargá la página o volvé al listado del blog."
        />
      );
    }
    return this.props.children;
  }
}