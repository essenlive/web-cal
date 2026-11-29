"use client";

import { useState } from "react";
import { Loader2, Lock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { changeLockPassword, disableLock, enableLock, isLockEnabled, lockNow, MIN_LOCK_PASSWORD_LENGTH } from "../../lib/lock/lock";

/** Local password: encrypts this device's stored settings. Works the same with or without a server. */
export function LockTab() {
  const [enabled, setEnabled] = useState(isLockEnabled);
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [current, setCurrent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"idle" | "change" | "disable">("idle");

  const reset = () => {
    setPw("");
    setConfirm("");
    setCurrent("");
    setError(null);
    setMode("idle");
  };

  async function run(task: () => Promise<boolean>, success: string, wrong = "Mot de passe actuel incorrect.") {
    setBusy(true);
    setError(null);
    try {
      if (!(await task())) return setError(wrong);
      setEnabled(isLockEnabled());
      reset();
      toast.success(success);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec.");
    } finally {
      setBusy(false);
    }
  }

  const newPasswordOk = pw.length >= MIN_LOCK_PASSWORD_LENGTH && pw === confirm;
  const newFields = (
    <>
      <Input aria-label="Nouveau mot de passe" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={`Mot de passe (${MIN_LOCK_PASSWORD_LENGTH} caractères minimum)`} />
      <Input aria-label="Confirmer le mot de passe" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Confirmer le mot de passe" />
    </>
  );

  return (
    <div className="space-y-4 max-w-lg">
      <p className="text-sm text-muted-foreground">
        Un mot de passe chiffre les réglages enregistrés dans ce navigateur (URL de calendriers, mots de passe CalDAV, session serveur). Il est demandé à l&rsquo;ouverture et n&rsquo;est jamais envoyé nulle part.
      </p>
      <p className="text-xs text-muted-foreground">Il n&rsquo;existe aucun moyen de le récupérer : garde un export JSON, ou une synchronisation vers un autre appareil.</p>

      {!enabled && (
        <div className="space-y-2">
          {newFields}
          <Button onClick={() => run(async () => (await enableLock(pw), true), "Verrou activé")} disabled={busy || !newPasswordOk}>
            {busy ? <Loader2 className="animate-spin" /> : <Lock />} Activer le verrou
          </Button>
        </div>
      )}

      {enabled && mode === "idle" && (
        <div className="space-y-3">
          <p className="text-sm flex items-center gap-2"><ShieldCheck className="size-4" /> Les réglages de cet appareil sont chiffrés.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { lockNow(); window.location.reload(); }}>Verrouiller maintenant</Button>
            <Button variant="outline" onClick={() => setMode("change")}>Changer le mot de passe</Button>
            <Button variant="outline" onClick={() => setMode("disable")}>Désactiver le verrou</Button>
          </div>
        </div>
      )}

      {enabled && mode !== "idle" && (
        <div className="space-y-2">
          <Input aria-label="Mot de passe actuel" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Mot de passe actuel" />
          {mode === "change" && newFields}
          {mode === "change" ? (
            <Button onClick={() => run(() => changeLockPassword(current, pw), "Mot de passe changé")} disabled={busy || !current || !newPasswordOk}>Changer</Button>
          ) : (
            <Button onClick={() => run(() => disableLock(current), "Verrou désactivé")} disabled={busy || !current}>Désactiver</Button>
          )}
          <Button variant="ghost" onClick={reset}>Annuler</Button>
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
