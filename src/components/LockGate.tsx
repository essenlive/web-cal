"use client";

import { useEffect, useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { isLockEnabled, isUnlocked, resumeFromTab, unlock, wipeDevice } from "../lib/lock/lock";
import { rehydrateStores } from "../store/rehydrate";

type Phase = "checking" | "locked" | "open";

/**
 * Holds the whole app back while the local lock is on and no key is in memory, so nothing
 * renders (or writes) against stores that could not read their encrypted data.
 */
export function LockGate({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<Phase>("checking");
  const [password, setPassword] = useState("");
  const [rememberTab, setRememberTab] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!isLockEnabled() || isUnlocked()) return cancelled ? undefined : setPhase("open");
      if (await resumeFromTab()) await rehydrateStores();
      if (!cancelled) setPhase(isUnlocked() ? "open" : "locked");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (await unlock(password, rememberTab)) {
        await rehydrateStores();
        setPassword("");
        setPhase("open");
      } else {
        setError("Mot de passe incorrect.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (phase === "open") return <>{children}</>;
  if (phase === "checking") return null;

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-4">
        <div className="flex items-center gap-2 text-lg font-semibold"><Lock className="size-5" /> Overcal est verrouillé</div>
        <label className="block text-sm font-medium" htmlFor="lock-password">Mot de passe de cet appareil</label>
        <Input
          id="lock-password"
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && password && !busy && void submit()}
        />
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={rememberTab} onChange={(e) => setRememberTab(e.target.checked)} />
          Rester déverrouillé dans cet onglet
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button onClick={() => void submit()} disabled={!password || busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Lock />} Déverrouiller
        </Button>
        <div className="pt-2 text-xs text-muted-foreground space-y-2">
          {!confirmWipe ? (
            <button type="button" className="underline" onClick={() => setConfirmWipe(true)}>Mot de passe oublié ?</button>
          ) : (
            <>
              <p>Il n&rsquo;existe aucun moyen de le récupérer. Tu peux effacer les réglages de cet appareil puis les retrouver par import JSON ou synchronisation depuis un autre appareil.</p>
              <Button variant="outline" size="sm" onClick={() => { wipeDevice(); window.location.reload(); }}>Effacer cet appareil</Button>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
