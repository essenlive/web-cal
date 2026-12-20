import { useEffect, useState } from "react";

/**
 * Tracks `navigator.onLine`, live. Not a guarantee the network actually works (that flag
 * only reflects the OS/browser's own link-state detection), but it's enough to tell the
 * user "you're offline" instead of letting background sync fail silently and leave them
 * guessing why the calendar looks stuck.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return online;
}
