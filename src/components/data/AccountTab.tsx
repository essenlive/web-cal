"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Check, Loader2, Server, Smartphone, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { toast } from "sonner";
import { useServerStore } from "../../store";
import { useSourceSync } from "../../context/DataProviderContext";
import {
  defaultDeviceName,
  fetchServerStatus,
  serverHeaders,
  type ServerStatus,
} from "../../lib/server-api";

interface Device {
  id: string;
  deviceName: string;
  createdAt: number;
  lastUsedAt: number;
}

export async function readError(res: Response, fallback: string): Promise<string> {
  const detail = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
  return detail ?? `${fallback} (HTTP ${res.status}).`;
}

const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

/**
 * Sign in to the Overcal server that serves this page, and manage this account's devices.
 * First launch: the admin token, typed once and never stored, defines the owner's passphrase.
 * Afterwards each device signs in with it and keeps a bearer session that never expires until revoked.
 */
export function AccountTab() {
  const {
    serverUrl,
    sessionToken: token,
    setSessionToken,
    session,
    setSession,
    username,
    setUsername,
  } = useServerStore();
  const base = serverUrl;
  const { refresh } = useSourceSync();
  const [status, setStatus] = useState<ServerStatus | null | "checking">("checking");
  const [draft, setDraft] = useState("");
  const [usernameDraft, setUsernameDraft] = useState(username);
  const [passphrase, setPassphrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [devices, setDevices] = useState<{ list: Device[]; currentId: string | null } | null>(null);

  const linked = Boolean(token) || (base === "" && session);
  const info = status === "checking" ? null : status;
  const available = info?.enabled === true;

  const loadStatus = useCallback(async () => {
    const { serverUrl: b, sessionToken: t } = useServerStore.getState();
    const next = await fetchServerStatus(b, t);
    setStatus(next);
    if (next?.enabled && b === "") useServerStore.getState().setSession(next.authenticated);
    return next;
  }, []);

  useEffect(() => {
    queueMicrotask(() => void loadStatus());
  }, [loadStatus]);

  const loadDevices = useCallback(async () => {
    try {
      const { serverUrl: b, sessionToken: t } = useServerStore.getState();
      const res = await fetch(`${b}/api/auth/sessions`, { headers: serverHeaders(t) });
      if (!res.ok) return;
      const body = (await res.json()) as { sessions: Device[]; currentId: string | null };
      setDevices({ list: body.sessions, currentId: body.currentId });
    } catch {
      /* the list is a convenience; the rest of the tab still works */
    }
  }, []);

  useEffect(() => {
    if (!linked || !available) return;
    queueMicrotask(() => void loadDevices());
  }, [linked, available, loadDevices]);

  async function authenticate(path: "setup" | "login") {
    setFormError(null);
    if (path === "setup" && passphrase !== confirmation) {
      setFormError("Les deux passphrases ne correspondent pas.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`${base}/api/auth/${path}`, {
        method: "POST",
        headers: serverHeaders(path === "setup" ? draft.trim() : "", {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          username: usernameDraft.trim(),
          passphrase,
          deviceName: defaultDeviceName(),
        }),
      });
      if (!res.ok)
        throw new Error(
          await readError(res, path === "setup" ? "Définition impossible" : "Connexion impossible"),
        );
      setPassphrase("");
      setConfirmation("");
      setDraft("");
      const body = (await res.json().catch(() => null)) as {
        token?: string;
        username?: string;
      } | null;
      if (body?.token) setSessionToken(body.token);
      if (body?.username) setUsername(body.username);
      if (base === "") setSession(true);
      await loadStatus();
      void refresh();
      toast.success(
        path === "setup" ? "Passphrase définie, cet appareil est connecté" : "Appareil connecté",
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Connexion impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    if (linked)
      await fetch(`${base}/api/auth/logout`, {
        method: "POST",
        headers: serverHeaders(token),
      }).catch(() => {});
    setSession(false);
    setSessionToken("");
    setDraft("");
    setDevices(null);
    await loadStatus();
    void refresh();
  }

  async function revoke(id: string) {
    const res = await fetch(`${base}/api/auth/sessions?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: serverHeaders(token),
    });
    if (!res.ok) return toast.error(await readError(res, "Révocation impossible"));
    if (id === devices?.currentId) return void logout();
    void loadDevices();
  }

  const passphraseSet = info?.passphraseSet === true;

  return (
    <div className="space-y-4 max-w-lg">
      {status === "checking" && (
        <p className="text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" /> Recherche du serveur…
        </p>
      )}
      {status !== "checking" && !available && (
        <p className="text-sm text-muted-foreground flex items-center gap-2">
          <Server className="size-4" /> Aucun serveur Overcal détecté sur ce site :
          l&rsquo;application a besoin d&rsquo;un serveur pour fonctionner.
        </p>
      )}

      {available && !linked && (
        <div className="space-y-3">
          {!passphraseSet ? (
            <>
              <p className="text-sm">
                Premier lancement : choisis une passphrase. Le jeton d&rsquo;administration
                n&rsquo;est demandé que cette fois et n&rsquo;est pas conservé : ensuite chaque
                appareil se connecte avec la passphrase.
              </p>
              <label className="block text-sm font-medium" htmlFor="server-username">
                Identifiant du compte propriétaire
              </label>
              <Input
                id="server-username"
                autoComplete="username"
                value={usernameDraft}
                onChange={(e) => setUsernameDraft(e.target.value)}
                placeholder="par exemple ton prénom"
              />
              <label className="block text-sm font-medium" htmlFor="server-token">
                Jeton d&rsquo;administration
              </label>
              <Input
                id="server-token"
                type="password"
                autoComplete="off"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="ADMIN_TOKEN"
              />
              <label className="block text-sm font-medium" htmlFor="server-passphrase">
                Passphrase (10 caractères minimum)
              </label>
              <Input
                id="server-passphrase"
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
              <Button
                onClick={() => authenticate("setup")}
                disabled={busy || !draft.trim() || passphrase.length < 10}
              >
                {busy ? <Loader2 className="animate-spin" /> : <Server />} Définir la passphrase
              </Button>
            </>
          ) : (
            <>
              <label className="block text-sm font-medium" htmlFor="server-username">
                Identifiant
              </label>
              <Input
                id="server-username"
                autoComplete="username"
                value={usernameDraft}
                onChange={(e) => setUsernameDraft(e.target.value)}
                placeholder="vide s’il n’y a qu’un compte"
              />
              <label className="block text-sm font-medium" htmlFor="server-passphrase">
                Passphrase
              </label>
              <Input
                id="server-passphrase"
                type="password"
                autoComplete="current-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && passphrase && !busy && void authenticate("login")
                }
              />
              <Button onClick={() => authenticate("login")} disabled={busy || !passphrase}>
                {busy ? <Loader2 className="animate-spin" /> : <Server />} Connecter cet appareil
              </Button>
            </>
          )}
          {formError && (
            <p className="text-sm text-destructive flex items-center gap-2">
              <AlertCircle className="size-4" /> {formError}
            </p>
          )}
        </div>
      )}

      {available && linked && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm text-muted-foreground flex items-center gap-2 mr-auto">
              <Check className="size-4" />{" "}
              {info?.username ? `Connecté en tant que ${info.username}.` : "Connecté."}
            </p>
            <Button variant="outline" size="sm" onClick={logout}>
              Se déconnecter
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Sources, types, règles, presets et thèmes sont synchronisés automatiquement avec le
            serveur, qui fait foi : toute modification est envoyée, et si un autre appareil a
            modifié la même rubrique entre-temps, sa version est appliquée ici.
          </p>

          <div className="rounded-lg border border-border p-3 space-y-2">
            <p className="text-sm font-medium">Appareils connectés</p>
            {devices && devices.list.length > 0 ? (
              <ul className="space-y-1">
                {devices.list.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 text-sm">
                    <Smartphone className="size-4 text-muted-foreground" />
                    <span className="mr-auto">
                      {d.deviceName}
                      {d.id === devices.currentId ? " (cet appareil)" : ""}{" "}
                      <span className="text-xs text-muted-foreground">
                        · depuis le {formatDate(d.createdAt)}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Révoquer ${d.deviceName}`}
                      onClick={() => revoke(d.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">Aucun appareil.</p>
            )}
            <p className="text-xs text-muted-foreground">
              Pour ajouter un appareil, connecte-toi dessus avec ton identifiant et ta passphrase.
              Pour un client IA, crée un accès dans l&rsquo;onglet IA. Une session n&rsquo;expire
              pas : révoque-la ici si l&rsquo;appareil est perdu.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
