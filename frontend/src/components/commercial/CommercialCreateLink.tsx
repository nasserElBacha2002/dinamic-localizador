import { Button } from "@mantine/core";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { useCommercialOperationalPolicy } from "../../hooks/useCommercialOperationalPolicy";

type CommercialCreateAction = "employee" | "operation" | "location";

type CommercialCreateLinkProps = {
  action: CommercialCreateAction;
  to: string;
  state?: unknown;
  children: ReactNode;
};

export function CommercialCreateLink({ action, to, state, children }: CommercialCreateLinkProps) {
  const policy = useCommercialOperationalPolicy();
  const blocked =
    (action === "employee" && policy.blockNewEmployees) ||
    (action === "operation" && policy.blockNewOperations) ||
    (action === "location" && policy.blockNewLocations);

  if (!blocked) {
    return (
      <Button component={Link} to={to} state={state}>
        {children}
      </Button>
    );
  }

  return (
    <Button disabled title={policy.reason} data-testid={`commercial-blocked-${action}`}>
      {children}
    </Button>
  );
}
