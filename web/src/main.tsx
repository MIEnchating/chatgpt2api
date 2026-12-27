import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";

import { migrateDirectorScenes } from "@/lib/director-cache";
import { migrateBrowserPreferences } from "@/lib/browser-preferences";
import App from "@/App";
import "@/app/globals.css";
import { applyColorTheme, getPreferredColorTheme } from "@/lib/theme";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element #root was not found");
}

migrateBrowserPreferences();
void migrateDirectorScenes();
applyColorTheme(getPreferredColorTheme());

const router = createBrowserRouter([{ path: "*", element: <App /> }]);

createRoot(rootElement).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
