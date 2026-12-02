import { AppShell, Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { PropsWithChildren } from "react";
import { CommercialTrialBanner } from "../../components/commercial/CommercialTrialBanner";
import { useCompanyCommercialWorkspace } from "../../hooks/useCompanyCommercialWorkspace";
import { AppSidebar } from "./AppSidebar";
import { AppTopbar } from "./AppTopbar";

const NAVBAR_WIDTH = 260;
/** Altura extra para el lockup de marca en la barra superior. */
const HEADER_HEIGHT = 68;
const NAVBAR_BREAKPOINT = "md";

export function AppLayout({ children }: PropsWithChildren) {
  const [mobileOpened, { toggle, close }] = useDisclosure();
  const workspaceQuery = useCompanyCommercialWorkspace();
  const policy = workspaceQuery.data?.billingPolicy;

  return (
    <AppShell
      header={{ height: HEADER_HEIGHT }}
      navbar={{
        width: NAVBAR_WIDTH,
        breakpoint: NAVBAR_BREAKPOINT,
        collapsed: { mobile: !mobileOpened },
      }}
      padding="md"
    >
      <AppShell.Header>
        <AppTopbar mobileOpened={mobileOpened} onToggleMobile={toggle} />
      </AppShell.Header>

      <AppShell.Navbar p={0} withBorder={false}>
        <AppSidebar onNavigate={close} />
      </AppShell.Navbar>

      <AppShell.Main>
        <Stack gap="md">
          <CommercialTrialBanner workspace={workspaceQuery.data ?? null} policy={policy} />
          {children}
        </Stack>
      </AppShell.Main>
    </AppShell>
  );
}
