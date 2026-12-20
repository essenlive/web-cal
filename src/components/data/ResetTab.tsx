"use client";

import { Trash2 } from "lucide-react";
import { ActionButton } from "../ui/action-button";
import { SETTINGS_STORAGE_KEYS, useServerStore } from "../../store";
import { CLOCK_STORAGE_KEY } from "../../lib/sync/clock";
import { META_KEY } from "../../lib/sync/server-settings";
import { serverHeaders } from "../../lib/server-api";

export function ResetTab() {
  async function handleReset() {
    const { serverUrl, sessionToken } = useServerStore.getState();
    // The server owns the settings: wipe them there first, or they come straight back on reload.
    const res = await fetch(`${serverUrl}/api/settings`, {
      method: "DELETE",
      headers: serverHeaders(sessionToken),
    });
    if (!res.ok) throw new Error(`Le serveur a refusé la réinitialisation (HTTP ${res.status}).`);
    for (const key of [...SETTINGS_STORAGE_KEYS, CLOCK_STORAGE_KEY, META_KEY])
      localStorage.removeItem(key);
    window.location.reload();
  }

  return (
    <div className="space-y-4 max-w-lg">
      <p className="text-sm text-muted-foreground">
        Efface tous les réglages de ce compte, sur le serveur et sur cet appareil : sources (y
        compris les serveurs CalDAV), types d&rsquo;événements, règles, presets (leurs liens .ics
        changent), thèmes et préférences. L&rsquo;application repart avec les valeurs par défaut.
      </p>
      <p className="text-xs text-muted-foreground">
        Les autres appareils reprendront ces valeurs par défaut. Pensez à exporter vos réglages
        avant si vous voulez pouvoir les restaurer ensuite. Votre compte et vos appareils connectés
        ne sont pas touchés.
      </p>
      <ActionButton
        variant="destructive"
        confirmChildren="Confirmer la suppression"
        onAction={handleReset}
      >
        <Trash2 /> Tout réinitialiser
      </ActionButton>
    </div>
  );
}
