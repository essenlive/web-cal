"use client";

/**
 * State machine hook behind the Sync tab (src/components/data/SyncTab.tsx):
 * idle -> waiting (initiator) / connecting (joiner) -> confirm -> done, or error
 * at any step. See specs/.../plan.md for the full flow.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { generateKey, generateRoomId, buildSyncLink, importKey } from "./link";
import { encryptEnvelope, decryptEnvelope, type Envelope } from "./crypto";
import { openPeerChannel, type PeerChannel } from "./peer";
import { captureBundle, applyBundle, isSettingsBundle, isAccountOffer, type AccountOffer, type SettingsBundle, type SyncPayload } from "./bundle";
import { getSettingsUpdatedAt } from "./clock";
import { useServerStore } from "../../store/server";
import { defaultDeviceName, normalizeServerUrl, serverHeaders } from "../server-api";

const WAIT_TIMEOUT_MS = 5 * 60 * 1000;

export type SyncStatus =
  | { phase: "idle" }
  | { phase: "waiting"; link: string }
  | { phase: "connecting" }
  | { phase: "confirm"; incomingUpdatedAt: number; localUpdatedAt: number; account?: { username: string; server: string } }
  | { phase: "done"; applied: boolean }
  | { phase: "error"; message: string };

function errorMessage(message: string, type?: string): string {
  if (type === "timeout") return "Ce lien n'est plus valable (déjà utilisé, expiré, ou l'autre appareil n'est plus là).";
  if (type === "unavailable") return "Aucun relais à cette adresse : renseigne ci-dessus l'adresse d'un serveur Overcal, ou utilise l'export/import JSON.";
  if (type === "network") return "Impossible de joindre le serveur Overcal — vérifiez votre connexion internet.";
  return `Erreur de connexion : ${message}${type ? ` (${type})` : ""}`;
}

export function useSync() {
  const [status, setStatus] = useState<SyncStatus>({ phase: "idle" });
  const teardownRef = useRef<(() => void) | null>(null);
  const keyRef = useRef<CryptoKey | null>(null);
  const channelRef = useRef<PeerChannel | null>(null);
  const incomingRef = useRef<SettingsBundle | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Relay in use for the current exchange, shown so a link pointing at an unknown relay is noticed. */
  const [relay, setRelay] = useState<string | null>(null);
  const includeAccountRef = useRef(false);
  const accountOfferRef = useRef<AccountOffer | null>(null);
  const [accountJoin, setAccountJoin] = useState<{ phase: "idle" | "joining" | "joined" | "error"; message?: string }>({ phase: "idle" });

  const cleanup = useCallback(() => {
    clearTimeout(timeoutRef.current);
    teardownRef.current?.();
    teardownRef.current = null;
    channelRef.current = null;
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const onOpen = useCallback((channel: PeerChannel) => {
    clearTimeout(timeoutRef.current);
    channelRef.current = channel;
    setStatus({ phase: "connecting" });
    const key = keyRef.current!;
    void (async () => {
      const payload: SyncPayload = captureBundle();
      if (includeAccountRef.current) {
        // The password never travels: a fresh one-time pairing code does, and the other device trades it for its own session.
        const { serverUrl, sessionToken } = useServerStore.getState();
        try {
          const res = await fetch(`${serverUrl}/api/auth/pair`, { method: "POST", headers: serverHeaders(sessionToken) });
          if (res.ok) {
            const { code } = (await res.json()) as { code: string };
            const status = await fetch(`${serverUrl}/api/server/status`, { headers: serverHeaders(sessionToken) }).then((r) => r.json()) as { username?: string | null };
            payload.account = { server: serverUrl || window.location.origin, username: status.username ?? "", code };
          }
        } catch {
          /* settings still go through; the other device just isn't offered the account */
        }
      }
      channel.send(await encryptEnvelope(key, payload));
    })();
  }, []);

  const onMessage = useCallback(async (data: unknown) => {
    const key = keyRef.current;
    if (!key) return;
    try {
      const bundle = await decryptEnvelope<SyncPayload>(key, data as Envelope);
      if (!isSettingsBundle(bundle)) throw new Error("malformed bundle");
      const offer = isAccountOffer(bundle.account) ? bundle.account : null;
      accountOfferRef.current = offer;
      // Always let the person choose, on both ends — don't auto-discard just because
      // the local clock looks newer, since that clock can lag behind a real edit.
      // incomingUpdatedAt/localUpdatedAt are shown as a hint, not a verdict.
      incomingRef.current = bundle;
      setStatus({
        phase: "confirm",
        incomingUpdatedAt: bundle.updatedAt,
        localUpdatedAt: getSettingsUpdatedAt(),
        account: offer ? { username: offer.username, server: offer.server } : undefined,
      });
    } catch {
      setStatus({ phase: "error", message: "Message reçu invalide ou corrompu — synchronisation annulée." });
      cleanup();
    }
  }, [cleanup]);

  const onError = useCallback(
    (message: string, type?: string) => {
      setStatus({ phase: "error", message: errorMessage(message, type) });
      cleanup();
    },
    [cleanup]
  );

  const onClose = useCallback(() => {
    setStatus((s) => (s.phase === "confirm" || s.phase === "done" || s.phase === "error" ? s : { phase: "idle" }));
  }, []);

  const begin = useCallback(
    (role: "initiate" | "join", roomId: string, key: CryptoKey, relayBase: string) => {
      cleanup();
      keyRef.current = key;
      setRelay(relayBase);
      teardownRef.current = openPeerChannel(role, roomId, { onOpen, onMessage, onClose, onError }, relayBase);
    },
    [cleanup, onOpen, onMessage, onClose, onError]
  );

  const start = useCallback(async (includeAccount = false) => {
    includeAccountRef.current = includeAccount;
    setAccountJoin({ phase: "idle" });
    const roomId = generateRoomId();
    const key = await generateKey();
    const relayBase = useServerStore.getState().serverUrl;
    const link = await buildSyncLink(roomId, key, relayBase);
    setStatus({ phase: "waiting", link });
    begin("initiate", roomId, key, relayBase);
    timeoutRef.current = setTimeout(
      () => setStatus({ phase: "error", message: "Personne ne s'est connecté — générez un nouveau lien." }),
      WAIT_TIMEOUT_MS
    );
  }, [begin]);

  const join = useCallback(
    async (roomId: string, keyParam: string, linkRelay = "") => {
      setStatus({ phase: "connecting" });
      const key = await importKey(keyParam);
      // The link's relay wins (the initiator is waiting there); a malformed one falls back to ours.
      const relayBase = (linkRelay ? normalizeServerUrl(linkRelay) : null) ?? useServerStore.getState().serverUrl;
      begin("join", roomId, key, relayBase);
    },
    [begin]
  );

  /** Trades the offered pairing code for this device's own session on the sender's server. */
  const joinAccount = useCallback(async () => {
    const offer = accountOfferRef.current;
    if (!offer) return;
    setAccountJoin({ phase: "joining" });
    try {
      const res = await fetch(`${offer.server}/api/auth/redeem`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: offer.code, deviceName: defaultDeviceName() }),
      });
      const body = (await res.json().catch(() => null)) as { token?: string; username?: string; error?: string } | null;
      if (!res.ok || !body?.token) throw new Error(body?.error ?? `Erreur HTTP ${res.status}`);
      const store = useServerStore.getState();
      const sameOrigin = offer.server === window.location.origin;
      store.setServerUrl(sameOrigin ? "" : offer.server);
      store.setSessionToken(body.token);
      store.setUsername(body.username ?? offer.username);
      if (sameOrigin) store.setSession(true);
      accountOfferRef.current = null;
      setAccountJoin({ phase: "joined" });
    } catch (err) {
      setAccountJoin({ phase: "error", message: err instanceof Error ? err.message : "Connexion impossible." });
    }
  }, []);

  const applyIncoming = useCallback(() => {
    if (incomingRef.current) applyBundle(incomingRef.current);
    setStatus({ phase: "done", applied: true });
    cleanup();
  }, [cleanup]);

  const keepLocal = useCallback(() => {
    setStatus({ phase: "done", applied: false });
    cleanup();
  }, [cleanup]);

  const reset = useCallback(() => {
    cleanup();
    setStatus({ phase: "idle" });
  }, [cleanup]);

  return { status, relay, accountJoin, joinAccount, start, join, applyIncoming, keepLocal, reset };
}
