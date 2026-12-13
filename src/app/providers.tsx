"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { useThemeStore } from "../store";
import { getActiveTheme, loadGoogleFont, resolveThemeCssVars } from "../lib/theme";
import { Toaster } from "../components/ui/sonner";
import { TooltipProvider } from "../components/ui/tooltip";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { LockGate } from "../components/LockGate";

export function Providers({ children }: { children: React.ReactNode }) {
  const { customThemes, selectedThemeId, systemThemes, previewTheme } = useThemeStore();
  const activeTheme = previewTheme ?? getActiveTheme(customThemes, selectedThemeId);

  // "Suivre le système": keep selectedThemeId in step with the OS color scheme. Written via
  // setState, not selectTheme — selectTheme is the *manual* pick, which turns this off.
  useEffect(() => {
    if (!systemThemes) return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => useThemeStore.setState({ selectedThemeId: query.matches ? systemThemes.dark : systemThemes.light });
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, [systemThemes]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", activeTheme.mode === "dark");
    loadGoogleFont(activeTheme.fontFamily ?? "DM Sans");
    const vars = resolveThemeCssVars(activeTheme);
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
    }
  }, [activeTheme]);

  useEffect(() => {
    // ponytail: dev-mode SW would intercept and re-cache every HMR/chunk
    // request on each recompile — that's the GET spam. Production only.
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    // The SW (see public/sw.js) never calls skipWaiting() on its own — a new version sits
    // "waiting" until this prompt is accepted, so a deployed change never swaps the app
    // under a user who's mid-edit. Accepting posts SKIP_WAITING to the waiting worker; once
    // it takes control, "controllerchange" fires exactly once and we reload to pick it up.
    let reloading = false;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const promptUpdate = (registration: ServiceWorkerRegistration) => {
      const waiting = registration.waiting;
      if (!waiting) return;
      toast("Nouvelle version disponible", {
        duration: Infinity,
        action: { label: "Recharger", onClick: () => waiting.postMessage({ type: "SKIP_WAITING" }) },
      });
    };

    navigator.serviceWorker.register("/sw.js").then((registration) => {
      // A version already waiting from before this tab opened (e.g. it was deployed while
      // the tab sat in the background).
      promptUpdate(registration);
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          // "installed" + an existing controller means this is an *update*, not the very
          // first install (which has no controller yet and nothing to prompt about).
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            promptUpdate(registration);
          }
        });
      });
    });

    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  return (
    <ErrorBoundary>
      <TooltipProvider delayDuration={300}>
        <LockGate>{children}</LockGate>
        <Toaster theme={activeTheme.mode} />
      </TooltipProvider>
    </ErrorBoundary>
  );
}
