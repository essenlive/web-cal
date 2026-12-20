"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { useServerStore } from "../../store";
import { fetchServerStatus, serverHeaders } from "../../lib/server-api";
import { readError } from "./AccountTab";

interface Account {
  id: string;
  username: string;
  isOwner: boolean;
  createdAt: number;
}

/** Owner-only server management: accounts and invitations. */
export function AdminTab() {
  const [isOwner, setIsOwner] = useState<boolean | null>(null);
  const [accounts, setAccounts] = useState<{ list: Account[]; currentId: string } | null>(null);
  const [invite, setInvite] = useState<{ link: string; expiresAt: number } | null>(null);

  const headers = () => serverHeaders(useServerStore.getState().sessionToken);

  const loadAccounts = useCallback(async () => {
    const res = await fetch("/api/accounts", {
      headers: serverHeaders(useServerStore.getState().sessionToken),
    }).catch(() => null);
    if (!res?.ok) return;
    const body = (await res.json()) as { accounts: Account[]; currentId: string };
    setAccounts({ list: body.accounts, currentId: body.currentId });
  }, []);

  useEffect(() => {
    const { serverUrl, sessionToken } = useServerStore.getState();
    void fetchServerStatus(serverUrl, sessionToken).then((s) => {
      const owner = s?.isOwner === true;
      setIsOwner(owner);
      if (owner) void loadAccounts();
    });
  }, [loadAccounts]);

  async function createInvite() {
    try {
      const res = await fetch("/api/accounts/invitations", { method: "POST", headers: headers() });
      if (!res.ok) throw new Error(await readError(res, "Invitation impossible"));
      const { code, expiresAt } = (await res.json()) as { code: string; expiresAt: number };
      setInvite({ link: `${window.location.origin}/invite#${code}`, expiresAt });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invitation impossible.");
    }
  }

  async function removeAccount(account: Account) {
    if (!window.confirm(`Supprimer le compte « ${account.username} » et toutes ses données ?`))
      return;
    const res = await fetch(`/api/accounts/${account.id}`, {
      method: "DELETE",
      headers: headers(),
    });
    if (!res.ok) return toast.error(await readError(res, "Suppression impossible"));
    void loadAccounts();
  }

  if (isOwner === null) return null;
  if (!isOwner)
    return (
      <p className="text-sm text-muted-foreground max-w-lg">Réservé au propriétaire du serveur.</p>
    );

  return (
    <div className="space-y-3 max-w-lg">
      <p className="text-sm font-medium">Comptes de ce serveur</p>
      <p className="text-xs text-muted-foreground">
        Chaque compte a ses propres sources, règles, presets et thèmes, sans accès à ceux des
        autres.
      </p>
      {accounts && (
        <ul className="space-y-1">
          {accounts.list.map((a) => (
            <li key={a.id} className="flex items-center gap-2 text-sm">
              <span className="mr-auto">
                {a.username}
                {a.isOwner ? " (propriétaire)" : ""}
                {a.id === accounts.currentId ? " · toi" : ""}
              </span>
              {!a.isOwner && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Supprimer ${a.username}`}
                  onClick={() => removeAccount(a)}
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Button size="sm" variant="outline" onClick={createInvite}>
        Inviter quelqu&rsquo;un
      </Button>
      {invite && (
        <div className="space-y-1">
          <code className="block break-all text-xs bg-muted rounded px-2 py-1.5">
            {invite.link}
          </code>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              navigator.clipboard.writeText(invite.link).then(() => toast.success("Lien copié"))
            }
          >
            Copier le lien
          </Button>
          <p className="text-xs text-muted-foreground">
            Valable 7 jours, à usage unique : la personne choisit son identifiant et sa passphrase.
          </p>
        </div>
      )}
    </div>
  );
}
