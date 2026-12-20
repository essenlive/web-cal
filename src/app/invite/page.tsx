"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { useServerStore } from "../../store";
import { defaultDeviceName } from "../../lib/server-api";

/** Landing page of an invitation link: /invite#<code>. The person picks an account name and passphrase. */
export default function InvitePage() {
  const [code, setCode] = useState<string | null>(null);
  const hashRef = useRef<string | null>(null);
  const [username, setUsername] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Read the code once and drop it from the address bar and history straight away (effects run twice in development).
    if (hashRef.current === null) {
      hashRef.current = window.location.hash.slice(1);
      window.history.replaceState(null, "", window.location.pathname);
    }
    const found = hashRef.current;
    queueMicrotask(() => setCode(found));
  }, []);

  async function submit() {
    if (passphrase !== confirmation) return setError("Les deux passphrases ne correspondent pas.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, username, passphrase, deviceName: defaultDeviceName() }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        token?: string;
        username?: string;
      } | null;
      if (!res.ok) throw new Error(body?.error ?? `Erreur HTTP ${res.status}`);
      const store = useServerStore.getState();
      store.setSession(true);
      if (body?.token) store.setSessionToken(body.token);
      if (body?.username) store.setUsername(body.username);
      window.location.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Création impossible.");
      setBusy(false);
    }
  }

  if (code === null) return null;
  if (!code) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 text-center">
        <div className="space-y-2">
          <p className="text-destructive">Aucune invitation dans ce lien.</p>
          <a href="/" className="text-sm underline">
            Retour au calendrier
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-3">
        <h1 className="text-lg font-semibold">Créer ton compte Overcal</h1>
        <label className="block text-sm font-medium" htmlFor="invite-username">
          Identifiant
        </label>
        <Input
          id="invite-username"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <label className="block text-sm font-medium" htmlFor="invite-passphrase">
          Passphrase (10 caractères minimum)
        </label>
        <Input
          id="invite-passphrase"
          type="password"
          autoComplete="new-password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
        />
        <Input
          aria-label="Confirmer la passphrase"
          type="password"
          autoComplete="new-password"
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
          placeholder="Confirmer la passphrase"
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button
          onClick={() => void submit()}
          disabled={busy || username.trim().length < 2 || passphrase.length < 10}
        >
          {busy && <Loader2 className="animate-spin" />} Créer le compte
        </Button>
      </div>
    </main>
  );
}
