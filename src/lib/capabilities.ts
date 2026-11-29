"use client";

import { useEffect, useState } from "react";
import { useServerStore } from "../store/server";
import { fetchServerStatus, NO_CAPABILITIES, type Capabilities, type ServerStatus } from "./server-api";

/**
 * What the server this browser points at can do. Components test a capability, never a "mode":
 * a server that only offers the P2P relay and a full server are the same code path.
 * `status` is null until the first answer, or when no server answers at that address.
 */
export function useServerCapabilities(): { status: ServerStatus | null; capabilities: Capabilities; loading: boolean } {
  const base = useServerStore((s) => s.serverUrl);
  const token = useServerStore((s) => s.sessionToken);
  const [state, setState] = useState<{ key: string; status: ServerStatus | null } | null>(null);
  const key = `${base}|${token}`;

  useEffect(() => {
    let cancelled = false;
    void fetchServerStatus(base, token).then((status) => {
      if (!cancelled) setState({ key, status });
    });
    return () => {
      cancelled = true;
    };
  }, [base, token, key]);

  const loading = state?.key !== key;
  const status = loading ? null : state.status;
  return { status, capabilities: status?.capabilities ?? NO_CAPABILITIES, loading };
}
