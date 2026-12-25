import { Button } from "@/components/ui/button";
import { ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { lazy, Suspense, useEffect, useState } from "react";
import { useMatch } from "react-router-dom";

import { AnimatedRoutes } from "@/app/animated-routes";
import { preloadRoute } from "@/app/route-config";
import { RouteErrorBoundary } from "@/components/route-error-boundary";
import { purgeDeprecatedBrowserPersistence } from "@/lib/deprecated-browser-persistence";
import { RelayTokenPreferencesProvider } from "@/lib/relay-token-preferences";

const TopNav = lazy(() => import("@/components/top-nav").then(({ TopNav }) => ({ default: TopNav })));

export function AppShell() {
  const login = useMatch("/login") !== null;
  const sharedCanvas = useMatch("/share/canvas/:token") !== null;
  const canvasEditor = useMatch("/canvas/:projectID") !== null;
  const [initial, setInitial] = useState(true);
  const routes = <AnimatedRoutes initial={initial} />;
  useEffect(() => {
    setInitial(false);
    purgeDeprecatedBrowserPersistence();
  }, []);

  if (login || sharedCanvas) return <main id="page-content" className="h-dvh w-full text-foreground">{routes}</main>;

  return (
    <RelayTokenPreferencesProvider>
      <main className="min-h-dvh bg-neutral-100 text-foreground dark:bg-sidebar">
        <Button asChild className="fixed top-3 left-3 z-50 -translate-y-24 focus:translate-y-0"><a href="#page-content">
          跳转到页面内容
        </a></Button>
        <div className="box-border flex h-dvh w-full min-w-0 flex-col md:flex-row">
          <RouteErrorBoundary>
            <Suspense fallback={null}>
              {!canvasEditor ? <TopNav onPreloadRoute={preloadRoute} /> : null}
            </Suspense>
          </RouteErrorBoundary>
          {canvasEditor ? (
            <div id="page-content" tabIndex={-1} className="min-h-0 min-w-0 flex-1 outline-none">
              {routes}
            </div>
          ) : (
            <div data-app-workspace className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background dark:bg-neutral-950 md:rounded-l-2xl">
              <ScrollAreaRoot id="page-content" tabIndex={-1} className="relative min-h-0 min-w-0 flex-1 outline-none" data-slot="scroll-area">
                <ScrollAreaViewport data-slot="scroll-area-viewport" className="size-full overscroll-contain [&>div]:block! [&>div]:h-full">
                  {/* Keep a usable workspace when toolbars exceed the available screen height. */}
                  <div className="h-full min-h-[40rem] lg:min-h-[32rem]
                    [&:has([data-editor-workspace])]:min-h-0 [&:has([data-page-loading])]:min-h-0
                    [&:has([data-image-workbench-layout])]:min-h-[24rem]
                    [&:has([data-library-results]_[data-empty-state])]:min-h-72
                    max-md:[&:has([data-library-workspace]>aside[aria-hidden=false])]:min-h-[40rem]">
                    {routes}
                  </div>
                </ScrollAreaViewport>
                <ScrollBar />
              </ScrollAreaRoot>
            </div>
          )}
        </div>
      </main>
    </RelayTokenPreferencesProvider>
  );
}
