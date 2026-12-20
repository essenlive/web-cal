"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CalendarPlus, Loader2, Server } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useConnectionStore } from "../../store";
import { useSourceSync } from "../../context/DataProviderContext";
import { BackendError, useBackend, type NewSource } from "../../lib/backend";

interface ServerSource {
  id: string;
  name: string;
  color: string;
}

/** Sources the server knows that this account's settings don't have yet. */
export function missingSources(
  server: Record<string, { name: string; color: string }>,
  localIds: string[],
): ServerSource[] {
  return Object.entries(server)
    .filter(([id]) => !localIds.includes(id))
    .map(([id, c]) => ({ id, name: c.name, color: c.color }));
}

interface Writable {
  id: string;
  name: string;
}

/** CalDAV (Radicale, Nextcloud…): add a server, or create a new calendar on one already added. */
export function CaldavPanel() {
  const backend = useBackend();
  const { addConnection } = useConnectionStore();
  const { refresh } = useSourceSync();
  const [writable, setWritable] = useState<Writable[]>([]);
  const [missing, setMissing] = useState<ServerSource[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", url: "", username: "", password: "" });
  const [calendar, setCalendar] = useState({ connectionId: "", name: "", color: "#6366f1" });

  const load = useCallback(async () => {
    if (!backend) return;
    try {
      const now = new Date();
      const known = await backend.events(now, new Date(now.getTime() + 86_400_000));
      const list = Object.entries(known)
        .filter(([, c]) => c.writable)
        .map(([id, c]) => ({ id, name: c.name }));
      setWritable(list);
      setMissing(
        missingSources(
          known,
          useConnectionStore.getState().connections.map((c) => c.id),
        ),
      );
      setCalendar((c) => (c.connectionId || !list[0] ? c : { ...c, connectionId: list[0].id }));
    } catch {
      /* the panel stays usable for adding a server */
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  function register(sources: NewSource[]) {
    for (const s of sources)
      addConnection({
        type: "webcal",
        id: s.id,
        name: s.name,
        color: s.color,
        url: "",
        serverOnly: true,
      } as Parameters<typeof addConnection>[0] & { url: string });
  }

  async function run(task: () => Promise<void>, success: string) {
    setBusy(true);
    setError(null);
    try {
      await task();
      toast.success(success);
      await load();
      void refresh();
    } catch (err) {
      setError(err instanceof BackendError || err instanceof Error ? err.message : "Échec.");
    } finally {
      setBusy(false);
    }
  }

  if (!backend) return null;
  return (
    <div className="rounded-lg border border-border p-3 space-y-3">
      <p className="text-sm font-medium">Calendriers CalDAV (Radicale, Nextcloud…)</p>

      {missing.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            Connus du serveur mais absents de ce compte : {missing.map((m) => m.name).join(", ")}.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              register(missing);
              setMissing([]);
              void refresh();
            }}
          >
            Récupérer {missing.length > 1 ? `les ${missing.length} sources` : "cette source"}
          </Button>
        </div>
      )}

      {writable.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            Créer un calendrier sur un serveur déjà ajouté.
          </p>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Serveur CalDAV"
              className="h-9 rounded-md border border-border bg-background px-2 text-sm"
              value={calendar.connectionId}
              onChange={(e) => setCalendar({ ...calendar, connectionId: e.target.value })}
            >
              {writable.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <Input
              aria-label="Nom du calendrier"
              className="w-44"
              value={calendar.name}
              onChange={(e) => setCalendar({ ...calendar, name: e.target.value })}
              placeholder="Nom du calendrier"
            />
            <input
              aria-label="Couleur"
              type="color"
              className="h-9 w-10 rounded-md border border-border bg-background"
              value={calendar.color}
              onChange={(e) => setCalendar({ ...calendar, color: e.target.value })}
            />
            <Button
              variant="outline"
              disabled={busy || !calendar.name.trim() || !calendar.connectionId}
              onClick={() =>
                run(async () => {
                  register([
                    await backend.createCalendar(
                      calendar.connectionId,
                      calendar.name.trim(),
                      calendar.color,
                    ),
                  ]);
                  setCalendar({ ...calendar, name: "" });
                }, "Calendrier créé")
              }
            >
              {busy ? <Loader2 className="animate-spin" /> : <CalendarPlus />} Créer
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          Ajouter un serveur : ses calendriers deviennent des sources modifiables. L&rsquo;adresse
          et le mot de passe restent sur le serveur Overcal, chiffrés.
        </p>
        <Input
          aria-label="Nom"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="Nom (ex. Maison)"
        />
        <Input
          aria-label="Adresse CalDAV"
          inputMode="url"
          value={form.url}
          onChange={(e) => setForm({ ...form, url: e.target.value })}
          placeholder="https://radicale.exemple.fr/ton-identifiant/"
        />
        <Input
          aria-label="Identifiant CalDAV"
          autoComplete="off"
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          placeholder="Identifiant"
        />
        <Input
          aria-label="Mot de passe CalDAV"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          placeholder="Mot de passe"
        />
        <Button
          variant="outline"
          disabled={
            busy || !form.name.trim() || !form.url.trim() || !form.username.trim() || !form.password
          }
          onClick={() =>
            run(async () => {
              register(
                await backend.addCaldavServer({
                  name: form.name.trim(),
                  color: calendar.color,
                  url: form.url.trim(),
                  username: form.username.trim(),
                  password: form.password,
                }),
              );
              setForm({ name: "", url: "", username: "", password: "" });
            }, "Serveur ajouté")
          }
        >
          {busy ? <Loader2 className="animate-spin" /> : <Server />} Ajouter le serveur
        </Button>
      </div>
      {error && (
        <p className="text-sm text-destructive flex items-center gap-2">
          <AlertCircle className="size-4" /> {error}
        </p>
      )}
    </div>
  );
}
