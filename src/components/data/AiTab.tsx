"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Copy, KeyRound } from "lucide-react";
import { Button } from "../ui/button";
import { useServerStore } from "../../store";
import { serverHeaders } from "../../lib/server-api";
import { readError } from "./AccountTab";

function Snippet({ label, text }: { label: string; text: string }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <p className="text-xs font-medium mr-auto">{label}</p>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => navigator.clipboard.writeText(text).then(() => toast.success("Copié"))}
        >
          <Copy /> Copier
        </Button>
      </div>
      <pre className="text-xs bg-muted rounded px-2 py-1.5 overflow-x-auto whitespace-pre-wrap break-all">
        {text}
      </pre>
    </div>
  );
}

/** Connect an AI client (Claude…) to this server's MCP endpoint with a dedicated, revocable access. */
export function AiTab() {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = typeof window === "undefined" ? "/api/mcp" : `${window.location.origin}/api/mcp`;
  const bearer = token ?? "<JETON>";

  async function create() {
    setBusy(true);
    try {
      const res = await fetch("/api/auth/sessions", {
        method: "POST",
        headers: serverHeaders(useServerStore.getState().sessionToken, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({ deviceName: "Client IA (MCP)" }),
      });
      if (!res.ok) throw new Error(await readError(res, "Création impossible"));
      setToken(((await res.json()) as { token: string }).token);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Création impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 max-w-lg">
      <p className="text-sm text-muted-foreground">
        Le serveur expose un point d&rsquo;accès MCP : un client IA peut lire et modifier tes
        réglages et tes événements. Crée un accès dédié (visible et révocable dans l&rsquo;onglet
        Compte), puis copie la configuration dans ton client.
      </p>
      <Button onClick={create} disabled={busy}>
        <KeyRound /> Créer un accès pour un client IA
      </Button>
      {token && (
        <p className="text-xs text-muted-foreground">
          Le jeton n&rsquo;est affiché qu&rsquo;une fois : copie-le maintenant.
        </p>
      )}

      <Snippet label="Adresse du serveur MCP" text={url} />
      <Snippet
        label="Claude Code"
        text={`claude mcp add --transport http overcal ${url} --header "Authorization: Bearer ${bearer}"`}
      />
      <Snippet
        label="Fichier de configuration (Cursor, VS Code…)"
        text={JSON.stringify(
          {
            mcpServers: {
              overcal: { type: "http", url, headers: { Authorization: `Bearer ${bearer}` } },
            },
          },
          null,
          2,
        )}
      />
      <Snippet
        label="Claude.ai (connecteur personnalisé) : en-tête à renseigner"
        text={`Authorization: Bearer ${bearer}`}
      />
    </div>
  );
}
