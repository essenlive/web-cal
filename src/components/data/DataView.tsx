"use client";

import { useState } from "react";
import { cn } from "../../lib/utils";
import { AccountTab } from "./AccountTab";
import { AiTab } from "./AiTab";
import { SettingsTab } from "./SettingsTab";
import { AdminTab } from "./AdminTab";

const TABS = [
  {
    id: "account",
    label: "Compte",
    description: "Connecte cet appareil au serveur et gère tes appareils connectés.",
  },
  {
    id: "ai",
    label: "IA",
    description: "Connecte un client IA (Claude…) au serveur MCP d'Overcal.",
  },
  {
    id: "settings",
    label: "Réglages",
    description: "Exporte, importe ou réinitialise tes réglages.",
  },
  {
    id: "admin",
    label: "Serveur",
    description: "Gestion du serveur : comptes et invitations (propriétaire).",
  },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function DataView() {
  const [tab, setTab] = useState<TabId>("account");
  const active = TABS.find((t) => t.id === tab)!;

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-4">
      <div className="flex rounded-xl border border-border overflow-hidden bg-background w-fit">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "px-3 py-2 text-xs font-medium transition-colors",
              tab === t.id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <p className="text-xs text-muted-foreground max-w-3xl">{active.description}</p>

      {tab === "account" && <AccountTab />}
      {tab === "ai" && <AiTab />}
      {tab === "settings" && <SettingsTab />}
      {tab === "admin" && <AdminTab />}
    </div>
  );
}
