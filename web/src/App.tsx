import { createPortal } from "react-dom";
import { Toaster } from "sonner";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { OVERLAY_LAYER } from "@/lib/overlay-layers";

import { AppShell } from "@/app/app-shell";
import { TooltipDomBridge, TooltipProvider } from "@/components/ui/tooltip";
import { useColorTheme } from "@/lib/use-color-theme";
import { IconStyleProvider } from "@/components/ui/icon-style";
import { Spinner } from "@/components/ui/spinner";

const notificationIcons = {
  success: <CheckCircleIcon className="size-4" />,
  info: <InfoIcon className="size-4" />,
  warning: <WarningIcon className="size-4" />,
  error: <WarningCircleIcon className="size-4" />,
  loading: <Spinner />,
  close: <XIcon className="size-3" />,
};

export default function App() {
  const theme = useColorTheme();

  return (
    <IconStyleProvider>
    <TooltipProvider>
      <TooltipDomBridge />
      {createPortal(
        <Toaster closeButton icons={notificationIcons}
          style={{ zIndex: OVERLAY_LAYER.notification }}
          theme={theme}
          position="top-center"
          expand
          visibleToasts={5}
          gap={12}
          offset={56}
          mobileOffset={{ top: 56 }}
          toastOptions={{ style: { pointerEvents: "auto" } }}
        />,
        document.body,
      )}
      <AppShell />
    </TooltipProvider>
    </IconStyleProvider>
  );
}
