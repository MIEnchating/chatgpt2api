import { createRoot } from "react-dom/client";
import { DesktopConnectionSettings } from "./settings";
import "@/app/globals.css";
import { IconStyleProvider } from "@/components/ui/icon-style";

createRoot(document.getElementById("root")!).render(<IconStyleProvider><DesktopConnectionSettings /></IconStyleProvider>);
