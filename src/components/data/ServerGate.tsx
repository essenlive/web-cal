"use client";

import { useServerStore } from "../../store";
import { AccountTab } from "./AccountTab";

/**
 * The app only works against an Overcal server: until this browser holds a session, show the
 * sign-in screen (the Compte tab) instead of the page. Render it client-only (next/dynamic,
 * ssr: false) — the session lives in localStorage.
 */
export function ServerGate({ children }: { children: React.ReactNode }) {
  const linked = useServerStore(
    (s) => Boolean(s.sessionToken) || (s.serverUrl === "" && s.session),
  );
  if (linked) return <>{children}</>;
  return (
    <div className="min-h-screen bg-background bg-pattern flex items-start justify-center p-6">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 space-y-4">
        <h1 className="text-lg font-bold text-foreground">Connexion à Overcal</h1>
        <AccountTab />
      </div>
    </div>
  );
}
