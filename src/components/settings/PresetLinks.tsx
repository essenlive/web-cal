"use client";

/** Link utilities for one saved preset: a bookmark into this app (optionally pinning view/date) and, when a server is linked, its `.ics` feed. */

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { Label } from "../ui/label";
import { useUIStore, useServerStore } from "../../store";
import { useBackend } from "../../lib/backend";
import { presetLink } from "../../lib/presets";
import { formatUrlDate } from "../../lib/url-state";

function copy(text: string, done: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success(done),
    () => toast.error("Impossible de copier le lien"),
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Label className="flex items-center justify-between text-sm">
      {label}
      <Switch checked={checked} onCheckedChange={onChange} />
    </Label>
  );
}

export function PresetLinks({ presetId }: { presetId: string }) {
  const [keepView, setKeepView] = useState(false);
  const [keepDate, setKeepDate] = useState(false);
  const view = useUIStore((s) => s.view);
  const date = useUIStore((s) => s.currentDate);
  const serverUrl = useServerStore((s) => s.serverUrl);
  const backend = useBackend();
  const [feedPath, setFeedPath] = useState<string | null>(null);

  useEffect(() => {
    // ponytail: a server without feeds answers non-2xx → section simply stays hidden
    void backend?.getFeedPaths().then(
      (feeds) => setFeedPath(feeds[presetId] ?? null),
      () => setFeedPath(null),
    );
  }, [backend, presetId]);

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <div className="space-y-2">
        <div className="text-xs font-medium text-muted-foreground">Lien raccourci</div>
        <Toggle label="Garder la vue actuelle" checked={keepView} onChange={setKeepView} />
        <Toggle label="Garder la date actuelle" checked={keepDate} onChange={setKeepDate} />
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            copy(
              presetLink(presetId, {
                view: keepView ? view : undefined,
                date: keepDate ? formatUrlDate(date) : undefined,
              }),
              "Lien copié dans le presse-papiers",
            )
          }
        >
          <Copy /> Copier le lien
        </Button>
      </div>

      {feedPath && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-muted-foreground">Flux ICS à partager</div>
          <p className="text-xs text-muted-foreground">
            Un abonnement calendrier en lecture seule, avec les événements de ce preset. Toute
            personne ayant ce lien peut le lire.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              copy(`${serverUrl || window.location.origin}${feedPath}`, "Lien ICS copié")
            }
          >
            <Copy /> Copier l&apos;URL ICS
          </Button>
        </div>
      )}
    </div>
  );
}
